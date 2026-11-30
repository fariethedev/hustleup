/**
 * A pop-up is read at a glance: a short headline for the kind of update and, at most, the
 * short subject it is about. The full title and message stay in the notifications list.
 */
const HEADLINES = {
  DIRECT_MESSAGE: 'New message', BOOKING_REQUEST: 'New booking', BOOKING_ACCEPTED: 'Booking accepted',
  BOOKING_COUNTER: 'New counter-offer', OFFER: 'New offer', ORDER: 'Order update', BOOKING: 'Booking update',
  PAYOUT: 'Payout sent', PROTECTION_CLAIM: 'Problem reported', FOLLOW: 'New follower', FOLLOW_REQUEST: 'Follow request',
  DATING_MATCH: "It's a match", DATING_SUPER_LIKE: 'Someone super liked you', RENTAL_VIEWING: 'Viewing update',
  POST: 'New post', REPOST: 'Your post was shared', LISTING: 'Listing update', APPOINTMENT: 'Appointment update', MY_APPOINTMENT: 'Your appointment',
  SHOP_ANNOUNCEMENT: 'Shop update', ORDER_REMINDER_REPLY: 'Reply reminder', ORDER_REMINDER_PAY: 'Payment reminder', ORDER_REMINDER_SEND: 'Order to send',
};
const clip = (text, n) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

export function shortNotification(n) {
  const type = String(n?.notificationType || n?.type || '').toUpperCase();
  const title = String(n?.title || '');
  const colon = title.indexOf(':');
  const headline = HEADLINES[type] || clip(colon > 0 ? title.slice(0, colon) : title || 'New notification', 32);
  const subject = clip(HEADLINES[type] ? (colon > 0 ? title.slice(colon + 1) : n?.message) : n?.message, 48);
  return subject && subject !== headline ? `${headline} · ${subject}` : headline;
}
