/**
 * Plain-language detail for each kind of notification: what happened, why it matters and
 * what to do next. Shown on the page a notification opens to, under its own title and
 * message. The same file lives in the web app and the mobile app; keep them in step.
 */
const GUIDE = {
  DIRECT_MESSAGE: {
    label: 'Message',
    about: 'Someone sent you a direct message.',
    next: ['Open the chat to read it and reply.', 'Never pay outside HustleSpace. Payments made in the app are protected.'],
    action: 'Open chat',
  },
  DATING_MATCH: {
    label: 'Bond match',
    about: 'You and another person both liked each other on Bond, so you can now chat.',
    next: ['Say hi. A short, friendly first message works best.', 'Meet in a public place the first time.'],
    action: 'Say hi',
  },
  DATING_SUPER_LIKE: {
    label: 'Super like',
    about: 'Someone super liked your Bond profile, which means they are especially keen.',
    next: ['Open Bond to see who it is and like them back if you are interested.'],
    action: 'Open Bond',
  },
  FOLLOW: {
    label: 'New follower',
    about: 'Someone started following you. They will see your posts, listings and shop updates.',
    next: ['Visit their profile and follow back if you like what they do.'],
    action: 'View profile',
  },
  FOLLOW_REQUEST: {
    label: 'Follow request',
    about: 'Your account is private, so this person needs your approval to follow you.',
    next: ['Approve to let them see your posts, or decline. They are not told if you decline.'],
    action: 'Review request',
  },
  POST: {
    label: 'New post',
    about: 'Someone you follow shared a new post.',
    next: ['Open your feed to see it, like it or comment.'],
    action: 'Open feed',
  },
  REPOST: {
    label: 'Your post was shared',
    about: 'Someone reposted your post to their followers, so more people can see it.',
    next: ['Check your feed for new comments and likes.'],
    action: 'Open feed',
  },
  LISTING: {
    label: 'Listing update',
    about: 'There is news about a listing: a change to its status, price or availability.',
    next: ['Open the listing to see its current details.'],
    action: 'View listing',
  },
  BOOKING: {
    label: 'Order update',
    about: 'One of your orders moved to a new stage, such as paid, sent, delivered or completed.',
    next: ['Open the order to see where it is now and whether anything is needed from you.', 'Buyers: confirm you received it only once you have checked it. That releases the seller’s payment.'],
    action: 'Open the order',
  },
  BOOKING_REQUEST: {
    label: 'New order request',
    about: 'A buyer wants to book or buy one of your listings and is waiting for your reply.',
    next: ['Accept it, make a counter offer, or decline.', 'Reply quickly: fast replies win more sales and improve your seller rating.'],
    action: 'Reply to the request',
  },
  BOOKING_ACCEPTED: {
    label: 'Request accepted',
    about: 'The seller accepted your request. Pay to confirm it.',
    next: ['Pay in the app to lock it in. Your money is held safely until you confirm the order arrived.'],
    action: 'Pay to confirm',
  },
  BOOKING_COUNTER: {
    label: 'Counter offer',
    about: 'The other person replied with a different price.',
    next: ['Accept the new price, counter again, or cancel. Nothing is charged until you both agree.'],
    action: 'Respond to the offer',
  },
  OFFER: {
    label: 'Offer',
    about: 'There is a new price offer on one of your orders.',
    next: ['Open the order to accept, counter or decline.'],
    action: 'Open the offer',
  },
  ORDER: {
    label: 'Shop order',
    about: 'A shop order changed: it was paid, sent, delivered or confirmed.',
    next: ['Sellers: send it to the address shown on the order and update the delivery so the buyer can follow it.', 'Buyers: track it and confirm once it arrives.'],
    action: 'Open your orders',
  },
  APPOINTMENT: {
    label: 'Appointment',
    about: 'An appointment at your shop was booked or changed.',
    next: ['Check the time and the customer’s details in your shop’s appointments.'],
    action: 'View appointments',
  },
  MY_APPOINTMENT: {
    label: 'Your appointment',
    about: 'An update about an appointment you booked with a shop.',
    next: ['Check the date, time and address, and get directions.', 'Can’t make it? Cancel in the app so the slot goes to someone else.'],
    action: 'See where and when',
  },
  PAYOUT: {
    label: 'Payout',
    about: 'Money from your sales was sent to your bank account, or there is news about your payouts.',
    next: ['Bank transfers usually arrive within 2 to 5 working days.', 'Check your payout settings if anything looks wrong.'],
    action: 'View payouts',
  },
  SHOP_ANNOUNCEMENT: {
    label: 'Shop update',
    about: 'A shop you follow posted an announcement.',
    next: ['Open the shop to see what is new.'],
    action: 'Open the shop',
  },
  PROTECTION_CLAIM: {
    label: 'Problem report',
    about: 'There is news about a problem reported on an order. The payment stays on hold while it is reviewed.',
    next: ['Open the order to see the report and its status.', 'Reply with any photos or details that help resolve it.'],
    action: 'View the report',
  },
  ORDER_REMINDER_REPLY: {
    label: 'Reminder: reply to a request',
    about: 'A buyer asked to book or buy one of your listings a day ago and is still waiting for your answer.',
    next: ['Accept it, make a counter offer, or decline.', 'Quick replies win more sales. Unanswered requests put buyers off.'],
    action: 'Reply now',
  },
  ORDER_REMINDER_PAY: {
    label: 'Reminder: finish paying',
    about: 'The seller accepted your booking, but it is not confirmed until you pay.',
    next: ['Pay in the app to lock it in. Your money is held until you confirm it arrived.', 'Changed your mind? Cancel it from your orders so the seller knows.'],
    action: 'Pay now',
  },
  ORDER_REMINDER_SEND: {
    label: 'Reminder: send an order',
    about: 'A buyer paid two days ago and the order has not been sent or made ready to collect yet.',
    next: ['Send it to the address shown on the order, or mark it ready to collect.', 'Add the tracking number so the buyer can follow it.', 'You are paid once the buyer confirms it arrived.'],
    action: 'Open the order',
  },
  RENTAL_VIEWING: {
    label: 'Viewing',
    about: 'A property viewing was requested or changed.',
    next: ['Check the time and message the other person if you need to change it.'],
    action: 'Open messages',
  },
};

const FALLBACK = {
  label: 'Update',
  about: 'An update about your HustleSpace account.',
  next: [],
  action: null,
};

/** The guide for a notification (or a push payload with `type`). */
export function guideFor(n) {
  return GUIDE[String(n?.notificationType || n?.type || '').toUpperCase()] || FALLBACK;
}
