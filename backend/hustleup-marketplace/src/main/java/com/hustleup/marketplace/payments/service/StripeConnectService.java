/**
 * Encapsulates all Stripe Connect integration for paying sellers.
 *
 * <h2>Why Stripe Connect?</h2>
 * <p>HustleUp must never store a seller's bank account number directly — that's sensitive
 * financial data with serious security/compliance obligations. Stripe Connect solves this:
 * each seller gets their own "Express" account, and Stripe's own hosted onboarding form
 * collects their bank details and does identity verification (KYC). We only ever store the
 * resulting {@code stripeAccountId} — an opaque reference, safe to keep in our database.
 *
 * <h2>How money actually moves (escrow-style, matching the existing booking lifecycle)</h2>
 * <ol>
 *   <li>A booking reaches {@code BOOKED} — the buyer is charged via a Stripe Checkout
 *       Session ({@link #createPaymentCheckoutSession}). The charge lands on HustleUp's
 *       own Stripe balance, <b>not</b> the seller's — no transfer has happened yet.</li>
 *   <li>The seller delivers the service/product and marks the booking {@code COMPLETED}.
 *       Only then does {@link #transferToSeller} move the seller's share (agreed price
 *       minus the platform fee) to their connected account.</li>
 *   <li>If the booking is cancelled before completion, {@link #refundPayment} returns the
 *       buyer's money in full — no transfer to the seller ever occurs.</li>
 * </ol>
 * <p>This gives buyers real protection (a seller can't be paid for work never delivered)
 * without HustleUp building a bespoke escrow system from scratch — Stripe's platform
 * balance <em>is</em> the escrow.
 *
 * <h2>Test-mode note</h2>
 * <p>Like the subscription service's Stripe integration, this runs against whatever key is
 * configured via {@code STRIPE_SECRET_KEY}. With the development placeholder key, calls to
 * Stripe's API will fail with an authentication error — this is expected until a real
 * Stripe account with Connect enabled is configured.
 */
package com.hustleup.marketplace.payments.service;

import com.hustleup.common.model.User;
import com.hustleup.common.repository.UserRepository;
import com.hustleup.marketplace.booking.model.Booking;
import com.hustleup.marketplace.shop.model.ShopOrder;
import com.hustleup.marketplace.payments.model.SellerPayoutAccount;
import com.hustleup.marketplace.payments.repository.SellerPayoutAccountRepository;
import com.hustleup.marketplace.shipping.ShippingMethod;
import com.stripe.Stripe;
import com.stripe.exception.StripeException;
import com.stripe.model.Account;
import com.stripe.model.AccountLink;
import com.stripe.model.PaymentIntent;
import com.stripe.model.Refund;
import com.stripe.model.Transfer;
import com.stripe.model.checkout.Session;
import com.stripe.net.RequestOptions;
import com.stripe.param.AccountCreateParams;
import com.stripe.param.AccountLinkCreateParams;
import com.stripe.param.RefundCreateParams;
import com.stripe.param.TransferCreateParams;
import com.stripe.param.checkout.SessionCreateParams;
import lombok.extern.slf4j.Slf4j;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.UUID;

@Slf4j
@Service
public class StripeConnectService {

    private final SellerPayoutAccountRepository payoutAccountRepository;
    private final UserRepository userRepository;
    private final com.hustleup.marketplace.safety.SellerSafetyService sellerSafety;
    private final com.hustleup.marketplace.safety.PaymentDisputeRepository disputes;

    /** Optional so tests that build this service by hand keep working: no fee without it. */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private BuyerProtectionFee buyerProtection;

    @Value("${app.stripe.secret-key}")
    private String secretKey;

    // Platform's cut of each completed booking, as a whole-number percentage (e.g. 8 = 8%).
    @Value("${app.stripe.platform-fee-percent}")
    private BigDecimal platformFeePercent;

    @Value("${app.frontend.url}")
    private String frontendUrl;

    public StripeConnectService(SellerPayoutAccountRepository payoutAccountRepository, UserRepository userRepository,
            com.hustleup.marketplace.safety.SellerSafetyService sellerSafety,
            com.hustleup.marketplace.safety.PaymentDisputeRepository disputes) {
        this.sellerSafety = sellerSafety;
        this.disputes = disputes;
        this.payoutAccountRepository = payoutAccountRepository;
        this.userRepository = userRepository;
    }

    @PostConstruct
    public void init() {
        Stripe.apiKey = secretKey;
    }

    public BigDecimal getPlatformFeePercent() {
        return platformFeePercent;
    }

