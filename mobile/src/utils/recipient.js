/**
 * Who an order goes to and where, for the seller fulfilling it.
 *
 * Bookings and shop orders both carry the buyer's name, phone and email. The address has its
 * own field, but shop orders placed before it existed only kept it inside the order note
 * ("Delivery address: …"), so that is read as a fallback.
 */
const NO_ADDRESS_METHODS = ['PICKUP', 'DIGITAL', 'NONE'];

export function recipientOf(order) {
  if (!order) return null;
  const fromNotes = /Delivery address:\s*([\s\S]+)/i.exec(order.notes || '')?.[1]?.trim();
  const method = order.fulfilment?.shippingMethod || 'NONE';
  return {
    name: order.customerName || order.buyerName || '',
    address: order.deliveryAddress || fromNotes || '',
    phone: order.customerPhone || '',
    email: order.customerEmail || '',
    method,
    // A courier, post or locker order is sent somewhere. Collection and digital ones are not.
    shipped: !NO_ADDRESS_METHODS.includes(method),
  };
}
