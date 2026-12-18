/**
 * JPA entity representing a booking on the HustleUp marketplace.
 *
 * <p>A {@code Booking} ties a <em>buyer</em> to a specific {@link com.hustleup.marketplace.listing.model.Listing}
 * and captures the full price negotiation lifecycle between the two parties. It is the central
 * transactional object of the marketplace — once a booking reaches {@link BookingStatus#BOOKED},
 * money can change hands (via a payment gateway, not yet implemented) and the service is delivered.
 *
 * <h3>Booking lifecycle (state machine)</h3>
 * <pre>
 *   POSTED → INQUIRED → NEGOTIATING → BOOKED → COMPLETED
 *                  ↘              ↘         ↘
 *                CANCELLED     CANCELLED  CANCELLED
 * </pre>
 * <ul>
 *   <li>{@code POSTED} — the listing was seen; a booking record exists but no formal request yet.</li>
 *   <li>{@code INQUIRED} — the buyer sent a booking request (with or without a custom price).</li>
 *   <li>{@code NEGOTIATING} — the seller responded with a counter-offer price.</li>
 *   <li>{@code BOOKED} — both parties accepted a price; service is scheduled.</li>
 *   <li>{@code COMPLETED} — the seller marked the service as delivered.</li>
 *   <li>{@code CANCELLED} — either party cancelled; {@code cancelReason} records why.</li>
 * </ul>
 *
 * <h3>Three-price model</h3>
 * <p>The entity tracks three price fields to represent the negotiation trail:
 * <ol>
 *   <li>{@code offeredPrice} — what the buyer initially proposed</li>
 *   <li>{@code counterPrice} — the seller's counter-proposal (set during NEGOTIATING)</li>
 *   <li>{@code agreedPrice} — the final locked price set when the booking becomes BOOKED</li>
 * </ol>
 *
 * <h3>JPA design decisions</h3>
 * <p>Like {@link com.hustleup.marketplace.listing.model.Listing}, foreign key references to other entities
 * ({@code buyerId}, {@code sellerId}, {@code listingId}) are stored as UUID columns rather than
 * JPA {@code @ManyToOne} relationships. This keeps the module boundary clean and avoids
 * accidental lazy-loading issues.
 */
package com.hustleup.marketplace.booking.model;

import com.hustleup.marketplace.shipping.Fulfilment;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

