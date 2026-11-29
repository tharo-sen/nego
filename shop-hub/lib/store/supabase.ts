import { newCampaignCode } from "../codes";
import { HttpError } from "../http";
import { shopeeRedirect } from "../redirect";
import type { ProductInput } from "../validate";
import { phnomPenhWeekStart } from "../week";
import type {
  AuthResult,
  CampaignSummary,
  ClickResult,
  CsvOrderRow,
  OrderImportResult,
  Overview,
  Product,
  ProductPatch,
  PublicCampaign,
  SessionUser,
  ShopStore,
  VerifiedOrder,
  WeekClick,
  WeekReport,
} from "./types";

type FetchLike = typeof fetch;
type Json = Record<string, unknown> | unknown[] | null;

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function textOf(data: unknown): string {
  const record = asObject(data);
  if (!record) return "Request failed";
  const message = record.msg || record.error_description || record.message || record.error || record.hint;
  return typeof message === "string" ? message : "Request failed";
}

function raise(status: number, data: unknown): never {
  const message = textOf(data);
  const code = asObject(data)?.code;
  if (code === "23505" || /already registered|duplicate key/i.test(message)) {
    throw new HttpError(409, /already registered/i.test(message) ? "An account with that email already exists" : "That record already exists");
  }
  if (code === "23503") throw new HttpError(400, "Run the Shop Hub SQL migration so seller profiles exist");
  if (status === 401 || /invalid login/i.test(message)) throw new HttpError(401, "Email or password is wrong");
  if (status === 403 || /row-level security/i.test(message)) throw new HttpError(403, "You cannot change that record");
  throw new HttpError(status >= 400 && status < 500 ? status : 502, message);
}

function sessionUser(value: unknown): SessionUser {
  const record = asObject(value);
  if (!record || typeof record.id !== "string" || typeof record.email !== "string") {
    throw new HttpError(502, "Supabase did not return a user");
  }
  const metadata = asObject(record.user_metadata);
  const displayName =
    metadata && typeof metadata.display_name === "string" && metadata.display_name.trim()
      ? metadata.display_name
      : record.email.split("@")[0];
  return { id: record.id, email: record.email, displayName };
}

function authResult(data: unknown): Extract<AuthResult, { status: "session" }> | null {
  const record = asObject(data);
  if (!record || typeof record.access_token !== "string") return null;
  return {
    status: "session",
    user: sessionUser(record.user),
    accessToken: record.access_token,
    refreshToken: typeof record.refresh_token === "string" ? record.refresh_token : null,
  };
}

function countOf(value: unknown): number {
  const row = Array.isArray(value) ? asObject(value[0]) : asObject(value);
  return row && typeof row.count === "number" ? row.count : 0;
}

function embed<T extends Record<string, unknown>>(value: unknown): T | null {
  if (Array.isArray(value)) return (asObject(value[0]) as T | null) ?? null;
  return asObject(value) as T | null;
}

function productFromApi(row: Record<string, unknown>): Product {
  return {
    id: String(row.id),
    sellerId: String(row.seller_id),
    title: String(row.title ?? ""),
    description: String(row.description ?? ""),
    priceLabel: String(row.price_label ?? ""),
    imageUrl: row.image_url == null ? null : String(row.image_url),
    shopeeUrl: String(row.shopee_url ?? ""),
    published: row.published === true,
    createdAt: String(row.created_at ?? ""),
  };
}

