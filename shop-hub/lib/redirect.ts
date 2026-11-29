/** Outbound Shopee URL. sub_id is the click id a later order CSV must echo. */
export function shopeeRedirect(productUrl: string, clickId: string, affiliateId = process.env.SHOPEE_AFFILIATE_ID): string {
  const url = new URL(productUrl);
  const affiliate = affiliateId?.trim();
  if (affiliate) url.searchParams.set("affiliate_id", affiliate);
  url.searchParams.set("sub_id", clickId);
  return url.toString();
}
