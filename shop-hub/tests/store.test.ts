import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { parseOrderCsv } from "../lib/orders";
import { shopeeRedirect } from "../lib/redirect";
import { createLocalStore } from "../lib/store/local";
import { parseCredentials, parseProductInput } from "../lib/validate";
import { phnomPenhWeekStart } from "../lib/week";

const shopee = "https://shopee.com.kh/ceramic-kettle";
const videoA = "https://cdn.example.com/dara-kettle.mp4";
const videoB = "https://cdn.example.com/dara-other.mp4";

function store() {
  return createLocalStore(new DatabaseSync(":memory:"));
}

async function seller(dbStore: ReturnType<typeof store>, email: string, name: string) {
  const result = await dbStore.signUp({ email, password: "test-password-123", displayName: name });
  assert.equal(result.status, "session");
  return result.status === "session" ? result : null;
}

test("monday week start is Phnom Penh local midnight", () => {
  const start = phnomPenhWeekStart(new Date("2026-11-29T13:00:00.000Z"));
  assert.equal(start.toISOString(), "2026-11-22T17:00:00.000Z");
});

test("login accepts an empty name", () => {
  const parsed = parseCredentials({ email: "malis@shop.test", password: "test-password-123", displayName: "" });
  assert.equal(parsed.displayName, undefined);
  assert.equal(parsed.email, "malis@shop.test");
});

test("product input ignores a caller-supplied seller id", () => {
  const parsed = parseProductInput({
    title: "Kettle",
    shopeeUrl: shopee,
    sellerId: "someone-else",
  });
  assert.equal("sellerId" in parsed, false);
  assert.throws(() => parseProductInput({ title: "Kettle", shopeeUrl: "javascript:alert(1)" }), /Shopee URL/);
});

test("redirect carries the click id and optional affiliate id", () => {
  const plain = new URL(shopeeRedirect(shopee, "click-1", ""));
  assert.equal(plain.searchParams.get("sub_id"), "click-1");
  assert.equal(plain.searchParams.get("affiliate_id"), null);
  const tagged = new URL(shopeeRedirect(shopee, "click-1", "aff-test"));
  assert.equal(tagged.searchParams.get("affiliate_id"), "aff-test");
  assert.equal(tagged.searchParams.get("sub_id"), "click-1");
});

