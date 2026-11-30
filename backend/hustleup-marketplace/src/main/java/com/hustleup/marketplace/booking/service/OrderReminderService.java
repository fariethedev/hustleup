package com.hustleup.marketplace.booking.service;

import com.hustleup.common.model.Notification;
import com.hustleup.common.repository.NotificationRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Nudges for orders that have stalled, so nothing sits forgotten:
 * <ul>
 *   <li>{@link #REPLY}: a buyer's request has waited a day for the seller's answer.</li>
 *   <li>{@link #PAY}: the seller accepted a day ago and the buyer has not paid.</li>
 *   <li>{@link #SEND}: an order was paid two days ago and the seller has not sent it or made
 *       it ready to collect (marketplace bookings and shop orders).</li>
 * </ul>
 * Confirming receipt has its own reminder in the payout sweep, so it is not repeated here.
 *
 * <p>Each reminder goes out once per order: the notifications table already records what was
 * sent (type and order id), so it doubles as the "already reminded" check with no new columns.
 * Only orders touched in the last 30 days are considered, so old history never wakes up.
 * Saving the notification also sends the push (NotificationPushRelay).
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class OrderReminderService {

    public static final String REPLY = "ORDER_REMINDER_REPLY";
    public static final String PAY = "ORDER_REMINDER_PAY";
    public static final String SEND = "ORDER_REMINDER_SEND";

    private static final int REPLY_AFTER_HOURS = 24;
    private static final int PAY_AFTER_HOURS = 24;
    private static final int SEND_AFTER_HOURS = 48;
    private static final int LOOKBACK_DAYS = 30;
    /** Fulfilment steps that mean the seller has not acted on a paid order yet. */
    private static final String NOT_SENT = "('CONFIRMED','PREPARING')";
    /** Methods with nothing to send or hand over (services, digital). */
    private static final String NOTHING_TO_SEND = "('NONE','DIGITAL')";

    private final JdbcTemplate jdbc;
    private final NotificationRepository notifications;

    @Scheduled(initialDelayString = "${app.reminders.initial-ms:300000}", fixedDelayString = "${app.reminders.every-ms:3600000}")
    public void sendDueReminders() {
        LocalDateTime now = LocalDateTime.now();
        int sent = 0;
        try { sent += remindSellersToReply(now); } catch (Exception e) { log.warn("Reply reminders failed: {}", e.getMessage()); }
        try { sent += remindBuyersToPay(now); } catch (Exception e) { log.warn("Payment reminders failed: {}", e.getMessage()); }
        try { sent += remindSellersToSend(now); } catch (Exception e) { log.warn("Send reminders failed: {}", e.getMessage()); }
        if (sent > 0) log.info("Sent {} order reminder(s)", sent);
    }

    int remindSellersToReply(LocalDateTime now) {
        // Waiting on the seller: a fresh request, or a counter-offer the buyer made last.
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT b.id, b.seller_id AS recipient, COALESCE(l.title, 'your listing') AS title,
                       COALESCE(b.customer_name, 'A buyer') AS who
                FROM bookings b LEFT JOIN listings l ON l.id = b.listing_id
                WHERE b.status IN ('INQUIRED','NEGOTIATING')
                  AND (b.last_offer_by IS NULL OR b.last_offer_by <> b.seller_id)
                  AND COALESCE(b.updated_at, b.created_at) < ? AND COALESCE(b.updated_at, b.created_at) > ?
                """, ts(now.minusHours(REPLY_AFTER_HOURS)), ts(now.minusDays(LOOKBACK_DAYS)));
        int n = 0;
        for (Map<String, Object> r : rows) {
            n += remind(r, REPLY, "Reply to " + r.get("who"),
                    r.get("who") + " is still waiting for your answer on \"" + r.get("title") + "\". Accept, counter or decline so they can go ahead.");
        }
        return n;
    }

    int remindBuyersToPay(LocalDateTime now) {
        // Accepted but unpaid; cash and pay-after bookings are settled differently.
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT b.id, b.buyer_id AS recipient, COALESCE(l.title, 'your booking') AS title
                FROM bookings b LEFT JOIN listings l ON l.id = b.listing_id
                WHERE b.status = 'BOOKED'
                  AND (b.payment_status IS NULL OR b.payment_status IN ('PENDING','AWAITING_PAYMENT'))
                  AND (b.payment_method IS NULL OR b.payment_method NOT IN ('CASH','AFTER'))
                  AND COALESCE(b.updated_at, b.created_at) < ? AND COALESCE(b.updated_at, b.created_at) > ?
                """, ts(now.minusHours(PAY_AFTER_HOURS)), ts(now.minusDays(LOOKBACK_DAYS)));
        int n = 0;
        for (Map<String, Object> r : rows) {
            n += remind(r, PAY, "Finish paying for " + r.get("title"),
                    "The seller accepted your booking for \"" + r.get("title") + "\". Pay in the app to confirm it; your money is held until you confirm it arrived.");
        }
        return n;
    }

    int remindSellersToSend(LocalDateTime now) {
        Timestamp due = ts(now.minusHours(SEND_AFTER_HOURS)), floor = ts(now.minusDays(LOOKBACK_DAYS));
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT b.id, b.seller_id AS recipient, COALESCE(l.title, 'an order') AS title,
                       COALESCE(b.customer_name, 'your buyer') AS who, b.shipping_method AS method
                FROM bookings b LEFT JOIN listings l ON l.id = b.listing_id
                WHERE b.status = 'BOOKED' AND b.payment_status = 'PAID'
                  AND (b.fulfilment_status IS NULL OR b.fulfilment_status IN %s)
                  AND b.shipping_method IS NOT NULL AND b.shipping_method NOT IN %s
                  AND COALESCE(b.fulfilment_updated_at, b.updated_at, b.created_at) < ?
                  AND COALESCE(b.fulfilment_updated_at, b.updated_at, b.created_at) > ?
                """.formatted(NOT_SENT, NOTHING_TO_SEND), due, floor);
        rows = new java.util.ArrayList<>(rows);
        rows.addAll(jdbc.queryForList("""
                SELECT o.id, o.seller_id AS recipient, COALESCE(o.product_name, 'an order') AS title,
                       COALESCE(o.customer_name, 'your buyer') AS who, o.shipping_method AS method
                FROM shop_orders o
                WHERE o.status = 'PAID'
                  AND (o.fulfilment_status IS NULL OR o.fulfilment_status IN %s)
                  AND (o.shipping_method IS NULL OR o.shipping_method NOT IN %s)
                  AND COALESCE(o.fulfilment_updated_at, o.updated_at, o.created_at) < ?
                  AND COALESCE(o.fulfilment_updated_at, o.updated_at, o.created_at) > ?
                """.formatted(NOT_SENT, NOTHING_TO_SEND), due, floor));
        int n = 0;
        for (Map<String, Object> r : rows) {
            boolean pickup = "PICKUP".equals(r.get("method"));
            n += remind(r, SEND, pickup ? "Get " + r.get("title") + " ready to collect" : "Send " + r.get("title"),
                    r.get("who") + " paid for \"" + r.get("title") + "\" and is waiting. "
                            + (pickup ? "Mark it ready to collect" : "Send it to the address on the order and add the tracking number")
                            + " so they can follow it. You are paid once they confirm it arrived.");
        }
        return n;
    }

    /** Saves the reminder unless this person already had this reminder for this order. */
    private int remind(Map<String, Object> row, String type, String title, String message) {
        UUID orderId = uuid(row.get("id")), recipient = uuid(row.get("recipient"));
        if (orderId == null || recipient == null) return 0;
        Integer already = jdbc.queryForObject(
                "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND notification_type = ? AND reference_id = ?",
                Integer.class, recipient.toString(), type, orderId.toString());
        if (already != null && already > 0) return 0;
        notifications.save(Notification.builder().userId(recipient).title(clip(title, 120)).message(clip(message, 500))
                .notificationType(type).referenceId(orderId).build());
        return 1;
    }

    private static Timestamp ts(LocalDateTime t) { return Timestamp.valueOf(t); }

    private static UUID uuid(Object v) {
        try { return v == null ? null : UUID.fromString(v.toString()); } catch (IllegalArgumentException e) { return null; }
    }

    private static String clip(String s, int max) { return s.length() > max ? s.substring(0, max - 1) + "…" : s; }
}
