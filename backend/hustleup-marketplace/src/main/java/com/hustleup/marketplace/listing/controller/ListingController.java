/**
 * REST controller that exposes the listing API for the HustleUp marketplace.
 */
package com.hustleup.marketplace.listing.controller;

import com.hustleup.marketplace.listing.dto.ListingDto;
import com.hustleup.marketplace.listing.model.Listing;
import com.hustleup.marketplace.listing.model.ListingType;
import com.hustleup.marketplace.listing.model.SavedListing;
import com.hustleup.marketplace.listing.repository.ListingRepository;
import com.hustleup.marketplace.listing.repository.SavedListingRepository;
import com.hustleup.marketplace.listing.service.ListingService;
import com.hustleup.common.model.User;
import com.hustleup.common.repository.UserRepository;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.math.BigDecimal;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/listings")
public class ListingController {

    private final ListingService listingService;
    private final com.hustleup.marketplace.safety.SellerSafetyService sellerSafety;
    private final ListingRepository listingRepository;
    private final SavedListingRepository savedListingRepository;
    private final UserRepository userRepository;

    public ListingController(ListingService listingService, ListingRepository listingRepository,
                              SavedListingRepository savedListingRepository, UserRepository userRepository,
                              com.hustleup.marketplace.safety.SellerSafetyService sellerSafety) {
        this.sellerSafety = sellerSafety;
        this.listingService = listingService;
        this.listingRepository = listingRepository;
        this.savedListingRepository = savedListingRepository;
        this.userRepository = userRepository;
    }

    @GetMapping
    public ResponseEntity<List<ListingDto>> browse(
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String type,
            @RequestParam(required = false) String city,
            @RequestParam(required = false) BigDecimal maxPrice,
            @RequestParam(required = false) Boolean negotiable,
            @RequestParam(required = false, defaultValue = "latest") String sort) {
        ListingType listingType = type != null ? ListingType.valueOf(type) : null;
        return ResponseEntity.ok(withSavedFlag(listingService.getAll(q, listingType, city, maxPrice, negotiable, sort)));
    }