test("seller ownership, published reads, clicks, and verified orders stay apart", async () => {
  const db = new DatabaseSync(":memory:");
  const hub = createLocalStore(db);
  const malis = await seller(hub, "malis@shop.test", "Malis");
  const bopha = await seller(hub, "bopha@shop.test", "Bopha");
  assert.ok(malis && bopha);

  const draft = await hub.createProduct(malis.user, {
    title: "Hidden sample",
    description: "",
    priceLabel: "",
    shopeeUrl: shopee,
    imageUrl: null,
  });
  assert.equal(draft.published, false);
  assert.equal(draft.sellerId, malis.user.id);
  await assert.rejects(
    () => hub.createCampaign(malis.user, { productId: draft.id, creatorName: "Dara Meas", creatorVideoUrl: videoA }),
    /Publish the product/,
  );

  const kettle = await hub.updateProduct(malis.user, draft.id, {
    title: "Ceramic kettle",
    published: true,
  });
  assert.ok(kettle?.published);

  await assert.rejects(
    () => hub.createCampaign(bopha.user, { productId: kettle.id, creatorName: "Thief", creatorVideoUrl: videoA }),
    /Product not found/,
  );
  assert.equal(await hub.updateProduct(bopha.user, kettle.id, { title: "Stolen" }), null);

  const campaign = await hub.createCampaign(malis.user, {
    productId: kettle.id,
    creatorName: "Dara Meas",
    creatorVideoUrl: videoA,
  });
  const other = await hub.createProduct(malis.user, {
    title: "Second",
    description: "",
    priceLabel: "",
    shopeeUrl: "https://shopee.vn/second",
    imageUrl: null,
  });
  await hub.updateProduct(malis.user, other.id, { published: true });
  const second = await hub.createCampaign(malis.user, {
    productId: other.id,
    creatorName: "Dara Meas",
    creatorVideoUrl: videoB,
  });

  assert.equal(await hub.getPublicCampaign(campaign.code) !== null, true);
  await hub.updateProduct(malis.user, kettle.id, { published: false });
  assert.equal(await hub.getPublicCampaign(campaign.code), null);
  assert.equal(await hub.recordClick(campaign.code, {}), null);
  await hub.updateProduct(malis.user, kettle.id, { published: true });

  const click = await hub.recordClick(campaign.code, { userAgent: "shopper" });
  assert.ok(click);
  assert.equal(click.recorded, "click");
  assert.equal(click.creatorName, "Dara Meas");
  assert.equal(click.creatorVideoUrl, videoA);
  assert.equal(new URL(click.redirectUrl).searchParams.get("sub_id"), click.clickId);
  const again = await hub.recordClick(second.code, {});
  const againToo = await hub.recordClick(second.code, {});
  assert.ok(again && againToo);

  const ordersBefore = db.prepare("select count(*) as n from verified_orders").get() as { n: number };
  const clicksNow = db.prepare("select count(*) as n from clicks").get() as { n: number };
  assert.equal(ordersBefore.n, 0);
  assert.equal(clicksNow.n, 3);

  const desk = await hub.overview(malis.user);
  const row = desk.campaigns.find((item) => item.code === campaign.code);
  assert.equal(row?.clicks, 1);
  assert.equal(row?.verifiedOrders, 0);
  assert.equal(row?.creatorName, "Dara Meas");
  const otherDesk = await hub.overview(bopha.user);
  assert.equal(otherDesk.products.length, 0);
  assert.equal(otherDesk.campaigns.length, 0);

  const imported = await hub.importOrderCsv(malis.user, parseOrderCsv(
    `order_id,sub_id,amount,currency\nSP-1001,${click.clickId},18.00,USD\n`,
  ));
  assert.equal(imported.imported.length, 1);
  assert.equal(imported.imported[0].creatorName, "Dara Meas");
  assert.equal(imported.imported[0].creatorVideoUrl, videoA);
  const stolen = await hub.importOrderCsv(bopha.user, [
    { externalOrderId: "SP-2002", clickId: click.clickId, amountCents: 100, currency: "USD" },
  ]);
  assert.equal(stolen.imported.length, 0);
  assert.equal(stolen.skipped[0].reason, "No matching click for this sub_id");

  const after = await hub.overview(malis.user);
  const afterRow = after.campaigns.find((item) => item.code === campaign.code);
  assert.equal(afterRow?.clicks, 1);
  assert.equal(afterRow?.verifiedOrders, 1);
  assert.equal(db.prepare("select count(*) as n from clicks").get().n, 3);

  const week = await hub.weekReport(malis.user);
  assert.equal(week.timeZone, "Asia/Phnom_Penh");
  assert.equal(week.topVideo?.creatorVideoUrl, videoB);
  assert.equal(week.topVideo?.shopeeClicks, 2);
  assert.equal(week.topVideo?.clicksTiedToVerifiedOrders, 0);
  assert.ok(week.clicks.every((item) => item.clickedAt >= week.weekStartsAt));
  const tied = week.clicks.find((item) => item.clickId === click.clickId);
  assert.equal(tied?.externalOrderId, "SP-1001");
  assert.equal(tied?.videoRankThisWeek, 2);
  db.prepare("update clicks set clicked_at = ? where id = ?").run("2020-01-01T00:00:00.000Z", againToo.clickId);
  const later = await hub.weekReport(malis.user);
  assert.equal(later.clicks.some((item) => item.clickId === againToo.clickId), false);
  assert.equal(later.clicks.length, 2);
  const empty = await hub.weekReport(bopha.user);
  assert.equal(empty.topVideo, null);
  assert.equal(empty.clicks.length, 0);
});
