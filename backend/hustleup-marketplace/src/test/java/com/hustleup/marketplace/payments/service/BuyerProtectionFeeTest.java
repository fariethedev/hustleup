package com.hustleup.marketplace.payments.service;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class BuyerProtectionFeeTest {

    private BuyerProtectionFee fee(String percent, String fixed) {
        BuyerProtectionFee f = new BuyerProtectionFee();
        ReflectionTestUtils.setField(f, "percent", new BigDecimal(percent));
        ReflectionTestUtils.setField(f, "fixed", new BigDecimal(fixed));
        return f;
    }

    @Test
    void fivePercentPlusOneZlotyOnASingleItem() {
        assertEquals(List.of(new BigDecimal("5.25")), fee("5", "1.00").allocate(List.of(new BigDecimal("85.00"))));
    }

    @Test
    void fixedPartIsChargedOncePerPaymentOnTheFirstPaidItem() {
        List<BigDecimal> shares = fee("5", "1.00").allocate(List.of(BigDecimal.ZERO, new BigDecimal("40"), new BigDecimal("60")));
        assertEquals(List.of(new BigDecimal("0.00"), new BigDecimal("3.00"), new BigDecimal("3.00")), shares);
        assertEquals(new BigDecimal("6.00"), BuyerProtectionFee.sum(shares));
    }

    @Test
    void freeItemsAndZeroPercentCarryNoFee() {
        assertEquals(new BigDecimal("0.00"), BuyerProtectionFee.sum(fee("5", "1.00").allocate(List.of(BigDecimal.ZERO))));
        assertEquals(new BigDecimal("0.00"), BuyerProtectionFee.sum(fee("0", "1.00").allocate(List.of(new BigDecimal("85")))));
    }
}
