package com.hustleup.marketplace.payments.service;

import com.hustleup.marketplace.listing.model.ListingType;
import com.hustleup.marketplace.payments.repository.SellerPayoutAccountRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.Set;
import java.util.UUID;

/**
 * Nobody can put something up for sale that buyers pay for in the app until they can
 * actually be paid: their Stripe payout account must be set up. Otherwise a buyer pays,
 * the money is held, and there is nowhere to send it.
 *
 * <p>Free listings, job adverts and rentals that only take enquiries never take a payment
 * here, so they are not gated.
 */
@Component
@RequiredArgsConstructor
public class PayoutGate {

    /** The error code clients use to send the seller to payout setup. */
    public static final String CODE = "PAYOUTS_REQUIRED";

    private static final Set<ListingType> PAID_TYPES = Set.of(
            ListingType.GOODS, ListingType.FOOD, ListingType.FASHION, ListingType.EVENT,
            ListingType.LUGGAGE, ListingType.SKILL, ListingType.HAIR_BEAUTY);

    private final SellerPayoutAccountRepository payoutAccounts;

    /** Off switch for local development without Stripe Connect (APP_REQUIRE_PAYOUTS=false). */
    @Value("${app.require-payouts-to-sell:true}")
    private boolean enabled;

    public boolean canBePaid(UUID sellerId) {
        return payoutAccounts.findBySellerId(sellerId).map(a -> a.isPayoutsEnabled()).orElse(false);
    }

    /** Whether a listing of this kind and price takes a payment in the app. */
    public static boolean takesPayment(ListingType type, BigDecimal price, boolean payOnPlatform) {
        boolean priced = price != null && price.signum() > 0;
        if (type == ListingType.RENTAL) return priced && payOnPlatform;
        return priced && PAID_TYPES.contains(type);
    }

    public void requireForListing(UUID sellerId, ListingType type, BigDecimal price, boolean payOnPlatform) {
        if (takesPayment(type, price, payOnPlatform)) require(sellerId);
    }

    public void requireForProduct(UUID sellerId, BigDecimal price) {
        if (price != null && price.signum() > 0) require(sellerId);
    }

    private void require(UUID sellerId) {
        if (!enabled || canBePaid(sellerId)) return;
        throw new ResponseStatusException(HttpStatus.CONFLICT,
                CODE + ": Set up payouts before listing something people pay for, so you can receive the money. "
                        + "Go to Payments & payouts to connect your bank (it takes a few minutes).");
    }
}
