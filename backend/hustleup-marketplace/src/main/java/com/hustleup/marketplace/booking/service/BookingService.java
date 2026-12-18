/**
 * Business logic layer for booking management on the HustleUp marketplace.
 *
 * <p>This service orchestrates the full booking lifecycle — from a buyer's first inquiry
 * through price negotiation, confirmation, and eventual completion or cancellation. It is
 * the authoritative source for all state transitions in the booking state machine.
 *
 * <h3>Responsibilities</h3>
 * <ul>
 *   <li>Creating new bookings (with ownership guard: sellers cannot book their own listings)</li>
 *   <li>Processing counter-offers from sellers</li>
 *   <li>Accepting a booking (buyer accepts seller's counter, or seller accepts buyer's offer)</li>
 *   <li>Cancelling a booking with a reason (either party)</li>
 *   <li>Marking a booking as completed (seller only)</li>
 *   <li>Fetching all bookings for the authenticated user (both as buyer and seller)</li>
 * </ul>
 *
 * <h3>Concurrency safety</h3>
 * <p>The {@link Booking} entity uses JPA optimistic locking ({@code @Version}). If two users
 * attempt to modify the same booking simultaneously, the second write will throw
 * {@link org.springframework.orm.ObjectOptimisticLockingFailureException}. This is caught
 * in {@link #accept} and rethrown as a user-friendly error message.
 *
 * <p>{@code @Service} registers this class as a Spring-managed singleton bean.
 */
package com.hustleup.marketplace.booking.service;

import com.hustleup.marketplace.payments.service.SellerRiskService;

import com.hustleup.marketplace.availability.model.Availability;
import com.hustleup.marketplace.availability.repository.AvailabilityRepository;
import com.hustleup.marketplace.booking.dto.BookingDto;
import com.hustleup.marketplace.booking.model.Booking;
import com.hustleup.marketplace.booking.model.BookingStatus;
import com.hustleup.marketplace.booking.repository.BookingRepository;
import com.hustleup.marketplace.listing.model.Listing;
import com.hustleup.marketplace.listing.model.ListingType;
import com.hustleup.marketplace.listing.repository.ListingRepository;
import com.hustleup.marketplace.review.model.Review;
import com.hustleup.marketplace.review.repository.ReviewRepository;
import com.hustleup.marketplace.payments.model.SellerPayoutAccount;
import com.hustleup.marketplace.payments.repository.SellerPayoutAccountRepository;
import com.hustleup.marketplace.payments.service.StripeConnectService;
import com.hustleup.marketplace.protection.model.ProtectionClaim.ClaimOrderType;
import com.hustleup.marketplace.protection.service.ProtectionClaimService;
import com.hustleup.marketplace.shipping.Fulfilment;
import com.hustleup.marketplace.shipping.FulfilmentStatus;
import com.hustleup.marketplace.shipping.FulfilmentUpdateRequest;
import com.hustleup.marketplace.shipping.ShipmentService;
import com.hustleup.marketplace.shipping.ShippingMethod;
import com.hustleup.marketplace.ticket.service.TicketService;
import com.hustleup.marketplace.ticket.service.EventAvailabilityService;
import com.hustleup.marketplace.luggage.service.LuggageAvailabilityService;
import com.hustleup.common.email.EmailLayout;
import com.hustleup.common.email.EmailService;
import com.hustleup.common.storage.FileStorageService;
import com.hustleup.common.util.Money;
import com.hustleup.marketplace.shipping.OrderSummary;
import com.hustleup.common.push.ExpoPushService;
import com.hustleup.common.model.Notification;
import com.hustleup.common.model.User;
import com.hustleup.common.repository.NotificationRepository;
import com.hustleup.common.repository.UserRepository;
import com.hustleup.common.security.EmailVerificationGuard;
import com.stripe.exception.StripeException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

// @Service marks this as a Spring component containing business logic.
// Spring creates a single instance (singleton scope) and injects it wherever needed.
@Service
@Slf4j
public class BookingService {

    /**
     * How long a delivered booking waits before releasing without the buyer saying anything.
     *
     * <p>Same setting storefront orders use, because it is the same judgement: how long a
     * buyer gets to raise a problem, weighed against how long a seller waits to be paid.
     */
    @Value("${app.frontend.url:https://hustlespace.space}")
    private String frontendUrl;

    @Value("#{T(java.lang.Math).max(30, ${app.payouts.hold-days:30})}")
    private int holdDays;

    /**
     * Listing types bought outright rather than negotiated.
     *
     * <p>These confirm to BOOKED the moment the buyer commits, so checkout can go straight
     * to payment. Services are deliberately absent: a haircut or a freelance job needs the
     * seller to agree scope and timing first, so those keep the INQUIRED → accept → pay
     * flow. EVENT and appointment slots are already handled by their own earlier branches.
     */
    private static final java.util.Set<ListingType> INSTANT_PURCHASE_TYPES =
            java.util.Set.of(ListingType.GOODS, ListingType.FASHION, ListingType.FOOD, ListingType.DOCUMENT);

    // --- Dependencies (injected via constructor) ---

    private final BookingRepository bookingRepository;    // CRUD for bookings table
    private final ListingRepository listingRepository;    // look up listing details at booking time
    private final UserRepository userRepository;          // look up buyer/seller display names
    private final AvailabilityRepository availabilityRepository; // seller-defined slots for service bookings
    private final SellerPayoutAccountRepository payoutAccountRepository; // seller's Stripe Connect account
    private final StripeConnectService stripeConnectService; // payment collection + seller payouts
    private final EmailService emailService; // booking confirmed/cancelled/completed notifications
    private final ExpoPushService expoPushService; // same lifecycle events, as a mobile push
    private final TicketService ticketService; // issues/voids digital tickets for EVENT bookings
    private final NotificationRepository notificationRepository; // in-app alerts — powers the real-time negotiation popup
    private final ShipmentService shipmentService; // delivery-track updates and the alerts they generate
    private final FileStorageService fileStorageService; // public URL of a listing's photo, for emails and order cards
    /** The door: capacity and the sales window for EVENT listings. */
    private final EventAvailabilityService eventAvailabilityService;
    /** Remaining carrying weight for LUGGAGE listings. */
    private final LuggageAvailabilityService luggageAvailabilityService;
    private final ReviewRepository reviewRepository; // completing a booking records the completer's review in the same step
    /** Consulted before every payout: an open buyer claim freezes the money where it is. */
    private final ProtectionClaimService protectionClaimService;
    /** Refuses an unconfirmed account at the one point buying actually commits money. */
    private final SellerRiskService sellerRiskService;
    private final com.hustleup.marketplace.safety.SellerSafetyService sellerSafety;
    private final org.springframework.transaction.PlatformTransactionManager transactions;
    private final EmailVerificationGuard emailVerificationGuard;

    /**
     * Constructor injection: Spring automatically resolves and injects these beans.
     * Constructor injection is preferred over @Autowired fields because:
     * - Dependencies are explicit and documented in the signature
     * - The class can be instantiated in unit tests without a Spring context
     * - Fields can be declared {@code final}, guaranteeing immutability
     */
    public BookingService(BookingRepository bookingRepository, ListingRepository listingRepository,
                          UserRepository userRepository, AvailabilityRepository availabilityRepository,
                          SellerPayoutAccountRepository payoutAccountRepository,
                          StripeConnectService stripeConnectService,
                          EmailService emailService, ExpoPushService expoPushService,
                          TicketService ticketService, NotificationRepository notificationRepository,
                          ReviewRepository reviewRepository, ShipmentService shipmentService,
                          EventAvailabilityService eventAvailabilityService,
                          LuggageAvailabilityService luggageAvailabilityService,
                          ProtectionClaimService protectionClaimService,
                          EmailVerificationGuard emailVerificationGuard,
                          FileStorageService fileStorageService,
                          SellerRiskService sellerRiskService,
                          com.hustleup.marketplace.safety.SellerSafetyService sellerSafety,
                          org.springframework.transaction.PlatformTransactionManager transactions) {
        this.sellerSafety = sellerSafety;
        this.transactions = transactions;
        this.sellerRiskService = sellerRiskService;
        this.fileStorageService = fileStorageService;
        this.protectionClaimService = protectionClaimService;
        this.bookingRepository = bookingRepository;
        this.listingRepository = listingRepository;
        this.userRepository = userRepository;
        this.availabilityRepository = availabilityRepository;
        this.payoutAccountRepository = payoutAccountRepository;
        this.stripeConnectService = stripeConnectService;
        this.emailService = emailService;
        this.expoPushService = expoPushService;
        this.ticketService = ticketService;
        this.reviewRepository = reviewRepository;
        this.notificationRepository = notificationRepository;
        this.shipmentService = shipmentService;
        this.eventAvailabilityService = eventAvailabilityService;
        this.luggageAvailabilityService = luggageAvailabilityService;
        this.emailVerificationGuard = emailVerificationGuard;
    }

    /**
     * Issues digital tickets for a confirmed EVENT booking and tells the buyer they're in.
     *
     * <p>Called from every path that can confirm an event booking: an instant ticket purchase,
     * and an organiser accepting a request to join. {@code issueForBooking} is idempotent, so a
     * booking that passes through here twice does not double an event's head count.
     *
     * <p>Ticket issuing is best-effort with respect to notification only — a failure to send the
     * confirmation email must not roll back the tickets, which is why the notify calls are
     * separately guarded inside {@link #notifyByEmail}.
     *
     * @param booking the booking that has just been confirmed
     * @param listing its listing; ignored unless this is an EVENT
     */
    private void issueTicketsIfEvent(Booking booking, Listing listing) {
        if (listing == null || listing.getListingType() != ListingType.EVENT) return;

        int issued = ticketService.issueForBooking(booking, listing).size();

        String plural = issued == 1 ? "ticket is" : "tickets are";
        notifyByEmail(booking.getBuyerId(), "Your ticket for " + listing.getTitle(),
                "<p>Your " + plural + " ready. Open HustleSpace to view the QR code and show it at the door.</p>");
        notifyByPush(booking.getId(), booking.getBuyerId(), "Ticket ready",
                issued + " " + plural + " ready for " + listing.getTitle() + ".");
    }

