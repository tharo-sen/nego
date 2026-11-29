import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "crypto";
import { mkdirSync } from "fs";
import { DatabaseSync } from "node:sqlite";
import path from "path";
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

type UserRow = { id: string; email: string; display_name: string; password_hash: string };
type ProductRow = {
  id: string;
  seller_id: string;
  title: string;
  description: string;
  price_label: string;
  image_url: string | null;
  shopee_url: string;
  published: number;
  created_at: string;
};

const SCHEMA = `
create table if not exists users (
  id text primary key,
  email text not null unique,
  password_hash text not null,
  display_name text not null,
  created_at text not null
);
create table if not exists sessions (
  token text primary key,
  user_id text not null references users(id) on delete cascade,
  created_at text not null
);
create table if not exists products (
  id text primary key,
  seller_id text not null references users(id) on delete cascade,
  title text not null,
  description text not null default '',
  price_label text not null default '',
  image_url text,
  shopee_url text not null,
  published integer not null default 0,
  created_at text not null
);
create table if not exists campaigns (
  id text primary key,
  seller_id text not null references users(id) on delete cascade,
  product_id text not null references products(id) on delete cascade,
  code text not null unique,
  creator_name text not null,
  creator_video_url text not null,
  created_at text not null
);
create table if not exists clicks (
  id text primary key,
  campaign_id text not null references campaigns(id) on delete cascade,
  seller_id text not null references users(id) on delete cascade,
  creator_name text not null,
  creator_video_url text not null,
  user_agent text,
  clicked_at text not null
);
create table if not exists verified_orders (
  id text primary key,
  campaign_id text not null references campaigns(id) on delete cascade,
  click_id text not null references clicks(id) on delete cascade,
  seller_id text not null references users(id) on delete cascade,
  creator_name text not null,
  creator_video_url text not null,
  external_order_id text not null unique,
  amount_cents integer,
  currency text not null default 'USD',
  source text not null default 'shopee_csv',
  verified_at text not null
);
`;

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

function checkPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const actual = scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function userFromRow(row: { id: string; email: string; display_name: string }): SessionUser {
  return { id: row.id, email: row.email, displayName: row.display_name };
}

function productFromRow(row: ProductRow): Product {
  return {
    id: row.id,
    sellerId: row.seller_id,
    title: row.title,
    description: row.description,
    priceLabel: row.price_label,
    imageUrl: row.image_url,
    shopeeUrl: row.shopee_url,
    published: row.published === 1,
    createdAt: row.created_at,
  };
}

