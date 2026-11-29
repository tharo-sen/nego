-- SlideLabs Shop Hub
-- Run once in the Supabase SQL editor before the app is used.
-- A click is a shopper tap. A verified order is a separate row from a Shopee order CSV.
-- Nothing here copies clicks into orders.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  description text not null default '',
  price_label text not null default '',
  image_url text,
  shopee_url text not null,
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  code text not null unique,
  creator_name text not null,
  creator_video_url text not null,
  created_at timestamptz not null default now()
);

-- Shopper taps. No amount, no order id.
create table if not exists public.clicks (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  seller_id uuid not null references public.profiles (id) on delete cascade,
  creator_name text not null,
  creator_video_url text not null,
  user_agent text,
  clicked_at timestamptz not null default now()
);

-- Confirmed Shopee orders imported from CSV. click_id is the sub_id on the outbound link.
create table if not exists public.verified_orders (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  click_id uuid not null references public.clicks (id) on delete cascade,
  seller_id uuid not null references public.profiles (id) on delete cascade,
  creator_name text not null,
  creator_video_url text not null,
  external_order_id text not null unique,
  amount_cents integer,
  currency text not null default 'USD',
  source text not null default 'shopee_csv',
  verified_at timestamptz not null default now()
);

create index if not exists products_seller_id_idx on public.products (seller_id);
create index if not exists campaigns_seller_id_idx on public.campaigns (seller_id);
create index if not exists clicks_campaign_id_idx on public.clicks (campaign_id);
create index if not exists clicks_clicked_at_idx on public.clicks (clicked_at);
create index if not exists verified_orders_click_id_idx on public.verified_orders (click_id);
create index if not exists verified_orders_campaign_id_idx on public.verified_orders (campaign_id);

comment on table public.clicks is 'Shopper taps on Buy on Shopee. A click is not a verified order.';
comment on table public.verified_orders is 'Shopee orders imported from CSV and tied to a click via sub_id. Never written by the click action.';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.campaigns enable row level security;
alter table public.clicks enable row level security;
alter table public.verified_orders enable row level security;

alter table public.profiles force row level security;
alter table public.products force row level security;
alter table public.campaigns force row level security;
alter table public.clicks force row level security;
alter table public.verified_orders force row level security;

revoke all on public.profiles, public.products, public.campaigns, public.clicks, public.verified_orders from public, anon, authenticated;

grant usage on schema public to anon, authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select on public.products to anon;
grant select, insert, delete on public.campaigns to authenticated;
grant select on public.campaigns to anon;
grant select on public.clicks to authenticated;
grant insert on public.clicks to anon, authenticated;
grant select, insert on public.verified_orders to authenticated;

-- Shoppers (anon) read published products only.
drop policy if exists products_select_public on public.products;
create policy products_select_public on public.products
  for select to anon
  using (published = true);

-- Sellers read and change only their own rows, including drafts.
drop policy if exists products_select_own on public.products;
create policy products_select_own on public.products
  for select to authenticated
  using (seller_id = auth.uid());

drop policy if exists products_insert_own on public.products;
create policy products_insert_own on public.products
  for insert to authenticated
  with check (seller_id = auth.uid());

drop policy if exists products_update_own on public.products;
create policy products_update_own on public.products
  for update to authenticated
  using (seller_id = auth.uid())
  with check (seller_id = auth.uid());

drop policy if exists products_delete_own on public.products;
create policy products_delete_own on public.products
  for delete to authenticated
  using (seller_id = auth.uid());

drop policy if exists campaigns_select_own on public.campaigns;
create policy campaigns_select_own on public.campaigns
  for select to authenticated
  using (seller_id = auth.uid());

drop policy if exists campaigns_select_public on public.campaigns;
create policy campaigns_select_public on public.campaigns
  for select to anon
  using (exists (
    select 1 from public.products p
    where p.id = campaigns.product_id and p.published = true
  ));