// @Entity — Hibernate will map this class to the "bookings" database table.
@Entity
// @Table(name = "bookings") makes the mapping explicit rather than relying on the default
// (which would be "booking" — singular, which is inconsistent with our "listings" convention).
@Table(name = "bookings")
// Lombok: @Getter/@Setter generate accessors; @Builder provides a fluent construction API;
// @NoArgsConstructor is required by JPA (Hibernate needs a no-arg constructor to instantiate entities);
// @AllArgsConstructor is used by @Builder internally.
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class Booking {

    // @Id — primary key of the bookings table.
    @Id
    // @UuidGenerator — Hibernate auto-generates a UUID when the entity is first persisted.
    @org.hibernate.annotations.UuidGenerator
    // Store the UUID as a 36-character hyphenated string (e.g. "550e8400-e29b-41d4-a716-446655440000")
    // for human readability in database tools. Some databases have native UUID types, but VARCHAR
    // works universally.
    @JdbcTypeCode(SqlTypes.VARCHAR)
    @Column(columnDefinition = "VARCHAR(36)")
    private UUID id;

    @Column(name = "document_ref", length = 200)
    private String documentRef;

    @Column(name = "document_name", length = 200)
    private String documentName; // globally unique identifier for this booking

    // Soft foreign key to the users table — the buyer who initiated the booking.
    // Not a @ManyToOne join to keep the module boundary clean.
    @JdbcTypeCode(SqlTypes.VARCHAR)
    @Column(name = "buyer_id", nullable = false, columnDefinition = "VARCHAR(36)")
    private UUID buyerId; // UUID of the user who requested the booking

    // Soft foreign key to the users table — the seller who owns the listing being booked.
    // Denormalised here (also accessible via listingId → Listing.sellerId) for query efficiency:
    // fetching all a seller's bookings is a simple indexed lookup rather than a join.
    @JdbcTypeCode(SqlTypes.VARCHAR)
    @Column(name = "seller_id", nullable = false, columnDefinition = "VARCHAR(36)")
    private UUID sellerId; // UUID of the seller whose service is being booked

    // Soft foreign key to the listings table — which service/product is being booked.
    @JdbcTypeCode(SqlTypes.VARCHAR)
    @Column(name = "listing_id", nullable = false, columnDefinition = "VARCHAR(36)")
    private UUID listingId; // UUID of the listing that this booking is for

    // --- Three-price negotiation trail ---

    // The price the buyer proposed when creating the booking.
    // If null (buyer didn't specify), the service layer defaults to the listing's asking price.
    @Column(name = "offered_price", precision = 12, scale = 4)
    private BigDecimal offeredPrice; // buyer's opening offer

    // Set when the seller counter-offers via the /counter endpoint.
    // Null until the booking enters the NEGOTIATING state.
    @Column(name = "counter_price", precision = 12, scale = 4)
    private BigDecimal counterPrice; // seller's counter-proposal (may be null)

    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.VARCHAR)
    @Column(name = "last_offer_by", columnDefinition = "VARCHAR(36)")
    private UUID lastOfferBy;

    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.JSON)
    @Column(columnDefinition = "json", nullable = false)
    @Builder.Default
    private java.util.List<NegotiationRound> negotiationHistory = java.util.List.of();

    // The price that both parties agreed on; set when the booking is accepted (BOOKED state).
    // This is the value that would be charged in a payment integration.
    @Column(name = "agreed_price", precision = 12, scale = 4)
    private BigDecimal agreedPrice; // final locked price (null until BOOKED)

    // ISO 4217 currency code; inherited from the listing's currency at booking creation time
    // so the price context is preserved even if the listing is later edited.
    @Builder.Default
    private String currency = "PLN"; // currency of all price fields, defaults to Polish Złoty

    // When the buyer wants the service to be delivered.
    // Optional — not all services require a specific time slot.
    @Column(name = "scheduled_at")
    private LocalDateTime scheduledAt; // requested delivery date/time, or null if flexible

    // Links this booking to a specific seller-defined slot (see
    // com.hustleup.marketplace.availability.model.Availability) when the listing is a
    // service type (HAIR_BEAUTY/SKILL) booked via the slot picker rather than negotiated
    // freely. Null for standard negotiated bookings and for event ticket purchases.
    @JdbcTypeCode(SqlTypes.VARCHAR)
    @Column(name = "availability_slot_id", columnDefinition = "VARCHAR(36)")
    private UUID availabilitySlotId;

    // Number of units purchased — used for EVENT ticket purchases (buy N tickets at once).
    // Defaults to 1 for every other booking type where "quantity" isn't a meaningful concept.
    @Builder.Default
    private Integer quantity = 1;

    /** For tiered events: the id of the ticket tier bought (e.g. "early", "vip"); null otherwise. */
    @Column(name = "ticket_tier", length = 80)
    private String ticketTier;

    // --- Who to contact, and where it goes ---------------------------------
    // Captured at checkout and snapshotted onto the booking rather than read back through
    // buyerId. The checkout form asked for all three and then threw them away: only the
    // listingId and quantity were ever sent, so a seller received an order with no phone
    // number, no email and no address, and no way to reach anyone about it.
    //
    // Snapshotted because an order is a record of what was agreed at the time. Someone who
    // moves house after ordering must not have last month's delivery silently re-addressed.

    @Column(name = "customer_name")
    private String customerName;

    @Column(name = "customer_email")
    private String customerEmail;

    @Column(name = "customer_phone")
    private String customerPhone;

    /** Delivery address, for anything being shipped. Null for collection and for services. */
    @Column(name = "delivery_address", columnDefinition = "TEXT")
    private String deliveryAddress;

    /**
     * The buyer's answers to whatever the seller said they needed, as JSON.
     *
     * <p>Sellers ask for things the platform cannot know in advance — a shoe size, a name to
     * print on a cake, a gate code, a preferred collection time. Those used to be negotiated
     * in DMs after the fact, which meant the seller could not start the order until the buyer
     * happened to reply. Asking at checkout is the only moment both people are present.
     *
     * <p>Stored as a JSON object of prompt → answer rather than as columns, because the
     * prompts are the seller's own words and differ per listing. Free text on both sides, so
     * it is displayed and never interpreted.
     */
    @Column(name = "checkout_answers", columnDefinition = "TEXT")
    private String checkoutAnswers;

    // --- Stripe Connect payment tracking ---
    // Populated once the buyer starts paying via the Stripe Checkout Session created for
    // this booking (see StripeConnectService#createPaymentCheckoutSession). Null until then.
    @Column(name = "payment_intent_id")
    private String paymentIntentId;

    // Populated once the seller's share has actually been transferred to their connected
    // Stripe account (see StripeConnectService#transferToSeller, triggered on COMPLETED).
    @Column(name = "transfer_id")
    private String transferId;

    // PENDING (no charge yet) → PAID (buyer's payment captured, funds held on the platform's
    // Stripe balance) → TRANSFERRED (seller has been paid out) / REFUNDED (buyer refunded on
    // cancellation) / FAILED. Plain String rather than an enum so the payment side can evolve
    // independently of the booking status enum above.
    @Column(name = "payment_status")
    @Builder.Default
    private String paymentStatus = "PENDING";

    /**
     * How the buyer chose to pay for an appointment: IN_APP (card now, held until done),
     * AFTER (card in the app once the appointment has happened) or CASH (paid to the seller
     * in person). Everything that is not an appointment is IN_APP.
     */
    @Column(name = "payment_method", length = 16)
    @Builder.Default
    private String paymentMethod = "IN_APP";

    /** This booking's share of the buyer protection fee at checkout; null before it existed. */
    @Column(name = "buyer_fee", precision = 12, scale = 2)
    private java.math.BigDecimal buyerFee;

    /** Everything the buyer paid for this booking: goods, postage and buyer protection. */
    public java.math.BigDecimal buyerPaidTotal() {
        return (agreedPrice != null ? agreedPrice : java.math.BigDecimal.ZERO)
                .add(getFulfilment().shippingPriceOrZero())
                .add(buyerFee != null ? buyerFee : java.math.BigDecimal.ZERO);
    }

    // --- Delivery ---
    // How this order physically reaches the buyer, and where it has got to. Copied from the
    // listing's shipping choice when the booking is created, then owned by the seller's
    // tracking updates (see ShipmentService).
    //
    // Deliberately separate from `status` above: BookingStatus answers "is this deal agreed
    // and paid for", fulfilment answers "where is my stuff". Folding the second into the
    // first would give one column that a refund and a courier hand-off both fight to write.
    @Embedded
    @Builder.Default
    private Fulfilment fulfilment = new Fulfilment();

    // The current state in the booking lifecycle state machine.
    // @Enumerated(EnumType.STRING) stores it as "INQUIRED" etc. rather than a number.
    @Enumerated(EnumType.STRING)
    @Builder.Default
    private BookingStatus status = BookingStatus.POSTED; // starts at POSTED when the row is created

    // Free-text reason recorded when either party cancels.
    // Null for non-cancelled bookings.
    @Column(name = "cancel_reason")
    private String cancelReason; // human-readable reason for cancellation, or null

    // @Version enables optimistic locking: if two concurrent requests try to update the same
    // booking (e.g. both buyer and seller click accept simultaneously), the second save will
    // fail with ObjectOptimisticLockingFailureException rather than silently overwriting.
    @Version
    @Builder.Default
    private Long version = 0L; // incremented by Hibernate on every save; used for conflict detection

    // Audit timestamps — managed in application code rather than DB triggers for timezone control.
    @Column(name = "created_at")
    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now(); // when the booking was first created

    // Must be manually updated in service code whenever the booking state changes.
    @Column(name = "updated_at")
    @Builder.Default
    private LocalDateTime updatedAt = LocalDateTime.now(); // when the booking was last modified

    /**
     * The delivery state, never null.
     *
     * <p>Hand-written rather than Lombok-generated because Hibernate materialises an
     * embeddable as {@code null} when every one of its columns is null — which is exactly
     * what every booking created before this feature looks like. Without this, reading an
     * old booking and asking where it is would NPE.
     */
    public Fulfilment getFulfilment() {
        if (fulfilment == null) fulfilment = new Fulfilment();
        return fulfilment;
    }
}
