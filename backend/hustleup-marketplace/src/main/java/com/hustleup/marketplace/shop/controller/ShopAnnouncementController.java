package com.hustleup.marketplace.shop.controller;

import com.hustleup.common.model.Notification;
import com.hustleup.common.model.User;
import com.hustleup.common.repository.NotificationRepository;
import com.hustleup.common.repository.UserRepository;
import com.hustleup.marketplace.shop.model.Shop;
import com.hustleup.marketplace.shop.model.ShopAnnouncement;
import com.hustleup.marketplace.shop.repository.ShopAnnouncementRepository;
import com.hustleup.marketplace.shop.repository.ShopRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Shop announcements: short updates an owner posts to their storefront ("Back in stock on
 * Friday", "Closed for the holidays"). Anyone can read a shop's latest; only the owner can
 * post or delete. Posting tells the owner's followers, which is who liked the shop, since
 * liking a shop follows its owner.
 */
@Slf4j
@RestController
@RequestMapping("/api/v1/shops/{idOrSlug}/announcements")
@RequiredArgsConstructor
public class ShopAnnouncementController {

    static final int MAX_LENGTH = 500;
    /** Followers get a notification for each one, so a shop cannot post more than this a day. */
    static final int DAILY_LIMIT = 5;
    public static final String NOTIFICATION_TYPE = "SHOP_ANNOUNCEMENT";

    private final ShopRepository shops;
    private final ShopAnnouncementRepository announcements;
    private final UserRepository users;
    private final NotificationRepository notifications;
    private final com.hustleup.marketplace.safety.SellerSafetyService sellerSafety;
    private final JdbcTemplate jdbc;

    public record AnnouncementDto(UUID id, String message, LocalDateTime createdAt) {
        static AnnouncementDto from(ShopAnnouncement a) { return new AnnouncementDto(a.getId(), a.getMessage(), a.getCreatedAt()); }
    }

    @GetMapping
    public List<AnnouncementDto> list(@PathVariable String idOrSlug) {
        Shop shop = requireShop(idOrSlug);
        return announcements.findTop10ByShopIdOrderByCreatedAtDesc(shop.getId()).stream().map(AnnouncementDto::from).toList();
    }

    @PostMapping
    @Transactional
    public ResponseEntity<AnnouncementDto> post(@PathVariable String idOrSlug, @RequestBody Map<String, Object> body) {
        Shop shop = requireOwned(idOrSlug);
        String message = body == null || body.get("message") == null ? "" : String.valueOf(body.get("message")).trim();
        if (message.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Write your announcement first.");
        if (message.length() > MAX_LENGTH)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Keep it under " + MAX_LENGTH + " characters.");
        if (announcements.countByShopIdAndCreatedAtAfter(shop.getId(), LocalDateTime.now().minusDays(1)) >= DAILY_LIMIT)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "You can post " + DAILY_LIMIT + " announcements a day. Try again tomorrow.");

        ShopAnnouncement saved = announcements.save(ShopAnnouncement.builder()
                .shopId(shop.getId()).ownerId(shop.getOwnerId()).message(message).build());
        notifyFollowers(shop, message);
        return ResponseEntity.status(HttpStatus.CREATED).body(AnnouncementDto.from(saved));
    }

    @DeleteMapping("/{announcementId}")
    @Transactional
    public ResponseEntity<Void> delete(@PathVariable String idOrSlug, @PathVariable UUID announcementId) {
        Shop shop = requireOwned(idOrSlug);
        ShopAnnouncement a = announcements.findById(announcementId)
                .filter(x -> x.getShopId().equals(shop.getId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Announcement not found"));
        announcements.delete(a);
        return ResponseEntity.noContent().build();
    }

    /** One in-app notification per follower; the push relay sends each to their phone. */
    private void notifyFollowers(Shop shop, String message) {
        try {
            List<UUID> followers = new ArrayList<>();
            jdbc.query("SELECT follower_id FROM follows WHERE following_id = ?", rs -> {
                try { followers.add(UUID.fromString(rs.getString("follower_id"))); } catch (IllegalArgumentException ignored) { }
            }, shop.getOwnerId().toString());
            String title = shop.getName() == null || shop.getName().isBlank() ? "Shop update" : shop.getName();
            String preview = message.length() > 140 ? message.substring(0, 139).trim() + "…" : message;
            List<Notification> batch = followers.stream()
                    .filter(id -> !id.equals(shop.getOwnerId()))
                    .map(id -> Notification.builder().userId(id).title(title).message(preview)
                            .notificationType(NOTIFICATION_TYPE).referenceId(shop.getId()).build())
                    .toList();
            notifications.saveAll(batch);
        } catch (Exception e) {
            // The announcement is posted either way; a notification failure must not undo it.
            log.warn("Could not notify followers of shop {}: {}", shop.getId(), e.getMessage());
        }
    }

    private Shop requireShop(String idOrSlug) {
        java.util.Optional<Shop> shop;
        try { shop = shops.findById(UUID.fromString(idOrSlug)); }
        catch (IllegalArgumentException notAUuid) { shop = shops.findBySlug(idOrSlug); }
        return shop.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Shop not found"));
    }

    private Shop requireOwned(String idOrSlug) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || auth instanceof AnonymousAuthenticationToken)
            throw new AccessDeniedException("Authentication required");
        User me = users.findByEmail(auth.getName()).orElseThrow(() -> new AccessDeniedException("Authentication required"));
        sellerSafety.requireActive(me.getId());
        Shop shop = requireShop(idOrSlug);
        if (!shop.getOwnerId().equals(me.getId())) throw new AccessDeniedException("You can only post to your own shop");
        return shop;
    }
}
