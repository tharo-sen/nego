import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createSupabaseStore } from "../lib/store/supabase";

const seller = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "malis@shop.test",
  displayName: "Malis",
  accessToken: "seller-jwt",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("seller mutations use the seller token and a shopper click uses the anon key", async () => {
  const calls: { url: string; method: string; authorization: string; body: unknown }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const raw = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    calls.push({
      url,
      method: init?.method ?? "GET",
      authorization: headers.get("authorization") ?? "",
      body: raw,
    });
    assert.equal(headers.get("apikey"), "anon-key");
    assert.equal(headers.get("authorization")?.includes("service"), false);
    if (url.endsWith("/rest/v1/products") && init?.method === "POST") {
      return json([{
        id: "22222222-2222-4222-8222-222222222222",
        seller_id: seller.id,
        title: "Kettle",
        description: "",
        price_label: "",
        image_url: null,
        shopee_url: "https://shopee.com.kh/kettle",
        published: false,
        created_at: "2026-11-29T00:00:00.000Z",
      }]);
    }
    if (url.includes("/rest/v1/campaigns?") && (init?.method ?? "GET") === "GET") {
      return json([{
        id: "33333333-3333-4333-8333-333333333333",
        code: "abcd2345",
        seller_id: seller.id,
        creator_name: "Dara Meas",
        creator_video_url: "https://cdn.example.com/dara.mp4",
        products: { shopee_url: "https://shopee.com.kh/kettle", published: true },
      }]);
    }
    if (url.endsWith("/rest/v1/clicks") && init?.method === "POST") {
      return new Response(null, { status: 201 });
    }
    return json([]);
  };

  const hub = createSupabaseStore({ url: "https://example.supabase.co", anonKey: "anon-key", fetchImpl });
  await assert.rejects(() => hub.createProduct({ ...seller, accessToken: undefined }, {
    title: "Kettle",
    description: "",
    priceLabel: "",
    shopeeUrl: "https://shopee.com.kh/kettle",
    imageUrl: null,
  }), /Sign in required/);

  const product = await hub.createProduct(seller, {
    title: "Kettle",
    description: "",
    priceLabel: "",
    shopeeUrl: "https://shopee.com.kh/kettle",
    imageUrl: null,
  });
  assert.equal(product.published, false);
  assert.equal(product.sellerId, seller.id);
  const create = calls.find((call) => call.url.endsWith("/rest/v1/products") && call.method === "POST");
  assert.equal(create?.authorization, "Bearer seller-jwt");
  assert.equal((create?.body as { seller_id: string; published: boolean }).seller_id, seller.id);
  assert.equal((create?.body as { published: boolean }).published, false);

  const click = await hub.recordClick("abcd2345", {});
  assert.equal(click?.recorded, "click");
  assert.equal(click?.creatorName, "Dara Meas");
  assert.equal(new URL(click!.redirectUrl).searchParams.get("sub_id"), click?.clickId);
  const clickCall = calls.find((call) => call.url.endsWith("/rest/v1/clicks"));
  assert.equal(clickCall?.authorization, "Bearer anon-key");
  assert.equal((clickCall?.body as { creator_name: string }).creator_name, "Dara Meas");
  assert.equal((clickCall?.body as { id: string }).id, click?.clickId);
  assert.equal(calls.some((call) => call.url.includes("verified_orders")), false);
});

test("the supabase client never reads the service role key", () => {
  const source = readFileSync(new URL("../lib/store/supabase.ts", import.meta.url), "utf8");
  assert.equal(source.includes("SERVICE_ROLE"), false);
});

test("signup asks the confirmation link to return to this site", async () => {
  const previous = process.env.SHOP_HUB_ORIGIN;
  process.env.SHOP_HUB_ORIGIN = "http://127.0.0.1:3010";
  const calls: string[] = [];
  try {
    const hub = createSupabaseStore({
      url: "https://example.supabase.co",
      anonKey: "anon-key",
      fetchImpl: async (input) => {
        calls.push(String(input));
        return json({ id: seller.id, email: seller.email, confirmation_sent_at: "2026-11-29T00:00:00Z" });
      },
    });
    const result = await hub.signUp({ email: seller.email, password: "test-password-123", displayName: "Malis" });
    assert.equal(result.status, "confirm_email");
  } finally {
    if (previous === undefined) delete process.env.SHOP_HUB_ORIGIN;
    else process.env.SHOP_HUB_ORIGIN = previous;
  }
  const target = new URL(calls[0]);
  assert.equal(target.pathname, "/auth/v1/signup");
  assert.equal(target.searchParams.get("redirect_to"), "http://127.0.0.1:3010/auth/callback");
});
