/**
 * Business logic layer for listing management on the HustleUp marketplace.
 */
package com.hustleup.marketplace.listing.service;

import com.hustleup.marketplace.listing.dto.ListingDto;
import com.hustleup.marketplace.listing.model.Listing;
import com.hustleup.marketplace.listing.model.ServiceMenu;
import com.hustleup.marketplace.listing.model.ListingStatus;
import com.hustleup.marketplace.listing.model.ListingType;
import com.hustleup.marketplace.listing.repository.ListingRepository;
import com.hustleup.marketplace.review.repository.ReviewRepository;
import com.hustleup.marketplace.shipping.ShippingMethod;
import com.hustleup.marketplace.ticket.service.EventAvailabilityService;
import com.hustleup.marketplace.luggage.service.LuggageAvailabilityService;
import com.hustleup.common.storage.FileStorageService;
import com.hustleup.common.model.User;
import com.hustleup.common.model.Notification;
import com.hustleup.common.repository.UserRepository;
import com.hustleup.common.repository.NotificationRepository;
import com.hustleup.common.security.EmailVerificationGuard;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class ListingService {

    /**
     * Categories that produce something physical to hand over. Used only as the fallback
     * when a seller's shipping choice is missing or unparseable — everything else is a
     * service performed in person, where "no shipping" is the truthful default.
     */
    private static final Set<ListingType> SHIPPABLE_TYPES =
            Set.of(ListingType.GOODS, ListingType.FASHION, ListingType.FOOD);

    private final ListingRepository listingRepository;
    private final UserRepository userRepository;
    private final com.hustleup.common.subscription.PremiumAccess premiumAccess;
    private final ReviewRepository reviewRepository;
    private final FileStorageService fileStorageService;
    private final NotificationRepository notificationRepository;
    private final JdbcTemplate jdbcTemplate;
    private final AlgoliaIndexService algoliaIndexService;
    private final ListingMediaLibrary mediaLibrary;
    /** Capacity and sales window for EVENT listings — see enrichDto. */
    private final EventAvailabilityService eventAvailabilityService;
    /** Remaining carrying weight for LUGGAGE listings — see enrichDto. */
    private final LuggageAvailabilityService luggageAvailabilityService;
    private final EmailVerificationGuard emailVerificationGuard;
    private final com.hustleup.marketplace.safety.SellerSafetyService sellerSafety;
    private final com.hustleup.marketplace.trust.ListingRiskService listingRisk; // holds risky listings for review
    private final com.hustleup.marketplace.trust.TrustService trust;
    private final com.hustleup.marketplace.trust.SellerProfileRepository sellerProfiles; // DSA trader details

    /** Blocks paid listings until the seller can receive payouts (optional so unit tests can omit it). */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hustleup.marketplace.payments.service.PayoutGate payoutGate;

    public ListingService(ListingRepository listingRepository, UserRepository userRepository,
                          ReviewRepository reviewRepository, FileStorageService fileStorageService,
                          NotificationRepository notificationRepository, JdbcTemplate jdbcTemplate,
                          AlgoliaIndexService algoliaIndexService, ListingMediaLibrary mediaLibrary,
                          EventAvailabilityService eventAvailabilityService,
                          LuggageAvailabilityService luggageAvailabilityService,
                          EmailVerificationGuard emailVerificationGuard,
                          com.hustleup.common.subscription.PremiumAccess premiumAccess,
                          com.hustleup.marketplace.safety.SellerSafetyService sellerSafety,
                          com.hustleup.marketplace.trust.ListingRiskService listingRisk,
                          com.hustleup.marketplace.trust.TrustService trust,
                          com.hustleup.marketplace.trust.SellerProfileRepository sellerProfiles) {
        this.sellerSafety = sellerSafety;
        this.listingRisk = listingRisk;
        this.trust = trust;
        this.sellerProfiles = sellerProfiles;
        this.listingRepository = listingRepository;
        this.userRepository = userRepository;
        this.reviewRepository = reviewRepository;
        this.fileStorageService = fileStorageService;
        this.notificationRepository = notificationRepository;
        this.jdbcTemplate = jdbcTemplate;
        this.algoliaIndexService = algoliaIndexService;
        this.mediaLibrary = mediaLibrary;
        this.eventAvailabilityService = eventAvailabilityService;
        this.luggageAvailabilityService = luggageAvailabilityService;
        this.emailVerificationGuard = emailVerificationGuard;
        this.premiumAccess = premiumAccess;
    }

    public List<ListingDto> getAll(String q, ListingType type, String city, BigDecimal maxPrice, Boolean negotiable) {
        return getAll(q, type, city, maxPrice, negotiable, "latest");
    }

    public List<ListingDto> getAll(String q, ListingType type, String city, BigDecimal maxPrice, Boolean negotiable, String sort) {
        if (q != null && q.trim().isEmpty()) {
            q = null;
        }
        List<Listing> listings = listingRepository.findWithFilters(q, type, city, maxPrice, negotiable);

        if ("best_selling".equalsIgnoreCase(sort)) {
            Map<String, Long> salesCounts = completedBookingCountsByListing();
            listings = listings.stream()
                    .sorted(Comparator.comparingLong(
                            (Listing l) -> salesCounts.getOrDefault(l.getId().toString(), 0L)).reversed())
                    .collect(Collectors.toList());
        }

        return enrichAll(listings);
    }

    /**
     * Maps listing id (as a String) to how many COMPLETED bookings reference it — i.e. how many
     * times it has actually sold. Used to power "best selling" sorting on the browse endpoint.
     */
    private Map<String, Long> completedBookingCountsByListing() {
        try {
            List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                    "SELECT listing_id, COUNT(*) AS cnt " +
                    "FROM bookings WHERE status = 'COMPLETED' GROUP BY listing_id");
            Map<String, Long> counts = new HashMap<>();
            for (Map<String, Object> row : rows) {
                counts.put(((String) row.get("listing_id")).toLowerCase(), ((Number) row.get("cnt")).longValue());
            }
            return counts;
        } catch (Exception e) {
            return Collections.emptyMap();
        }
    }

    public ListingDto getById(UUID id) {
        Listing listing = listingRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Listing not found"));
        sellerSafety.requireActive(listing.getSellerId());
        return enrichDto(listing);
    }

    public List<ListingDto> getByUser(UUID sellerId) {
        if (sellerSafety.suspended(sellerId)) return List.of();
        return enrichAll(listingRepository.findBySellerIdAndStatusNot(sellerId, ListingStatus.DELETED), false);
    }

    @org.springframework.beans.factory.annotation.Autowired
    private com.hustleup.common.storage.PrivateR2Storage documentStorage;

    public ListingDto create(String title, String description, String listingType, BigDecimal price,
                              String currency, boolean negotiable, String city, boolean agentFee,
                              boolean swapEnabled, String shippingMethod, BigDecimal shippingPrice,
                              String eventStartsAt, String eventVenue,
                              String eventCapacity, String salesOpenAt, String salesCloseAt,
                              String checkoutFields, String meta, List<MultipartFile> images,
                              String destinationCity, String luggageCapacityKg,
                              BigDecimal depositAmount, BigDecimal agentFeeAmount,
                              BigDecimal billsAmount, boolean payOnPlatform) {
        return create(title, description, listingType, price, currency, negotiable, city, agentFee, swapEnabled, shippingMethod, shippingPrice, eventStartsAt, eventVenue, eventCapacity, salesOpenAt, salesCloseAt, checkoutFields, meta, images, destinationCity, luggageCapacityKg, depositAmount, agentFeeAmount, billsAmount, payOnPlatform, null);
    }

    public ListingDto create(String title, String description, String listingType, BigDecimal price,
                              String currency, boolean negotiable, String city, boolean agentFee,
                              boolean swapEnabled, String shippingMethod, BigDecimal shippingPrice,
                              String eventStartsAt, String eventVenue,
                              String eventCapacity, String salesOpenAt, String salesCloseAt,
                              String checkoutFields, String meta, List<MultipartFile> images,
                              String destinationCity, String luggageCapacityKg,
                              BigDecimal depositAmount, BigDecimal agentFeeAmount,
                              BigDecimal billsAmount, boolean payOnPlatform, MultipartFile documentFile) {
        String email = SecurityContextHolder.getContext().getAuthentication().getName();
        User seller = userRepository.findByEmail(email)
                .orElseThrow(() -> new RuntimeException("User not found"));
        // Posting a new listing is what puts the seller in front of buyers, so this is the
        // point selling needs a reachable address — not registration, and not every later
        // read/update of listings already posted while verified.
        emailVerificationGuard.require(seller, "list an item");
        sellerSafety.requireActive(seller.getId());
        // DSA trader traceability: a business may not list until it has said who it is.
        sellerProfiles.findById(seller.getId()).filter(p -> !p.traderDetailsComplete()).ifPresent(p -> {
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,
                    "Add your business details (name, registration number, address, contact email) in Settings → Seller details before listing.");
        });

        String mediaUrlsCsv = "";
        if (images != null && !images.isEmpty()) {
            mediaUrlsCsv = images.stream()
                    .map(fileStorageService::storePublicMedia)
                    .collect(Collectors.joining(","));
        }

        ListingType type = ListingType.valueOf(listingType);
        if (payoutGate != null) payoutGate.requireForListing(seller.getId(), type, price, payOnPlatform);
        // A listing shows the seller's own photographs and nothing else.
        //
        // This used to top every gallery up to ListingMediaLibrary.MIN_MEDIA with curated,
        // category-matched stock shots, so a seller who uploaded two photos of their actual
        // item had three pictures of somebody else's item added to the listing — presented
        // identically to their own, with nothing marking them as illustrative. A buyer
        // swiping that gallery is looking at things that are not for sale.
        //
        // A thin gallery is the honest representation of a thin gallery.

        String documentRef = null;
        String documentName = null;
        if (type == ListingType.DOCUMENT) {
            if (price == null || price.signum() <= 0) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "Document listings require a price above zero");
            com.hustleup.marketplace.document.DocumentFiles.validate(documentFile);
            if (!documentStorage.isEnabled()) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE, "Private document storage is not configured");
            documentRef = documentStorage.storeDigitalProduct(documentFile);
            documentName = com.hustleup.marketplace.document.DocumentFiles.name(documentFile);
        }
        Listing listing = Listing.builder()
                .documentRef(documentRef)
                .documentName(documentName)
                .sellerId(seller.getId())
                .title(title)
                .description(description)
                .listingType(type)
                .price(price)
                .currency(currency != null ? currency : "GBP")
                .negotiable(type != ListingType.DOCUMENT && negotiable)
                .locationCity(city)
                .swapEnabled(type != ListingType.DOCUMENT && swapEnabled)
                // An unrecognised or absent method falls back to NONE rather than failing the
                // post: a seller who has written a good listing should not lose it to a bad
                // enum name, and NONE is the safe reading (nothing is promised to be shipped).
                .shippingMethod(type == ListingType.DOCUMENT ? ShippingMethod.DIGITAL : resolveShipping(ShippingMethod.parse(shippingMethod), type))
                // Postage cannot be negative, and a blank field means free.
                .shippingPrice(type != ListingType.DOCUMENT && shippingPrice != null && shippingPrice.compareTo(BigDecimal.ZERO) > 0
                        ? shippingPrice : BigDecimal.ZERO)
                // Only meaningful for EVENT listings; parseEventStart returns null for the
                // blank strings every other category's create form sends.
                .eventStartsAt(type == ListingType.EVENT ? parseEventStart(eventStartsAt) : null)
                .eventVenue(type == ListingType.EVENT ? blankToNull(eventVenue) : null)
                // The door. Null capacity means uncapped, which is what an organiser who
                // leaves the field empty means — not zero, which would sell nothing.
                .eventCapacity(type == ListingType.EVENT ? parseCapacity(eventCapacity) : null)
                .salesOpenAt(type == ListingType.EVENT ? parseEventStart(salesOpenAt) : null)
                .salesCloseAt(type == ListingType.EVENT ? parseEventStart(salesCloseAt) : null)
                // Where the bags are headed, and how much weight is on offer. Blank capacity
                // means uncapped, same convention as eventCapacity — a seller who left it
                // empty hasn't said "no space", they just haven't stated a limit.
                .destinationCity(type == ListingType.LUGGAGE ? blankToNull(destinationCity) : null)
                .luggageCapacityKg(type == ListingType.LUGGAGE ? parseCapacity(luggageCapacityKg) : null)
                // Deposit, agent fee and bills only mean anything on a RENTAL listing. A
                // negative amount is nonsense a form control shouldn't produce, but is
                // defended against anyway rather than trusted from the wire.
                .depositAmount(type == ListingType.RENTAL ? positiveOrNull(depositAmount) : null)
                .agentFeeAmount(type == ListingType.RENTAL ? positiveOrNull(agentFeeAmount) : null)
                .billsAmount(type == ListingType.RENTAL ? positiveOrNull(billsAmount) : null)
                // Derived from the fee amount rather than trusted as its own input, so the
                // boolean other code already reads can never disagree with the number this
                // form actually collected.
                .agentFee(type == ListingType.RENTAL
                        ? positiveOrNull(agentFeeAmount) != null
                        : agentFee)
                .payOnPlatform(type == ListingType.RENTAL && payOnPlatform)
                .checkoutFields(blankToNull(checkoutFields))
                .meta(meta)
                .mediaUrls(mediaUrlsCsv)
                .build();
        // A service listing with a menu headlines its cheapest service ("from 30 PLN"), so the
        // price on cards and in search is one a buyer can actually book.
        if (ServiceMenu.SERVICE_TYPES.contains(type)) {
            ServiceMenu.lowestPrice(meta).ifPresent(listing::setPrice);
        }

        // Fraud screening: counterfeit wording, high-risk items from new sellers, or prices far
        // below the market are held for a moderator instead of going live.
        java.util.Optional<String> risk = listingRisk.assess(seller.getId(), listing.getTitle(),
                listing.getDescription(), listing.getPrice(), listing.getCurrency());
        if (risk.isPresent()) listing.setStatus(ListingStatus.PENDING_REVIEW);
        Listing saved = listingRepository.save(listing);
        if (risk.isPresent()) {
            trust.hold(saved, risk.get());
            return enrichDto(saved);
        }
        notifyFollowersOfNewListing(seller, saved);
        algoliaIndexService.indexListing(saved);
        return enrichDto(saved);
    }

    /**
     * Parses the event start time submitted by the create form.
     *
     * <p>Lenient on purpose. The field arrives as a multipart form value, so an EVENT listing
     * posted without a date sends an empty string rather than omitting the field, and an
     * {@code <input type="datetime-local">} sends {@code 2026-09-14T19:30} with no seconds.
     * Neither should fail the whole listing — an event with no published start time is still a
     * usable listing, it just prints "Date TBC" on its tickets.
     *
     * @return the parsed timestamp, or null if absent or unparseable
     */
    private LocalDateTime parseEventStart(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return LocalDateTime.parse(raw.trim());
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Picks the shipping method to store when the seller's choice did not survive the wire.
     *
     * <p>A physical thing with no stated method defaults to PICKUP — the one method that is
     * always available and costs nobody anything — while services default to NONE, since
     * there is nothing to send. Guessing COURIER here would silently promise a delivery the
     * seller never offered.
     */
    private ShippingMethod resolveShipping(ShippingMethod chosen, ListingType type) {
        if (chosen != null) return chosen;
        return SHIPPABLE_TYPES.contains(type) ? ShippingMethod.PICKUP : ShippingMethod.NONE;
    }

    /**
     * Parses a capacity field.
     *
     * <p>Blank means uncapped and returns null — an organiser who left the box empty has not
     * said "nobody may come". A negative number is nonsense and is treated the same way,
     * rather than being stored and quietly making the event unbuyable forever. Zero is kept:
     * it is a real and different statement, and EventAvailabilityService reports it as
     * NOT_ON_SALE rather than as a sell-out.
     */
    private Integer parseCapacity(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            int value = Integer.parseInt(raw.trim());
            return value < 0 ? null : value;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** Treats a blank form field as absent, so empty strings don't reach the database. */
    private String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    /**
     * Null or a negative amount both mean "not stated" for an optional money field like a
     * deposit or an agent fee — a negative number is not a real answer a form control should
     * produce, and storing it would make {@code agentFee} (derived from whether the fee
     * amount is present) claim a fee applies when the number behind it is nonsense.
     */
    private BigDecimal positiveOrNull(BigDecimal value) {
        return value != null && value.compareTo(BigDecimal.ZERO) > 0 ? value : null;
    }

    private void notifyFollowersOfNewListing(User seller, Listing saved) {
        try {
            String sellerId = seller.getId().toString();
            List<String> followerIds = jdbcTemplate.queryForList(
                    "SELECT follower_id FROM follows WHERE following_id = ?", String.class, sellerId);
            if (!followerIds.isEmpty()) {
                // Handle first: a listing card is public, and the seller's legal name is not
                // the thing to lead with. displayName() already falls back to the full name.
                String sellerName = seller.displayName();
                List<Notification> notifs = followerIds.stream().map(fid -> {
                    try {
                        return Notification.builder()
                                .userId(UUID.fromString(fid))
                                .title(sellerName + " listed something new")
                                .message(saved.getTitle())
                                .notificationType("LISTING")
                                .referenceId(saved.getId())
                                .build();
                    } catch (Exception e) { return null; }
                }).filter(Objects::nonNull).collect(Collectors.toList());
                notificationRepository.saveAll(notifs);
            }
        } catch (Exception ignored) {
        }
    }

    public ListingDto update(UUID id, String title, String description, BigDecimal price,
                              boolean negotiable, String city, String meta, String status,
                              Boolean swapEnabled, String shippingMethod, BigDecimal shippingPrice,
                              String eventCapacity, String salesOpenAt, String salesCloseAt,
                              String checkoutFields, String destinationCity, String luggageCapacityKg,
                              BigDecimal depositAmount, BigDecimal agentFeeAmount,
                              BigDecimal billsAmount, Boolean payOnPlatform) {
        String email = SecurityContextHolder.getContext().getAuthentication().getName();
        User seller = userRepository.findByEmail(email)
                .orElseThrow(() -> new RuntimeException("User not found"));

        Listing listing = listingRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Listing not found"));

        if (!listing.getSellerId().equals(seller.getId())) {
            throw new RuntimeException("You don't own this listing");
        }

        sellerSafety.requireActive(listing.getSellerId());
        // Turning a free listing into a paid one (or switching a rental to in-app payment)
        // needs payouts just like listing it paid in the first place.
        if (payoutGate != null) {
            BigDecimal nextPrice = price != null ? price : listing.getPrice();
            boolean nextPayOnPlatform = payOnPlatform != null ? payOnPlatform : listing.isPayOnPlatform();
            if (com.hustleup.marketplace.payments.service.PayoutGate.takesPayment(listing.getListingType(), nextPrice, nextPayOnPlatform)
                    && !com.hustleup.marketplace.payments.service.PayoutGate.takesPayment(listing.getListingType(), listing.getPrice(), listing.isPayOnPlatform())) {
                payoutGate.requireForListing(seller.getId(), listing.getListingType(), nextPrice, nextPayOnPlatform);
            }
        }
        if (title != null) listing.setTitle(title);
        if (description != null) listing.setDescription(description);
        if (price != null) listing.setPrice(price);
        listing.setNegotiable(negotiable);
        if (city != null) listing.setLocationCity(city);
        if (meta != null) listing.setMeta(meta);
        // Same rule as at creation: a menu sets the headline price, whatever the form sent.
        if (ServiceMenu.SERVICE_TYPES.contains(listing.getListingType())) {
            ServiceMenu.lowestPrice(listing.getMeta()).ifPresent(listing::setPrice);
        }
        if (status != null) {
            // Review and removal belong to moderators: a seller can neither publish a held
            // listing nor resurrect a removed one, and can only move between their own states.
            ListingStatus wanted;
            try { wanted = ListingStatus.valueOf(status); }
            catch (IllegalArgumentException e) { throw new RuntimeException("Unknown status " + status); }
            if (listing.getStatus() == ListingStatus.PENDING_REVIEW || listing.getStatus() == ListingStatus.REMOVED) {
                if (wanted != listing.getStatus() && wanted != ListingStatus.DELETED)
                    throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,
                            listing.getStatus() == ListingStatus.REMOVED ? "This listing was removed by our team and cannot be republished."
                                    : "This listing is being reviewed by our team and will go live once approved.");
            } else if (wanted == ListingStatus.PENDING_REVIEW || wanted == ListingStatus.REMOVED) {
                throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "Invalid status");
            }
            listing.setStatus(wanted);
        }
        // A live listing edited into something risky (a new title, a slashed price) is
        // screened again, so a bait-and-switch cannot skip the checks it passed at creation.
        boolean contentChanged = title != null || description != null || price != null;
        if (contentChanged && listing.getStatus() == ListingStatus.ACTIVE) {
            listingRisk.assess(seller.getId(), listing.getTitle(), listing.getDescription(), listing.getPrice(), listing.getCurrency())
                    .ifPresent(reason -> trust.hold(listing, reason));
        }
        if (swapEnabled != null) listing.setSwapEnabled(swapEnabled);
        // Only overwrite on a method the enum actually knows — a typo should leave the
        // seller's existing delivery terms alone rather than blanking them.
        ShippingMethod method = ShippingMethod.parse(shippingMethod);
        if (method != null) listing.setShippingMethod(method);
        if (shippingPrice != null && shippingPrice.compareTo(BigDecimal.ZERO) >= 0) {
            listing.setShippingPrice(shippingPrice);
        }
        // Only written when the caller actually sent the key. An organiser editing the price
        // from the dashboard sends neither, and must not have their capacity wiped for it.
        if (eventCapacity != null) listing.setEventCapacity(parseCapacity(eventCapacity));
        if (salesOpenAt != null) listing.setSalesOpenAt(parseEventStart(salesOpenAt));
        if (salesCloseAt != null) listing.setSalesCloseAt(parseEventStart(salesCloseAt));
        // Absent means "leave alone"; an empty string is a real instruction to clear them.
        if (checkoutFields != null) listing.setCheckoutFields(blankToNull(checkoutFields));

        // Same "absent means leave alone, blank/zero is a real instruction to clear it"
        // contract as the EVENT fields above, for the LUGGAGE- and RENTAL-only fields.
        if (destinationCity != null) listing.setDestinationCity(blankToNull(destinationCity));
        if (luggageCapacityKg != null) listing.setLuggageCapacityKg(parseCapacity(luggageCapacityKg));
        if (depositAmount != null) listing.setDepositAmount(positiveOrNull(depositAmount));
        if (agentFeeAmount != null) {
            BigDecimal fee = positiveOrNull(agentFeeAmount);
            listing.setAgentFeeAmount(fee);
            // Derived, same as at creation — the boolean can never disagree with the number.
            listing.setAgentFee(fee != null);
        }
        if (billsAmount != null) listing.setBillsAmount(positiveOrNull(billsAmount));
        if (payOnPlatform != null) listing.setPayOnPlatform(payOnPlatform);

        if (listing.getListingType() == ListingType.DOCUMENT) {
            if (listing.getPrice() == null || listing.getPrice().signum() <= 0)
                throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "Document listings require a price above zero");
            listing.setShippingMethod(ShippingMethod.DIGITAL);
            listing.setShippingPrice(BigDecimal.ZERO);
            listing.setNegotiable(false);
            listing.setSwapEnabled(false);
        }
        Listing saved = listingRepository.save(listing);
        algoliaIndexService.indexListing(saved);
        return enrichDto(saved);
    }

    /**
     * Moves a listing to another category — the fix for a barber whose haircut went up under
     * Goods and so was sold with a cart, a Buy Now button and delivery terms.
     *
     * <p>Only between the simple categories. Events, luggage and rentals each need fields of
     * their own that this edit never collected, so switching into or out of them would leave
     * a listing half-formed. Delivery is reset to the new category's honest default: a
     * haircut is never posted, and a product moved out of services can always be collected.
     */
    public void changeCategory(UUID id, String listingType) {
        ListingType wanted;
        try { wanted = ListingType.valueOf(listingType); }
        catch (IllegalArgumentException e) {
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "Unknown category");
        }
        String email = SecurityContextHolder.getContext().getAuthentication().getName();
        User seller = userRepository.findByEmail(email)
                .orElseThrow(() -> new RuntimeException("User not found"));
        Listing listing = listingRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Listing not found"));
        if (!listing.getSellerId().equals(seller.getId())) {
            throw new RuntimeException("You don't own this listing");
        }
        if (listing.getListingType() == wanted) return;
        if (!SWITCHABLE_TYPES.contains(wanted) || !SWITCHABLE_TYPES.contains(listing.getListingType())) {
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST,
                    "Events, luggage and rentals can't be moved to another category. Post a new listing instead.");
        }
        sellerSafety.requireActive(listing.getSellerId());
        listing.setListingType(wanted);
        listing.setShippingMethod(resolveShipping(null, wanted));
        listing.setShippingPrice(BigDecimal.ZERO);
        listingRepository.save(listing);
    }

    private static final java.util.Set<ListingType> SWITCHABLE_TYPES = java.util.Set.of(
            ListingType.GOODS, ListingType.FASHION, ListingType.FOOD, ListingType.HAIR_BEAUTY, ListingType.SKILL);

    public List<ListingDto> getMyListings() {
        String email = SecurityContextHolder.getContext().getAuthentication().getName();
        User seller = userRepository.findByEmail(email)
                .orElseThrow(() -> new RuntimeException("User not found"));
        return enrichAll(listingRepository.findBySellerId(seller.getId()), false);
    }

    public void delete(UUID id) {
        String email = SecurityContextHolder.getContext().getAuthentication().getName();
        User seller = userRepository.findByEmail(email)
                .orElseThrow(() -> new RuntimeException("User not found"));
        
        Listing listing = listingRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Listing not found"));

        if (!listing.getSellerId().equals(seller.getId())) {
            throw new RuntimeException("You don't own this listing");
        }

        listingRepository.deleteById(id);
        algoliaIndexService.deleteListing(id.toString());
    }

    /** What every card needs about a seller — looked up once per seller per request. */
    private record SellerCard(String name, boolean premium, String avatarUrl, boolean verified,
                              double avgRating, int reviewCount, boolean suspended) {}

    private SellerCard sellerCard(java.util.UUID sellerId) {
        String name = null, avatar = null;
        boolean premium = false, verified = false;
        double avg = 0.0;
        int reviews = 0;
        try {
            var seller = userRepository.findById(sellerId).orElse(null);
            if (seller != null) {
                name = seller.displayName();
                premium = premiumAccess.isPremium(seller.getId());
                avatar = seller.getAvatarUrl() != null ? fileStorageService.refreshUrl(seller.getAvatarUrl()) : null;
                verified = seller.isIdVerified();
            }
            Double a = reviewRepository.averageRatingForUser(sellerId);
            avg = a != null ? a : 0.0;
            reviews = (int) reviewRepository.countByReviewedId(sellerId);
        } catch (Exception ignored) {
            // A failed lookup costs the card its seller details, not the whole page.
        }
        return new SellerCard(name, premium, avatar, verified, avg, reviews, sellerSafety.suspended(sellerId));
    }

    /** Load seller details, ratings and safety in batches rather than several queries per seller. */
    private Map<UUID, SellerCard> sellerCards(Collection<Listing> listings) {
        List<UUID> ids = listings.stream().map(Listing::getSellerId).filter(Objects::nonNull).distinct().toList();
        Map<UUID, SellerCard> cards = new HashMap<>();
        // Bound the IN clauses so collections with many sellers work on all supported databases.
        for (int start = 0; start < ids.size(); start += 500) {
            List<UUID> batch = ids.subList(start, Math.min(start + 500, ids.size()));
            try {
                Map<UUID, User> users = new HashMap<>();
                userRepository.findAllById(batch).forEach(user -> users.put(user.getId(), user));
                Map<UUID, Object[]> ratings = new HashMap<>();
                for (Object[] row : reviewRepository.ratingTotalsForUsers(batch)) ratings.put((UUID) row[0], row);
                Set<UUID> premium = premiumAccess.premiumAmong(batch);
                Set<UUID> suspended = sellerSafety.suspendedAmong(batch);
                for (UUID id : batch) {
                    User user = users.get(id);
                    Object[] rating = ratings.get(id);
                    String avatar = user != null && user.getAvatarUrl() != null
                            ? fileStorageService.refreshUrl(user.getAvatarUrl()) : null;
                    cards.put(id, new SellerCard(user == null ? null : user.displayName(),
                            user != null && premium.contains(id), avatar, user != null && user.isIdVerified(),
                            rating == null || rating[1] == null ? 0.0 : ((Number) rating[1]).doubleValue(),
                            rating == null ? 0 : ((Number) rating[2]).intValue(), suspended.contains(id)));
                }
            } catch (Exception batchFailure) {
                // Preserve the existing per-seller fallback, including its safety checks.
                for (UUID id : batch) cards.put(id, sellerCard(id));
            }
        }
        return cards;
    }

    private List<ListingDto> enrichAll(java.util.Collection<Listing> listings) {
        return enrichAll(listings, true);
    }

    /** {@code hideSuspended=false} for a seller's own list, which they still see while suspended. */
    private List<ListingDto> enrichAll(java.util.Collection<Listing> listings, boolean hideSuspended) {
        Map<UUID, SellerCard> sellers = sellerCards(listings);
        return listings.stream()
                .filter(l -> !(sellers.computeIfAbsent(l.getSellerId(), this::sellerCard).suspended() && hideSuspended))
                .map(l -> enrichDto(l, sellers.get(l.getSellerId())))
                .collect(Collectors.toList());
    }

    private ListingDto enrichDto(Listing listing) {
        return enrichDto(listing, sellerCard(listing.getSellerId()));
    }

    private ListingDto enrichDto(Listing listing, SellerCard seller) {
        ListingDto dto = ListingDto.fromEntity(listing, fileStorageService::refreshUrl);
        if (seller != null) {
            if (seller.name() != null) dto.setSellerName(seller.name());
            dto.setSellerPremium(seller.premium());
            dto.setSellerAvatarUrl(seller.avatarUrl());
            dto.setSellerVerified(seller.verified());
            dto.setAvgRating(seller.avgRating());
            dto.setReviewCount(seller.reviewCount());
        } else {
            dto.setAvgRating(0.0);
            dto.setReviewCount(0);
        }

        // The door, for events. Computed here rather than on the client so the listing page,
        // the card and the checkout are all reading the same number — a "3 left" that the
        // browser worked out for itself is a "3 left" the purchase path can contradict.
        //
        // Best-effort like the block above: a counting failure should cost this listing its
        // seat count, not its whole page.
        if (listing.getListingType() == ListingType.EVENT) {
            try {
                var door = eventAvailabilityService.read(listing);
                dto.setTicketsSold(door.sold());
                dto.setTicketsRemaining(door.remaining());
                dto.setSalesState(door.state().name());
                dto.setSalesMessage(door.reason());
            } catch (Exception ignored) {
                // Leaves the fields null, which the client reads as "unknown" and falls back
                // to simply offering the buy button — the server still refuses an oversell.
            }
        }

        // Remaining carrying weight, for the same reason the door count above is computed
        // here rather than on the client: the listing page and the purchase path must read
        // the same number, or the page advertises kg the checkout then refuses to sell.
        if (listing.getListingType() == ListingType.LUGGAGE) {
            try {
                var space = luggageAvailabilityService.read(listing);
                dto.setLuggageKgSold(space.soldKg());
                dto.setLuggageKgRemaining(space.remainingKg());
            } catch (Exception ignored) {
                // Leaves the fields null — the client falls back to offering the buy button,
                // and the server still refuses a purchase that would oversell the bags.
            }
        }
        return dto;
    }

    public List<ListingDto> getRecommended() {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken) {
            return getAll(null, null, null, null, null);
        }
        String email = authentication.getName();

        User viewer = userRepository.findByEmail(email).orElse(null);
        if (viewer == null) return getAll(null, null, null, null, null);

        String viewerId = viewer.getId().toString();
        String viewerCity = viewer.getCity() != null ? viewer.getCity().trim().toLowerCase() : "";

        Set<String> following;
        try {
            following = new HashSet<>(jdbcTemplate.queryForList(
                    "SELECT following_id FROM follows WHERE follower_id = ?",
                    String.class, viewerId));
        } catch (Exception e) {
            following = Collections.emptySet();
        }

        final Set<String> followingIds = following;
        final String city = viewerCity;

        List<Listing> active = listingRepository.findWithFilters(null, null, null, null, null);
        long nowMs = System.currentTimeMillis();

        record Scored(Listing listing, double score) {}

        Map<UUID, SellerCard> sellers = sellerCards(active);
        List<ListingDto> result = active.stream()
                .filter(l -> !sellers.computeIfAbsent(l.getSellerId(), this::sellerCard).suspended())
                .map(l -> {
                    double rec  = listingRecency(l, nowMs);
                    double qual = listingQuality(sellers.get(l.getSellerId()));
                    double fol  = followingIds.contains(l.getSellerId().toString()) ? 60.0 : 0.0;
                    double loc  = (!city.isEmpty() && city.equals(
                            l.getLocationCity() != null ? l.getLocationCity().trim().toLowerCase() : ""))
                            ? 25.0 : 0.0;
                    return new Scored(l, rec + qual + fol + loc);
                })
                .sorted(Comparator.comparingDouble(Scored::score).reversed())
                .map(s -> enrichDto(s.listing(), sellers.get(s.listing().getSellerId())))
                .collect(Collectors.toList());

        return result;
    }

    private double listingRecency(Listing l, long nowMs) {
        if (l.getCreatedAt() == null) return 0.0;
        double ageDays = (nowMs - l.getCreatedAt().toInstant(ZoneOffset.UTC).toEpochMilli()) / 86_400_000.0;
        return 80.0 * Math.exp(-0.09 * ageDays);
    }

    private double listingQuality(SellerCard seller) {
        if (seller == null || seller.reviewCount() == 0) return 0.0;
        return Math.min(seller.avgRating() * seller.reviewCount() * 1.5, 45.0);
    }
}
