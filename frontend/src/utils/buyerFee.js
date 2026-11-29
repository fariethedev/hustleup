/**
 * Buyer protection: paid on top of the price for in-app payments. Your money is held until
 * you confirm the order arrived. 5% of the goods (never postage) plus 1 zł once per payment.
 * Mirrors the server (BuyerProtectionFee), which is what Stripe actually charges.
 */
export const BUYER_FEE = { percent: 5, fixed: 1 };

const round2 = n => Math.round(n * 100) / 100;

/** Total fee for one payment, given each item's goods total (price × quantity). */
export function buyerFee(goodsTotals) {
  let fixedApplied = false;
  return round2(goodsTotals.reduce((sum, goods) => {
    const g = Number(goods) || 0;
    if (g <= 0) return sum;
    let share = round2(g * BUYER_FEE.percent / 100);
    if (!fixedApplied) { share += BUYER_FEE.fixed; fixedApplied = true; }
    return sum + share;
  }, 0));
}