    /**
     * Finds (or creates) the seller's Stripe Express account and returns a fresh onboarding
     * link URL. The seller completes the actual bank/ID details on Stripe's own hosted page —
     * we redirect them there and never see the raw data ourselves.
     *
     * @param sellerId the seller setting up payouts
     * @return a one-time-use Stripe-hosted onboarding URL (typically valid for a few minutes)
     */
    public String createOnboardingLink(UUID sellerId) throws StripeException {
        User seller = userRepository.findById(sellerId)
                .orElseThrow(() -> new RuntimeException("Seller not found"));

        SellerPayoutAccount payoutAccount = payoutAccountRepository.findBySellerId(sellerId).orElse(null);

        if (payoutAccount == null) {
            // First time this seller is setting up payouts — create their Express account.
            AccountCreateParams params = AccountCreateParams.builder()
                    .setType(AccountCreateParams.Type.EXPRESS)
                    .setEmail(seller.getEmail())
                    .setCountry("PL") // HustleUp's primary market
                    .setCapabilities(
                            AccountCreateParams.Capabilities.builder()
                                    .setTransfers(AccountCreateParams.Capabilities.Transfers.builder()
                                            .setRequested(true).build())
                                    .setCardPayments(AccountCreateParams.Capabilities.CardPayments.builder()
                                            .setRequested(true).build())
                                    .build())
                    .build();
            Account account = Account.create(params, RequestOptions.builder()
                    .setIdempotencyKey("seller-connect-" + sellerId).build());

            payoutAccount = payoutAccountRepository.save(
                    SellerPayoutAccount.builder()
                            .sellerId(sellerId)
                            .stripeAccountId(account.getId())
                            .build());
        }

        AccountLinkCreateParams linkParams = AccountLinkCreateParams.builder()
                .setAccount(payoutAccount.getStripeAccountId())
                .setType(AccountLinkCreateParams.Type.ACCOUNT_ONBOARDING)
                // If the link expires before the seller finishes, Stripe sends them back here
                // so the frontend can request a fresh one.
                .setRefreshUrl(frontendUrl.replaceAll("/+$", "") + "/payouts?payout=refresh")
                .setReturnUrl(frontendUrl.replaceAll("/+$", "") + "/payouts?payout=return")
                .build();

        return AccountLink.create(linkParams).getUrl();
    }

    /**
     * Re-fetches the account from Stripe and syncs our local capability flags. Called both
     * on-demand (status endpoint, right after the seller returns from onboarding) and from
     * the {@code account.updated} webhook, since Stripe can flip these flags asynchronously
     * (e.g. after manual review).
     */
    public SellerPayoutAccount refreshAccountStatus(SellerPayoutAccount payoutAccount) throws StripeException {
        Account account = Account.retrieve(payoutAccount.getStripeAccountId());
        return syncAccountStatus(payoutAccount, account);
    }

    private SellerPayoutAccount syncAccountStatus(SellerPayoutAccount payoutAccount, Account account) {
        payoutAccount.setChargesEnabled(Boolean.TRUE.equals(account.getChargesEnabled()));
        payoutAccount.setPayoutsEnabled(Boolean.TRUE.equals(account.getPayoutsEnabled()));
        payoutAccount.setDetailsSubmitted(Boolean.TRUE.equals(account.getDetailsSubmitted()));
        payoutAccount.setUpdatedAt(LocalDateTime.now());
        return payoutAccountRepository.save(payoutAccount);
    }

    public java.util.Map<String, Object> accountStatus(SellerPayoutAccount payoutAccount) throws StripeException {
        Account account = Account.retrieve(payoutAccount.getStripeAccountId());
        syncAccountStatus(payoutAccount, account);
        var requirements = account.getRequirements();
        return java.util.Map.of(
                "platformFeePercent", platformFeePercent,
                "connected", true,
                "payoutsEnabled", Boolean.TRUE.equals(account.getPayoutsEnabled()),
                "chargesEnabled", Boolean.TRUE.equals(account.getChargesEnabled()),
                "detailsSubmitted", Boolean.TRUE.equals(account.getDetailsSubmitted()),
                "transfersEnabled", account.getCapabilities() != null && "active".equals(account.getCapabilities().getTransfers()),
                "requirementsDue", requirements == null || requirements.getCurrentlyDue() == null ? java.util.List.of() : requirements.getCurrentlyDue(),
                "pendingVerification", requirements == null || requirements.getPendingVerification() == null ? java.util.List.of() : requirements.getPendingVerification());
    }

    public String createDashboardLink(SellerPayoutAccount payoutAccount) throws StripeException {
        return com.stripe.model.LoginLink.createOnAccount(payoutAccount.getStripeAccountId(),
                com.stripe.param.LoginLinkCreateOnAccountParams.builder().build()).getUrl();
    }

