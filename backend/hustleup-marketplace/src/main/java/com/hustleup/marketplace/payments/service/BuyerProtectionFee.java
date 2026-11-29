package com.hustleup.marketplace.payments.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;

/**
 * The buyer protection fee: what a buyer pays on top of the price for paying in the app,
 * where their money is held until they confirm the item arrived and they can report a
 * problem. It covers the card processing on the payment, which HustleSpace pays, so the
 * seller's fee does not have to.
 *
 * <p>The fee is a percentage of the goods (never of postage) plus a fixed amount once per
 * payment, since the card network's fixed charge is per payment, not per item. Each item
 * carries its own share so that refunding one item out of a cart returns that item's share
 * of the fee too.
 */
@Component
public class BuyerProtectionFee {

    @Value("${app.buyer-fee.percent:5}")
    private BigDecimal percent;

    /** In the payment currency's major unit (1 = 1 zł). */
    @Value("${app.buyer-fee.fixed:1.00}")
    private BigDecimal fixed;

    public static final String LABEL = "Buyer protection";

    public BigDecimal percent() { return percent; }
    public BigDecimal fixed() { return fixed; }

    /**
     * Each item's share of the fee for one payment. The fixed part goes on the first item
     * that costs anything. Free items carry no fee, and a payment of only free items
     * carries none at all.
     *
     * @param goodsTotals each item's goods total (price × quantity, no postage)
     */
    public List<BigDecimal> allocate(List<BigDecimal> goodsTotals) {
        List<BigDecimal> shares = new ArrayList<>(goodsTotals.size());
        boolean off = percent == null || percent.signum() <= 0; // 0% switches the whole fee off
        boolean fixedApplied = false;
        for (BigDecimal goods : goodsTotals) {
            if (off || goods == null || goods.signum() <= 0) { shares.add(BigDecimal.ZERO.setScale(2)); continue; }
            BigDecimal share = goods.multiply(percent).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
            if (!fixedApplied) { share = share.add(fixed); fixedApplied = true; }
            shares.add(share.setScale(2, RoundingMode.HALF_UP));
        }
        return shares;
    }

    public static BigDecimal sum(List<BigDecimal> shares) {
        return shares.stream().reduce(BigDecimal.ZERO, BigDecimal::add).setScale(2, RoundingMode.HALF_UP);
    }
}