export function createLocalStore(existing?: DatabaseSync): ShopStore {
  const db =
    existing ??
    (() => {
      const file = process.env.SHOP_HUB_DB?.trim() || path.join(process.cwd(), "data", "shop-hub.sqlite");
      if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
      const opened = new DatabaseSync(file);
      if (file !== ":memory:") opened.exec("pragma journal_mode = WAL");
      return opened;
    })();
  db.exec("pragma foreign_keys = ON");
  db.exec(SCHEMA);

  const findUserByEmail = db.prepare("select id, email, display_name, password_hash from users where email = ?");
  const findUserById = db.prepare("select id, email, display_name from users where id = ?");
  const insertUser = db.prepare(
    "insert into users (id, email, password_hash, display_name, created_at) values (?, ?, ?, ?, ?)",
  );
  const insertSession = db.prepare("insert into sessions (token, user_id, created_at) values (?, ?, ?)");
  const findSession = db.prepare(
    `select u.id, u.email, u.display_name
     from sessions s join users u on u.id = s.user_id where s.token = ?`,
  );
  const deleteSession = db.prepare("delete from sessions where token = ?");
  const insertProduct = db.prepare(
    `insert into products (id, seller_id, title, description, price_label, image_url, shopee_url, published, created_at)
     values (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
  );
  const findOwnProduct = db.prepare("select * from products where id = ? and seller_id = ?");
  const deleteOwnProduct = db.prepare("delete from products where id = ? and seller_id = ?");

  function issueSession(user: SessionUser): Extract<AuthResult, { status: "session" }> {
    const accessToken = randomBytes(32).toString("hex");
    insertSession.run(accessToken, user.id, new Date().toISOString());
    return { status: "session", user, accessToken, refreshToken: null };
  }

  function requireOwnProduct(userId: string, productId: string): ProductRow {
    const row = findOwnProduct.get(productId, userId) as ProductRow | undefined;
    if (!row) throw new HttpError(404, "Product not found");
    return row;
  }

  function campaignSummary(row: {
    id: string;
    code: string;
    creator_name: string;
    creator_video_url: string;
    product_id: string;
    product_title: string;
    shopee_url: string;
    clicks: number;
    verified_orders: number;
    created_at: string;
  }): CampaignSummary {
    return {
      id: row.id,
      code: row.code,
      path: `/c/${row.code}`,
      creatorName: row.creator_name,
      creatorVideoUrl: row.creator_video_url,
      productId: row.product_id,
      productTitle: row.product_title,
      shopeeUrl: row.shopee_url,
      clicks: Number(row.clicks),
      verifiedOrders: Number(row.verified_orders),
      createdAt: row.created_at,
    };
  }

  const listCampaigns = db.prepare(
    `select c.id, c.code, c.creator_name, c.creator_video_url, c.product_id, c.created_at,
            p.title as product_title, p.shopee_url,
            (select count(*) from clicks k where k.campaign_id = c.id) as clicks,
            (select count(*) from verified_orders o where o.campaign_id = c.id) as verified_orders
     from campaigns c
     join products p on p.id = c.product_id
     where c.seller_id = ?
     order by c.created_at desc`,
  );

  function oneCampaign(sellerId: string, campaignId: string): CampaignSummary | null {
    const row = listCampaigns.all(sellerId).find((item) => (item as { id: string }).id === campaignId) as
      | Parameters<typeof campaignSummary>[0]
      | undefined;
    return row ? campaignSummary(row) : null;
  }

  return {
    mode: "local",
    async signUp(input) {
      const existing = findUserByEmail.get(input.email) as UserRow | undefined;
      if (existing) throw new HttpError(409, "An account with that email already exists");
      const user = { id: randomUUID(), email: input.email, displayName: input.displayName };
      insertUser.run(user.id, user.email, hashPassword(input.password), user.displayName, new Date().toISOString());
      return issueSession(user);
    },
    async signIn(input) {
      const row = findUserByEmail.get(input.email) as UserRow | undefined;
      if (!row || !checkPassword(input.password, row.password_hash)) {
        throw new HttpError(401, "Email or password is wrong");
      }
      return issueSession(userFromRow(row));
    },
    async signOut(accessToken) {
      deleteSession.run(accessToken);
    },
    async userFromAccessToken(token) {
      const row = findSession.get(token) as { id: string; email: string; display_name: string } | undefined;
      return row ? userFromRow(row) : null;
    },
    async refresh() {
      return null;
    },
    async establishSession(accessToken) {
      const user = await this.userFromAccessToken(accessToken);
      if (!user) throw new HttpError(401, "Sign in required");
      return user;
    },
    async exchangeVerification() {
      throw new HttpError(400, "Email confirmation links are used when Supabase is configured");
    },
    async createProduct(user, input) {
      const id = randomUUID();
      const createdAt = new Date().toISOString();
      insertProduct.run(id, user.id, input.title, input.description, input.priceLabel, input.imageUrl, input.shopeeUrl, createdAt);
      return {
        ...input,
        id,
        sellerId: user.id,
        published: false,
        createdAt,
      };
    },
    async updateProduct(user, id, patch) {
      const current = findOwnProduct.get(id, user.id) as ProductRow | undefined;
      if (!current) return null;
      const next: ProductInput & { published: boolean } = {
        title: patch.title ?? current.title,
        description: patch.description ?? current.description,
        priceLabel: patch.priceLabel ?? current.price_label,
        imageUrl: patch.imageUrl === undefined ? current.image_url : patch.imageUrl,
        shopeeUrl: patch.shopeeUrl ?? current.shopee_url,
        published: patch.published ?? current.published === 1,
      };
      db.prepare(
        `update products
         set title = ?, description = ?, price_label = ?, image_url = ?, shopee_url = ?, published = ?
         where id = ? and seller_id = ?`,
      ).run(
        next.title,
        next.description,
        next.priceLabel,
        next.imageUrl,
        next.shopeeUrl,
        next.published ? 1 : 0,
        id,
        user.id,
      );
      const saved = findOwnProduct.get(id, user.id) as ProductRow;
      return productFromRow(saved);
    },
    async deleteProduct(user, id) {
      return deleteOwnProduct.run(id, user.id).changes > 0;
    },
    async createCampaign(user, input) {
      const product = requireOwnProduct(user.id, input.productId);
      if (product.published !== 1) {
        throw new HttpError(400, "Publish the product before creating a campaign link");
      }
      const id = randomUUID();
      const createdAt = new Date().toISOString();
      let code = "";
      for (let attempt = 0; attempt < 5; attempt += 1) {
        code = newCampaignCode();
        try {
          db.prepare(
            `insert into campaigns (id, seller_id, product_id, code, creator_name, creator_video_url, created_at)
             values (?, ?, ?, ?, ?, ?, ?)`,
          ).run(id, user.id, input.productId, code, input.creatorName, input.creatorVideoUrl, createdAt);
          break;
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (!message.includes("UNIQUE") || attempt === 4) throw error;
        }
      }
      const summary = oneCampaign(user.id, id);
      if (!summary) throw new HttpError(500, "Campaign could not be saved");
      return summary;
    },
    async getPublicCampaign(code) {
      const row = db
        .prepare(
          `select c.code, c.creator_name, c.creator_video_url, p.title, p.description, p.price_label, p.image_url, p.shopee_url
           from campaigns c
           join products p on p.id = c.product_id
           where c.code = ? and p.published = 1`,
        )
        .get(code) as
        | {
            code: string;
            creator_name: string;
            creator_video_url: string;
            title: string;
            description: string;
            price_label: string;
            image_url: string | null;
            shopee_url: string;
          }
        | undefined;
      if (!row) return null;
      const campaign: PublicCampaign = {
        code: row.code,
        creatorName: row.creator_name,
        creatorVideoUrl: row.creator_video_url,
        title: row.title,
        description: row.description,
        priceLabel: row.price_label,
        imageUrl: row.image_url,
        shopeeUrl: row.shopee_url,
      };
      return campaign;
    },
    async recordClick(code, meta) {
      const clickId = randomUUID();
      const clickedAt = new Date().toISOString();
      const info = db
        .prepare(
          `insert into clicks (id, campaign_id, seller_id, creator_name, creator_video_url, user_agent, clicked_at)
           select ?, c.id, c.seller_id, c.creator_name, c.creator_video_url, ?, ?
           from campaigns c
           join products p on p.id = c.product_id
           where c.code = ? and p.published = 1`,
        )
        .run(clickId, meta.userAgent?.slice(0, 300) ?? null, clickedAt, code);
      if (info.changes === 0) return null;
      const row = db
        .prepare(
          `select c.code, c.creator_name, c.creator_video_url, p.shopee_url
           from clicks k
           join campaigns c on c.id = k.campaign_id
           join products p on p.id = c.product_id
           where k.id = ?`,
        )
        .get(clickId) as {
        code: string;
        creator_name: string;
        creator_video_url: string;
        shopee_url: string;
      };
      const result: ClickResult = {
        clickId,
        redirectUrl: shopeeRedirect(row.shopee_url, clickId),
        campaignCode: row.code,
        creatorName: row.creator_name,
        creatorVideoUrl: row.creator_video_url,
        recorded: "click",
      };
      return result;
    },
    async overview(user) {
      const products = (db.prepare("select * from products where seller_id = ? order by created_at desc").all(user.id) as ProductRow[]).map(
        productFromRow,
      );
      const campaigns = (listCampaigns.all(user.id) as Parameters<typeof campaignSummary>[0][]).map(campaignSummary);
      const overviewResult: Overview = { storage: "local", user, products, campaigns };
      return overviewResult;
    },
    async weekReport(user) {
      const weekStartsAt = phnomPenhWeekStart().toISOString();
      const rows = db
        .prepare(
          `select k.creator_name, k.creator_video_url, c.code as campaign_code, k.id as click_id, k.clicked_at,
                  o.id as verified_order_id, o.external_order_id, o.amount_cents, o.currency
           from clicks k
           join campaigns c on c.id = k.campaign_id
           left join verified_orders o on o.click_id = k.id
           where k.seller_id = ? and k.clicked_at >= ?
           order by k.clicked_at asc`,
        )
        .all(user.id, weekStartsAt) as Array<{
        creator_name: string;
        creator_video_url: string;
        campaign_code: string;
        click_id: string;
        clicked_at: string;
        verified_order_id: string | null;
        external_order_id: string | null;
        amount_cents: number | null;
        currency: string | null;
      }>;
      const totals = new Map<string, { clicks: number; tied: number; creatorName: string }>();
      for (const row of rows) {
        const current = totals.get(row.creator_video_url) ?? { clicks: 0, tied: 0, creatorName: row.creator_name };
        current.clicks += 1;
        if (row.verified_order_id) current.tied += 1;
        totals.set(row.creator_video_url, current);
      }
      const ranked = [...totals.entries()].sort((a, b) => b[1].clicks - a[1].clicks || a[0].localeCompare(b[0]));
      const rankOf = new Map(ranked.map(([url], index) => [url, index + 1]));
      const clicks: WeekClick[] = rows.map((row) => {
        const total = totals.get(row.creator_video_url)!;
        return {
          creatorName: row.creator_name,
          creatorVideoUrl: row.creator_video_url,
          campaignCode: row.campaign_code,
          clickId: row.click_id,
          clickedAt: row.clicked_at,
          verifiedOrderId: row.verified_order_id,
          externalOrderId: row.external_order_id,
          amountCents: row.amount_cents,
          currency: row.currency,
          videoClicksThisWeek: total.clicks,
          clicksTiedToVerifiedOrders: total.tied,
          videoRankThisWeek: rankOf.get(row.creator_video_url) ?? 0,
        };
      });
      const top = ranked[0];
      const report: WeekReport = {
        weekStartsAt,
        timeZone: "Asia/Phnom_Penh",
        topVideo: top
          ? {
              creatorName: top[1].creatorName,
              creatorVideoUrl: top[0],
              shopeeClicks: top[1].clicks,
              clicksTiedToVerifiedOrders: top[1].tied,
            }
          : null,
        clicks,
      };
      return report;
    },
    async importOrderCsv(user, rows) {
      const result: OrderImportResult = { imported: [], skipped: [] };
      const findClick = db.prepare(
        `select k.id, k.campaign_id, k.creator_name, k.creator_video_url, c.code
         from clicks k join campaigns c on c.id = k.campaign_id
         where k.id = ? and k.seller_id = ?`,
      );
      const findOrder = db.prepare("select id from verified_orders where external_order_id = ?");
      const insertOrder = db.prepare(
        `insert into verified_orders (
           id, campaign_id, click_id, seller_id, creator_name, creator_video_url,
           external_order_id, amount_cents, currency, source, verified_at
         ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, 'shopee_csv', ?)`,
      );
      for (const row of rows) {
        const click = findClick.get(row.clickId, user.id) as
          | { id: string; campaign_id: string; creator_name: string; creator_video_url: string; code: string }
          | undefined;
        if (!click) {
          result.skipped.push({ externalOrderId: row.externalOrderId, reason: "No matching click for this sub_id" });
          continue;
        }
        if (findOrder.get(row.externalOrderId)) {
          result.skipped.push({ externalOrderId: row.externalOrderId, reason: "Order already imported" });
          continue;
        }
        const id = randomUUID();
        insertOrder.run(
          id,
          click.campaign_id,
          click.id,
          user.id,
          click.creator_name,
          click.creator_video_url,
          row.externalOrderId,
          row.amountCents,
          row.currency,
          new Date().toISOString(),
        );
        const order: VerifiedOrder = {
          id,
          clickId: click.id,
          campaignCode: click.code,
          creatorName: click.creator_name,
          creatorVideoUrl: click.creator_video_url,
          externalOrderId: row.externalOrderId,
          amountCents: row.amountCents,
          currency: row.currency,
        };
        result.imported.push(order);
      }
      return result;
    },
  };
}

export type { ProductPatch };