    /**
     * Creates a Stripe Checkout Session for the buyer to actually pay for a {@code BOOKED}
     * booking. The charge is captured on HustleUp's own platform balance — no money moves
     * to the seller yet (see class-level docs for the full escrow-style flow).
     *
     * @param booking      the booking being paid for (must already have an agreedPrice)
     * @param listingTitle shown as the line-item name on Stripe's hosted payment page
     * @return the Stripe-hosted checkout URL to redirect the buyer to
     */
    @org.springframework.transaction.annotation.Transactional
    public CheckoutResult createPaymentCheckoutSession(Booking booking, String listingTitle) throws StripeException {
        sellerSafety.lockAndRequireActive(booking.getSellerId());
        rejectDisputedRefund(booking.getPaymentIntentId());
        int quantity = Math.max(1, booking.getQuantity());
        long totalMinorUnits = toMinorUnits(booking.getAgreedPrice());

        SessionCreateParams.Builder params = SessionCreateParams.builder()
                .setMode(SessionCreateParams.Mode.PAYMENT)
                .setSuccessUrl(frontendUrl + "/dashboard?payment=success&session_id={CHECKOUT_SESSION_ID}")
                .setCancelUrl(frontendUrl + "/dashboard?payment=cancelled")
                // transfer_group ties this charge to the later Transfer for the same booking
                // so the eventual seller payout can be reconciled back to the original payment.
                // See createCartCheckoutSession: the PaymentIntent does not exist yet at
                // session-creation time, so the booking id must also travel on the session
                // for the webhook to be able to resolve it.
                .putMetadata("bookingIds", booking.getId().toString())
                .setPaymentIntentData(
                        SessionCreateParams.PaymentIntentData.builder()
                                .setTransferGroup(booking.getId().toString())
                                .putMetadata("bookingId", booking.getId().toString())
                                .build())
                .addLineItem(SessionCreateParams.LineItem.builder()
                        .setQuantity((long) quantity)
                        .setPriceData(SessionCreateParams.LineItem.PriceData.builder()
                                .setCurrency(booking.getCurrency().toLowerCase())
                                .setUnitAmount(totalMinorUnits / quantity)
                                .setProductData(SessionCreateParams.LineItem.PriceData.ProductData.builder()
                                        .setName(listingTitle)
                                        .build())
                                .build())
                        .build());

        addShippingLineItem(params, booking.getCurrency(),
                booking.getFulfilment().shippingPriceOrZero(),
                booking.getFulfilment().methodOrDefault());
        java.util.List<BigDecimal> fees = feesFor(java.util.List.of(booking.getAgreedPrice()));
        booking.setBuyerFee(fees.get(0));
        addBuyerProtectionLine(params, booking.getCurrency(), fees);

        Session session = Session.create(params.build());
        // For a payment-mode Checkout Session, Stripe creates the underlying PaymentIntent
        // synchronously — its ID is available immediately for us to store and reconcile later.
        return new CheckoutResult(session.getUrl(), session.getPaymentIntent());
    }

    /**
     * Creates ONE Stripe Checkout Session covering an entire cart — one line item per
     * booking, a single card charge.
     *
     * <p><b>Why one charge works even across several sellers:</b> this is a
     * "separate charges and transfers" setup, not a destination charge. The money lands
     * wholly on the platform balance and each seller is paid later by
     * {@link #transferToSeller} when their own booking is marked COMPLETED. A destination
     * charge could only ever pay one connected account, which would make a multi-seller
     * cart impossible to express as a single payment.
     *
     * <p>Every booking id is written into the PaymentIntent metadata so the webhook can
     * mark the whole order paid — see {@code findAllByPaymentIntentId}.
     *
     * @param bookings the bookings making up this order, all owned by the same buyer
     * @param titles   display names, index-aligned with {@code bookings}
     * @return the hosted checkout URL plus the PaymentIntent id to persist on every booking
     */
    @org.springframework.transaction.annotation.Transactional
    public CheckoutResult createCartCheckoutSession(java.util.List<Booking> bookings,
                                                    java.util.List<String> titles) throws StripeException {
        if (bookings == null || bookings.isEmpty()) {
            throw new IllegalArgumentException("Cannot start a checkout with no items");
        }

        for (var b : bookings) sellerSafety.lockAndRequireActive(b.getSellerId());
        // Stripe requires every line item in one session to share a currency.
        String currency = bookings.get(0).getCurrency();
        for (Booking b : bookings) {
            if (!currency.equalsIgnoreCase(b.getCurrency())) {
                throw new IllegalArgumentException(
                        "All items in one checkout must share a currency (found "
                        + currency + " and " + b.getCurrency() + ")");
            }
        }

        String ids = bookings.stream()
                .map(b -> b.getId().toString())
                .collect(java.util.stream.Collectors.joining(","));

        SessionCreateParams.Builder params = SessionCreateParams.builder()
                .setMode(SessionCreateParams.Mode.PAYMENT)
                .setSuccessUrl(frontendUrl + "/checkout/confirmation?payment=success&session_id={CHECKOUT_SESSION_ID}")
                .setCancelUrl(frontendUrl + "/checkout?payment=cancelled")
                // Booking ids go on the SESSION, not only on the PaymentIntent. Stripe does
                // not create the PaymentIntent until the customer actually starts paying, so
                // at this moment session.getPaymentIntent() is null and there is nothing to
                // store on the booking rows. The checkout.session.completed event carries
                // this metadata back, which is what lets the webhook mark the right orders
                // paid without needing a PaymentIntent id we never had.
                .putMetadata("bookingIds", ids)
                .setPaymentIntentData(
                        SessionCreateParams.PaymentIntentData.builder()
                                // One transfer group for the order, so the per-seller
                                // transfers made later all reconcile to this one charge.
                                .setTransferGroup("order_" + bookings.get(0).getId())
                                .putMetadata("bookingIds", ids)
                                .build());

        for (int i = 0; i < bookings.size(); i++) {
            Booking b = bookings.get(i);
            int qty = Math.max(1, b.getQuantity());
            long total = toMinorUnits(b.getAgreedPrice());
            params.addLineItem(SessionCreateParams.LineItem.builder()
                    .setQuantity((long) qty)
                    .setPriceData(SessionCreateParams.LineItem.PriceData.builder()
                            .setCurrency(b.getCurrency().toLowerCase())
                            // agreedPrice is the line total, so divide back out to the
                            // unit price Stripe multiplies by quantity.
                            .setUnitAmount(total / qty)
                            .setProductData(SessionCreateParams.LineItem.PriceData.ProductData.builder()
                                    .setName(i < titles.size() && titles.get(i) != null
                                            ? titles.get(i) : "Item")
                                    .build())
                            .build())
                    .build());
        }

        // One combined postage line rather than one per booking: a cart is a single charge,
        // and a buyer reading their receipt wants "Delivery" once, not five times.
        addShippingLineItem(params, currency,
                bookings.stream()
                        .map(b -> b.getFulfilment().shippingPriceOrZero())
                        .reduce(BigDecimal.ZERO, BigDecimal::add),
                null);
        java.util.List<BigDecimal> cartFees = feesFor(bookings.stream().map(Booking::getAgreedPrice).toList());
        for (int i = 0; i < bookings.size(); i++) bookings.get(i).setBuyerFee(cartFees.get(i));
        addBuyerProtectionLine(params, currency, cartFees);

        Session session = Session.create(params.build());
        return new CheckoutResult(session.getUrl(), session.getPaymentIntent());
    }

