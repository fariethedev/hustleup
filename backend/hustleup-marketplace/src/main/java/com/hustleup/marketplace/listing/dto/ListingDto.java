/**
 * Data Transfer Object (DTO) for a {@link Listing} entity.
 *
 * <p>A DTO is a plain Java object used to carry data between the service layer and
 * the HTTP layer (controller → JSON response). It exists for two reasons:
 * <ol>
 *   <li><b>Shape control</b> — we can include fields that don't live on the entity
 *       (e.g. {@code sellerName}, {@code avgRating}) and exclude fields we don't want
 *       to expose (e.g. {@code version}).</li>
 *   <li><b>Decoupling</b> — the API contract is separate from the database schema, so
 *       we can change one without breaking the other.</li>
 * </ol>
 *
 * <p>{@code ListingDto} is intentionally kept as a pure data holder (no business logic).
 * The static factory method {@link #fromEntity} and the URL-refreshing overload are the
 * only conversion helpers allowed here.
 */
package com.hustleup.marketplace.listing.dto;

import com.hustleup.marketplace.listing.model.Listing;
import lombok.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

import java.util.function.UnaryOperator;

// Lombok annotations generate all the boilerplate for a typical Java bean:
//   @Getter / @Setter   → getters and setters for every field
//   @NoArgsConstructor  → public no-arg constructor (needed by Jackson for JSON deserialization)
//   @AllArgsConstructor → constructor that takes every field (used by @Builder internally)
//   @Builder            → fluent builder: ListingDto.builder().title("...").build()
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class ListingDto {

    // --- Identity ---
    private String documentName;
    private UUID id;         // unique identifier of the listing, mirrored from the entity
    private UUID sellerId;   // UUID of the seller who owns this listing

    // --- Seller enrichment (not on the entity — added by ListingService.enrichDto) ---
    private boolean sellerPremium;
    private String sellerName;      // seller's display name, looked up from the User table
    private String sellerAvatarUrl; // pre-signed or refreshed URL to the seller's profile photo
    private boolean sellerVerified; // true if the seller has completed identity verification

    // --- Listing content ---
    private String title;       // headline of the listing
    private String description; // full description of the service/product
    private String listingType; // enum name serialised to String (e.g. "SKILL") for JSON clarity

    // --- Pricing ---
    private BigDecimal price;    // asking price
    private String currency;     // ISO 4217 code (e.g. "GBP")
    private boolean negotiable;  // whether the seller is open to a lower offer

    // --- Location ---
    private String locationCity; // city where the service is based, or "Remote"

    // Whether a letting-agent fee applies (RENTAL listings only)
    private boolean agentFee;

    // Whether the seller accepts barter offers on this listing (Swap Mode)
    private boolean swapEnabled;

    // --- Delivery ---
    // ShippingMethod.name() (e.g. "PARCEL_LOCKER") and the postage charged on top of price.
    // Shown on the listing page and the checkout summary so nobody discovers the delivery
    // terms after paying, and copied onto the booking when the listing is bought.
    private String shippingMethod;
    private BigDecimal shippingPrice;

    // --- EVENT-only fields (null for every other listing type) ---
    private LocalDateTime eventStartsAt; // when the event starts — printed on every ticket
    private String eventVenue;           // venue name or address, more specific than locationCity

    /** Seats the organiser set, or null for an uncapped event. */
    private Integer eventCapacity;
    /** When tickets may be bought. Null means "from posting until the event starts". */
    private LocalDateTime salesOpenAt;
    private LocalDateTime salesCloseAt;

    /**
     * The live state of the door — populated by ListingService.enrichDto for EVENT listings.
     *
     * <p>Computed rather than stored, because it depends on tickets sold and on the clock.
     * {@code salesState} is one of ON_SALE / SOLD_OUT / NOT_ON_SALE / NOT_YET_ON_SALE /
     * SALES_CLOSED / EVENT_PASSED, and {@code salesMessage} is the sentence to show when it
     * is anything but ON_SALE — the client renders the reason rather than inventing one.
     *
     * <p>{@code ticketsRemaining} is null for an uncapped event, which is not the same as
     * zero: one means "as many as you like", the other means "none".
     */
    private Integer ticketsSold;
    private Integer ticketsRemaining;
    private String salesState;
    private String salesMessage;

    // --- LUGGAGE-only fields (null for every other listing type) ---
    /** Where the bags are headed — locationCity is where they're collected from. */
    private String destinationCity;
    /** Total kg on offer, or null for uncapped. */
    private Integer luggageCapacityKg;
    /** kg already sold — populated by ListingService.enrichDto, same pattern as ticketsSold. */
    private Integer luggageKgSold;
    /** kg still buyable, or null when uncapped. */
    private Integer luggageKgRemaining;

    // --- RENTAL-only fields (null/false for every other listing type) ---
    /** One-off deposit, separate from the recurring rent held in {@code price}. */
    private BigDecimal depositAmount;
    /** The letting-agent fee, in money — what the boolean {@code agentFee} could only imply existed. */
    private BigDecimal agentFeeAmount;
    /** Estimated monthly utilities, shown for context — not charged at checkout. */
    private BigDecimal billsAmount;
    /**
     * True: the agent takes deposit + rent + agent fee immediately at booking, the same as
     * buying a physical product. False (the default): a buyer can only send an enquiry —
     * the standard INQUIRED negotiation flow, nothing charged until the agent accepts.
     */
    private boolean payOnPlatform;

    /**
     * What this seller needs from a buyer at checkout, one prompt per line.
     *
     * <p>Public, because the checkout has to ask them before payment — and because a buyer
     * deciding whether to order is entitled to see what will be required of them first.
     */
    private String checkoutFields;

    // --- Extra metadata ---
    private String meta;              // optional JSON blob for category-specific fields
    private List<String> mediaUrls;   // parsed image/video URLs (entity stores as CSV, DTO exposes as List)

    // --- Status ---
    private String status; // enum name serialised to String (e.g. "ACTIVE")

    // --- Review aggregates (not on the entity — added by ListingService.enrichDto) ---
    private double avgRating;  // average star rating across all reviews for this seller (0.0–5.0)
    private int reviewCount;   // total number of reviews for this seller

    // Whether the current viewer has saved/bookmarked this listing — not on the entity,
    // set by ListingController after fetching from ListingService (see saveByCurrentUser
    // enrichment there), same pattern as sellerName/avgRating above.
    private boolean savedByCurrentUser;

    // --- Timestamps ---
    private LocalDateTime createdAt; // when the listing was first published

    /**
     * Converts a {@link Listing} entity to a {@code ListingDto} using the identity function
     * for media URLs (i.e. URLs are returned unchanged). Convenient when no URL signing is needed.
     *
     * @param listing the entity read from the database
     * @return a DTO with all entity fields copied across
     */
    public static ListingDto fromEntity(Listing listing) {
        // Delegate to the overload with a no-op URL transformer
        return fromEntity(listing, url -> url);
    }

    /**
     * Converts a {@link Listing} entity to a {@code ListingDto}, applying a URL-refresh
     * function to every media URL. This is used when media files are stored in an object
     * store (e.g. S3/MinIO) that issues short-lived pre-signed URLs — the
     * {@code urlRefresher} generates a fresh signed URL for each stored path.
     *
     * @param listing      the entity read from the database
     * @param urlRefresher a function that takes a stored URL/path and returns a fresh,
     *                     potentially signed URL suitable for the client to fetch
     * @return a DTO with all entity fields copied and media URLs refreshed
     */
    public static ListingDto fromEntity(Listing listing, UnaryOperator<String> urlRefresher) {
        return ListingDto.builder()
                .id(listing.getId())
                .documentName(listing.getDocumentName())
                .sellerId(listing.getSellerId())
                .title(listing.getTitle())
                .description(listing.getDescription())
                // .name() converts the enum constant to its string representation, e.g. SKILL → "SKILL"
                .listingType(listing.getListingType().name())
                .price(listing.getPrice())
                .currency(listing.getCurrency())
                .negotiable(listing.isNegotiable())
                .locationCity(listing.getLocationCity())
                .agentFee(listing.isAgentFee())
                .swapEnabled(listing.isSwapEnabled())
                // Null for listings posted before sellers were asked how they ship; the
                // clients read that as "arrange with the seller" rather than free delivery.
                .shippingMethod(listing.getShippingMethod() != null
                        ? listing.getShippingMethod().name() : null)
                .shippingPrice(listing.getShippingPrice())
                .checkoutFields(listing.getCheckoutFields())
                .eventStartsAt(listing.getEventStartsAt())
                .eventVenue(listing.getEventVenue())
                .eventCapacity(listing.getEventCapacity())
                .salesOpenAt(listing.getSalesOpenAt())
                .salesCloseAt(listing.getSalesCloseAt())
                .destinationCity(listing.getDestinationCity())
                .luggageCapacityKg(listing.getLuggageCapacityKg())
                .depositAmount(listing.getDepositAmount())
                .agentFeeAmount(listing.getAgentFeeAmount())
                .billsAmount(listing.getBillsAmount())
                .payOnPlatform(listing.isPayOnPlatform())
                .meta(listing.getMeta())
                // Parse the CSV string into a proper List<String>, applying the URL refresher to each
                .mediaUrls(parseMediaUrls(listing.getMediaUrls(), urlRefresher))
                .status(listing.getStatus().name())
                .createdAt(listing.getCreatedAt())
                .build();
    }

    /**
     * Splits the raw {@code mediaUrls} CSV string stored on the entity into a
     * {@code List<String>} of individual URLs, then passes each through the provided
     * {@code urlRefresher} function.
     *
     * <p>The entity stores media URLs as a comma-separated string to avoid a separate
     * join table (a pragmatic trade-off for simplicity). This method handles edge cases:
     * <ul>
     *   <li>Null or blank input → returns an empty list</li>
     *   <li>JSON-array artefacts ({@code [}, {@code ]}, {@code "}) are stripped in case a
     *       client accidentally persisted a JSON array string instead of bare CSV</li>
     * </ul>
     *
     * @param mediaUrls    the raw CSV string from the entity (may be null or blank)
     * @param urlRefresher applied to each trimmed, non-blank URL token
     * @return an immutable list of refreshed URL strings; never null
     */
    private static List<String> parseMediaUrls(String mediaUrls, UnaryOperator<String> urlRefresher) {
        // Return an empty list immediately if there is nothing to parse
        if (mediaUrls == null || mediaUrls.isBlank()) return List.of();
        return Arrays.stream(mediaUrls.split(","))  // split on comma delimiter
                .filter(url -> !com.hustleup.marketplace.listing.service.ListingMediaLibrary.isGeneratedPadding(url.trim()))
                .map(String::trim)                  // remove surrounding whitespace from each token
                // Strip any accidental JSON array characters that may have crept in
                .map(value -> value.replace("[", "").replace("]", "").replace("\"", ""))
                .filter(value -> !value.isBlank())  // discard any now-empty tokens
                .map(urlRefresher)                  // apply URL signing/refreshing
                .collect(Collectors.toList());
    }
}