    /** Best-effort booking-lifecycle email — never lets a mail failure affect the booking flow. */
    private void notifyByEmail(UUID userId, String subject, String htmlBody) {
        try {
            userRepository.findById(userId).ifPresent(u -> emailService.send(u.getEmail(), subject, htmlBody));
        } catch (Exception ignored) {
        }
    }

    /** Same booking-lifecycle events as {@link #notifyByEmail}, delivered as a mobile push. */
    private void notifyByPush(UUID bookingId, UUID userId, String title, String body) {
        try {
            // Push-only events have no in-app notification, so the booking reference rides in
            // the push data: tapping it opens Orders focused on this booking.
            Map<String, String> data = bookingId == null ? Map.of("type", "BOOKING")
                    : Map.of("type", "BOOKING", "referenceId", bookingId.toString());
            userRepository.findById(userId).ifPresent(u -> expoPushService.send(u.getPushToken(), title, body, data));
        } catch (Exception ignored) {
        }
    }

    /**
     * Persists an in-app {@link Notification} for a booking-negotiation event (new request,
     * counter-offer, or acceptance). Unlike email/push, this is what the frontend's real-time
     * negotiation popup polls for — {@code type} drives which action buttons it renders
     * (accept/decline/counter for a request or counter-offer; a plain heads-up for an
     * acceptance), and {@code referenceId} is the booking ID those actions operate on.
     */
    private void notifyInApp(UUID userId, String title, String message, String type, UUID referenceId) {
        try {
            notificationRepository.save(Notification.builder()
                    .userId(userId)
                    .title(title)
                    .message(message)
                    .notificationType(type)
                    .referenceId(referenceId)
                    .build());
        } catch (Exception ignored) {
        }
    }

    /**
     * Everything at once: in-app, email and push.
     *
     * <p>Sale events used to be in-app only, which meant a seller heard about a new order
     * exactly when they next opened the site. That is the wrong medium for the one class of
     * notification that costs money to miss — a buyer waiting on an unanswered booking request
     * goes elsewhere, and an unshipped paid order becomes a refund. Payment-received already
     * went out by email through ShipmentService; the rest did not, and the split was an
     * accident of which code path happened to be written first rather than a decision about
     * which events matter.
     *
     * <p>Each channel is independently best-effort, so a bounced address cannot stop the
     * in-app record being written, and none of them can fail the booking that triggered them.
     *
     * @param type drives the frontend's negotiation popup — see {@link #notifyInApp}
     */
    /** IN_APP, AFTER or CASH; anything else (or nothing) means paying in the app now. */
    private static String paymentMethodOf(String raw) {
        if (raw == null) return "IN_APP";
        String v = raw.trim().toUpperCase(java.util.Locale.ROOT);
        return "CASH".equals(v) || "AFTER".equals(v) ? v : "IN_APP";
    }

    private void notifyEverywhere(UUID userId, String title, String message, String type, UUID referenceId) {
        notifyInApp(userId, title, message, type, referenceId);
        // NotificationEmailRelay and NotificationPushRelay deliver the email and the push
        // once after this transaction commits.
    }

    /**
     * Escapes a message before it goes into an HTML mail body.
     *
     * <p>These strings carry user-supplied text — listing titles and display names — so
     * without this a listing called {@code <b>} would arrive as markup, and a hostile one
     * could inject a link into an email sent under your own domain.
     */
    private static String escapeHtml(String text) {
        return text == null ? "" : text
                .replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;");
    }

    /**
     * Creates a new booking request from the authenticated buyer for a specific listing.
     *
     * <p><b>Validation rules:</b>
     * <ul>
     *   <li>The listing must exist.</li>
     *   <li>The buyer cannot book their own listing (a seller cannot be their own customer).</li>
     * </ul>
     *
     * <p>If the buyer does not provide a custom {@code offeredPrice}, the listing's current
     * asking price is used as the default offer. The booking starts in {@link BookingStatus#INQUIRED}
     * state, meaning the seller can see it in their inbox.
     *
     * <p>{@code @Transactional} ensures that the {@code listingRepository.findById} read and the
     * {@code bookingRepository.save} write happen inside the same database transaction. If the
     * save fails (e.g. constraint violation), the read is also rolled back.
     *
     * @param listingId          UUID of the listing to book
     * @param offeredPrice       the buyer's custom price offer, or {@code null} to use the listing price
     * @param scheduledAt        requested delivery date/time, or {@code null} if flexible
     * @param availabilitySlotId a specific seller-defined open slot to reserve (service listings), or {@code null}
     * @param quantity           number of units to purchase (EVENT ticket purchases), or {@code null} for 1
     * @param joinRequest        for EVENT listings only: true routes through the standard INQUIRED
     *                           request/approve flow instead of an instant ticket purchase — used
     *                           for free events where the organiser vets attendees before confirming
     * @return the newly created booking as an enriched DTO
     */
    @Transactional
    public BookingDto create(UUID listingId, BigDecimal offeredPrice, LocalDateTime scheduledAt,
                              UUID availabilitySlotId, Integer quantity, boolean joinRequest) {
        return create(listingId, offeredPrice, scheduledAt, availabilitySlotId, quantity, joinRequest, null);
    }

    /**
     * As above, for one item on a service listing's menu.
     *
     * @param serviceName which service on the listing's menu is being booked (see
     *                    {@link com.hustleup.marketplace.listing.model.ServiceMenu}), or
     *                    {@code null}. Its price comes from the listing, never the client.
     */
    @Transactional // wraps the entire method in a database transaction
    public BookingDto create(UUID listingId, BigDecimal offeredPrice, LocalDateTime scheduledAt,
                              UUID availabilitySlotId, Integer quantity, boolean joinRequest,
                              String serviceName) {
        return create(listingId, offeredPrice, scheduledAt, availabilitySlotId, quantity, joinRequest, serviceName, null);
    }