    /**
     * Creates a Checkout Session for a storefront order.
     *
     * <p>Separate from {@link #createCartCheckoutSession} because shop orders are their own
     * entity: the ids in metadata are {@code shopOrderIds}, and the buyer returns to the
     * shop's confirmation page rather than the marketplace one. Like the cart flow, the
     * charge lands on the platform balance and the seller is paid later.
     *
     * @param orders   the storefront orders in this purchase, all for the same buyer
     * @param shopSlug used to build the return URLs back to the right storefront
     */
    @org.springframework.transaction.annotation.Transactional
    public CheckoutResult createShopCheckoutSession(java.util.List<com.hustleup.marketplace.shop.model.ShopOrder> orders,
                                                    String shopSlug) throws StripeException {
        if (orders == null || orders.isEmpty()) {
            throw new IllegalArgumentException("Cannot start a checkout with no items");
        }

        for (var o : orders) sellerSafety.lockAndRequireActive(o.getSellerId());
        String currency = orders.get(0).getCurrency();
        for (var o : orders) {
            if (!currency.equalsIgnoreCase(o.getCurrency())) {
                throw new IllegalArgumentException("All items in one checkout must share a currency");
            }
        }

        String ids = orders.stream()
                .map(o -> o.getId().toString())
                .collect(java.util.stream.Collectors.joining(","));

        SessionCreateParams.Builder params = SessionCreateParams.builder()
                .setMode(SessionCreateParams.Mode.PAYMENT)
                // The dashboard's Shop orders tab, not the storefront: the buyer has just
                // paid, and what they want next is to see their order and follow it. The
                // previous target, /shop/{slug}/orders, was not a route at all — the client's
                // catch-all bounced them to the homepage with no acknowledgement of the sale.
                .setSuccessUrl(frontendUrl + "/dashboard?tab=orders&payment=success&session_id={CHECKOUT_SESSION_ID}")
                .setCancelUrl(frontendUrl + "/shop/" + shopSlug + "?payment=cancelled")
                // On the session, not only on the PaymentIntent: Stripe does not create the
                // PaymentIntent until the buyer starts paying, so there is nothing to store
                // on the order rows at this point. checkout.session.completed carries this
                // back, which is how the webhook knows which orders to mark paid.
                .putMetadata("shopOrderIds", ids)
                .setPaymentIntentData(
                        SessionCreateParams.PaymentIntentData.builder()
                                .setTransferGroup("shop_" + orders.get(0).getId())
                                .putMetadata("shopOrderIds", ids)
                                .build());

        for (var o : orders) {
            int qty = Math.max(1, o.getQuantity());
            long total = toMinorUnits(o.getTotalPrice());
            params.addLineItem(SessionCreateParams.LineItem.builder()
                    .setQuantity((long) qty)
                    .setPriceData(SessionCreateParams.LineItem.PriceData.builder()
                            .setCurrency(o.getCurrency().toLowerCase())
                            .setUnitAmount(total / qty)
                            .setProductData(SessionCreateParams.LineItem.PriceData.ProductData.builder()
                                    .setName(o.getProductName() != null ? o.getProductName() : "Item")
                                    .build())
                            .build())
                    .build());
        }

        addShippingLineItem(params, currency,
                orders.stream()
                        .map(o -> o.getFulfilment().shippingPriceOrZero())
                        .reduce(BigDecimal.ZERO, BigDecimal::add),
                orders.size() == 1 ? orders.get(0).getFulfilment().methodOrDefault() : null);
        java.util.List<BigDecimal> shopFees = feesFor(orders.stream().map(o -> o.getTotalPrice()).toList());
        for (int i = 0; i < orders.size(); i++) orders.get(i).setBuyerFee(shopFees.get(i));
        addBuyerProtectionLine(params, currency, shopFees);

        Session session = Session.create(params.build());
        return new CheckoutResult(session.getUrl(), session.getPaymentIntent());
    }

