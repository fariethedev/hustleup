import React, { useState } from 'react';
import { LayoutAnimation, Pressable, Text, View } from 'react-native';
import { Feather } from '../native/Icon';
import { money } from '../../utils/marketplace';
import { BUYER_FEE, buyerFee } from '../../utils/buyerFee';

const STEPS = [
  ['credit-card', 'You pay in the app', 'Your card is charged by Stripe. HustleSpace never sees your card details.'],
  ['lock', 'We hold the money', 'The seller is not paid yet. Your payment waits safely with us.'],
  ['package', 'You get your order', 'The seller sends it or you collect it, and you can follow its progress in Orders.'],
  ['check-circle', 'You confirm it arrived', 'Only then is the seller paid. Check it is as described first.'],
  ['alert-circle', 'Something wrong?', 'Report a problem from your order before confirming. The payment stays on hold while we look into it, and a full refund includes the protection fee.'],
];

/**
 * What a buyer pays for a listing and why: the price, delivery, the buyer protection fee and an
 * estimated total, then how buyer protection works. Collapsed to one summary line by default.
 */
export default function BuyerProtectionInfo({ price, shipping = 0, currency = 'PLN', quantity = 1, c }) {
  const [open, setOpen] = useState(false);
  const goods = (Number(price) || 0) * quantity;
  if (goods <= 0) return null;
  const delivery = Number(shipping) || 0;
  const fee = buyerFee([goods]);
  const total = goods + delivery + fee;
  const toggle = () => { LayoutAnimation.easeInEaseOut(); setOpen(v => !v); };
  const row = (label, value, strong) => (
    <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ color: strong ? c.text : c.muted, fontSize: strong ? 16 : 15, fontWeight: strong ? '800' : '500' }}>{label}</Text>
      <Text style={{ color: c.text, fontSize: strong ? 16 : 15, fontWeight: strong ? '900' : '600' }}>{value}</Text>
    </View>
  );

  return (
    <View style={{ borderRadius: 18, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, overflow: 'hidden' }}>
      <Pressable onPress={toggle} accessibilityRole="button" accessibilityState={{ expanded: open }}
        accessibilityLabel={`What you'll pay: about ${money(total, currency)} including buyer protection. ${open ? 'Hide' : 'Show'} details`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, opacity: pressed ? 0.8 : 1 })}>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.purpleSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="shield-check" size={18} color={c.purple} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontWeight: '800', fontSize: 15 }}>Buyer protection included</Text>
          <Text style={{ color: c.muted, fontSize: 13 }}>+ {money(fee, currency)} fee · about {money(total, currency)} in total</Text>
        </View>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={20} color={c.muted} />
      </Pressable>

      {open && <View style={{ paddingHorizontal: 16, paddingBottom: 16, gap: 16 }}>
        <View style={{ height: 1, backgroundColor: c.line }} />
        <View style={{ gap: 10 }}>
          <Text style={{ color: c.text, fontWeight: '800', fontSize: 15 }}>What you'll pay</Text>
          {row(quantity > 1 ? `Price (${quantity})` : 'Price', money(goods, currency))}
          {delivery > 0 && row('Delivery', money(delivery, currency))}
          {row('Buyer protection fee', money(fee, currency))}
          <View style={{ height: 1, backgroundColor: c.line }} />
          {row('Estimated total', money(total, currency), true)}
          <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19 }}>
            The fee is {BUYER_FEE.percent}% of the price plus {money(BUYER_FEE.fixed, currency)}, charged once per payment, never on delivery. Buying several things together means paying the {money(BUYER_FEE.fixed, currency)} only once. The exact total is shown at checkout.
          </Text>
        </View>

        <View style={{ gap: 12 }}>
          <Text style={{ color: c.text, fontWeight: '800', fontSize: 15 }}>How buyer protection works</Text>
          {STEPS.map(([icon, title, body]) => (
            <View key={title} style={{ flexDirection: 'row', gap: 12 }}>
              <Feather name={icon} size={17} color={c.purple} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: c.text, fontWeight: '700', fontSize: 14 }}>{title}</Text>
                <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19 }}>{body}</Text>
              </View>
            </View>
          ))}
          <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19 }}>Protection only covers payments made in HustleSpace. Never pay a seller by bank transfer or cash outside the app.</Text>
        </View>
      </View>}
    </View>
  );
}
