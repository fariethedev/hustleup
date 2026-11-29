package com.hustleup.marketplace.listing.service;

import com.hustleup.common.model.User;
import com.hustleup.common.repository.UserRepository;
import com.hustleup.common.storage.FileStorageService;
import com.hustleup.common.subscription.PremiumAccess;
import com.hustleup.marketplace.listing.model.Listing;
import com.hustleup.marketplace.listing.model.ListingStatus;
import com.hustleup.marketplace.listing.model.ListingType;
import com.hustleup.marketplace.listing.repository.ListingRepository;
import com.hustleup.marketplace.review.repository.ReviewRepository;
import com.hustleup.marketplace.safety.SellerSafetyService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Set;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ListingBrowseBatchTest {
    @Mock ListingRepository listings;
    @Mock UserRepository users;
    @Mock ReviewRepository reviews;
    @Mock PremiumAccess premium;
    @Mock FileStorageService storage;
    @Mock JdbcTemplate jdbc;
    @Mock SellerSafetyService safety;
    @InjectMocks ListingService service;

    @AfterEach void clearSecurity() { SecurityContextHolder.clearContext(); }

    private Listing listing(UUID seller, String title) {
        return Listing.builder().id(UUID.randomUUID()).sellerId(seller).title(title)
                .listingType(ListingType.GOODS).status(ListingStatus.ACTIVE).build();
    }

    @Test void browseBatchesSellerDataAndNeverShowsSuspendedSellers() {
        UUID seller = UUID.randomUUID();
        UUID suspended = UUID.randomUUID();
        when(listings.findWithFilters(isNull(), isNull(), isNull(), isNull(), isNull()))
                .thenReturn(List.of(listing(seller, "One"), listing(seller, "Two"), listing(suspended, "Hidden")));
        when(users.findAllById(any())).thenReturn(List.of(User.builder().id(seller).fullName("Seller Name").build()));
        when(reviews.ratingTotalsForUsers(any())).thenReturn(List.<Object[]>of(new Object[]{seller, 4.5, 2L}));
        when(premium.premiumAmong(any())).thenReturn(Set.of(seller));
        when(safety.suspendedAmong(any())).thenReturn(Set.of(suspended));

        var result = service.getAll(null, null, null, null, null);

        assertEquals(2, result.size());
        assertEquals("Seller Name", result.get(0).getSellerName());
        assertTrue(result.get(0).isSellerPremium());
        assertEquals(4.5, result.get(0).getAvgRating());
        assertEquals(2, result.get(0).getReviewCount());
        verify(users, times(1)).findAllById(any());
        verify(reviews, times(1)).ratingTotalsForUsers(any());
        verify(safety, times(1)).suspendedAmong(any());
        verify(safety, never()).suspended(any());
    }

    @Test void fallsBackToCheckedIndividualLookupsWhenBatchFails() {
        UUID seller = UUID.randomUUID();
        when(listings.findWithFilters(isNull(), isNull(), isNull(), isNull(), isNull()))
                .thenReturn(List.of(listing(seller, "Hidden")));
        when(users.findAllById(any())).thenThrow(new IllegalStateException("temporary batch failure"));
        when(safety.suspended(seller)).thenReturn(true);

        assertTrue(service.getAll(null, null, null, null, null).isEmpty());
        verify(safety).suspended(seller);
    }

    @Test void recommendationsUseTheBatchedRatingForRanking() {
        UUID viewer = UUID.randomUUID(), low = UUID.randomUUID(), high = UUID.randomUUID();
        SecurityContextHolder.getContext().setAuthentication(new TestingAuthenticationToken("viewer@example.com", "unused", "ROLE_USER"));
        when(users.findByEmail("viewer@example.com")).thenReturn(Optional.of(User.builder().id(viewer).build()));
        when(listings.findWithFilters(isNull(), isNull(), isNull(), isNull(), isNull()))
                .thenReturn(List.of(listing(low, "Lower rated"), listing(high, "Highly rated")));
        when(users.findAllById(any())).thenReturn(List.of(User.builder().id(low).build(), User.builder().id(high).build()));
        when(reviews.ratingTotalsForUsers(any())).thenReturn(List.<Object[]>of(new Object[]{low, 2.0, 1L}, new Object[]{high, 5.0, 3L}));
        when(premium.premiumAmong(any())).thenReturn(Set.of());
        when(safety.suspendedAmong(any())).thenReturn(Set.of());

        var result = service.getRecommended();

        assertEquals("Highly rated", result.get(0).getTitle());
        verify(reviews, never()).averageRatingForUser(any());
        verify(reviews, never()).countByReviewedId(any());
    }
}