    /**
     * One payment for a whole cart: marketplace bookings and storefront orders together,
     * from any number of sellers.
     *
     * <p>Works for the same reason {@link #createCartCheckoutSession} does: the charge lands
     * on the platform balance, and each seller is paid by their own transfer once their part
     * of the order is done. Both id lists go in the session metadata, so the webhook (and
     * the buyer's return) mark every booking and every shop order paid from one event.
     */
    @org.springframework.transaction.annotation.Transactional
    public CheckoutResult createUnifiedCheckoutSession(java.util.List<Booking> bookings, java.util.List<String> titles,
                                                       java.util.List<com.hustleup.marketplace.shop.model.ShopOrder> orders)
            throws StripeException {
        bookings = bookings == null ? java.util.List.of() : bookings;
        orders = orders == null ? java.util.List.of() : orders;
        for (var b : bookings) sellerSafety.lockAndRequireActive(b.getSellerId());
        for (var o : orders) sellerSafety.lockAndRequireActive(o.getSellerId());
        if (bookings.isEmpty() && orders.isEmpty()) {
            throw new IllegalArgumentException("Cannot start a checkout with no items");
        }

        String currency = !bookings.isEmpty() ? bookings.get(0).getCurrency() : orders.get(0).getCurrency();
        for (Booking b : bookings) {
            if (!currency.equalsIgnoreCase(b.getCurrency())) throw new IllegalArgumentException("All items in one checkout must share a currency");
        }
        for (var o : orders) {
            if (!currency.equalsIgnoreCase(o.getCurrency())) throw new IllegalArgumentException("All items in one checkout must share a currency");
        }

        String bookingIds = bookings.stream().map(b -> b.getId().toString()).collect(java.util.stream.Collectors.joining(","));
        String shopOrderIds = orders.stream().map(o -> o.getId().toString()).collect(java.util.stream.Collectors.joining(","));
        // Stripe caps each metadata value at 500 characters, which is 13 UUIDs per list.
        if (bookingIds.length() > 500 || shopOrderIds.length() > 500) {
            throw new IllegalArgumentException("Too many items for one payment. Check out up to 13 marketplace items and 13 shop items at a time.");
        }
        String group = "cart_" + (!bookings.isEmpty() ? bookings.get(0).getId() : orders.get(0).getId());

        SessionCreateParams.PaymentIntentData.Builder intent = SessionCreateParams.PaymentIntentData.builder()
                .setTransferGroup(group);
        SessionCreateParams.Builder params = SessionCreateParams.builder()
                .setMode(SessionCreateParams.Mode.PAYMENT)
                .setSuccessUrl(frontendUrl + "/checkout/confirmation?payment=success&session_id={CHECKOUT_SESSION_ID}")
                .setCancelUrl(frontendUrl + "/checkout?payment=cancelled");
        if (!bookingIds.isEmpty()) { params.putMetadata("bookingIds", bookingIds); intent.putMetadata("bookingIds", bookingIds); }
        if (!shopOrderIds.isEmpty()) { params.putMetadata("shopOrderIds", shopOrderIds); intent.putMetadata("shopOrderIds", shopOrderIds); }
        params.setPaymentIntentData(intent.build());

        BigDecimal shipping = BigDecimal.ZERO;
        for (int i = 0; i < bookings.size(); i++) {
            Booking b = bookings.get(i);
            addLine(params, currency, i < titles.size() && titles.get(i) != null ? titles.get(i) : "Item",
                    Math.max(1, b.getQuantity()), toMinorUnits(b.getAgreedPrice()));
            shipping = shipping.add(b.getFulfilment().shippingPriceOrZero());
        }
        for (var o : orders) {
            addLine(params, currency, o.getProductName() != null ? o.getProductName() : "Item",
                    Math.max(1, o.getQuantity()), toMinorUnits(o.getTotalPrice()));
            shipping = shipping.add(o.getFulfilment().shippingPriceOrZero());
        }
        addShippingLineItem(params, currency, shipping, null);
        java.util.List<BigDecimal> goods = new java.util.ArrayList<>();
        bookings.forEach(b -> goods.add(b.getAgreedPrice()));
        orders.forEach(o -> goods.add(o.getTotalPrice()));
        java.util.List<BigDecimal> unifiedFees = feesFor(goods);
        for (int i = 0; i < bookings.size(); i++) bookings.get(i).setBuyerFee(unifiedFees.get(i));
        for (int i = 0; i < orders.size(); i++) orders.get(i).setBuyerFee(unifiedFees.get(bookings.size() + i));
        addBuyerProtectionLine(params, currency, unifiedFees);

        Session session = Session.create(params.build());
        return new CheckoutResult(session.getUrl(), session.getPaymentIntent());
    }

