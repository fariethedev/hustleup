package com.hustleup.marketplace.shop.repository;

import com.hustleup.marketplace.shop.model.ShopAnnouncement;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

public interface ShopAnnouncementRepository extends JpaRepository<ShopAnnouncement, UUID> {
    List<ShopAnnouncement> findTop10ByShopIdOrderByCreatedAtDesc(UUID shopId);
    long countByShopIdAndCreatedAtAfter(UUID shopId, LocalDateTime after);
    void deleteByShopId(UUID shopId);
}
