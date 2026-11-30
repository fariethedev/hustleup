import { MapPin, Phone, Mail, UserRound } from 'lucide-react';
import { recipientOf } from '../utils/recipient';

/**
 * The seller's "who and where" for an order: the buyer's name and the address to send it to,
 * shown open on the card rather than behind a toggle, so marking something delivered never
 * leaves the seller wondering whose parcel it was.
 */
export default function DeliverTo({ order, compact = false }) {
  const r = recipientOf(order);
  if (!r || (!r.name && !r.address && !r.phone)) return null;
  const heading = r.shipped ? 'Deliver to' : r.method === 'DIGITAL' ? 'Send to' : 'Customer';

  return (
    <div className={`rounded-2xl border border-[#CDFF00]/25 bg-[#CDFF00]/[0.06] ${compact ? 'p-3' : 'mt-3 p-4'}`}>
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#CDFF00]/80 mb-1.5">{heading}</p>
      <div className="space-y-1 text-sm text-white">
        {r.name && <p className="flex items-center gap-2 font-semibold"><UserRound className="w-4 h-4 shrink-0 text-gray-400" aria-hidden />{r.name}</p>}
        {r.shipped && (r.address
          ? <p className="flex items-start gap-2 whitespace-pre-line break-words"><MapPin className="w-4 h-4 mt-0.5 shrink-0 text-gray-400" aria-hidden />{r.address}</p>
          : <p className="flex items-start gap-2 text-amber-300"><MapPin className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />No address given. Message the buyer to ask.</p>)}
        {!r.shipped && r.method === 'PICKUP' && <p className="flex items-center gap-2 text-gray-300"><MapPin className="w-4 h-4 shrink-0 text-gray-400" aria-hidden />Collecting in person</p>}
        {r.phone && <p className="flex items-center gap-2"><Phone className="w-4 h-4 shrink-0 text-gray-400" aria-hidden /><a href={`tel:${r.phone}`} className="hover:underline">{r.phone}</a></p>}
        {!compact && r.email && <p className="flex items-center gap-2 text-gray-300"><Mail className="w-4 h-4 shrink-0 text-gray-400" aria-hidden /><a href={`mailto:${r.email}`} className="hover:underline break-all">{r.email}</a></p>}
      </div>
    </div>
  );
}
