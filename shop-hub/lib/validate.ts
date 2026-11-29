import { HttpError } from "./http";

export type ProductInput = {
  title: string;
  description: string;
  priceLabel: string;
  shopeeUrl: string;
  imageUrl: string | null;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function asRecord(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Expected a JSON object");
  }
  return body as Record<string, unknown>;
}

function requiredString(value: unknown, label: string, max: number): string {
  if (typeof value !== "string") throw new HttpError(400, `${label} is required`);
  const trimmed = value.trim();
  if (!trimmed) throw new HttpError(400, `${label} is required`);
  if (trimmed.length > max) throw new HttpError(400, `${label} is too long`);
  return trimmed;
}

function optionalString(value: unknown, max: number): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new HttpError(400, "Invalid text");
  const trimmed = value.trim();
  if (trimmed.length > max) throw new HttpError(400, "Text is too long");
  return trimmed;
}

export function parseShopeeUrl(value: unknown): string {
  if (typeof value !== "string") throw new HttpError(400, "Shopee URL is required");
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new HttpError(400, "Shopee URL is not a valid link");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new HttpError(400, "Shopee URL must start with http or https");
  }
  const host = url.hostname.toLowerCase();
  const shopeeHost = host === "shopee.com" || host.endsWith(".shopee.com") || host.startsWith("shopee.") || host.includes(".shopee.");
  if (!shopeeHost) throw new HttpError(400, "Link must be a Shopee URL");
  return url.toString();
}

function optionalHttpUrl(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new HttpError(400, "Image URL is invalid");
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new HttpError(400, "Image URL is invalid");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new HttpError(400, "Image URL must start with http or https");
  }
  return url.toString();
}

export function parseProductInput(body: unknown): ProductInput {
  const record = asRecord(body);
  return {
    title: requiredString(record.title, "Title", 140),
    description: optionalString(record.description, 2000),
    priceLabel: optionalString(record.priceLabel ?? record.price_label, 40),
    shopeeUrl: parseShopeeUrl(record.shopeeUrl ?? record.shopee_url),
    imageUrl: optionalHttpUrl(record.imageUrl ?? record.image_url),
  };
}

export function parsePublishFlag(body: unknown): boolean {
  const record = asRecord(body);
  if (!("publish" in record) || record.publish == null || record.publish === false) return false;
  if (record.publish !== true) throw new HttpError(400, "publish must be true or false");
  return true;
}

export function parseProductPatch(body: unknown): Partial<ProductInput> & { published?: boolean } {
  const record = asRecord(body);
  const patch: Partial<ProductInput> & { published?: boolean } = {};
  if ("title" in record) patch.title = requiredString(record.title, "Title", 140);
  if ("description" in record) patch.description = optionalString(record.description, 2000);
  if ("priceLabel" in record || "price_label" in record) {
    patch.priceLabel = optionalString(record.priceLabel ?? record.price_label, 40);
  }
  if ("shopeeUrl" in record || "shopee_url" in record) {
    patch.shopeeUrl = parseShopeeUrl(record.shopeeUrl ?? record.shopee_url);
  }
  if ("imageUrl" in record || "image_url" in record) {
    patch.imageUrl = optionalHttpUrl(record.imageUrl ?? record.image_url);
  }
  if ("published" in record) {
    if (typeof record.published !== "boolean") throw new HttpError(400, "published must be true or false");
    patch.published = record.published;
  }
  if (Object.keys(patch).length === 0) throw new HttpError(400, "Nothing to update");
  return patch;
}

function requiredHttpUrl(value: unknown, label: string): string {
  const url = optionalHttpUrl(value);
  if (!url) throw new HttpError(400, `${label} is required`);
  if (url.length > 2000) throw new HttpError(400, `${label} is too long`);
  return url;
}

export function parseCampaignInput(body: unknown): { productId: string; creatorName: string; creatorVideoUrl: string } {
  const record = asRecord(body);
  const productId = requiredString(record.productId ?? record.product_id, "Product", 36);
  if (!UUID_RE.test(productId)) throw new HttpError(400, "Product id is invalid");
  return {
    productId,
    creatorName: requiredString(record.creatorName ?? record.creator_name, "Creator", 80),
    creatorVideoUrl: requiredHttpUrl(record.creatorVideoUrl ?? record.creator_video_url, "Creator video"),
  };
}

export function parseCredentials(body: unknown): { email: string; password: string; displayName?: string } {
  const record = asRecord(body);
  const email = requiredString(record.email, "Email", 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Email is invalid");
  const password = requiredString(record.password, "Password", 200);
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  const rawName = record.displayName ?? record.display_name;
  const displayName =
    rawName == null || (typeof rawName === "string" && rawName.trim() === "")
      ? undefined
      : requiredString(rawName, "Name", 80);
  return { email, password, displayName };
}

export function isCampaignCode(code: string): boolean {
  return /^[a-z0-9]{8}$/.test(code);
}
