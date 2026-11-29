import { handle } from "@/lib/handle";
import { HttpError } from "@/lib/http";
import { getStore } from "@/lib/store";
import { isCampaignCode } from "@/lib/validate";

export const runtime = "nodejs";

export function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  return handle(async () => {
    const { code } = await context.params;
    if (!isCampaignCode(code)) throw new HttpError(404, "Campaign not found");
    const click = await getStore().recordClick(code, {
      userAgent: request.headers.get("user-agent") ?? undefined,
    });
    if (!click) throw new HttpError(404, "Campaign not found");
    return Response.json(click);
  });
}