drop policy if exists campaigns_insert_own on public.campaigns;
create policy campaigns_insert_own on public.campaigns
  for insert to authenticated
  with check (
    seller_id = auth.uid()
    and exists (
      select 1 from public.products p
      where p.id = product_id and p.seller_id = auth.uid() and p.published = true
    )
  );

drop policy if exists campaigns_delete_own on public.campaigns;
create policy campaigns_delete_own on public.campaigns
  for delete to authenticated
  using (seller_id = auth.uid());

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid());

drop policy if exists clicks_select_own on public.clicks;
create policy clicks_select_own on public.clicks
  for select to authenticated
  using (seller_id = auth.uid());

drop policy if exists clicks_insert_matching_campaign on public.clicks;
create policy clicks_insert_matching_campaign on public.clicks
  for insert to anon, authenticated
  with check (exists (
    select 1
    from public.campaigns c
    join public.products p on p.id = c.product_id
    where c.id = clicks.campaign_id
      and c.seller_id = clicks.seller_id
      and c.creator_name = clicks.creator_name
      and c.creator_video_url = clicks.creator_video_url
      and p.published = true
  ));

drop policy if exists verified_orders_select_own on public.verified_orders;
create policy verified_orders_select_own on public.verified_orders
  for select to authenticated
  using (seller_id = auth.uid());

drop policy if exists verified_orders_insert_own on public.verified_orders;
create policy verified_orders_insert_own on public.verified_orders
  for insert to authenticated
  with check (
    seller_id = auth.uid()
    and exists (
      select 1 from public.clicks k
      where k.id = verified_orders.click_id
        and k.seller_id = auth.uid()
        and k.campaign_id = verified_orders.campaign_id
        and k.creator_name = verified_orders.creator_name
        and k.creator_video_url = verified_orders.creator_video_url
    )
  );

-- No UPDATE or DELETE policies on clicks or verified_orders.
-- No INSERT policy on verified_orders for anon.

-- One read-only view: which creator video drove the most Shopee clicks this week
-- (Monday 00:00 Asia/Phnom_Penh), and which of those clicks tie to a verified order.
-- security_invoker keeps each seller inside their own RLS scope.
create or replace view public.creator_video_week_report
with (security_invoker = true) as
with week_clicks as (
  select
    k.seller_id,
    k.creator_name,
    k.creator_video_url,
    c.code as campaign_code,
    k.id as click_id,
    k.clicked_at,
    o.id as verified_order_id,
    o.external_order_id,
    o.amount_cents,
    o.currency
  from public.clicks k
  join public.campaigns c on c.id = k.campaign_id
  left join public.verified_orders o on o.click_id = k.id
  where k.clicked_at >= (
    date_trunc('week', timezone('Asia/Phnom_Penh', now()))
    at time zone 'Asia/Phnom_Penh'
  )
),
totals as (
  select
    seller_id,
    creator_video_url,
    count(*) as video_clicks_this_week,
    count(verified_order_id) as clicks_tied_to_verified_orders
  from week_clicks
  group by seller_id, creator_video_url
)
select
  w.seller_id,
  w.creator_name,
  w.creator_video_url,
  w.campaign_code,
  w.click_id,
  w.clicked_at,
  w.verified_order_id,
  w.external_order_id,
  w.amount_cents,
  w.currency,
  t.video_clicks_this_week,
  t.clicks_tied_to_verified_orders,
  rank() over (
    partition by w.seller_id
    order by t.video_clicks_this_week desc, w.creator_video_url
  ) as video_rank_this_week
from week_clicks w
join totals t
  on t.seller_id = w.seller_id
 and t.creator_video_url = w.creator_video_url;

comment on view public.creator_video_week_report is
  'Read-only. Ranks creator videos by Shopee clicks in the current Phnom Penh week and shows which of those clicks have a verified order.';

revoke all on public.creator_video_week_report from public, anon;
grant select on public.creator_video_week_report to authenticated;
