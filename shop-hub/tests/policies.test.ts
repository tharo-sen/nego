import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sql = readFileSync(new URL("../supabase/migrations/001_shop_hub.sql", import.meta.url), "utf8");
const revokeTrigger = readFileSync(new URL("../supabase/migrations/002_revoke_handle_new_user_execute.sql", import.meta.url), "utf8");

function policy(name: string): string {
  const match = sql.match(new RegExp(`create policy ${name}[\\s\\S]*?;`));
  assert.ok(match, `missing policy ${name}`);
  return match[1] ? match[0] : match[0];
}

test("shoppers read only published rows and sellers stay on their own rows", () => {
  const publicProducts = policy("products_select_public");
  assert.match(publicProducts, /for select to anon/);
  assert.match(publicProducts, /published = true/);
  const ownProducts = policy("products_select_own");
  assert.match(ownProducts, /for select to authenticated/);
  assert.match(ownProducts, /seller_id = auth\.uid\(\)/);
  assert.doesNotMatch(ownProducts, /published/);
  const publicCampaigns = policy("campaigns_select_public");
  assert.match(publicCampaigns, /for select to anon/);
  assert.match(publicCampaigns, /p\.published = true/);
  assert.match(policy("campaigns_select_own"), /seller_id = auth\.uid\(\)/);
  assert.match(policy("clicks_select_own"), /seller_id = auth\.uid\(\)/);
  assert.match(policy("verified_orders_select_own"), /seller_id = auth\.uid\(\)/);
});

test("a click cannot become an order inside the database", () => {
  assert.match(sql, /create table if not exists public\.clicks \([\s\S]*?clicked_at/);
  const clicks = sql.slice(sql.indexOf("create table if not exists public.clicks"), sql.indexOf("create table if not exists public.verified_orders"));
  assert.doesNotMatch(clicks, /amount/);
  assert.doesNotMatch(clicks, /order_id/);
  assert.match(sql, /create table if not exists public\.verified_orders/);
  assert.match(sql, /click_id uuid not null references public\.clicks/);
  assert.match(policy("verified_orders_insert_own"), /k\.id = verified_orders\.click_id/);
  assert.match(policy("clicks_insert_matching_campaign"), /p\.published = true/);
  assert.match(policy("clicks_insert_matching_campaign"), /c\.creator_video_url = clicks\.creator_video_url/);
  assert.doesNotMatch(sql, /create policy clicks_update/);
  assert.doesNotMatch(sql, /create policy verified_orders_update/);
  assert.match(sql, /revoke all on public\.profiles, public\.products, public\.campaigns, public\.clicks, public\.verified_orders from public, anon, authenticated/);
  assert.doesNotMatch(sql, /grant update on public\.clicks/);
  assert.doesNotMatch(sql, /grant insert on public\.verified_orders to anon/);
  assert.match(sql, /A click is not a verified order/);
});

test("the week view ranks creator videos and is read only", () => {
  assert.match(sql, /create or replace view public\.creator_video_week_report/);
  assert.match(sql, /security_invoker = true/);
  assert.match(sql, /Asia\/Phnom_Penh/);
  assert.match(sql, /video_rank_this_week/);
  assert.match(sql, /clicks_tied_to_verified_orders/);
  assert.match(sql, /grant select on public\.creator_video_week_report to authenticated/);
  assert.match(sql, /revoke all on public\.creator_video_week_report from public, anon/);
  assert.doesNotMatch(sql, /create policy anon_select_week/);
});

test("the signup trigger cannot be called through the API", () => {
  assert.match(revokeTrigger, /revoke execute on function public\.handle_new_user\(\) from public, anon, authenticated/);
});
