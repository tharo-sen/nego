# SlideLabs Shop Hub

Sellers publish a Shopee product, attach a creator and a creator video, and share a campaign link. A shopper on any browser can open that link and tap **Buy on Shopee**. The tap is stored as a click, then the browser goes to Shopee. Verified orders come from a Shopee order CSV and live in a different table. A click is never counted as a sale.

This folder is a Next.js app beside the Nego negotiation app. It does not replace Nego.

## Run it here

```bash
cd shop-hub
npm install
npm test
npm run dev
```

Open http://localhost:3010.

With `SUPABASE_URL` and `SUPABASE_ANON_KEY` unset, every browser that can reach this server shares one SQLite database (`shop-hub/data/`, not committed). That is enough to try two sessions on one machine. Another device needs Supabase.

## What a seller does

1. Create an account and publish a product (a draft stays hidden from shoppers).
2. Create a campaign link with the creator's name and video URL.
3. Send `/c/<code>` to a shopper.
4. After Shopee confirms orders, paste a CSV. Columns: `order_id`, `sub_id` (the click id this app adds to the Shopee URL), optional `amount` and `currency`.

The desk shows clicks and verified orders in separate columns. The week panel answers, in Asia/Phnom_Penh (Monday 00:00): which creator video drove the most Shopee clicks this week, and which of those clicks have a verified order.

## Supabase

Run `supabase/migrations/001_shop_hub.sql` in the Supabase SQL editor before signing up. It creates the tables, row level security, and the read-only view `public.creator_video_week_report`.

Row level security:

- A seller can read and change only their own products, campaigns, clicks, and verified orders.
- Shoppers (the anon role) can read a product or campaign only when the product is published.
- A click insert must match that campaign's seller, creator, and creator video, and the product must be published.
- Clicks cannot be updated or deleted. They have no amount column.
- A verified order insert must point at the seller's own click. The click route never writes this table.
- `creator_video_week_report` is a read-only view with `security_invoker`, so a seller only sees their own week.

## Account settings

Do not paste secret values into chat. Put them in `shop-hub/.env.local` for a local run, or in the host's server secret store under the same names. None of these use a `NEXT_PUBLIC_` prefix.

| Setting | Where the value comes from | Where it goes |
| --- | --- | --- |
| `SUPABASE_URL` | Supabase → Project Settings → API → Project URL | Server env. Required for a link that works on another device. |
| `SUPABASE_ANON_KEY` | Supabase → Project Settings → API → anon public key | Server env, same place as the URL. Required with the URL. The browser does not receive it. |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → service_role key | Optional server secret only. This app does not read it. Do not put it in the browser. |
| `SHOPEE_AFFILIATE_ID` | The affiliate id from the Shopee affiliate program | Server env. Sent as `affiliate_id` on the Buy redirect. Clicks still record if it is empty. |
| `SHOP_HUB_ORIGIN` | The public origin, such as `https://your-host` | Server env when the site is served over HTTPS, so the session cookie is marked Secure. |

Supabase dashboard → Authentication → Providers: turn **Email** on (email and password).

Supabase dashboard → Authentication → URL configuration:

- Site URL: the origin shoppers and sellers use (`http://localhost:3010` locally, or the deployed origin).
- Additional redirect URLs: `{origin}/auth/callback` for each origin, including `http://localhost:3010/auth/callback`.

If "Confirm email" is on, the confirmation link must land on `/auth/callback`. The seller can publish only after that session exists.

The Buy redirect is the product URL plus `sub_id=<click id>` and, when set, `affiliate_id=<SHOPEE_AFFILIATE_ID>`. The order CSV `sub_id` column must be that click id. If a Shopee market uses different parameter names, say so before changing them.

## Tests

`npm test` checks ownership, published-only reads, click versus order, the Phnom Penh week ranking, the SQL policies, and that Supabase calls use the seller's token for mutations and the anon key for a shopper click.

With the app running, `node tests/browser-two-session.mjs` opens two browsers: a seller creates a campaign, a logged-out shopper taps Buy, and a second seller cannot see the first seller's data.
