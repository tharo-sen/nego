import { handle } from "@/lib/handle";
import { readJson } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { getStore } from "@/lib/store";
import { parseCampaignInput } from "@/lib/validate";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    const user = await requireUser();
    const campaign = await getStore().createCampaign(user, parseCampaignInput(await readJson(request)));
    return Response.json({ campaign });
  });
}