    @GetMapping("/recommended")
    public ResponseEntity<List<ListingDto>> recommended() {
        return ResponseEntity.ok(withSavedFlag(listingService.getRecommended()));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ListingDto> getById(@PathVariable UUID id) {
        List<ListingDto> enriched = withSavedFlag(new java.util.ArrayList<>(List.of(listingService.getById(id))));
        return ResponseEntity.ok(enriched.get(0));
    }

    @PostMapping
    // Creating a listing IS selling, so it takes the same gate as editing, deleting and
    // payouts. It was only `isAuthenticated()` — an oversight that mattered little while the
    // SELLER role was handed out at signup, and matters now that selling is what a
    // subscription buys: without this, anyone could list for free and only discover the gate
    // when they tried to edit or get paid.
    @PreAuthorize("@premiumAccess.canSell(authentication)")
    public ResponseEntity<ListingDto> create(
            @RequestParam String title,
            @RequestParam(required = false) String description,
            @RequestParam String listingType,
            @RequestParam BigDecimal price,
            @RequestParam(required = false) String currency,
            @RequestParam(defaultValue = "false") boolean negotiable,
            @RequestParam(required = false) String city,
            @RequestParam(defaultValue = "false") boolean agentFee,
            @RequestParam(defaultValue = "false") boolean swapEnabled,
            // How the seller sends this, and what they charge to send it. Optional on the
            // wire so older clients still post successfully; the service defaults a missing
            // or unrecognised method to NONE rather than rejecting the whole listing.
            @RequestParam(required = false) String shippingMethod,
            @RequestParam(required = false) BigDecimal shippingPrice,
            // EVENT listings only. ISO-8601 local datetime (e.g. 2026-09-14T19:30). Sent blank
            // by the create form for every other category, so it is parsed leniently in the
            // service rather than bound as a LocalDateTime here — a stray empty string from a
            // form field should not turn into a 400.
            @RequestParam(required = false) String eventStartsAt,
            @RequestParam(required = false) String eventVenue,
            // EVENT capacity and sales window. Strings for the same reason eventStartsAt is:
            // a form that leaves them blank sends "" rather than omitting them, and an empty
            // string bound to Integer/LocalDateTime is a 400 the seller cannot interpret.
            @RequestParam(required = false) String eventCapacity,
            @RequestParam(required = false) String salesOpenAt,
            @RequestParam(required = false) String salesCloseAt,
            // Newline-separated prompts the buyer answers at checkout, in the seller's words.
            @RequestParam(required = false) String checkoutFields,
            @RequestParam(required = false) String meta,
            @RequestParam(required = false) List<MultipartFile> images,
            // LUGGAGE only. Where the bags are headed, and how much weight is on offer —
            // capacity is a string for the same reason eventCapacity is: a blank field from
            // every other category must not become a 400.
            @RequestParam(required = false) String destinationCity,
            @RequestParam(required = false) String luggageCapacityKg,
            // RENTAL only. Deposit, the letting-agent fee itself (not just whether one
            // applies), and an informational monthly bills estimate.
            @RequestParam(required = false) BigDecimal depositAmount,
            @RequestParam(required = false) BigDecimal agentFeeAmount,
            @RequestParam(required = false) BigDecimal billsAmount,
            // RENTAL only. False (the default) keeps the listing in the standard enquiry/
            // negotiation flow; true lets the agent take payment immediately at booking.
            @RequestParam(defaultValue = "false") boolean payOnPlatform,
            @RequestParam(required = false) MultipartFile documentFile) {
        return ResponseEntity.ok(listingService.create(title, description, listingType,
                price, currency, negotiable, city, agentFee, swapEnabled,
                shippingMethod, shippingPrice, eventStartsAt, eventVenue,
                eventCapacity, salesOpenAt, salesCloseAt, checkoutFields, meta, images,
                destinationCity, luggageCapacityKg, depositAmount, agentFeeAmount,
                billsAmount, payOnPlatform, documentFile));
    }

    // JSON body (not @RequestParam/form fields) — matches how the dashboard's price/negotiable
    // edit and every other partial-update endpoint in this app (bookings, availability, etc.)
    // actually send data. Only include the keys you want to change; "negotiable" always applies
    // since it's a primitive on the entity (mirrors ListingService.update's existing contract).
    @PatchMapping("/{id}")
    @PreAuthorize("@premiumAccess.canSell(authentication)")
    public ResponseEntity<ListingDto> update(@PathVariable UUID id, @RequestBody Map<String, Object> body) {
        String title = (String) body.get("title");
        String description = (String) body.get("description");
        BigDecimal price = body.get("price") != null ? new BigDecimal(body.get("price").toString()) : null;
        boolean negotiable = Boolean.TRUE.equals(body.get("negotiable"));
        String city = (String) body.get("city");
        String meta = (String) body.get("meta");
        String status = (String) body.get("status");
        // Tri-state on purpose: absent means "leave as-is", so toggling swap mode doesn't
        // require the caller to resend every other field.
        Boolean swapEnabled = body.get("swapEnabled") != null
                ? Boolean.valueOf(Boolean.TRUE.equals(body.get("swapEnabled")))
                : null;
        // Same tri-state rule: a seller editing their price must not silently reset how
        // they ship just because the edit form did not resend those keys.
        String shippingMethod = (String) body.get("shippingMethod");
        BigDecimal shippingPrice = body.get("shippingPrice") != null
                ? new BigDecimal(body.get("shippingPrice").toString())
                : null;
        // Absent keys leave the door alone — an organiser editing the price must not silently
        // uncap their event or reopen sales they closed.
        String eventCapacity = body.get("eventCapacity") != null ? String.valueOf(body.get("eventCapacity")) : null;
        String salesOpenAt = (String) body.get("salesOpenAt");
        String salesCloseAt = (String) body.get("salesCloseAt");
        // Same absent-means-leave-alone contract as the fields above, for the LUGGAGE- and
        // RENTAL-only ones.
        String destinationCity = (String) body.get("destinationCity");
        String luggageCapacityKg = body.get("luggageCapacityKg") != null
                ? String.valueOf(body.get("luggageCapacityKg")) : null;
        BigDecimal depositAmount = body.get("depositAmount") != null
                ? new BigDecimal(body.get("depositAmount").toString()) : null;
        BigDecimal agentFeeAmount = body.get("agentFeeAmount") != null
                ? new BigDecimal(body.get("agentFeeAmount").toString()) : null;
        BigDecimal billsAmount = body.get("billsAmount") != null
                ? new BigDecimal(body.get("billsAmount").toString()) : null;
        Boolean payOnPlatform = body.get("payOnPlatform") != null
                ? Boolean.valueOf(Boolean.TRUE.equals(body.get("payOnPlatform"))) : null;
        // Category first, so the menu/price rules in update() apply to the category the
        // listing is moving into rather than the one it is leaving.
        if (body.get("listingType") instanceof String listingType && !listingType.isBlank()) {
            listingService.changeCategory(id, listingType);
        }
        return ResponseEntity.ok(listingService.update(id, title, description, price, negotiable, city,
                meta, status, swapEnabled, shippingMethod, shippingPrice,
                eventCapacity, salesOpenAt, salesCloseAt, (String) body.get("checkoutFields"),
                destinationCity, luggageCapacityKg, depositAmount, agentFeeAmount,
                billsAmount, payOnPlatform));
    }

    @GetMapping("/user/{userId}")
    public ResponseEntity<List<ListingDto>> getByUser(@PathVariable UUID userId) {
        return ResponseEntity.ok(listingService.getByUser(userId));
    }

    @GetMapping("/my")
    @PreAuthorize("@premiumAccess.canSell(authentication)")
    public ResponseEntity<List<ListingDto>> myListings() {
        return ResponseEntity.ok(listingService.getMyListings());
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("@premiumAccess.canSell(authentication)")
    public ResponseEntity<?> delete(@PathVariable UUID id) {
        listingService.delete(id);
        return ResponseEntity.ok().build();
    }

    /**
     * Saves/bookmarks a listing for the authenticated user. Idempotent — saving an
     * already-saved listing is a no-op, matching the post-save endpoint's contract.
     */
    @PostMapping("/{id}/save")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> saveListing(@PathVariable UUID id) {
        User currentUser = requireCurrentUser();
        if (!savedListingRepository.existsByUserIdAndListingId(currentUser.getId(), id)) {
            Listing listing = listingRepository.findById(id)
                    .orElseThrow(() -> new RuntimeException("Listing not found"));
            SavedListing saved = new SavedListing();
            saved.setUserId(currentUser.getId());
            saved.setListing(listing);
            savedListingRepository.save(saved);
        }
        return ResponseEntity.ok(Map.of("saved", true));
    }

    /** Removes the current user's save/bookmark from a listing. Idempotent. */
    @DeleteMapping("/{id}/save")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> unsaveListing(@PathVariable UUID id) {
        User currentUser = requireCurrentUser();
        savedListingRepository.findByUserIdAndListingId(currentUser.getId(), id)
                .ifPresent(savedListingRepository::delete);
        return ResponseEntity.ok(Map.of("saved", false));
    }

    /** Every listing the current user has saved, most recently saved first. */
    @GetMapping("/saved/me")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<List<ListingDto>> mySavedListings() {
        User currentUser = requireCurrentUser();
        List<Listing> listings = savedListingRepository.findByUserId(currentUser.getId()).stream()
                .sorted(Comparator.comparing(SavedListing::getCreatedAt).reversed())
                .map(SavedListing::getListing)
                .filter(l -> !sellerSafety.suspended(l.getSellerId()))
                .toList();
        List<ListingDto> dtos = listings.stream().map(ListingDto::fromEntity).collect(Collectors.toList());
        dtos.forEach(dto -> dto.setSavedByCurrentUser(true));
        return ResponseEntity.ok(dtos);
    }

    // ── Private helpers ───────────────────────────────────────────────────────

    /**
     * Sets {@code savedByCurrentUser} on every DTO in the list via a single batch query
     * (avoids one query per card when browsing a grid of listings). No-op (leaves the
     * default {@code false}) for anonymous viewers.
     */
    private List<ListingDto> withSavedFlag(List<ListingDto> dtos) {
        Optional<User> currentUser = getCurrentUser();
        if (currentUser.isEmpty() || dtos.isEmpty()) return dtos;

        List<UUID> ids = dtos.stream().map(ListingDto::getId).toList();
        Map<UUID, Boolean> savedMap = new HashMap<>();
        savedListingRepository.findByUserIdAndListingIdIn(currentUser.get().getId(), ids)
                .forEach(sl -> savedMap.put(sl.getListing().getId(), true));

        dtos.forEach(dto -> dto.setSavedByCurrentUser(savedMap.getOrDefault(dto.getId(), false)));
        return dtos;
    }

    private User requireCurrentUser() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken) {
            throw new AccessDeniedException("Not authenticated");
        }
        return userRepository.findByEmail(authentication.getName())
                .orElseThrow(() -> new RuntimeException("User not found: " + authentication.getName()));
    }

    private Optional<User> getCurrentUser() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken) {
            return Optional.empty();
        }
        return userRepository.findByEmail(authentication.getName());
    }
}