    /** As above, with how the buyer will pay for an appointment (IN_APP, AFTER or CASH). */
    @Transactional
    public BookingDto create(UUID listingId, BigDecimal offeredPrice, LocalDateTime scheduledAt,
                              UUID availabilitySlotId, Integer quantity, boolean joinRequest,
                              String serviceName, String requestedPaymentMethod) {
        User buyer = getCurrentUser(); // resolve authenticated buyer from Spring Security context
        // A booking is a real charge (or a request that becomes one), so it is the actual
        // moment buying needs a reachable address, not the moment of registering. Checked
        // here rather than blocked at login: this is what lets an already-registered account
        // sign in and browse freely, and only asks for verification when it tries to spend.
        emailVerificationGuard.require(buyer, "buy");
        Listing listing = listingRepository.findById(listingId)
                .orElseThrow(() -> new RuntimeException("Listing not found"));
        // Held for review, removed, paused or sold out: not for sale, whatever the client sends.
        if (listing.getStatus() != com.hustleup.marketplace.listing.model.ListingStatus.ACTIVE)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This listing is not available right now");

        // Business rule: you cannot book your own listing.
        // This prevents sellers from gaming their own booking/review counts.
        if (listing.getSellerId().equals(buyer.getId())) {
            throw new RuntimeException("Cannot book your own listing");
        }

        var sellerRisk = sellerRiskService.admit(listing.getSellerId(), 1);

        int qty = quantity != null && quantity > 0 ? quantity : 1;

        // A barber's "Beard trim" is not priced like their "Cut + beard". When the buyer names
        // a service from the menu, that service's price is what the booking is for; without
        // one, the listing price (the menu's cheapest) stands, as it always did.
        com.hustleup.marketplace.listing.model.ServiceMenu.Item service = null;
        if (serviceName != null && com.hustleup.marketplace.listing.model.ServiceMenu.SERVICE_TYPES.contains(listing.getListingType())) {
            service = com.hustleup.marketplace.listing.model.ServiceMenu.find(listing.getMeta(), serviceName)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "That service is no longer offered"));
        }
        BigDecimal basePrice = service != null ? service.price() : listing.getPrice();
        String serviceLabel = service != null ? service.name() : null;
        String bookedWhat = serviceLabel != null ? listing.getTitle() + " — " + serviceLabel : listing.getTitle();

        // ── Slot-based booking (e.g. a hair salon appointment) ──────────────────────────
        // Reserving a specific seller-defined time slot doesn't fit the negotiate/counter/
        // accept dance — the buyer is claiming an exact appointment time, so the booking is
        // confirmed immediately rather than sitting in INQUIRED waiting on the seller.
        if (availabilitySlotId != null) {
            Availability slot = availabilityRepository.findById(availabilitySlotId)
                    .orElseThrow(() -> new RuntimeException("Slot not found"));
            if (!slot.getListingId().equals(listingId)) {
                throw new RuntimeException("Slot does not belong to this listing");
            }
            if (slot.isBooked()) {
                throw new RuntimeException("This slot has already been booked");
            }
            slot.setBooked(true);
            availabilityRepository.save(slot);

            Booking booking = Booking.builder()
                    .buyerId(buyer.getId())
                    .sellerId(listing.getSellerId())
                    .listingId(listingId)
                    .offeredPrice(basePrice)
                    .agreedPrice(basePrice)
                    .currency(listing.getCurrency())
                    .fulfilment(deliveryFor(listing, sellerRisk.buyerConfirmationRequired()))
                    .scheduledAt(slot.getStartTime())
                    .availabilitySlotId(slot.getId())
                    .quantity(1)
                    // ticketTier is the booking's "which option" column: the ticket type on
                    // an event, the service on a service listing.
                    .ticketTier(serviceLabel)
                    .status(BookingStatus.BOOKED)
                    .paymentMethod(paymentMethodOf(requestedPaymentMethod))
                    .build();
            // Cash is settled in person, so nothing is collected online for it.
            if ("CASH".equals(booking.getPaymentMethod())) booking.setPaymentStatus("CASH");
            Booking saved = bookingRepository.save(booking);
            String how = switch (saved.getPaymentMethod()) {
                case "CASH" -> "They will pay you in cash at the appointment.";
                case "AFTER" -> "They will pay in the app after the appointment.";
                default -> "Payment is being taken in the app now.";
            };
            notifyEverywhere(listing.getSellerId(), "New appointment: " + bookedWhat,
                    "Booked for " + slot.getStartTime().toString().replace('T', ' ') + ". " + how,
                    "BOOKING_REQUEST", saved.getId());
            return enrichDto(saved);
        }

        // ── Event ticket purchase ────────────────────────────────────────────────────────
        // Buying a ticket is an instant purchase, not a negotiation — confirm immediately
        // with the total price for the requested quantity. Skipped when the buyer instead
        // sent a "request to join" — that falls through to the standard INQUIRED flow below
        // so the event's organiser can explicitly accept or decline it.
        if (listing.getListingType() == ListingType.EVENT && !joinRequest) {
            // The door, checked here rather than only in the UI. A capacity that lives in the
            // client is one a second browser tab walks straight through, and overselling a
            // room is not cosmetic — it is people turned away from a door they paid to enter.
            // Seats held by checkouts still in flight count against it, so the last four seats
            // cannot be sold twice over to two people paying at the same moment.
            String refusal = eventAvailabilityService.refuse(listing, qty);
            if (refusal != null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, refusal);
            }

            Booking booking = Booking.builder()
                    .buyerId(buyer.getId())
                    .sellerId(listing.getSellerId())
                    .listingId(listingId)
                    .offeredPrice(listing.getPrice())
                    .agreedPrice(listing.getPrice().multiply(BigDecimal.valueOf(qty)))
                    .currency(listing.getCurrency())
                    .fulfilment(deliveryFor(listing, sellerRisk.buyerConfirmationRequired()))
                    .scheduledAt(scheduledAt)
                    .quantity(qty)
                    .status(BookingStatus.BOOKED)
                    .build();
            Booking saved = bookingRepository.save(booking);
            // No ticket yet. This used to mint one here, with paymentStatus still PENDING —
            // a scannable ticket that would admit someone at the door who had paid nothing,
            // and an attendee list made of people who had clicked rather than people who had
            // paid. Tickets are issued when the money lands; see confirmPayment below.
            return enrichDto(saved);
        }

        // ── Luggage space: instant purchase ───────────────────────────────────────────────
        // Buying kg of carrying space is shopping, not negotiating — the buyer names a
        // weight and pays for it, the same as buying a ticket. qty here IS the kilograms.
        if (listing.getListingType() == ListingType.LUGGAGE) {
            // Checked here rather than only in the UI, for the same reason event capacity is:
            // a limit that lives only in the client is one a second browser tab walks
            // straight through, and kg held by a checkout still in flight count against it so
            // the last few kilograms can't be sold twice over to two people at once.
            String refusal = luggageAvailabilityService.refuse(listing, qty);
            if (refusal != null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, refusal);
            }

            Booking booking = Booking.builder()
                    .buyerId(buyer.getId())
                    .sellerId(listing.getSellerId())
                    .listingId(listingId)
                    .offeredPrice(listing.getPrice())
                    .agreedPrice(listing.getPrice().multiply(BigDecimal.valueOf(qty)))
                    .currency(listing.getCurrency())
                    .fulfilment(deliveryFor(listing, sellerRisk.buyerConfirmationRequired()))
                    .scheduledAt(scheduledAt)
                    .quantity(qty)
                    .status(BookingStatus.BOOKED)
                    .build();
            Booking saved = bookingRepository.save(booking);
            notifyEverywhere(listing.getSellerId(),
                    "New luggage booking: " + listing.getTitle(),
                    qty + "kg booked on \"" + listing.getTitle() + "\" — payment is being taken now.",
                    "BOOKING_REQUEST", saved.getId());
            return enrichDto(saved);
        }

        // ── Physical goods: instant purchase ─────────────────────────────────────────────
        // Buying a product is shopping, not negotiating. A shopper expects to pay and be
        // done, so these confirm immediately (BOOKED) and go straight to payment, exactly
        // like the event-ticket path above. Services (HAIR_BEAUTY, SKILL) fall through to
        // the INQUIRED flow below, because those genuinely need the seller to agree scope
        // and timing before any money changes hands.
        //
        // Unless the buyer named a price. A buyer who came through "Negotiate via DM" and
        // typed an offer is not shopping, and this shortcut used to swallow that: it ignored
        // offeredPrice entirely and returned a BOOKED order at the seller's full asking
        // price. Someone who believed they had offered 5.50 for a 19.82 item was committed
        // to 19.82, with no offer for the seller to accept or refuse and nothing on screen
        // saying so. Naming a price is what distinguishes the two intents, so it is what
        // decides the branch.
        // A RENTAL listing joins the instant-purchase group only when the agent opted into
        // taking payment on the platform (payOnPlatform) — the default keeps it in the
        // standard INQUIRED flow below, which is what "send an enquiry" actually is: a
        // request the agent must accept before anything is charged.
        if (listing.getListingType() == ListingType.DOCUMENT && (listing.getDocumentRef() == null || qty != 1 || offeredPrice != null))
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "Buy one document at its listed price");
        boolean rentalPayNow = listing.getListingType() == ListingType.RENTAL && listing.isPayOnPlatform();
        if ((INSTANT_PURCHASE_TYPES.contains(listing.getListingType()) || rentalPayNow) && offeredPrice == null) {
            // A room isn't bought by the unit — quantity multiplying the price makes sense
            // for a candle, not a tenancy — so RENTAL charges the flat total below instead,
            // and the quantity on the booking record stays 1.
            int effectiveQty = rentalPayNow ? 1 : qty;
            BigDecimal agreed = rentalPayNow
                    ? totalRentalDue(listing)
                    : listing.getPrice().multiply(BigDecimal.valueOf(qty));

            Booking booking = Booking.builder()
                    .buyerId(buyer.getId())
                    .sellerId(listing.getSellerId())
                    .listingId(listingId)
                    .offeredPrice(listing.getPrice())
                    .documentRef(listing.getDocumentRef())
                    .documentName(listing.getDocumentName())
                    .agreedPrice(agreed)
                    .currency(listing.getCurrency())
                    .fulfilment(deliveryFor(listing, sellerRisk.buyerConfirmationRequired()))
                    .scheduledAt(scheduledAt)
                    .quantity(effectiveQty)
                    .status(BookingStatus.BOOKED)
                    .build();
            Booking saved = bookingRepository.save(booking);
            notifyEverywhere(listing.getSellerId(),
                    "New order: " + listing.getTitle(),
                    "You have a new order to fulfil — payment is being taken now.",
                    "BOOKING_REQUEST", saved.getId());
            return enrichDto(saved);
        }

        // ── Standard negotiated booking ──────────────────────────────────────────────────
        // Construct the booking entity. @Builder.Default on the entity sets the initial status
        // to POSTED, but we explicitly override it to INQUIRED here to indicate a real request.
        BigDecimal offer = offeredPrice != null ? offeredPrice : basePrice;
        if (offeredPrice != null) NegotiationRules.price(offeredPrice);
        Booking booking = Booking.builder()
                .buyerId(buyer.getId())
                .sellerId(listing.getSellerId())
                .listingId(listingId)
                // Use the buyer's custom offer if provided; otherwise default to the listing price
                .offeredPrice(offer)
                .currency(listing.getCurrency()) // lock in the currency from the listing
                .fulfilment(deliveryFor(listing, sellerRisk.buyerConfirmationRequired()))
                .scheduledAt(scheduledAt)
                .quantity(qty)
                .ticketTier(serviceLabel)
                .status(BookingStatus.INQUIRED) // explicitly start at INQUIRED (formal request sent)
                .paymentMethod(paymentMethodOf(requestedPaymentMethod))
                .build();

        Booking saved = bookingRepository.save(booking);

        // This is the moment the seller needs to hear about immediately — everything downstream
        // (accept/decline/counter) hinges on them seeing it, so it's the one booking event that
        // gets a dedicated notification type the frontend's real-time popup polls for.
        String buyerName = buyer.displayName();
        notifyEverywhere(listing.getSellerId(),
                buyerName + " wants to book " + bookedWhat,
                buyerName + " offered " + Money.format(offer, listing.getCurrency()) + " for \"" + bookedWhat + "\".",
                "BOOKING_REQUEST", saved.getId());

        return enrichDto(saved);
    }

    /**
     * Checks out a whole cart: creates a booking per line, then returns ONE Stripe
     * Checkout Session covering all of them.
     *
     * <p>Replaces the old front-end behaviour where "Place order" either wrote to
     * {@code sessionStorage} or created bookings that nobody ever charged for — in both
     * cases the buyer saw a confirmation screen for a purchase that had not happened.
     *
     * <p>Only items that confirm instantly can be paid for here. If the cart contains a
     * service that still needs the seller to accept, its booking is still created (the
     * request reaches the seller) but it is left out of the payment and reported back, so
     * the buyer is told rather than silently charged for part of their basket.
     *
     * @param items each entry: listingId, optional quantity, optional scheduledAt
     * @return checkout URL, the ids paid for, and any items deferred for seller approval
     */
    @Transactional
    public CartCheckout createCartCheckout(List<Map<String, Object>> items) throws StripeException {
        return createCartCheckout(items, null);
    }

    /**
     * Cart checkout, carrying the buyer's contact details onto every booking it creates.
     *
     * @param customer {@code {name, email, phone, address, answers: {listingId: {prompt: answer}}}},
     *                 or null from a client that does not send them yet
     */
    @Transactional
    public CartCheckout createCartCheckout(List<Map<String, Object>> items,
                                           Map<String, Object> customer) throws StripeException {
        PreparedCart cart = prepareCart(items, customer);
        List<Booking> payable = cart.payable();
        List<String> titles = cart.titles();
        List<UUID> awaitingApproval = cart.awaitingApproval();

        if (payable.isEmpty()) {
            // Everything needs seller approval — nothing to charge for yet.
            return new CartCheckout(null, List.of(), awaitingApproval);
        }

        var result = stripeConnectService.createCartCheckoutSession(payable, titles);

        // Stamp the PaymentIntent on every booking in the order so the webhook can mark
        // the whole thing paid from one event.
        for (Booking b : payable) {
            b.setPaymentIntentId(result.paymentIntentId());
            b.setPaymentStatus("PENDING");
            bookingRepository.save(b);
        }

        return new CartCheckout(result.checkoutUrl(),
                payable.stream().map(Booking::getId).toList(),
                awaitingApproval);
    }

    /**
     * Creates (or reuses agreed) bookings for every cart line without charging anything.
     * Instantly purchasable lines come back in {@code payable}; lines that need the seller's
     * approval first come back in {@code awaitingApproval}.
     */
    @Transactional
    public PreparedCart prepareCart(List<Map<String, Object>> items, Map<String, Object> customer) {
        if (items == null || items.isEmpty()) {
            throw new RuntimeException("Your cart is empty");
        }
        List<Booking> payable = new java.util.ArrayList<>();
        List<String> titles = new java.util.ArrayList<>();
        List<UUID> awaitingApproval = new java.util.ArrayList<>();

        for (Map<String, Object> item : items) {
            UUID listingId = UUID.fromString(String.valueOf(item.get("listingId")));
            Integer qty = item.get("quantity") != null
                    ? Integer.valueOf(String.valueOf(item.get("quantity"))) : null;
            LocalDateTime when = item.get("scheduledAt") != null
                    ? LocalDateTime.parse(String.valueOf(item.get("scheduledAt"))) : null;

            // Reuse create() rather than duplicating its rules — it owns "cannot book your
            // own listing", slot reservation, ticket issuing and the instant-vs-negotiated
            // decision. Duplicating any of that here is how the two paths drift apart.
            Booking booking;
            if (item.get("bookingId") != null) {
                booking = bookingRepository.findById(UUID.fromString(item.get("bookingId").toString()))
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Agreement not found"));
                if (!booking.getBuyerId().equals(getCurrentUser().getId()) || !booking.getListingId().equals(listingId))
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This agreement is not yours");
                if (booking.getStatus() != BookingStatus.BOOKED || booking.getAgreedPrice() == null || !"PENDING".equals(booking.getPaymentStatus()))
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "This agreement is not ready for payment");
                UUID agreedBookingId = booking.getId();
                if (payable.stream().anyMatch(b -> b.getId().equals(agreedBookingId)))
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Duplicate agreement in cart");
            } else {
                BookingDto dto = create(listingId, null, when, null, qty, false);
                booking = bookingRepository.findById(dto.getId()).orElseThrow(() -> new RuntimeException("Booking vanished mid-checkout"));
                applyTicketTier(booking, item.get("ticketTier") == null ? null : String.valueOf(item.get("ticketTier")));
            }

            // Stamp the buyer's details onto every line. Written here rather than inside
            // create() because create() is also reached from the listing page and the
            // request-to-join flow, where no checkout form has been filled in yet.
            applyCustomerDetails(booking, customer, listingId);
            booking = bookingRepository.save(booking);

            if (booking.getStatus() == BookingStatus.BOOKED) {
                payable.add(booking);
                titles.add(listingRepository.findById(booking.getListingId())
                        .map(Listing::getTitle).orElse("Item"));
            } else {
                awaitingApproval.add(booking.getId());
            }
        }

        return new PreparedCart(payable, titles, awaitingApproval);
    }

    /** Bookings made from a cart, split by whether they can be paid for right now. */
    public record PreparedCart(List<Booking> payable, List<String> titles, List<UUID> awaitingApproval) {}

    /** Stamps a payment session's PaymentIntent on bookings that are about to be charged. */
    public void markAwaitingPayment(List<Booking> bookings, String paymentIntentId) {
        for (Booking b : bookings) {
            b.setPaymentIntentId(paymentIntentId);
            b.setPaymentStatus("PENDING");
            bookingRepository.save(b);
        }
    }

    /**
     * Outcome of a cart checkout.
     *
     * @param checkoutUrl      Stripe-hosted page to redirect to, or null if nothing was payable
     * @param paidBookingIds   bookings included in this payment
     * @param awaitingApproval bookings created but not charged, pending seller acceptance
     */
    public record CartCheckout(String checkoutUrl, List<UUID> paidBookingIds, List<UUID> awaitingApproval) {}

    /**
     * Prices an event booking by its ticket tier (Early bird, VIP…) and enforces that tier's
     * own quantity. Tiers are defined in the listing's {@code meta} JSON as
     * {@code {"ticketTiers":[{"id","name","price","quantity"}]}}.
     *
     * <p>The price always comes from the listing, never the client. A cart that names no tier
     * (older clients) gets the cheapest tier that still has tickets, so it cannot fail where it
     * used to work. Listings without tiers are left exactly as {@link #create} priced them.
     */
    private void applyTicketTier(Booking booking, String requestedTier) {
        Listing listing = listingRepository.findById(booking.getListingId()).orElse(null);
        if (listing == null || listing.getListingType() != ListingType.EVENT || listing.getMeta() == null) return;
        com.fasterxml.jackson.databind.JsonNode tiers;
        try {
            tiers = new com.fasterxml.jackson.databind.ObjectMapper().readTree(listing.getMeta()).path("ticketTiers");
        } catch (Exception badMeta) {
            return; // unreadable meta: behave like an untiered event
        }
        if (!tiers.isArray() || tiers.isEmpty()) return;

        int qty = booking.getQuantity() == null ? 1 : booking.getQuantity();
        com.fasterxml.jackson.databind.JsonNode chosen = null;
        for (com.fasterxml.jackson.databind.JsonNode tier : tiers) {
            String id = tier.path("id").asText(tier.path("name").asText());
            boolean wanted = requestedTier == null || requestedTier.equalsIgnoreCase(id) || requestedTier.equalsIgnoreCase(tier.path("name").asText());
            if (!wanted) continue;
            long limit = tier.path("quantity").asLong(0);
            boolean fits = limit <= 0 || bookingRepository.countTierTickets(listing.getId(), id, booking.getId()) + qty <= limit;
            if (requestedTier != null && !fits) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, tier.path("name").asText("This ticket type") + " is sold out");
            }
            if (fits && (chosen == null || tier.path("price").decimalValue().compareTo(chosen.path("price").decimalValue()) < 0)) {
                chosen = tier;
            }
            if (requestedTier != null) break;
        }
        if (chosen == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    requestedTier == null ? "All ticket types are sold out" : "That ticket type does not exist");
        }
        BigDecimal unit = chosen.path("price").decimalValue();
        if (unit.signum() < 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid ticket price");
        booking.setTicketTier(chosen.path("id").asText(chosen.path("name").asText()));
        booking.setOfferedPrice(unit);
        booking.setAgreedPrice(unit.multiply(BigDecimal.valueOf(qty)));
        bookingRepository.save(booking);
    }

    /**
     * Creates a Stripe Checkout Session so the buyer can actually pay for a confirmed
     * booking. Only valid once the booking is {@code BOOKED} (a price has been agreed) and
     * no payment has been started yet. The charge lands on HustleUp's own Stripe balance —
     * the seller is only paid out later, once they mark the booking {@code COMPLETED}
     * (see {@link #complete}).
     *
     * @param bookingId the booking to pay for
     * @return the Stripe-hosted checkout URL to redirect the buyer to
     */
    @Transactional
    public String createPaymentCheckoutSession(UUID bookingId) throws StripeException {
        User buyer = getCurrentUser();
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new RuntimeException("Booking not found"));

        if (!booking.getBuyerId().equals(buyer.getId())) {
            throw new RuntimeException("Only the buyer can pay for this booking");
        }
        if (booking.getStatus() != BookingStatus.BOOKED) {
            throw new RuntimeException("This booking isn't confirmed yet — nothing to pay for");
        }
        // Allow retrying if a previous checkout session was started but never completed
        // (e.g. the buyer closed the tab) — only a genuinely finished payment blocks a new one.
        if (List.of("PAID", "TRANSFERRED", "REFUNDED", "DISPUTED").contains(booking.getPaymentStatus())) {
            throw new RuntimeException("This booking has already been paid for");
        }

        String listingTitle = listingRepository.findById(booking.getListingId())
                .map(Listing::getTitle).orElse("HustleSpace booking");

        StripeConnectService.CheckoutResult result =
                stripeConnectService.createPaymentCheckoutSession(booking, listingTitle);

        booking.setPaymentIntentId(result.paymentIntentId());
        booking.setPaymentStatus("AWAITING_PAYMENT");
        bookingRepository.save(booking);

        return result.checkoutUrl();
    }

    /**
     * Allows the seller to respond to a buyer's inquiry with a counter-offer price.
     *
     * <p>This transitions the booking from {@code INQUIRED} to {@code NEGOTIATING}.
     * The {@code counterPrice} field is set; the buyer must then accept or cancel.
     *
     * <p><b>Auth guard:</b> only the seller of the booking may call this method.
     * Any other user (including the buyer) will receive a RuntimeException.
     *
     * @param bookingId    UUID of the booking to counter-offer on
     * @param counterPrice the seller's proposed price
     * @return the updated booking DTO with counterPrice and NEGOTIATING status
     */
    @Transactional
    public BookingDto counterOffer(UUID bookingId, BigDecimal counterPrice) {
        return counterOffer(bookingId, counterPrice, null);
    }

    @Transactional
    public BookingDto counterOffer(UUID bookingId, BigDecimal counterPrice, Long expectedVersion) {
        User seller = getCurrentUser();
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new RuntimeException("Booking not found"));

        NegotiationRules.respond(booking, seller.getId(), expectedVersion);
        NegotiationRules.price(counterPrice);
        var history = new java.util.ArrayList<>(booking.getNegotiationHistory());
        if (history.isEmpty()) history.add(new com.hustleup.marketplace.booking.model.NegotiationRound(booking.getBuyerId(), booking.getOfferedPrice(), booking.getCreatedAt()));
        history.add(new com.hustleup.marketplace.booking.model.NegotiationRound(seller.getId(), counterPrice, LocalDateTime.now()));
        booking.setNegotiationHistory(history);
        booking.setLastOfferBy(seller.getId());

        // Set the counter price and move to NEGOTIATING state
        booking.setCounterPrice(counterPrice);
        booking.setStatus(BookingStatus.NEGOTIATING);
        booking.setUpdatedAt(LocalDateTime.now()); // record when this change was made
        Booking saved = bookingRepository.saveAndFlush(booking);

        String listingTitle = listingRepository.findById(booking.getListingId())
                .map(Listing::getTitle).orElse("your booking");
        String sellerName = seller.displayName();
        notifyEverywhere(seller.getId().equals(booking.getBuyerId()) ? booking.getSellerId() : booking.getBuyerId(),
                sellerName + " countered on " + listingTitle,
                sellerName + " proposed " + Money.format(counterPrice, booking.getCurrency()) + " for \"" + listingTitle + "\".",
                "BOOKING_COUNTER", saved.getId());

        return enrichDto(saved);
    }

    /**
     * Accepts the current booking offer, confirming the booking.
     *
     * <p>Either party (buyer or seller) can accept:
     * <ul>
     *   <li>Buyer accepts → they accept the seller's counter-offer (or the original price)</li>
     *   <li>Seller accepts → they accept the buyer's offered price without counter-offering</li>
     * </ul>
     *
     * <p>The {@code agreedPrice} is locked in as either the {@code counterPrice} (if one exists)
     * or the original {@code offeredPrice}. The booking moves to {@link BookingStatus#BOOKED}.
     *
     * <p>Optimistic locking: if another thread modified the booking between the read and
     * this save, Hibernate throws {@link ObjectOptimisticLockingFailureException}. We catch it
     * and return a user-friendly error so the client can refresh and retry.
     *
     * @param bookingId UUID of the booking to accept
     * @return the confirmed booking DTO with agreedPrice and BOOKED status
     */
    @Transactional
    public BookingDto accept(UUID bookingId) {
        return accept(bookingId, null);
    }

    @Transactional
    public BookingDto accept(UUID bookingId, Long expectedVersion) {
        User user = getCurrentUser();
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new RuntimeException("Booking not found"));

        // Either the buyer or the seller can accept — both are valid actors here
        if (!booking.getBuyerId().equals(user.getId()) && !booking.getSellerId().equals(user.getId())) {
            throw new RuntimeException("Not authorized");
        }

        NegotiationRules.respond(booking, user.getId(), expectedVersion);

        // The other door into an event: an organiser accepting a request to join. Without this
        // check the capacity only guards the buy button, and an organiser working through a
        // queue of requests could accept a hundred people into a fifty-person room one tap at
        // a time — each acceptance individually reasonable, the sum of them not.
        //
        // Read fresh rather than trusting the count from when the request was made: requests
        // sit in the queue for days, and the room fills up while they wait.
        Listing eventListing = listingRepository.findById(booking.getListingId()).orElse(null);
        if (eventListing != null && eventListing.getListingType() == ListingType.EVENT
                && booking.getStatus() != BookingStatus.BOOKED) {
            int seats = booking.getQuantity() != null && booking.getQuantity() > 0 ? booking.getQuantity() : 1;
            String refusal = eventAvailabilityService.refuse(eventListing, seats);
            if (refusal != null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, refusal);
            }
        }

        try {
            // If a counter-price exists (i.e. the seller made a counter-offer), use that;
            // otherwise the original offered price is the agreed price.
            BigDecimal agreed = booking.getCounterPrice() != null ?
                    booking.getCounterPrice() : booking.getOfferedPrice();
            booking.setAgreedPrice(agreed);   // lock in the agreed price
            booking.setStatus(BookingStatus.BOOKED);
            booking.setUpdatedAt(LocalDateTime.now());
            Booking saved = bookingRepository.saveAndFlush(booking);

            // The other route into an event. A ticket is still only for someone who has
            // paid: a free event has nothing to charge, so the booking arrives PAID and is
            // ticketed here, while a paid one waits for the charge to clear like any other.
            Listing bookedListing = listingRepository.findById(booking.getListingId()).orElse(null);
            if ("PAID".equals(saved.getPaymentStatus())) {
                issueTicketsIfEvent(saved, bookedListing);
            }

            String listingTitle = bookedListing != null ? bookedListing.getTitle() : "your booking";
            String agreedText = Money.format(agreed, booking.getCurrency());
            notifyByPush(booking.getId(), booking.getBuyerId(), "Booking confirmed",
                    listingTitle + " is confirmed at " + agreedText + ".");

            // Let whichever party didn't just click "accept" know their offer/counter went
            // through — closes the loop on the negotiation popup for both sides.
            UUID otherParty = user.getId().equals(booking.getBuyerId()) ? booking.getSellerId() : booking.getBuyerId();
            notifyEverywhere(otherParty, "Booking confirmed: " + listingTitle,
                    listingTitle + " is confirmed at " + agreedText + ".",
                    "BOOKING_ACCEPTED", saved.getId());
            // BOOKING_ACCEPTED is mailed here rather than by the generic relay, so the email can
            // show the item and tell each side what happens next.
            sendAcceptedEmail(saved, bookedListing, otherParty);

            return enrichDto(saved);
        } catch (ObjectOptimisticLockingFailureException e) {
            // The @Version check failed: another request updated this booking between our read
            // and our save. Return a friendly error rather than a cryptic 500.
            throw new RuntimeException("This booking was just updated — please refresh and try again");
        }
    }

    /**
     * Cancels a booking, recording the reason provided by the cancelling party.
     *
     * <p>Either the buyer or the seller may cancel. The booking moves to
     * {@link BookingStatus#CANCELLED} which is a terminal state — it cannot be undone.
     *
     * @param bookingId UUID of the booking to cancel
     * @param reason    human-readable reason for cancellation (may be null)
     * @return the updated booking DTO with CANCELLED status
     */
    @Transactional
    public BookingDto cancel(UUID bookingId, String reason) {
        User user = getCurrentUser();
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new RuntimeException("Booking not found"));

        // Authorisation check: only buyer or seller may cancel
        if (!booking.getBuyerId().equals(user.getId()) && !booking.getSellerId().equals(user.getId())) {
            throw new RuntimeException("Not authorized");
        }

        booking.setStatus(BookingStatus.CANCELLED);
        booking.setCancelReason(reason); // record why it was cancelled (useful for dispute resolution)
        booking.setUpdatedAt(LocalDateTime.now());

        // Void any event tickets this booking issued so a cancelled attendee can't walk in on
        // an old QR code. No-op for non-event bookings, which never had tickets.
        ticketService.voidForBooking(booking.getId());

        // If this booking held a specific seller-defined slot, free it back up so another
        // buyer can book that time — otherwise a cancelled appointment would stay "taken" forever.
        if (booking.getAvailabilitySlotId() != null) {
            availabilityRepository.findById(booking.getAvailabilitySlotId()).ifPresent(slot -> {
                slot.setBooked(false);
                availabilityRepository.save(slot);
            });
        }

        // If the buyer had actually paid (not just started a checkout session), refund them
        // in full — the seller was never transferred anything for a cancelled booking, since
        // that only happens on completion, so a straight refund is always correct here.
        if ("PAID".equals(booking.getPaymentStatus()) && booking.getPaymentIntentId() != null) {
            try {
                stripeConnectService.refundPayment(booking.getPaymentIntentId(),
                        booking.getAgreedPrice() == null ? null : booking.buyerPaidTotal(),
                        booking.getId());
                booking.setPaymentStatus("REFUNDED");
            } catch (StripeException e) {
                // Don't block the cancellation on a refund failure — surface it via the
                // payment status staying PAID so it's visible as needing manual attention.
                System.err.println("Refund failed for booking " + booking.getId() + ": " + e.getMessage());
            }
        }

        Booking saved = bookingRepository.save(booking);

        // Notify whichever party didn't initiate the cancellation.
        UUID notifyUserId = user.getId().equals(booking.getBuyerId()) ? booking.getSellerId() : booking.getBuyerId();
        String listingTitle = listingRepository.findById(booking.getListingId())
                .map(Listing::getTitle).orElse("a booking");
        notifyByEmail(notifyUserId, "Booking cancelled: " + listingTitle,
                "<p>The booking for <b>" + listingTitle + "</b> was cancelled"
                        + (reason != null && !reason.isBlank() ? ": " + reason : ".") + "</p>");
        notifyByPush(booking.getId(), notifyUserId, "Booking cancelled",
                listingTitle + " was cancelled"
                        + (reason != null && !reason.isBlank() ? ": " + reason : "."));

        return enrichDto(saved);
    }

    /**
     * Marks a booking as completed, indicating the service was delivered.
     *
     * <p>Only the <em>seller</em> can complete a booking — they confirm delivery.
     * This is a deliberate design: the seller is accountable for the service, so they
     * are the authoritative party to say it was done. After completion, the buyer can
     * leave a review ({@link com.hustleup.marketplace.review.controller.ReviewController}).
     *
     * @param bookingId UUID of the booking to complete
     * @return the updated booking DTO with COMPLETED status
     */
    /**
     * Applies a completed Stripe checkout session to the bookings it paid for.
     *
     * <p>Shared by two callers on purpose. The webhook is the authority, but it only ever
     * arrives when Stripe can reach this server — in local development it never does, and in
     * production it can lag the buyer's redirect by seconds. Without a second path the buyer
     * lands back in the app having genuinely paid and sees an unpaid order with a "Pay now"
     * button, which is alarming and invites a double payment.
     *
     * <p>Both paths run this same code so they cannot drift, and it is safe to run twice:
     * the payment status is only written when it is not already terminal, and
     * {@link ShipmentService#confirmPaid} returns early once a fulfilment has moved past
     * AWAITING_PAYMENT.
     *
     * @param session a Stripe checkout session that has already been verified as paid
     * @return the bookings that were updated, as DTOs for the caller who is waiting on them
     */
    @Transactional
    public List<BookingDto> applyPaidSession(com.stripe.model.checkout.Session session) {
        List<Booking> paid = new ArrayList<>();

        // Bookings are identified by an id list in metadata, falling back to the payment
        // intent for sessions created before that metadata existed.
        String csv = session.getMetadata() == null ? null : session.getMetadata().get("bookingIds");
        if (csv != null && !csv.isBlank()) {
            for (String raw : csv.split(",")) {
                try {
                    bookingRepository.findById(UUID.fromString(raw.trim())).ifPresent(paid::add);
                } catch (IllegalArgumentException ignored) {
                    // A malformed id in metadata should not sink the whole reconciliation.
                }
            }
        } else if (session.getPaymentIntent() != null) {
            paid = bookingRepository.findAllByPaymentIntentId(session.getPaymentIntent());
        }

        List<BookingDto> updated = new ArrayList<>();
        for (Booking booking : paid) {
            // Never walk a refund or a completed payout backwards.
            if (!List.of("PAID", "TRANSFERRED", "REFUNDED", "DISPUTED").contains(booking.getPaymentStatus())) {
                booking.setPaymentStatus("PAID");
            }
            if (session.getPaymentIntent() != null) {
                booking.setPaymentIntentId(session.getPaymentIntent());
            }
            Listing bought = listingRepository.findById(booking.getListingId()).orElse(null);
            shipmentService.confirmPaid(booking.getFulfilment(), summaryOf(booking, bought),
                    booking.getId(), booking.getBuyerId(), booking.getSellerId());

            // Payment is what earns a ticket, so this is where one is minted. issueForBooking
            // is idempotent, which matters here: Stripe can deliver the same session more than
            // once, and a buyer returning to the success page re-runs this path — neither may
            // hand out a second ticket for one purchase.
            if ("PAID".equals(booking.getPaymentStatus())) {
                listingRepository.findById(booking.getListingId())
                        .ifPresent(listing -> issueTicketsIfEvent(booking, listing));
            }

            updated.add(enrichDto(bookingRepository.save(booking), booking.getBuyerId()));
        }
        return updated;
    }

    @Transactional
    public BookingDto complete(UUID bookingId) {
        User user = getCurrentUser();
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new RuntimeException("Booking not found"));

        // Completing no longer demands anything from the seller.
        //
        // It used to require them to rate the buyer, on the reasoning that a rating nobody is
        // forced to give is a rating nobody gives. That produced the wrong rating: the stars
        // on a shop card, the leaderboard and the storefront average all come from the
        // BUYER's review of the SELLER, which the buyer leaves separately. What the gate
        // actually collected was a seller's opinion of a buyer, which is surfaced almost
        // nowhere -- and it collected it by holding the seller's own payout behind an opinion
        // they had no particular reason to hold, on the one action that releases their money.
        //
        // The seller is still asked something at this moment, because finishing a sale is a
        // good moment to ask: how HustleSpace is working for them, and what to fix. That goes
        // to PlatformFeedback, is private to admins, and gates nothing.

        // Only the seller can declare the work done
        if (!booking.getSellerId().equals(user.getId())) {
            throw new RuntimeException("Only seller can mark as completed");
        }

        booking.setStatus(BookingStatus.COMPLETED);
        booking.setUpdatedAt(LocalDateTime.now());

        // Close the delivery track too. A seller declaring the job done is saying the buyer
        // has it, so leaving the tracker frozen at "Order confirmed" on a finished booking
        // would show the buyer a parcel that never arrived. Only ever moved forward — a
        // seller who already marked it delivered keeps the timestamp they set then.
        Fulfilment delivery = booking.getFulfilment();
        FulfilmentStatus reached = delivery.getFulfilmentStatus();
        if (reached != null && reached != FulfilmentStatus.CANCELLED && !reached.isComplete()) {
            delivery.setFulfilmentStatus(delivery.methodOrDefault().finalStep());
            delivery.setDeliveredAt(LocalDateTime.now());
            delivery.setUpdatedAt(LocalDateTime.now());
        }

        // Deliberately does NOT pay the seller here any more.
        //
        // It used to: the seller ticked "complete" and the transfer went out in the same call.
        // That made the sale final on the say-so of the person being paid for it — a seller
        // could mark a job done that was never done, take the money, and leave the buyer with
        // no lever at all. Storefront orders were changed away from exactly this (see
        // ShopOrderController#confirmReceipt); bookings kept it until now.
        //
        // The money is already sitting safely on the platform balance. It is released when the
        // buyer confirms they got what they paid for, or when the hold period expires after
        // delivery — see confirmReceipt and releaseDueBookings below.

        Booking saved = bookingRepository.save(booking);

        String listingTitle = listingRepository.findById(booking.getListingId())
                .map(Listing::getTitle).orElse("your booking");
        notifyByEmail(booking.getBuyerId(), "Completed: " + listingTitle,
                "<p><b>" + listingTitle + "</b> is marked complete. Leave a review to help other buyers!</p>");
        notifyByPush(booking.getId(), booking.getBuyerId(), "Booking completed",
                listingTitle + " is marked complete. Leave a review to help other buyers!");

        return enrichDto(saved, user.getId());
    }

    /**
     * The buyer confirming they actually got what they paid for.
     *
     * <p>This is the thing that releases the seller's money, and until now bookings had no
     * equivalent of it — the seller both declared the work done and collected for it in one
     * call. Storefront orders already worked this way; this brings bookings in line.
     *
     * <p>Not gated on the seller having marked it delivered first. A seller who never updates
     * their side is common, and refusing to let a buyer confirm something they are holding —
     * because the other party did not fill in a form — is an obstacle with nothing behind it.
     *
     * @param bookingId the booking to confirm receipt of
     * @return the booking, now completed and released
     */
    @Transactional
    public BookingDto confirmReceipt(UUID bookingId) {
        User user = getCurrentUser();
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new RuntimeException("Booking not found"));

        if (!booking.getBuyerId().equals(user.getId())) {
            throw new RuntimeException("Only the buyer can confirm they received this");
        }
        // Nothing to confirm on an order nobody has paid for, and confirming a cancelled one
        // would quietly resurrect it as a finished sale.
        if (booking.getStatus() == BookingStatus.CANCELLED) {
            throw new RuntimeException("This booking was cancelled");
        }

        Fulfilment delivery = booking.getFulfilment();
        if (!java.util.List.of("PAID", "TRANSFERRED").contains(java.util.Objects.toString(booking.getPaymentStatus(), "")))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Only a paid booking can be confirmed as received");
        if (protectionClaimService.isFrozen(ClaimOrderType.BOOKING, bookingId))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Your problem report must be resolved before confirming receipt");
        if (delivery != null && delivery.getBuyerConfirmedAt() == null) {
            delivery.setBuyerConfirmedAt(LocalDateTime.now());
            delivery.setUpdatedAt(LocalDateTime.now());
            // The buyer saying they have it is the most authoritative delivery signal there is,
            // so the tracker follows it rather than waiting on the seller to catch up.
            FulfilmentStatus reached = delivery.getFulfilmentStatus();
            if (reached != null && reached != FulfilmentStatus.CANCELLED && !reached.isComplete()) {
                delivery.setFulfilmentStatus(delivery.methodOrDefault().finalStep());
                delivery.setDeliveredAt(LocalDateTime.now());
            }
        }

        booking.setStatus(BookingStatus.COMPLETED);
        booking.setUpdatedAt(LocalDateTime.now());
        releasePayout(booking);

        return enrichDto(bookingRepository.save(booking), user.getId());
    }

    /**
     * Moves the held money to the seller, if there is any to move.
     *
     * <p>Fails closed in three places, all of them deliberate: an unpaid booking has nothing
     * to transfer, a seller who has not finished Stripe Connect onboarding has nowhere to
     * receive it, and a Stripe failure leaves {@code paymentStatus} at PAID. That last one
     * matters most — recording a transfer that did not happen would erase, from the platform's
     * own books, money it still owes. Left PAID, the sweep picks it up again later.
     */
    private void releasePayout(Booking booking) {
        if (sellerSafety.suspended(booking.getSellerId())) return;
        sellerSafety.lockAndRequireActive(booking.getSellerId());
        if (!"PAID".equals(booking.getPaymentStatus())) return;

        var fulfilment = booking.getFulfilment();
        if (fulfilment.getBuyerConfirmedAt() == null) {
            if (fulfilment.isBuyerConfirmationRequired()) return;
            LocalDateTime now = LocalDateTime.now();
            if (fulfilment.automaticReleaseEligibleAt(holdDays) == null
                    || fulfilment.automaticReleaseEligibleAt(holdDays).isAfter(now)) return;
            if (fulfilment.getReleaseReminderAt() == null) {
                // Do not stamp a failed notification: the next sweep must retry it.
                notificationRepository.save(Notification.builder()
                        .userId(booking.getBuyerId()).referenceId(booking.getId())
                        .notificationType("PAYOUT")
                        .title("Got it? Confirm or report")
                        .message("Your seller's payment is due for release in 48 hours. Confirm receipt or open a protection claim from your order if there is a problem.")
                        .build());
                fulfilment.setReleaseReminderAt(now);
                bookingRepository.save(booking);
                return;
            }
            if (!fulfilment.automaticReleaseReady(now, holdDays)) return;
        }

        // An open protection claim freezes the money where it is. Checked here rather than in
        // findReleasable so it covers every route to a payout: the sweep, and a buyer who
        // confirms receipt while their own claim is still being read.
        if (protectionClaimService.isFrozen(ClaimOrderType.BOOKING, booking.getId())) {
            log.info("Booking {} has an open claim — payout stays held", booking.getId());
            return;
        }

        // Was: findBySellerId(...).filter(isPayoutsEnabled).ifPresent(...) — which skipped
        // silently on both misses. A seller with no account and a seller whose cached flag was
        // stale produced the same outcome as a successful payout: nothing in the log, nothing
        // in Stripe, and no way to tell the three apart from the outside.
        SellerPayoutAccount payoutAccount = payoutAccountRepository
                .findBySellerId(booking.getSellerId()).orElse(null);
        if (payoutAccount == null) {
            log.info("Booking {} is due but seller {} has no payout account — holding",
                    booking.getId(), booking.getSellerId());
            return;
        }

        // The local flag is a cache of Stripe's answer, kept current by the account.updated
        // webhook and by the seller opening the payouts page. Neither is guaranteed to have
        // happened — a test-mode platform frequently has no webhook configured at all — so a
        // false flag is re-checked at source before it is allowed to block real money.
        if (!payoutAccount.isPayoutsEnabled()) {
            try {
                payoutAccount = stripeConnectService.refreshAccountStatus(payoutAccount);
            } catch (StripeException e) {
                log.warn("Could not refresh payout account for seller {}: {}",
                        booking.getSellerId(), e.getMessage());
            }
        }
        if (!payoutAccount.isPayoutsEnabled()) {
            log.info("Booking {} is due but seller {} has not finished Connect onboarding "
                     + "(charges={}, details={}) — holding",
                    booking.getId(), booking.getSellerId(),
                    payoutAccount.isChargesEnabled(), payoutAccount.isDetailsSubmitted());
            return;
        }

        java.util.Optional.of(payoutAccount)
                .ifPresent(account -> {
                    try {
                        String transferId = stripeConnectService.transferToSeller(booking, account.getStripeAccountId());
                        booking.setTransferId(transferId);
                        booking.setPaymentStatus("TRANSFERRED");

                        String title = listingRepository.findById(booking.getListingId())
                                .map(Listing::getTitle).orElse("your booking");
                        notifyByEmail(booking.getSellerId(), "Funds released: " + title,
                                "<p>Your earnings for <b>" + title + "</b> were transferred to your Stripe balance. Open Payments to check bank arrival dates.</p>");
                        notifyByPush(booking.getId(), booking.getSellerId(), "Funds released to Stripe", "Open Payments to check bank arrival dates for " + title + ".");
                    } catch (StripeException e) {
                        // Left PAID on purpose: recording a transfer that did not happen would
                        // erase, from the platform's own books, money it still owes. The sweep
                        // picks it up again.
                        log.error("Payout failed for booking {} — left held: {}", booking.getId(), e.getMessage());
                    }
                });
    }

    /**
     * Releases bookings whose hold period has run out.
     *
     * <p>Buyers forget. A seller whose payout depended entirely on someone remembering to press
     * a button would be financing the platform indefinitely through no fault of their own, so a
     * delivered booking releases on its own after {@code app.payouts.hold-days} — the same
     * window, from the same setting, that storefront orders use.
     *
     * <p>Hourly, and one query rather than a timer per booking: the hold is measured in days,
     * so an hour of latency is immaterial, and thousands of scheduled tasks would not survive
     * a restart.
     */
    @Scheduled(fixedDelayString = "${app.payouts.sweep-ms:3600000}")
    public void releaseDueBookings() {
        LocalDateTime cutoff = LocalDateTime.now().minusDays(holdDays);
        List<Booking> due = bookingRepository.findReleasable(cutoff,
                // Carrier-confirmed delivery still waits 48 hours, so the buyer can open the parcel
                // and report a fake or broken item before the money leaves.
                LocalDateTime.now().minusHours(48));
        if (due.isEmpty()) return;

        int released = 0;
        for (Booking booking : due) {
            try {
                Boolean paid = new org.springframework.transaction.support.TransactionTemplate(transactions).execute(status -> {
                    sellerSafety.lockAndRequireActive(booking.getSellerId());
                    var current = bookingRepository.findLockedById(booking.getId()).orElseThrow();
                    releasePayout(current);
                    bookingRepository.save(current);
                    return "TRANSFERRED".equals(current.getPaymentStatus());
                });
                if (Boolean.TRUE.equals(paid)) released++;
            } catch (RuntimeException e) { log.warn("Booking {} remains held", booking.getId()); }
        }
        log.info("Booking payout sweep: {} of {} due booking(s) released", released, due.size());
    }

    /**
     * Returns all bookings involving the currently authenticated user — both as a buyer and
     * as a seller — deduplicated and sorted newest first.
     *
     * <p>A user can be on both sides of the marketplace simultaneously (e.g. a photographer
     * who also books catering services). This method queries both sides and merges the results.
     * {@code .distinct()} removes any duplicates that could arise if the same booking appears
     * in both result sets (e.g. a user who somehow was both buyer and seller on one booking).
     *
     * @return deduplicated enriched DTOs for all bookings the user is party to
     */
    /**
     * The seller's outstanding sales — everything sold but not yet delivered or cancelled.
     *
     * <p>"Pending" here means work the seller still owes somebody: an inquiry to answer, a
     * negotiation in progress, or a confirmed order to fulfil. COMPLETED and CANCELLED are
     * excluded because neither needs anything more from them.
     *
     * <p>Strictly the seller side. A seller who also buys has their own purchases in
     * {@link #getMyBookings}, and mixing the two here would make the pending-count badge
     * meaningless — it is meant to answer "how much do I owe my customers?".
     *
     * @return outstanding sales, newest first
     */
    public List<BookingDto> getPendingSales() {
        User user = getCurrentUser();
        java.util.Set<BookingStatus> outstanding = java.util.EnumSet.of(
                BookingStatus.INQUIRED, BookingStatus.NEGOTIATING, BookingStatus.BOOKED);
        return bookingRepository.findBySellerIdOrderByCreatedAtDesc(user.getId()).stream()
                .filter(b -> outstanding.contains(b.getStatus()))
                .map(b -> enrichDto(b, user.getId()))
                .collect(Collectors.toList());
    }

    /**
     * Copies the checkout form onto a booking.
     *
     * <p>Falls back to the account's own name and email when the form left them blank: a
     * seller with no way to contact a buyer is the thing this exists to prevent, and the
     * account details are better than nothing. The phone and address have no fallback —
     * inventing either would be worse than leaving them empty.
     */
    private void applyCustomerDetails(Booking booking, Map<String, Object> customer, UUID listingId) {
        User buyer = userRepository.findById(booking.getBuyerId()).orElse(null);

        String name = customer == null ? null : str(customer.get("name"));
        String email = customer == null ? null : str(customer.get("email"));

        booking.setCustomerName(name != null ? name : (buyer != null ? buyer.displayName() : null));
        booking.setCustomerEmail(email != null ? email : (buyer != null ? buyer.getEmail() : null));
        booking.setCustomerPhone(customer == null ? null : str(customer.get("phone")));
        booking.setDeliveryAddress(customer == null ? null : str(customer.get("address")));

        // Answers arrive keyed by listing id, because one cart can hold several listings and
        // each seller asked their own questions. Only this line's answers belong on this
        // booking — handing a seller another seller's questions would leak both.
        if (customer != null && customer.get("answers") instanceof Map<?, ?> allAnswers) {
            Object mine = allAnswers.get(listingId.toString());
            if (mine instanceof Map<?, ?> answers && !answers.isEmpty()) {
                try {
                    booking.setCheckoutAnswers(new com.fasterxml.jackson.databind.ObjectMapper()
                            .writeValueAsString(answers));
                } catch (Exception ignored) {
                    // Unserialisable answers are dropped rather than failing the purchase.
                    // Losing an optional note is recoverable; losing the sale is not.
                }
            }
        }
    }

    /** Trims a loosely-typed body value, treating blank as absent. */
    private String str(Object value) {
        if (value == null) return null;
        String text = String.valueOf(value).trim();
        return text.isEmpty() ? null : text;
    }

    /**
     * Snapshots a listing's delivery terms onto a booking being created.
     *
     * <p>Copied rather than read back through {@code listingId} for the same reason the
     * agreed price is: a seller who switches from courier to collection next week must not
     * silently rewrite the terms of an order somebody already paid postage on.
     *
     * <p>Starts at {@code AWAITING_PAYMENT} regardless of how the booking was created.
     * Even the instant-purchase paths that open BOOKED have not been paid yet — the
     * delivery track only starts when the Stripe webhook says money arrived.
     */
    private Fulfilment deliveryFor(Listing listing, boolean buyerConfirmationRequired) {
        Fulfilment fulfilment = new Fulfilment();
        fulfilment.setBuyerConfirmationRequired(buyerConfirmationRequired);
        fulfilment.setShippingMethod(listing.getShippingMethod() != null
                ? listing.getShippingMethod() : ShippingMethod.NONE);
        // Postage is charged once per order, not per unit — a buyer taking three of
        // something is not posted three separate parcels.
        fulfilment.setShippingPrice(listing.getShippingPrice() != null
                ? listing.getShippingPrice() : BigDecimal.ZERO);
        fulfilment.setFulfilmentStatus(FulfilmentStatus.AWAITING_PAYMENT);
        return fulfilment;
    }

    /**
     * What a buyer owes upfront on a RENTAL listing that takes payment on the platform —
     * the first month's rent (stored in {@code price}) plus a one-off deposit and the
     * letting-agent fee, whichever of those the agent actually set.
     *
     * <p>Bills are deliberately excluded: they are an ongoing cost paid to the landlord or
     * utility company directly as they fall due, not a one-off collected at booking — this
     * platform runs no recurring payment leg to collect them with anyway (see
     * {@code StripeService#createCheckoutSession}'s note on why Premium is prepaid rather
     * than subscribed).
     */
    private BigDecimal totalRentalDue(Listing listing) {
        BigDecimal total = listing.getPrice();
        if (listing.getDepositAmount() != null) total = total.add(listing.getDepositAmount());
        if (listing.getAgentFeeAmount() != null) total = total.add(listing.getAgentFeeAmount());
        return total;
    }

    /**
     * Records a seller's tracking update against one of their bookings.
     *
     * <p>Seller-only by design: the buyer is the one being informed, and letting them mark
     * their own order delivered would make the record worthless as evidence of what the
     * seller actually did. Admins are allowed through to fix a stuck order.
     *
     * @throws ResponseStatusException 404 if no such booking, 403 if the caller is not its
     *                                 seller, 400 if the update is not legal for how this
     *                                 order is being sent
     */
    public BookingDto updateFulfilment(UUID bookingId, FulfilmentUpdateRequest request) {
        User me = getCurrentUser();
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));

        if (!booking.getSellerId().equals(me.getId()) && me.getRole() != com.hustleup.common.model.Role.ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Only the seller can update delivery on this order");
        }

        String title = listingRepository.findById(booking.getListingId())
                .map(Listing::getTitle).orElse("your order");

        String rejection = shipmentService.applyUpdate(booking.getFulfilment(), request,
                title, booking.getId(), booking.getBuyerId());
        if (rejection != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, rejection);

        booking.setUpdatedAt(LocalDateTime.now());
        return enrichDto(bookingRepository.save(booking), me.getId());
    }

    public List<BookingDto> getMyBookings() {
        User user = getCurrentUser();
        List<Booking> bookings;
        // Primary query depends on the user's primary role
        if (user.getRole() == com.hustleup.common.model.Role.SELLER) {
            // For sellers, their inbox is the main view: show bookings where they are the seller
            bookings = bookingRepository.findBySellerIdOrderByCreatedAtDesc(user.getId());
        } else {
            // For buyers, show bookings they initiated
            bookings = bookingRepository.findByBuyerIdOrderByCreatedAtDesc(user.getId());
        }
        // Also include bookings where user is on the other side
        // (a seller who also makes purchases, or a buyer who also sells)
        List<Booking> otherSide = user.getRole() == com.hustleup.common.model.Role.SELLER ?
                bookingRepository.findByBuyerIdOrderByCreatedAtDesc(user.getId()) :
                bookingRepository.findBySellerIdOrderByCreatedAtDesc(user.getId());
        bookings.addAll(otherSide);
        // .distinct() uses Booking.equals() (default identity equality since there is no @EqualsAndHashCode)
        // which compares by object reference — distinct() here removes duplicate entity references
        // from the merged list when the same Booking object appeared in both queries.
        return bookings.stream().distinct().map(b -> enrichDto(b, user.getId())).collect(Collectors.toList());
    }

    /**
     * A single booking by id, for the live-updating offer card in a DM thread.
     *
     * <p>Ownership-checked the same way {@link #accept} is: only the buyer or seller on this
     * booking may read it, since {@code offeredPrice}/{@code counterPrice} are only meant for
     * the two negotiating parties.
     *
     * @param bookingId UUID of the booking to fetch
     * @return the booking DTO, role-tagged for the caller ("buyer" or "seller")
     * @throws RuntimeException if the booking doesn't exist or the caller is neither party
     */
    public BookingDto getById(UUID bookingId) {
        User user = getCurrentUser();
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new RuntimeException("Booking not found"));
        if (!booking.getBuyerId().equals(user.getId()) && !booking.getSellerId().equals(user.getId())) {
            throw new RuntimeException("Not authorized");
        }
        return enrichDto(booking, user.getId());
    }

    /**
     * Converts a {@link Booking} entity to an enriched {@link BookingDto} by resolving
     * display names and the listing title via additional repository lookups.
     *
     * <p>{@code ifPresent} is used safely — if a user or listing is not found (e.g. deleted
     * account), the name field is simply left null rather than throwing an exception.
     *
     * @param booking the raw entity from the database
     * @return a fully populated DTO ready to serialise to JSON
     */
    private BookingDto enrichDto(Booking booking) {
        BookingDto dto = BookingDto.fromEntity(booking); // copy all scalar fields
        // Resolve buyer display name for the response (not stored on the booking entity)
        userRepository.findById(booking.getBuyerId()).ifPresent(u -> dto.setBuyerName(u.displayName()));
        // Resolve seller display name
        userRepository.findById(booking.getSellerId()).ifPresent(u -> dto.setSellerName(u.displayName()));
        // Resolve the listing title so clients don't need a second API call
        listingRepository.findById(booking.getListingId()).ifPresent(l -> {
            dto.setListingTitle(l.getTitle());
            dto.setListingImage(firstImageUrl(l));
        });
        return dto;
    }

    private BookingDto enrichDto(Booking booking, UUID currentUserId) {
        BookingDto dto = enrichDto(booking);
        dto.setRole(booking.getBuyerId().equals(currentUserId) ? "buyer" : "seller");
        dto.setReviewedByMe(reviewRepository.existsByBookingIdAndReviewerId(booking.getId(), currentUserId));
        return dto;
    }

    /** The booked item as shown in emails: name, first photo, total price and quantity. */
    private OrderSummary summaryOf(Booking booking, Listing listing) {
        BigDecimal total = booking.getAgreedPrice() != null ? booking.getAgreedPrice()
                : booking.getCounterPrice() != null ? booking.getCounterPrice() : booking.getOfferedPrice();
        return new OrderSummary(listing != null ? listing.getTitle() : "your order",
                listing != null ? firstImageUrl(listing) : null,
                Money.format(total, booking.getCurrency()),
                booking.getQuantity() == null ? 1 : Math.max(1, booking.getQuantity()));
    }

    /**
     * The listing's first photo as a public URL, or null. Videos are skipped (an email or a
     * thumbnail cannot show them) as are the generated placeholder tiles.
     */
    private String firstImageUrl(Listing listing) {
        if (listing == null || listing.getMediaUrls() == null || listing.getMediaUrls().isBlank()) return null;
        for (String raw : listing.getMediaUrls().split(",")) {
            String path = raw.trim();
            if (path.isEmpty() || com.hustleup.marketplace.listing.service.ListingMediaLibrary.isGeneratedPadding(path)) continue;
            if (path.toLowerCase().matches(".*\\.(mp4|mov|webm|m4v)(\\?.*)?$")) continue;
            try {
                return fileStorageService.refreshUrl(path);
            } catch (Exception e) {
                return null;
            }
        }
        return null;
    }

    /**
     * "Offer accepted" email for whichever side did not click accept: a buyer is asked to
     * pay (nothing is reserved until they do), a seller is told payment is on its way.
     */
    private void sendAcceptedEmail(Booking booking, Listing listing, UUID recipientId) {
        boolean toBuyer = recipientId.equals(booking.getBuyerId());
        OrderSummary order = summaryOf(booking, listing);
        String link = frontendUrl.replaceAll("/+$", "") + "/dashboard?tab=orders";
        String body = EmailLayout.itemCard(order.imageUrl(), order.itemName(), order.detail(), order.priceText())
                + (toBuyer
                    ? "<p style=\"margin:0\">Good news — the seller accepted at <b>" + EmailLayout.escape(order.priceText())
                      + "</b>. Pay now to secure it: your payment is held safely and only released to the seller once you confirm you received it.</p>"
                      + EmailLayout.button(link, "Pay now")
                    : "<p style=\"margin:0\">The buyer accepted your price of <b>" + EmailLayout.escape(order.priceText())
                      + "</b>. We will let you know as soon as they pay — then it is time to send it.</p>"
                      + EmailLayout.button(link, "Open the order"));
        notifyByEmail(recipientId, toBuyer ? "Offer accepted — pay to confirm" : "Price agreed — " + order.itemName(), body);
    }

    /**
     * Helper that resolves the currently authenticated user's email from the Spring Security
     * context and looks up the full {@link User} record from the database.
     *
     * <p>The "principal name" in a JWT-authenticated request is the user's email address,
     * as set during token creation in the auth service.
     *
     * @return the authenticated {@link User}
     * @throws RuntimeException if no user record exists for the authenticated email
     */
    private User getCurrentUser() {
        // SecurityContextHolder.getContext() returns the security context for the current thread.
        // .getAuthentication().getName() returns the principal name — the user's email in our JWT setup.
        String email = SecurityContextHolder.getContext().getAuthentication().getName();
        return userRepository.findByEmail(email)
                .orElseThrow(() -> new RuntimeException("User not found"));
    }
}