export function createSupabaseStore(options: { url: string; anonKey: string; fetchImpl?: FetchLike }): ShopStore {
  const url = options.url.replace(/\/$/, "");
  const anonKey = options.anonKey;
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request(path: string, init: { method?: string; token?: string; body?: unknown; prefer?: string } = {}): Promise<Json> {
    const response = await fetchImpl(`${url}${path}`, {
      method: init.method ?? "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${init.token ?? anonKey}`,
        "Content-Type": "application/json",
        ...(init.prefer ? { Prefer: init.prefer } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    if (response.status === 204) return null;
    const text = await response.text();
    const data = text ? (JSON.parse(text) as Json) : null;
    if (!response.ok) raise(response.status, data);
    return data;
  }

  async function table(path: string, token: string, init: { method?: string; body?: unknown; prefer?: string } = {}) {
    const data = await request(`/rest/v1/${path}`, { ...init, token });
    return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  }

  function bearer(user: SessionUser): string {
    if (!user.accessToken) throw new HttpError(401, "Sign in required");
    return user.accessToken;
  }

  function campaignFromApi(row: Record<string, unknown>): CampaignSummary {
    const product = embed<{ title?: string; shopee_url?: string }>(row.products);
    return {
      id: String(row.id),
      code: String(row.code),
      path: `/c/${row.code}`,
      creatorName: String(row.creator_name),
      creatorVideoUrl: String(row.creator_video_url),
      productId: String(row.product_id),
      productTitle: String(product?.title ?? ""),
      shopeeUrl: String(product?.shopee_url ?? ""),
      clicks: countOf(row.clicks),
      verifiedOrders: countOf(row.verified_orders),
      createdAt: String(row.created_at ?? ""),
    };
  }

  const campaignSelect =
    "id,code,creator_name,creator_video_url,product_id,created_at,products(title,shopee_url),clicks(count),verified_orders(count)";

  return {
    mode: "supabase",
    async signUp(input) {
      const origin = process.env.SHOP_HUB_ORIGIN?.trim().replace(/\/$/, "");
      const path = origin
        ? `/auth/v1/signup?redirect_to=${encodeURIComponent(`${origin}/auth/callback`)}`
        : "/auth/v1/signup";
      const data = await request(path, {
        method: "POST",
        body: { email: input.email, password: input.password, data: { display_name: input.displayName } },
      });
      return authResult(data) ?? { status: "confirm_email", email: input.email };
    },
    async signIn(input) {
      const data = await request("/auth/v1/token?grant_type=password", {
        method: "POST",
        body: { email: input.email, password: input.password },
      });
      const session = authResult(data);
      if (!session) throw new HttpError(401, "Email or password is wrong");
      return session;
    },
    async signOut(accessToken) {
      await request("/auth/v1/logout", { method: "POST", token: accessToken, body: {} }).catch(() => undefined);
    },
    async userFromAccessToken(token) {
      try {
        return sessionUser(await request("/auth/v1/user", { token }));
      } catch (error) {
        if (error instanceof HttpError && (error.status === 401 || error.status === 403)) return null;
        throw error;
      }
    },
    async refresh(refreshToken) {
      try {
        return authResult(
          await request("/auth/v1/token?grant_type=refresh_token", {
            method: "POST",
            body: { refresh_token: refreshToken },
          }),
        );
      } catch (error) {
        if (error instanceof HttpError && error.status === 401) return null;
        throw error;
      }
    },
    async establishSession(accessToken) {
      const user = await this.userFromAccessToken(accessToken);
      if (!user) throw new HttpError(401, "Sign in required");
      return user;
    },
    async exchangeVerification(input) {
      const session = authResult(
        await request("/auth/v1/verify", {
          method: "POST",
          body: { type: input.type, token_hash: input.tokenHash },
        }),
      );
      if (!session) throw new HttpError(400, "Confirmation link is invalid or expired");
      return session;
    },
    async createProduct(user, input: ProductInput) {
      const created = await table("products", bearer(user), {
        method: "POST",
        prefer: "return=representation",
        body: {
          seller_id: user.id,
          title: input.title,
          description: input.description,
          price_label: input.priceLabel,
          image_url: input.imageUrl,
          shopee_url: input.shopeeUrl,
          published: false,
        },
      });
      if (!created[0]) throw new HttpError(502, "Product was not saved");
      return productFromApi(created[0]);
    },
    async updateProduct(user, id, patch: ProductPatch) {
      const body: Record<string, unknown> = {};
      if (patch.title !== undefined) body.title = patch.title;
      if (patch.description !== undefined) body.description = patch.description;
      if (patch.priceLabel !== undefined) body.price_label = patch.priceLabel;
      if (patch.imageUrl !== undefined) body.image_url = patch.imageUrl;
      if (patch.shopeeUrl !== undefined) body.shopee_url = patch.shopeeUrl;
      if (patch.published !== undefined) body.published = patch.published;
      const updated = await table(`products?id=eq.${encodeURIComponent(id)}&seller_id=eq.${encodeURIComponent(user.id)}`, bearer(user), {
        method: "PATCH",
        prefer: "return=representation",
        body,
      });
      return updated[0] ? productFromApi(updated[0]) : null;
    },
    async deleteProduct(user, id) {
      const removed = await table(`products?id=eq.${encodeURIComponent(id)}&seller_id=eq.${encodeURIComponent(user.id)}`, bearer(user), {
        method: "DELETE",
        prefer: "return=representation",
      });
      return removed.length > 0;
    },
    async createCampaign(user, input) {
      const owned = await table(
        `products?id=eq.${encodeURIComponent(input.productId)}&seller_id=eq.${encodeURIComponent(user.id)}&select=id,published`,
        bearer(user),
      );
      if (!owned[0]) throw new HttpError(404, "Product not found");
      if (owned[0].published !== true) throw new HttpError(400, "Publish the product before creating a campaign link");
      let created: Record<string, unknown>[] = [];
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const code = newCampaignCode();
        try {
          created = await table("campaigns", bearer(user), {
            method: "POST",
            prefer: "return=representation",
            body: {
              seller_id: user.id,
              product_id: input.productId,
              code,
              creator_name: input.creatorName,
              creator_video_url: input.creatorVideoUrl,
            },
          });
          break;
        } catch (error) {
          if (!(error instanceof HttpError) || error.status !== 409 || attempt === 4) throw error;
        }
      }
      const id = created[0]?.id;
      if (typeof id !== "string") throw new HttpError(502, "Campaign was not saved");
      const listed = await table(
        `campaigns?id=eq.${encodeURIComponent(id)}&seller_id=eq.${encodeURIComponent(user.id)}&select=${encodeURIComponent(campaignSelect)}`,
        bearer(user),
      );
      if (!listed[0]) throw new HttpError(502, "Campaign was not saved");
      return campaignFromApi(listed[0]);
    },
    async getPublicCampaign(code) {
      const listed = await table(
        `campaigns?code=eq.${encodeURIComponent(code)}&select=${encodeURIComponent(
          "code,creator_name,creator_video_url,products!inner(title,description,price_label,image_url,shopee_url,published)",
        )}`,
        anonKey,
      );
      const row = listed[0];
      const product = row ? embed<Record<string, unknown>>(row.products) : null;
      if (!row || !product || product.published !== true) return null;
      const campaign: PublicCampaign = {
        code: String(row.code),
        creatorName: String(row.creator_name),
        creatorVideoUrl: String(row.creator_video_url),
        title: String(product.title ?? ""),
        description: String(product.description ?? ""),
        priceLabel: String(product.price_label ?? ""),
        imageUrl: product.image_url == null ? null : String(product.image_url),
        shopeeUrl: String(product.shopee_url ?? ""),
      };
      return campaign;
    },
    async recordClick(code, meta) {
      const listed = await table(
        `campaigns?code=eq.${encodeURIComponent(code)}&select=${encodeURIComponent(
          "id,code,seller_id,creator_name,creator_video_url,products!inner(shopee_url,published)",
        )}`,
        anonKey,
      );
      const campaign = listed[0];
      const product = campaign ? embed<Record<string, unknown>>(campaign.products) : null;
      if (!campaign || !product || product.published !== true) return null;
      const clickId = crypto.randomUUID();
      await request("/rest/v1/clicks", {
        method: "POST",
        token: anonKey,
        prefer: "return=minimal",
        body: {
          id: clickId,
          campaign_id: campaign.id,
          seller_id: campaign.seller_id,
          creator_name: campaign.creator_name,
          creator_video_url: campaign.creator_video_url,
          user_agent: meta.userAgent?.slice(0, 300) ?? null,
        },
      });
      const result: ClickResult = {
        clickId,
        redirectUrl: shopeeRedirect(String(product.shopee_url), clickId),
        campaignCode: String(campaign.code),
        creatorName: String(campaign.creator_name),
        creatorVideoUrl: String(campaign.creator_video_url),
        recorded: "click",
      };
      return result;
    },
    async overview(user) {
      const [products, campaigns] = await Promise.all([
        table(`products?seller_id=eq.${encodeURIComponent(user.id)}&order=created_at.desc`, bearer(user)),
        table(
          `campaigns?seller_id=eq.${encodeURIComponent(user.id)}&select=${encodeURIComponent(campaignSelect)}&order=created_at.desc`,
          bearer(user),
        ),
      ]);
      const overview: Overview = {
        storage: "supabase",
        user,
        products: products.map(productFromApi),
        campaigns: campaigns.map(campaignFromApi),
      };
      return overview;
    },
    async weekReport(user) {
      const listed = await table(
        `creator_video_week_report?seller_id=eq.${encodeURIComponent(user.id)}&order=video_rank_this_week.asc,clicked_at.asc`,
        bearer(user),
      );
      const clicks: WeekClick[] = listed.map((row) => ({
        creatorName: String(row.creator_name),
        creatorVideoUrl: String(row.creator_video_url),
        campaignCode: String(row.campaign_code),
        clickId: String(row.click_id),
        clickedAt: String(row.clicked_at),
        verifiedOrderId: row.verified_order_id == null ? null : String(row.verified_order_id),
        externalOrderId: row.external_order_id == null ? null : String(row.external_order_id),
        amountCents: typeof row.amount_cents === "number" ? row.amount_cents : null,
        currency: row.currency == null ? null : String(row.currency),
        videoClicksThisWeek: Number(row.video_clicks_this_week ?? 0),
        clicksTiedToVerifiedOrders: Number(row.clicks_tied_to_verified_orders ?? 0),
        videoRankThisWeek: Number(row.video_rank_this_week ?? 0),
      }));
      const top = clicks.find((click) => click.videoRankThisWeek === 1) ?? null;
      const report: WeekReport = {
        weekStartsAt: phnomPenhWeekStart().toISOString(),
        timeZone: "Asia/Phnom_Penh",
        topVideo: top
          ? {
              creatorName: top.creatorName,
              creatorVideoUrl: top.creatorVideoUrl,
              shopeeClicks: top.videoClicksThisWeek,
              clicksTiedToVerifiedOrders: top.clicksTiedToVerifiedOrders,
            }
          : null,
        clicks,
      };
      return report;
    },
    async importOrderCsv(user, rows: CsvOrderRow[]) {
      const result: OrderImportResult = { imported: [], skipped: [] };
      for (const row of rows) {
        const found = await table(
          `clicks?id=eq.${encodeURIComponent(row.clickId)}&seller_id=eq.${encodeURIComponent(user.id)}&select=${encodeURIComponent(
            "id,campaign_id,creator_name,creator_video_url,campaigns(code)",
          )}`,
          bearer(user),
        );
        const click = found[0];
        const campaign = click ? embed<{ code?: string }>(click.campaigns) : null;
        if (!click || !campaign) {
          result.skipped.push({ externalOrderId: row.externalOrderId, reason: "No matching click for this sub_id" });
          continue;
        }
        try {
          const inserted = await table("verified_orders", bearer(user), {
            method: "POST",
            prefer: "return=representation",
            body: {
              seller_id: user.id,
              campaign_id: click.campaign_id,
              click_id: click.id,
              creator_name: click.creator_name,
              creator_video_url: click.creator_video_url,
              external_order_id: row.externalOrderId,
              amount_cents: row.amountCents,
              currency: row.currency,
              source: "shopee_csv",
            },
          });
          const saved = inserted[0];
          if (!saved) throw new HttpError(502, "Order was not saved");
          const order: VerifiedOrder = {
            id: String(saved.id),
            clickId: String(click.id),
            campaignCode: String(campaign.code ?? ""),
            creatorName: String(click.creator_name),
            creatorVideoUrl: String(click.creator_video_url),
            externalOrderId: row.externalOrderId,
            amountCents: row.amountCents,
            currency: row.currency,
          };
          result.imported.push(order);
        } catch (error) {
          if (error instanceof HttpError && error.status === 409) {
            result.skipped.push({ externalOrderId: row.externalOrderId, reason: "Order already imported" });
            continue;
          }
          throw error;
        }
      }
      return result;
    },
  };
}
