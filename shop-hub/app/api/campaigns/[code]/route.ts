import { handle } from "@/lib/handle";
import { HttpError } from "@/lib/http";
import { getStore } from "@/lib/store";
import { isCampaignCode } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(_request: Request, context: { params: Promise<{ code: string }> }) {
  return handle(async () => {
    const { code } = await context.params;
    if (!isCampaignCode(code)) throw new HttpError(404, "Campaign not found");
    const campaign = await getStore().getPublicCampaign(code);
    if (!campaign) throw new HttpError(404, "Campaign not found");
    return Response.json({ campaign });
  });
}
