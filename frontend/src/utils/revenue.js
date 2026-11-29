/**
 * What a seller has made, counted from the moment a buyer pays rather than only once the
 * buyer confirms it arrived. Paid money the platform is still holding for the buyer counts
 * as "held"; money already sent to the seller (or taken in cash) counts as "released".
 * Cancelled, refunded and disputed sales count for nothing.
 */
const VOID = ['CANCELLED', 'REFUNDED', 'DECLINED', 'EXPIRED'];
const VOID_PAYMENT = ['REFUNDED', 'DISPUTED'];
const RELEASED = ['TRANSFERRED', 'RELEASED'];

export function bookingRevenue(b) {
  if (VOID.includes(b.status) || VOID_PAYMENT.includes(b.paymentStatus)) return null;
  const amount = Number(b.agreedPrice || 0);
  if (!amount) return null;
  if (b.paymentStatus === 'CASH' || b.paymentMethod === 'CASH') return b.status === 'COMPLETED' ? { amount, released: true } : null;
  if (RELEASED.includes(b.paymentStatus) || b.status === 'COMPLETED') return { amount, released: true };
  if (['PAID', 'SUCCEEDED'].includes(b.paymentStatus)) return { amount, released: false };
  return null;
}

export function orderRevenue(o) {
  if (!['PAID', 'FULFILLED'].includes(o.status) || VOID_PAYMENT.includes(o.payoutStatus)) return null;
  const amount = Number(o.totalPrice || 0);
  if (!amount) return null;
  return { amount, released: RELEASED.includes(o.payoutStatus) };
}

/** { total: {PLN: 120}, held: {PLN: 40}, count } across seller bookings and shop sales. */
export function sellerRevenue(sellerBookings = [], shopSales = []) {
  const total = {}; const held = {}; let count = 0;
  const add = (r, currency) => {
    if (!r) return;
    const cur = currency || 'PLN';
    total[cur] = (total[cur] || 0) + r.amount;
    if (!r.released) held[cur] = (held[cur] || 0) + r.amount;
    count += 1;
  };
  sellerBookings.forEach(b => add(bookingRevenue(b), b.currency));
  shopSales.forEach(o => add(orderRevenue(o), o.currency));
  return { total, held, count };
}