    /** Each item's share of the buyer protection fee, or zeros when the fee is not configured. */
    private java.util.List<BigDecimal> feesFor(java.util.List<BigDecimal> goodsTotals) {
        if (buyerProtection == null) return goodsTotals.stream().map(g -> BigDecimal.ZERO).toList();
        return buyerProtection.allocate(goodsTotals);
    }

    /**
     * The buyer protection fee as its own line, so the buyer sees on Stripe's page exactly
     * what it costs. The seller is paid from the goods price only, so the fee stays with
     * the platform without any change to the transfers.
     */
    private void addBuyerProtectionLine(SessionCreateParams.Builder params, String currency, java.util.List<BigDecimal> shares) {
        BigDecimal total = BuyerProtectionFee.sum(shares);
        if (total.signum() <= 0) return;
        params.addLineItem(SessionCreateParams.LineItem.builder()
                .setQuantity(1L)
                .setPriceData(SessionCreateParams.LineItem.PriceData.builder()
                        .setCurrency(currency.toLowerCase())
                        .setUnitAmount(toMinorUnits(total))
                        .setProductData(SessionCreateParams.LineItem.PriceData.ProductData.builder()
                                .setName(BuyerProtectionFee.LABEL)
                                .setDescription("Your money is held until you confirm your order arrived.")
                                .build())
                        .build())
                .build());
    }

    /** A line whose stored figure is the line total; Stripe wants the unit price. */
    private void addLine(SessionCreateParams.Builder params, String currency, String name, int qty, long lineTotal) {
        params.addLineItem(SessionCreateParams.LineItem.builder()
                .setQuantity((long) qty)
                .setPriceData(SessionCreateParams.LineItem.PriceData.builder()
                        .setCurrency(currency.toLowerCase())
                        .setUnitAmount(lineTotal / qty)
                        .setProductData(SessionCreateParams.LineItem.PriceData.ProductData.builder().setName(name).build())
                        .build())
                .build());
    }

    /**
     * Appends the postage the seller set on their listing or product as its own line item.
     *
     * <p>A separate line rather than folded into the item price, so the buyer sees on
     * Stripe's page exactly what the goods cost and exactly what delivery costs — and so the
     * order rows keep goods and postage apart, which is what stops a seller's revenue
     * figures being inflated by carrier charges.
     *
     * <p>Zero postage adds nothing: free delivery and collection should not put a "Delivery
     * 0,00" line on someone's receipt.
     *
     * @param method names the method on the line when the whole charge shares one; null for
     *               a mixed basket, where a single label would be a lie about some of it
     */
    private void addShippingLineItem(SessionCreateParams.Builder params, String currency,
                                     BigDecimal shipping, ShippingMethod method) {
        if (shipping == null || shipping.compareTo(BigDecimal.ZERO) <= 0) return;

        String label = method != null ? "Delivery — " + method.label() : "Delivery";
        params.addLineItem(SessionCreateParams.LineItem.builder()
                .setQuantity(1L)
                .setPriceData(SessionCreateParams.LineItem.PriceData.builder()
                        .setCurrency(currency.toLowerCase())
                        .setUnitAmount(toMinorUnits(shipping))
                        .setProductData(SessionCreateParams.LineItem.PriceData.ProductData.builder()
                                .setName(label)
                                .build())
                        .build())
                .build());
    }

    /** Simple holder so callers get both the redirect URL and the PaymentIntent id to persist. */
    public record CheckoutResult(String checkoutUrl, String paymentIntentId) {}

    /**
     * Pays the seller their share of a completed booking — the agreed price minus the
     * platform fee — directly to their connected Stripe account. Only ever called once
     * the booking's paymentStatus is {@code PAID}, i.e. a real charge exists to pay out from.
     *
     * @return the Stripe Transfer id, stored on the booking for reconciliation
     */
    /**
     * What the seller receives for a sale: the price minus the platform fee, plus postage in
     * full — the same arithmetic as the transfers below, for showing earnings before payout.
     */
    public BigDecimal sellerNet(BigDecimal gross, BigDecimal shipping) {
        BigDecimal keepFraction = BigDecimal.ONE.subtract(platformFeePercent.divide(BigDecimal.valueOf(100)));
        BigDecimal net = (gross == null ? BigDecimal.ZERO : gross).multiply(keepFraction);
        return net.add(shipping == null ? BigDecimal.ZERO : shipping).setScale(2, RoundingMode.HALF_UP);
    }

