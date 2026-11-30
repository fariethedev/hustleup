import { useId, useState } from 'react';
import { ShieldCheck, ChevronDown, CreditCard, Lock, Package, CircleCheck, CircleAlert } from 'lucide-react';
import { formatPrice } from '../utils/constants';
import { BUYER_FEE, buyerFee } from '../utils/buyerFee';

const STEPS = [
  [CreditCard, 'You pay in the app', 'Your card is charged by Stripe. HustleSpace never sees your card details.'],
  [Lock, 'We hold the money', 'The seller is not paid yet. Your payment waits safely with us.'],
  [Package, 'You get your order', 'The seller sends it or you collect it, and you can follow its progress in your orders.'],
  [CircleCheck, 'You confirm it arrived', 'Only then is the seller paid. Check it is as described first.'],
  [CircleAlert, 'Something wrong?', 'Report a problem from your order before confirming. The payment stays on hold while we look into it, and a full refund includes the protection fee.'],
];

/**
 * What a buyer pays for a listing and why: price, delivery, the buyer protection fee and an
 * estimated total, then how buyer protection works. Collapsed to one summary line by default.
 */
export default function BuyerProtectionInfo({ price, shipping = 0, currency = 'PLN', quantity = 1 }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const goods = (Number(price) || 0) * quantity;
  if (goods <= 0) return null;
  const delivery = Number(shipping) || 0;
  const fee = buyerFee([goods]);
  const total = goods + delivery + fee;
  const row = (label, value, strong) => (
    <div key={label} className={`flex justify-between gap-3 ${strong ? 'text-base font-bold text-white' : 'text-sm text-gray-300'}`}>
      <span>{label}</span><span className={strong ? 'font-black' : 'font-semibold text-white'}>{value}</span>
    </div>
  );

  return (
    <div className="mb-4 rounded-2xl border border-white/10 bg-white/[0.03]">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={panelId}
        className="flex w-full items-center gap-3 p-4 text-left min-h-11">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-violet-500/15 text-violet-300"><ShieldCheck className="h-[18px] w-[18px]" aria-hidden /></span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold text-white">Buyer protection included</span>
          <span className="block text-xs text-gray-400">+ {formatPrice(fee, currency)} fee · about {formatPrice(total, currency)} in total</span>
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>

      {open && (
        <div id={panelId} className="space-y-5 border-t border-white/10 p-4">
          <div className="space-y-2.5">
            <h4 className="text-sm font-bold text-white">What you'll pay</h4>
            {row(quantity > 1 ? `Price (${quantity})` : 'Price', formatPrice(goods, currency))}
            {delivery > 0 && row('Delivery', formatPrice(delivery, currency))}
            {row('Buyer protection fee', formatPrice(fee, currency))}
            <div className="border-t border-white/10" />
            {row('Estimated total', formatPrice(total, currency), true)}
            <p className="text-xs leading-relaxed text-gray-400">
              The fee is {BUYER_FEE.percent}% of the price plus {formatPrice(BUYER_FEE.fixed, currency)}, charged once per payment, never on delivery.
              Buying several things together means paying the {formatPrice(BUYER_FEE.fixed, currency)} only once. The exact total is shown at checkout.
            </p>
          </div>
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-white">How buyer protection works</h4>
            <ol className="space-y-3">
              {STEPS.map((step) => { const [Icon, title, body] = step; return (
                <li key={title} className="flex gap-3">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" aria-hidden />
                  <span><span className="block text-sm font-semibold text-white">{title}</span><span className="block text-xs leading-relaxed text-gray-400">{body}</span></span>
                </li>
              ); })}
            </ol>
            <p className="text-xs leading-relaxed text-gray-400">Protection only covers payments made in HustleSpace. Never pay a seller by bank transfer or cash outside the site.</p>
          </div>
        </div>
      )}
    </div>
  );
}
