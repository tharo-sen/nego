import type { ProductInput } from "../validate";

export type StorageMode = "local" | "supabase";

export type SessionUser = {
  id: string;
  email: string;
  displayName: string;
  /** Server-only. Present for the current request so Supabase RLS runs as this seller. */
  accessToken?: string;
};

export type AuthResult =
  | { status: "session"; user: SessionUser; accessToken: string; refreshToken: string | null }
  | { status: "confirm_email"; email: string };

export type Product = ProductInput & {
  id: string;
  sellerId: string;
  published: boolean;
  createdAt: string;
};

export type ProductPatch = Partial<ProductInput> & { published?: boolean };

export type CampaignSummary = {
  id: string;
  code: string;
  path: string;
  creatorName: string;
  creatorVideoUrl: string;
  productId: string;
  productTitle: string;
  shopeeUrl: string;
  clicks: number;
  verifiedOrders: number;
  createdAt: string;
};

export type PublicCampaign = {
  code: string;
  creatorName: string;
  creatorVideoUrl: string;
  title: string;
  description: string;
  priceLabel: string;
  imageUrl: string | null;
  shopeeUrl: string;
};

export type ClickResult = {
  clickId: string;
  redirectUrl: string;
  campaignCode: string;
  creatorName: string;
  creatorVideoUrl: string;
  recorded: "click";
};

export type VerifiedOrder = {
  id: string;
  clickId: string;
  campaignCode: string;
  creatorName: string;
  creatorVideoUrl: string;
  externalOrderId: string;
  amountCents: number | null;
  currency: string;
};

export type WeekClick = {
  creatorName: string;
  creatorVideoUrl: string;
  campaignCode: string;
  clickId: string;
  clickedAt: string;
  verifiedOrderId: string | null;
  externalOrderId: string | null;
  amountCents: number | null;
  currency: string | null;
  videoClicksThisWeek: number;
  clicksTiedToVerifiedOrders: number;
  videoRankThisWeek: number;
};

export type WeekReport = {
  weekStartsAt: string;
  timeZone: "Asia/Phnom_Penh";
  topVideo: null | {
    creatorName: string;
    creatorVideoUrl: string;
    shopeeClicks: number;
    clicksTiedToVerifiedOrders: number;
  };
  clicks: WeekClick[];
};

export type Overview = {
  storage: StorageMode;
  user: SessionUser;
  products: Product[];
  campaigns: CampaignSummary[];
};

export type CsvOrderRow = {
  externalOrderId: string;
  clickId: string;
  amountCents: number | null;
  currency: string;
};

export type OrderImportResult = {
  imported: VerifiedOrder[];
  skipped: { externalOrderId: string; reason: string }[];
};

export interface ShopStore {
  mode: StorageMode;
  signUp(input: { email: string; password: string; displayName: string }): Promise<AuthResult>;
  signIn(input: { email: string; password: string }): Promise<AuthResult>;
  signOut(accessToken: string): Promise<void>;
  userFromAccessToken(token: string): Promise<SessionUser | null>;
  refresh(refreshToken: string): Promise<Extract<AuthResult, { status: "session" }> | null>;
  establishSession(accessToken: string, refreshToken: string | null): Promise<SessionUser>;
  exchangeVerification(input: { tokenHash: string; type: string }): Promise<Extract<AuthResult, { status: "session" }>>;
  createProduct(user: SessionUser, input: ProductInput): Promise<Product>;
  updateProduct(user: SessionUser, id: string, patch: ProductPatch): Promise<Product | null>;
  deleteProduct(user: SessionUser, id: string): Promise<boolean>;
  createCampaign(user: SessionUser, input: { productId: string; creatorName: string; creatorVideoUrl: string }): Promise<CampaignSummary>;
  getPublicCampaign(code: string): Promise<PublicCampaign | null>;
  recordClick(code: string, meta: { userAgent?: string }): Promise<ClickResult | null>;
  overview(user: SessionUser): Promise<Overview>;
  weekReport(user: SessionUser): Promise<WeekReport>;
  importOrderCsv(user: SessionUser, rows: CsvOrderRow[]): Promise<OrderImportResult>;
}