    @org.springframework.transaction.annotation.Transactional
    public String transferToSeller(Booking booking, String sellerStripeAccountId) throws StripeException {
        sellerSafety.lockAndRequireActive(booking.getSellerId());
        rejectDisputedRefund(booking.getPaymentIntentId());
        BigDecimal keepFraction = BigDecimal.ONE.subtract(
                platformFeePercent.divide(BigDecimal.valueOf(100)));
        long payoutMinorUnits = BigDecimal.valueOf(toMinorUnits(booking.getAgreedPrice()))
                .multiply(keepFraction)
                .setScale(0, RoundingMode.HALF_UP)
                .longValueExact();

        // Postage passes through whole, with no platform fee taken off it. The buyer paid it
        // as a separate line at checkout and the seller hands every zloty of it to a carrier
        // — commissioning it would leave a seller who quoted the exact postage out of pocket
        // on every order, which is a quiet way of teaching them to pad their shipping prices.
        payoutMinorUnits += toMinorUnits(booking.getFulfilment().shippingPriceOrZero());

        TransferCreateParams.Builder params = TransferCreateParams.builder()
                .setAmount(payoutMinorUnits)
                .setCurrency(booking.getCurrency().toLowerCase())
                .setDestination(sellerStripeAccountId)
                .setTransferGroup(booking.getId().toString())
                .putMetadata("bookingId", booking.getId().toString());

        applySourceCharge(params, booking.getPaymentIntentId(), "booking " + booking.getId());

        return createSellerTransfer(params, booking.getId().toString(), "booking-payout-" + booking.getId());
    }

    /**
     * Pays a storefront seller their share of an order — goods total minus the platform fee,
     * plus postage in full.
     *
     * <p>The storefront counterpart of {@link #transferToSeller(Booking, String)}, and it
     * splits the money the same way for the same reason: postage passes through untouched
     * because the seller hands every zloty of it to a carrier, and commissioning it would
     * leave a seller who quoted exact postage out of pocket on every order.
     *
     * <p>Only called against an order whose charge has actually been captured.
     *
     * @return the Stripe Transfer id, stored on the order for reconciliation
     */
    @org.springframework.transaction.annotation.Transactional
    public String transferToSeller(ShopOrder order, String sellerStripeAccountId) throws StripeException {
        sellerSafety.lockAndRequireActive(order.getSellerId());
        rejectDisputedRefund(order.getPaymentIntentId());
        BigDecimal keepFraction = BigDecimal.ONE.subtract(
                platformFeePercent.divide(BigDecimal.valueOf(100)));
        long payoutMinorUnits = BigDecimal.valueOf(toMinorUnits(order.getTotalPrice()))
                .multiply(keepFraction)
                .setScale(0, RoundingMode.HALF_UP)
                .longValueExact();

        payoutMinorUnits += toMinorUnits(order.getFulfilment().shippingPriceOrZero());

        TransferCreateParams.Builder params = TransferCreateParams.builder()
                .setAmount(payoutMinorUnits)
                .setCurrency(order.getCurrency().toLowerCase())
                .setDestination(sellerStripeAccountId)
                .setTransferGroup(order.getId().toString())
                .putMetadata("shopOrderId", order.getId().toString());

        applySourceCharge(params, order.getPaymentIntentId(), "order " + order.getId());

        return createSellerTransfer(params, order.getId().toString(), "shop-order-payout-" + order.getId());
    }

    private String createSellerTransfer(TransferCreateParams.Builder params, String legacyGroup,
                                        String key) throws StripeException {
        RequestOptions options = RequestOptions.builder().setIdempotencyKey(key).build();
        try {
            return Transfer.create(params.build(), options).getId();
        } catch (com.stripe.exception.IdempotencyException conflict) {
            if (params.build().getSourceTransaction() == null || params.build().getTransferGroup() != null) throw conflict;
            // Replaying the old request first returns any existing successful transfer.
            // Only the known, rejected group conflict permits a new corrected request key.
            try {
                return Transfer.create(params.setTransferGroup(legacyGroup).build(), options).getId();
            } catch (com.stripe.exception.InvalidRequestException previousFailure) {
                String message = previousFailure.getMessage();
                if (message == null || !message.contains("You cannot use `transfer_group` if the `source_transaction` already has one set")) {
                    throw previousFailure;
                }
            } finally {
                params.setTransferGroup((String) null);
            }
            return Transfer.create(params.build(), RequestOptions.builder()
                    .setIdempotencyKey(key + "-source-group-v2").build()).getId();
        }
    }

    /**
     * Ties a transfer to the specific charge it is paying out from.
     *
     * <h3>Why this is not optional</h3>
     * <p>Without {@code source_transaction} a transfer is drawn from the platform's
     * <em>available</em> balance. A card charge does not land there — it lands in
     * <em>pending</em> and only becomes available after Stripe's settlement delay, which is
     * days. So every payout failed with {@code balance_insufficient} the moment it was
     * attempted, was caught by the caller, logged, and left the money held. From the outside
     * that looked exactly like nothing happening: sellers onboarded, buyers confirmed
     * receipt, and no transfer ever appeared in Stripe.
     *
     * <p>With it, Stripe takes the funds from that charge directly and the transfer succeeds
     * immediately — which is the documented way to do separate charges and transfers, and the
     * only way it works at all in test mode, where the platform balance is generally zero.
     *
     * <p>Best-effort by design: a booking with no PaymentIntent (a free one, or a row
     * predating the field) still transfers the old way rather than being refused. That path
     * needs a funded platform balance, which is the correct behaviour for money that did not
     * come from a specific charge.
     *
     * @param reference what is being paid out, for the log line only
     */
    private void applySourceCharge(TransferCreateParams.Builder params,
                                   String paymentIntentId, String reference) {
        if (paymentIntentId == null || paymentIntentId.isBlank()) {
            log.warn("Payout for {} has no PaymentIntent — transferring from the platform balance, "
                     + "which needs available funds", reference);
            return;
        }
        try {
            String chargeId = PaymentIntent.retrieve(paymentIntentId).getLatestCharge();
            if (chargeId == null || chargeId.isBlank()) {
                log.warn("PaymentIntent {} for {} has no charge yet — transferring from the "
                         + "platform balance", paymentIntentId, reference);
                return;
            }
            params.setSourceTransaction(chargeId);
            // Stripe inherits the source charge's transfer group. A cart charge can
            // cover several bookings, so supplying an individual order's group conflicts.
            params.setTransferGroup((String) null);
        } catch (StripeException e) {
            // Not fatal. Falling through leaves a balance-funded transfer, which either works
            // or fails loudly at Transfer.create — better than refusing a payout here over a
            // lookup that might just be a transient network blip.
            log.warn("Could not resolve the charge behind {} for {}: {}",
                    paymentIntentId, reference, e.getMessage());
        }
    }

