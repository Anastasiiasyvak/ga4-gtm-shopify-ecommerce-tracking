# GA4 + GTM E-commerce Tracking for a Shopify Store

> **Status:** In progress. This repository is updated as the project moves forward.

End-to-end implementation of Google Analytics 4 e-commerce tracking via Google Tag Manager for **Reel Cozy**, a demo Shopify store built for this case study.

**Reel Cozy** is a fictional US brand selling themed movie night boxes, costume party accessories and sleepover essentials. The store, products and brand were created specifically to showcase a production-grade tracking setup. No real customers or client data are involved.

---

## The problem this project solves

Shopify store owners often face the same issues:

- GA4 purchase data doesn't match Shopify orders
- Key funnel steps (add to cart, checkout, payment) are missing or duplicated
- Nobody knows which channels and products actually drive revenue

This project shows how to plan, implement and QA a full e-commerce tracking setup that fixes all three.

## Progress

- [x] Demo Shopify store: products, variants, SKUs, collections, shipping rules, discount code, test payments
- [x] GA4 property and GTM container created and configured
- [x] Measurement plan: business goals, KPIs and event specification (14 events)
- [x] GTM installed on Shopify, GA4 base tag published
- [x] Storefront e-commerce events (6) via dataLayer and GTM, tested and published
- [x] Custom events (`scroll_depth`, `newsletter_signup`, `filter_used`) and site search, tested and published
- [x] Checkout e-commerce events (4) via Shopify custom pixel, with purchase deduplication, tested
- [x] GA4 settings: key events, custom dimensions, unwanted referrals
- [x] Consent Mode v2 connected to the Shopify cookie banner, tested
- [x] GTM container organised into folders (live version: v4 – folders)
- [ ] QA and Shopify vs GA4 reconciliation
- [ ] Case study and video walkthrough

## Scope

| Area | Details |
| --- | --- |
| Measurement plan | Business goals → KPIs → event specification |
| E-commerce events | `view_item_list`, `select_item`, `view_item`, `add_to_cart`, `remove_from_cart`, `view_cart`, `begin_checkout`, `add_shipping_info`, `add_payment_info`, `purchase` |
| Custom events | `newsletter_signup`, `filter_used`, `scroll_depth` |
| Enhanced measurement | `view_search_results` (site search, used instead of a custom `search` event to avoid duplicates) |
| Shopify checkout | Tracked via Shopify Customer Events (custom pixel) |
| Data quality | Duplicate purchase protection, internal traffic filter, QA log |
| Reconciliation | Shopify orders vs GA4 purchases |

## How storefront tracking works

```
Shopify theme snippet → dataLayer → GTM (1 Custom Event trigger + 1 GA4 Event tag) → GA4
```

- A Liquid snippet in the theme (`gtm/theme-datalayer-snippets.liquid`) pushes GA4-formatted e-commerce events to the dataLayer.
- Cart events fire only after Shopify confirms the change, so failed requests (e.g. out of stock) are not tracked.
- In GTM, one Custom Event trigger (regex) and one GA4 Event tag with "Send Ecommerce data" handle all six storefront events.
- Every event was checked in the browser console, GTM Preview and GA4 DebugView.

## How custom events work

Custom events are pushed from the same theme snippet. Each has its own Custom Event trigger and GA4 Event tag in GTM, with parameters read through Data Layer Variables.

| Event | When it fires | Parameters |
| --- | --- | --- |
| `scroll_depth` | The visitor scrolls 25 / 50 / 75 / 90% of the page (once per threshold) | `percent_scrolled` |
| `newsletter_signup` | Shopify reloads the page with `?customer_posted=true` after a successful signup. The event fires once, then the parameter is removed from the URL so a refresh does not count again. The email address is never sent. | `form_location` |
| `filter_used` | A collection filter is applied. The theme updates the URL without a reload, so the code watches URL changes (History API) and waits 1 s so typing a price does not create an event per digit. Removing filters is not counted. | `filter_name`, `filter_value` (e.g. `price` / `20-50`) |
| `view_search_results` | Site search. Collected by GA4 enhanced measurement from the `q` URL parameter; no GTM setup needed. | `search_term` |

## How checkout tracking works

```
Shopify checkout → Shopify standard events → custom pixel (Customer events) → gtag.js → GA4
```

GTM cannot run in Shopify checkout, so the four checkout events come from a custom pixel (`gtm/shopify-custom-pixel.js`):

| Shopify event | GA4 event | Key parameters |
| --- | --- | --- |
| `checkout_started` | `begin_checkout` | `value`, `items` |
| `checkout_shipping_info_submitted` | `add_shipping_info` | `shipping_tier` |
| `payment_info_submitted` | `add_payment_info` | `coupon` |
| `checkout_completed` | `purchase` | `transaction_id`, `value`, `tax`, `shipping`, `coupon` |

- **Revenue matches Shopify.** `value` = items after discounts, without tax and shipping; item `price` is the unit price after the discount, with the discount in `discount`. Test order: value 81.90 + shipping 15 + tax 8.59 = Shopify total 105.49.
- **Same user as the storefront.** The pixel runs in a sandbox and cannot read the storefront cookies itself, so it reads `_ga` through Shopify's browser API and passes `client_id` and `session_id` to GA4. Without this, every purchase would look like a new user with no traffic source.
- **Same categories as the storefront.** Shopify gives the pixel only the product type, not collections, so the theme snippet saves the category lookup to localStorage and the pixel reads it.
- **No duplicates.** Shopify fired `checkout_shipping_info_submitted` four times for one checkout; the pixel sends `add_shipping_info` once per shipping method. `purchase` is sent once per order ID (stored in localStorage), and never for declined payments.
- No personal data (email, name, address, phone) is sent to GA4.

