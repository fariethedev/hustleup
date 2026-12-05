import { isStorefrontItem } from '../store/cartSlice';

/**
 * Who is selling a basket line.
 *
 * Storefront lines carry the shop's name as `sellerName` and link to the shop; marketplace
 * listings carry the person's name and link to their profile. Lines saved before the seller
 * was recorded fall back to a neutral label rather than a blank.
 */
export function sellerOf(item) {
  const isShop = isStorefrontItem(item);
  const shopRef = isShop ? (item.shopSlug || String(item.listingId).split(':')[1]) : null;
  return {
    key: isShop ? `shop:${shopRef}` : `user:${item.sellerId || item.sellerName || 'unknown'}`,
    name: item.sellerName || (isShop ? 'Shop' : 'Seller'),
    isShop,
    href: isShop
      ? (shopRef ? `/shop/${encodeURIComponent(shopRef)}` : null)
      : (item.sellerId ? `/profile/${encodeURIComponent(item.sellerId)}` : null),
    sellerId: item.sellerId || null,
  };
}

/** Lines grouped by seller, in the order each seller first appears in the basket. */
export function groupBySeller(items) {
  const groups = new Map();
  for (const item of items) {
    const seller = sellerOf(item);
    if (!groups.has(seller.key)) groups.set(seller.key, { ...seller, items: [] });
    groups.get(seller.key).items.push(item);
  }
  return [...groups.values()];
}

/*
 * What was just ordered, kept for the confirmation page.
 *
 * Stripe sends the buyer back with a full page load and only a session id, so without this
 * the confirmation could not say what was bought or from whom. Session storage keeps it to
 * this tab, and it expires after two hours so an old order never shows as a new one.
 */
const SNAPSHOT_KEY = 'hustleup_last_order';
const SNAPSHOT_TTL_MS = 2 * 60 * 60 * 1000;

export function saveOrderSnapshot(summary) {
  try {
    sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ ...summary, savedAt: Date.now() }));
  } catch { /* Storage blocked: the page falls back to what the server confirms. */ }
}

export function readOrderSnapshot() {
  try {
    const raw = sessionStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const snap = JSON.parse(raw);
    if (!snap || !Array.isArray(snap.items) || Date.now() - (snap.savedAt || 0) > SNAPSHOT_TTL_MS) return null;
    return snap;
  } catch {
    return null;
  }
}
