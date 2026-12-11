// Reel Cozy – GA4 checkout (Shopify custom pixel)
// Shopify Admin → Settings → Customer events → Add custom pixel.
// Customer privacy: Permission = Required (Analytics); Data sale = does not qualify.
//
// Sends 4 checkout events to GA4: begin_checkout, add_shipping_info,
// add_payment_info, purchase. Storefront events are sent by GTM, not here
// (one source per event, so nothing is counted twice).
// No personal data (email, name, address, phone) is ever sent.

var RC_MEASUREMENT_ID = 'G-4PC0423RGS';
var RC_DEBUG = true; // true = events appear in GA4 DebugView. Set to false after QA.

// 1) Load GA4 (gtag.js) inside the pixel
var rcScript = document.createElement('script');
rcScript.src = 'https://www.googletagmanager.com/gtag/js?id=' + RC_MEASUREMENT_ID;
rcScript.async = true;
document.head.appendChild(rcScript);
window.dataLayer = window.dataLayer || [];
function gtag() { dataLayer.push(arguments); }
gtag('js', new Date());

// 2) Keep the same GA4 user and session as the storefront.
// The pixel runs in a sandbox and cannot read the storefront cookies itself,
// so we read them through Shopify's browser API and pass them to GA4.
async function rcGaIds() {
  var ids = {};
  var ga = await browser.cookie.get('_ga'); // e.g. GA1.1.123456789.1765000000
  if (ga) ids.client_id = ga.split('.').slice(-2).join('.');
  var gs = await browser.cookie.get('_ga_' + RC_MEASUREMENT_ID.replace('G-', ''));
  var match = gs && gs.match(/^GS\d\.\d\.s?(\d+)/); // the session id is the first number
  if (match) ids.session_id = match[1];
  return ids;
}

// Runs once when the pixel starts; every event waits for it
var rcReady = rcGaIds().then(function (ids) {
  var config = { send_page_view: false };
  if (ids.client_id) config.client_id = ids.client_id;
  if (ids.session_id) config.session_id = ids.session_id;
  if (RC_DEBUG) {
    config.debug_mode = true;
    console.log('[RC pixel] GA ids', ids);
  }
  gtag('config', RC_MEASUREMENT_ID, config);
  // Product categories saved by the theme snippet (handle -> collection name)
  return browser.localStorage.getItem('rc_cats');
}).then(function (saved) {
  try { return JSON.parse(saved) || {}; } catch (e) { return {}; }
});

// 3) Send each event only once (Shopify can repeat checkout events)
var rcSent = {};
async function rcOnce(key, storage) {
  if (rcSent[key]) return false;                // already sent on this page
  rcSent[key] = true;
  if (await storage.getItem(key)) return false; // already sent before a reload
  await storage.setItem(key, '1');
  return true;
}

function rcRound(n) { return Math.round(n * 100) / 100; }

// 4) Shopify line items -> GA4 items
function rcItems(checkout, cats) {
  return (checkout.lineItems || []).map(function (line) {
    var variant = line.variant || {};
    var product = variant.product || {};
    var qty = line.quantity || 1;
    var discount = 0;
    (line.discountAllocations || []).forEach(function (a) { discount += a.amount.amount; });
    var unitDiscount = rcRound(discount / qty);
    var handle = (product.url || '').split('/products/')[1] || '';
    var item = {
      item_id: variant.sku,
      item_name: product.title,
      item_brand: product.vendor,
      item_category: cats[handle] || '',
      price: rcRound(variant.price.amount - unitDiscount), // unit price after discount
      quantity: qty
    };
    if (variant.title && variant.title !== 'Default Title') item.item_variant = variant.title;
    if (unitDiscount > 0) item.discount = unitDiscount;
    return item;
  });
}

function rcCoupon(checkout) {
  return (checkout.discountApplications || [])
    .filter(function (d) { return d.type === 'DISCOUNT_CODE'; })
    .map(function (d) { return d.title; })
    .join(',');
}

// Parameters shared by all checkout events
function rcBase(checkout, cats) {
  var items = rcItems(checkout, cats);
  var value = 0;
  items.forEach(function (it) { value += it.price * it.quantity; });
  var params = { currency: checkout.currencyCode, value: rcRound(value), items: items };
  var coupon = rcCoupon(checkout);
  if (coupon) params.coupon = coupon;
  return params;
}

// 5) Send to GA4
function rcSend(name, params, event) {
  params.send_to = RC_MEASUREMENT_ID;
  params.page_location = event.context.document.location.href;
  params.page_title = event.context.document.title;
  if (RC_DEBUG) params.debug_mode = true;
  gtag('event', name, params);
  if (RC_DEBUG) console.log('[RC pixel] sent ' + name, params);
}

// 6) Shopify checkout events -> GA4 events
// (Each subscription is written out in full: Shopify checks the code for
// analytics.subscribe('event_name', ...) and warns if it cannot find any.)
analytics.subscribe('checkout_started', async function (event) {
  var checkout = event.data.checkout;
  var cats = await rcReady;
  if (!(await rcOnce('rc_begin_' + checkout.token, browser.sessionStorage))) return;
  rcSend('begin_checkout', rcBase(checkout, cats), event);
});

analytics.subscribe('checkout_shipping_info_submitted', async function (event) {
  var checkout = event.data.checkout;
  var cats = await rcReady;
  var option = ((checkout.delivery || {}).selectedDeliveryOptions || [])[0] || {};
  var tier = option.title || '';
  if (!(await rcOnce('rc_ship_' + checkout.token + '_' + tier, browser.sessionStorage))) return;
  var params = rcBase(checkout, cats);
  if (tier) params.shipping_tier = tier;
  rcSend('add_shipping_info', params, event);
});

analytics.subscribe('payment_info_submitted', async function (event) {
  var checkout = event.data.checkout;
  var cats = await rcReady;
  // Note: Shopify has no transactions yet at this step, so payment_type is usually empty
  var tx = (checkout.transactions || [])[0] || {};
  var type = (tx.paymentMethod || {}).type || '';
  if (!(await rcOnce('rc_pay_' + checkout.token + '_' + type, browser.sessionStorage))) return;
  var params = rcBase(checkout, cats);
  if (type) params.payment_type = type;
  rcSend('add_payment_info', params, event);
});

analytics.subscribe('checkout_completed', async function (event) {
  var checkout = event.data.checkout;
  var cats = await rcReady;
  var orderId = checkout.order && checkout.order.id;
  if (!orderId) return;
  // localStorage, not sessionStorage: the same order must never be sent twice
  if (!(await rcOnce('rc_purchase_' + orderId, browser.localStorage))) return;
  var params = rcBase(checkout, cats);
  params.transaction_id = orderId;
  params.tax = rcRound((checkout.totalTax || {}).amount || 0);
  params.shipping = rcRound((checkout.shippingLine && checkout.shippingLine.price.amount) || 0);
  rcSend('purchase', params, event);
});