    /** Recovers the remaining seller transfer before a claim refund; safe to retry. */
    private void rejectDisputedRefund(String paymentIntentId) {
        if (paymentIntentId != null && disputes.existsByPaymentIntentId(paymentIntentId))
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,
                    "This payment has a bank dispute; reconcile it through the dispute process to avoid a duplicate refund");
    }

    public void pauseBankPayouts(String accountId) throws StripeException {
        com.stripe.model.Account.retrieve(accountId).update(java.util.Map.of(
                "settings", java.util.Map.of("payouts", java.util.Map.of("schedule", java.util.Map.of("interval", "manual")))));
    }

    public void recoverTransfer(String transferId) throws StripeException {
        Transfer transfer = Transfer.retrieve(transferId);
        // Stripe remains the source of truth if a refund failed after a successful reversal,
        // including retries after Stripe's idempotency-key retention window.
        if (Boolean.TRUE.equals(transfer.getReversed())) return;
        long remaining = transfer.getAmount() - (transfer.getAmountReversed() == null ? 0 : transfer.getAmountReversed());
        if (remaining <= 0) return;
        transfer.getReversals().create(
                com.stripe.param.TransferReversalCollectionCreateParams.builder().setAmount(remaining).build(),
                RequestOptions.builder().setIdempotencyKey("recover_" + transferId + "_" + remaining).build());
    }

    /** Refunds the whole PaymentIntent. Only correct when the charge paid for nothing else. */
    public void refundPayment(String paymentIntentId) throws StripeException {
        rejectDisputedRefund(paymentIntentId);
        Refund.create(RefundCreateParams.builder().setPaymentIntent(paymentIntentId).build());
    }

    /**
     * Refunds one order out of a charge.
     *
     * <p>A cart checkout is a single PaymentIntent covering many bookings and shop orders,
     * often from different sellers. Refunding the PaymentIntent in full when one of them is
     * cancelled would hand back money for goods the buyer still receives, so every
     * per-order refund names its own amount (goods plus that order's postage).
     *
     * <p>Idempotent on {@code reference}: a retried cancellation or claim resolution cannot
     * refund the same order twice.
     *
     * @param amount    what this order cost the buyer; null falls back to a full refund
     * @param reference the booking or shop order id, used as the idempotency key
     */
    public void refundPayment(String paymentIntentId, BigDecimal amount, UUID reference) throws StripeException {
        rejectDisputedRefund(paymentIntentId);
        if (amount == null || amount.compareTo(BigDecimal.ZERO) <= 0) {
            refundPayment(paymentIntentId);
            return;
        }
        // Survives Stripe's idempotency-key retention window if a previous API success
        // was followed by a local commit failure. Match this order, not a whole cart.
        for (Refund previous : Refund.list(com.stripe.param.RefundListParams.builder()
                .setPaymentIntent(paymentIntentId).setLimit(100L).build()).autoPagingIterable()) {
            if (previous.getMetadata() != null && String.valueOf(reference).equals(previous.getMetadata().get("orderId"))) {
                if ("succeeded".equals(previous.getStatus()) || "pending".equals(previous.getStatus())) return;
                throw new IllegalStateException("Previous order refund requires manual reconciliation");
            }
        }
        Refund result = Refund.create(RefundCreateParams.builder()
                        .setPaymentIntent(paymentIntentId)
                        .setAmount(toMinorUnits(amount))
                        .putMetadata("orderId", String.valueOf(reference))
                        .build(),
                RequestOptions.builder().setIdempotencyKey("refund_" + reference).build());
        if (!"succeeded".equals(result.getStatus()) && !"pending".equals(result.getStatus()))
            throw new IllegalStateException("Stripe refund requires manual reconciliation");
    }

    // Stripe amounts are always integers in the currency's smallest unit (e.g. groszy for PLN).
    private long toMinorUnits(BigDecimal amount) {
        return amount.multiply(BigDecimal.valueOf(100)).setScale(0, RoundingMode.HALF_UP).longValueExact();
    }
}
