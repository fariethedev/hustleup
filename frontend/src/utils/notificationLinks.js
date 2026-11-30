/** Where a notification's main button goes on the website, or null when it has nowhere to go. */
export function notificationLink(n) {
  const type = String(n?.notificationType || n?.type || '').toUpperCase();
  const ref = n?.referenceId ? String(n.referenceId) : '';
  switch (type) {
    case 'DIRECT_MESSAGE':
    case 'DATING_MATCH': return ref ? `/dm/${ref}` : '/dm';
    case 'DATING_SUPER_LIKE': return '/dating';
    case 'FOLLOW': return ref ? `/profile/${ref}` : null;
    case 'FOLLOW_REQUEST': return '/settings';
    case 'POST':
    case 'REPOST': return '/feed';
    case 'LISTING': return ref ? `/listing/${ref}` : null;
    case 'BOOKING':
    case 'BOOKING_REQUEST':
    case 'BOOKING_ACCEPTED':
    case 'BOOKING_COUNTER':
    case 'OFFER':
    case 'ORDER':
    case 'PROTECTION_CLAIM':
    case 'MY_APPOINTMENT': return '/dashboard?tab=bookings';
    case 'ORDER_REMINDER_REPLY': return '/dashboard?tab=bookings&view=needsReply';
    case 'ORDER_REMINDER_PAY': return '/dashboard?tab=bookings&view=buying';
    case 'ORDER_REMINDER_SEND': return '/dashboard?tab=bookings&view=inProgress';
    case 'APPOINTMENT': return '/dashboard?tab=shop';
    case 'PAYOUT': return '/dashboard?tab=payouts';
    case 'SHOP_ANNOUNCEMENT': return ref ? `/shop/${ref}` : null;
    case 'RENTAL_VIEWING': return '/dm';
    default: return null;
  }
}
