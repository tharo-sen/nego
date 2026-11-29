import { notFound } from "next/navigation";
import { ShopperCard } from "@/components/ShopperCard";
import { getStore } from "@/lib/store";
import { isCampaignCode } from "@/lib/validate";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function CampaignPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!isCampaignCode(code)) notFound();
  const campaign = await getStore().getPublicCampaign(code);
  if (!campaign) notFound();
  return (
    <main className="shop">
      <ShopperCard campaign={campaign} />
    </main>
  );
}