## GA4 settings

- **Key events:** `purchase` (default) and `newsletter_signup` (business goal: grow the email list).
- **Custom dimensions (event scope):** Shipping tier, Form location, Filter name, Filter value, so these parameters can be used in reports. `percent_scrolled` uses GA4's built-in Percent scrolled dimension.
- **Unwanted referrals:** `tagassistant.google.com`, `paypal.com`, `shop.app`, `shopify.com`. Found on real data: 12 of 13 test sessions and the test purchase were credited to `tagassistant.google.com / referral` (GTM Preview).

## Consent Mode v2

```
Shopify cookie banner → Customer Privacy API → gtag('consent', 'update') → Google tags in GTM
```

`gtm/gtm-consent.liquid` is rendered in the theme **before** the GTM container:

- **Default:** all four signals (`ad_storage`, `analytics_storage`, `ad_user_data`, `ad_personalization`) are `denied` in the EEA, UK and Switzerland, where the Shopify cookie banner is shown, and `granted` elsewhere (the US).
- **Update:** the visitor's choice from the banner. Shopify Analytics → `analytics_storage`; Shopify Marketing → the three ad signals.
- The checkout pixel uses the Analytics permission, so Shopify runs it only after analytics consent.

Result: before the fix GA4 set `_ga` cookies before the visitor answered the banner. Now there are no GA4 cookies before Accept or after Decline, and they appear after Accept (screenshots 32–35).

## Issues found during QA

| Issue | Cause | Fix |
| --- | --- | --- |
| Two `page_view` hits per page | The theme updates the URL through the History API, and GA4 enhanced measurement counted it as a new page view | Turned off "Page changes based on browser history events" |
| `item_category` = "Home page" for one product | Shopify's hidden "Home page" collection was first in the product's collection list | Skip that collection and use the first real one |
| Empty `item_category` in cart events | The category lookup depended on pages the visitor had already seen | Build the lookup on the server for all products on every page |
| Two `view_cart` events per cart opening | The theme marks the cart dialog as open more than once | Fire only when the dialog changes from closed to open |
| GTM's built-in Scroll Depth trigger fired 25–90% on page load; a window scroll listener worked only with DevTools open | On wide screens the theme scrolls a page container, not the window | Custom code listens to scroll on any element and measures the one that scrolled (ignoring the cart drawer and small blocks) |
| A page refresh after newsletter signup would count a second signup | Shopify keeps `?customer_posted=true` in the URL | Remove the parameter from the URL right after the event |
| Checkout events would start a new GA4 user | The pixel sandbox has no access to the storefront `_ga` cookie | Read the cookie through Shopify's browser API and pass `client_id` / `session_id` |
| `item_category` in checkout = "Home" (product type) | Shopify does not give collections to pixels | The theme saves the storefront category lookup to localStorage for the pixel |
| `checkout_shipping_info_submitted` fired 4 times in one checkout | Shopify repeats it on every address or shipping change | Send `add_shipping_info` once per checkout and shipping method |
| `payment_type` cannot be sent | Shopify has no transactions yet at `payment_info_submitted` | Documented as a platform limitation (the parameter is optional) |
| Test sessions and a purchase credited to `tagassistant.google.com / referral` | GTM Preview opens the store from Tag Assistant | Unwanted referrals for Tag Assistant, payment and Shopify domains |
| GA4 cookies set before the visitor answered the cookie banner (GDPR risk in Europe) | GTM loaded GA4 with no consent signals | Consent Mode v2 with defaults set before GTM and updates from the Shopify Customer Privacy API |

Full test cases are in the QA Log tab of the measurement plan.

## Tech stack

Shopify · Liquid · JavaScript · Google Tag Manager · Google Analytics 4 · Shopify Customer Events · Shopify Customer Privacy API · Google Consent Mode v2 · Tag Assistant · GA4 DebugView · Google Sheets

## Repository structure

```
├── docs/           Measurement plan and QA log
├── gtm/            Theme dataLayer code, exported GTM container (JSON) and custom pixel code
├── screenshots/    Store, GTM Preview, DebugView and QA screenshots
└── case-study/     Full case study write-up
```

## Demo

- **Live store:** [reel-cozy.myshopify.com](https://reel-cozy.myshopify.com) (password: `reelcozy`; Shopify development stores are always password protected)
- **Measurement plan:** [Google Sheet (view only)](https://docs.google.com/spreadsheets/d/118zeVlSlUoL5wLcUmnNEzaojKMSldGNu5-D8vvUjH-g/edit?usp=sharing)
- **Video walkthrough:** coming soon

## Credits

- Product photos: [Unsplash](https://unsplash.com) and [Pexels](https://www.pexels.com) (free license)
- Movie Night Box images: AI-generated with Google Gemini

## Author

**Anastasiia Syvak** · Web & E-commerce Analytics (GA4, GTM, Looker Studio, BigQuery)
