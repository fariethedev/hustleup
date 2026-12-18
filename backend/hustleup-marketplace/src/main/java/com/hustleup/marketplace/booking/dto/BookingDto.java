/**
 * Data Transfer Object (DTO) for a {@link Booking} entity.
 *
 * <p>The DTO is the shape of the JSON object that the API sends to and receives from clients.
 * It differs from the entity in two important ways:
 * <ol>
 *   <li><b>Extra display fields</b> — {@code buyerName}, {@code sellerName}, and
 *       {@code listingTitle} are not stored on the Booking entity; they are resolved by
 *       the service layer by looking up the related User and Listing records.</li>
 *   <li><b>Status as String</b> — {@link com.hustleup.marketplace.booking.model.BookingStatus} is serialised
 *       to its name (e.g. {@code "BOOKED"}) so JSON clients don't need to know the Java enum
 *       ordinal values.</li>
 * </ol>
 *
 * <p>This class is intentionally a pure data holder with no business logic. The only code here
 * is the static factory method {@link #fromEntity} which performs the entity → DTO mapping.
 */
package com.hustleup.marketplace.booking.dto;

import com.hustleup.marketplace.booking.model.Booking;
import com.hustleup.marketplace.shipping.Fulfilment;
import lombok.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

// Lombok annotations generate getters, setters, constructors, and a builder at compile time.
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class BookingDto {

    // --- Identity ---
    private String documentName;
    private UUID id; // unique identifier of this booking

    // --- Buyer info ---
    private UUID buyerId;     // UUID of the buyer, mirrored from the entity
    private String buyerName; // resolved display name (not stored on entity — added by service)

    // --- Seller info ---
    private UUID sellerId;     // UUID of the seller, mirrored from the entity
    private String sellerName; // resolved display name (not stored on entity — added by service)

    // --- Linked listing ---
    private UUID listingId;      // UUID of the listing that was booked
    private String listingTitle; // resolved listing headline (not stored on entity — added by service)
    private String listingImage; // first listing photo as a public URL, for order cards (added by service)

    // --- Three-price negotiation trail ---
    private BigDecimal offeredPrice;  // buyer's opening offer (may equal listing price if not customised)
    private BigDecimal counterPrice;  // seller's counter-proposal (null until NEGOTIATING state)
    private UUID lastOfferBy;
    private Long version;
    private java.util.List<com.hustleup.marketplace.booking.model.NegotiationRound> negotiationHistory;
    private BigDecimal agreedPrice;   // final price both parties agreed on (null until BOOKED state)
    private String currency;          // ISO 4217 code (e.g. "GBP")

    // --- Schedule ---
    private LocalDateTime scheduledAt; // when the service is to be delivered; null if not specified
    private UUID availabilitySlotId;   // linked seller-defined slot, for slot-based service bookings
    private Integer quantity;          // number of units (used by EVENT ticket purchases)
    private String ticketTier;         // tiered events: which ticket type was bought

    // Payment status only — the raw Stripe paymentIntentId/transferId are internal
    // reconciliation details and are deliberately not exposed to the client.
    private String paymentStatus; // PENDING / AWAITING_PAYMENT / PAID / TRANSFERRED / REFUNDED / FAILED
    private String paymentMethod; // IN_APP | AFTER | CASH
    private BigDecimal buyerFee;      // buyer protection paid on top, null when none

    /**
     * Delivery: how this is being sent, what postage cost, and where it has got to.
     *
     * <p>The entity's own value object is passed straight through rather than being
     * re-flattened into a dozen DTO fields. It holds nothing internal — no Stripe ids, no
     * seller-only data — and reusing it is what makes a booking and a storefront order
     * arrive at the client with an identical {@code fulfilment} shape, so one tracker
     * component can render either.
     */
    private Fulfilment fulfilment;

    // --- Who to contact, and what they told the seller -----------------------
    /**
     * Contact details captured at checkout.
     *
     * <p>Returned to both sides. The seller needs them to fulfil the order; the buyer needs
     * to see what they gave, because a typo in a delivery address is only discoverable if it
     * is shown back to them. Neither is secret from the other — they are in a transaction
     * together, which is the whole point of exchanging them.
     */
    private String customerName;
    private String customerEmail;
    private String customerPhone;
    private String deliveryAddress;

    /** Answers to the seller's own checkout questions, as a JSON object of prompt → answer. */
    private String checkoutAnswers;

    // --- Status ---
    private String status;        // BookingStatus.name() — e.g. "BOOKED", "CANCELLED"
    private String cancelReason;  // reason provided at cancellation time; null for non-cancelled bookings

    // --- Viewer role ---
    private String role; // "buyer" or "seller" — set relative to the authenticated user who fetched this DTO
    /**
     * Whether the person who fetched this DTO has already reviewed this booking.
     *
     * <p>Lets the dashboard tell "done and rated" apart from "done, still owes a review",
     * which is what drives the prompt on the buyer side. Null for anonymous reads.
     */
    private Boolean reviewedByMe;

    // --- Timestamps ---
    private LocalDateTime createdAt; // when the booking was first created

    /**
     * Converts a {@link Booking} entity into a {@code BookingDto}.
     *
     * <p>Note that {@code buyerName}, {@code sellerName}, and {@code listingTitle} are NOT
     * populated by this factory method — they require additional database lookups and are
     * set separately in {@link com.hustleup.marketplace.booking.service.BookingService#enrichDto}.
     *
     * @param booking the entity read from the database
     * @return a DTO with all scalar entity fields copied across; display-name fields are null
     */
    public static BookingDto fromEntity(Booking booking) {
        return BookingDto.builder()
                .id(booking.getId())
                .documentName(booking.getDocumentName())
                .buyerId(booking.getBuyerId())
                .sellerId(booking.getSellerId())
                .listingId(booking.getListingId())
                .offeredPrice(booking.getOfferedPrice())
                .counterPrice(booking.getCounterPrice())
                .lastOfferBy(booking.getLastOfferBy() != null ? booking.getLastOfferBy() : booking.getStatus() == com.hustleup.marketplace.booking.model.BookingStatus.NEGOTIATING ? booking.getSellerId() : booking.getBuyerId())
                .version(booking.getVersion())
                .negotiationHistory(booking.getNegotiationHistory())
                .agreedPrice(booking.getAgreedPrice())
                .currency(booking.getCurrency())
                .scheduledAt(booking.getScheduledAt())
                .availabilitySlotId(booking.getAvailabilitySlotId())
                .quantity(booking.getQuantity())
                .ticketTier(booking.getTicketTier())
                .paymentStatus(booking.getPaymentStatus())
                .paymentMethod(booking.getPaymentMethod())
                .buyerFee(booking.getBuyerFee())
                // getFulfilment() rather than the field: Hibernate hands back a null
                // embeddable for bookings predating the delivery columns, and the tracker
                // needs an object to read a (null) status off rather than a null.
                .fulfilment(booking.getFulfilment())
                .customerName(booking.getCustomerName())
                .customerEmail(booking.getCustomerEmail())
                .customerPhone(booking.getCustomerPhone())
                .deliveryAddress(booking.getDeliveryAddress())
                .checkoutAnswers(booking.getCheckoutAnswers())
                // .name() converts the enum constant to its string representation
                .status(booking.getStatus().name())
                .cancelReason(booking.getCancelReason())
                .createdAt(booking.getCreatedAt())
                .build();
    }
}
