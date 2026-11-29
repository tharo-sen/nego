import { handle, publicUser } from "@/lib/handle";
import { requireUser } from "@/lib/session";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export function GET() {
  return handle(async () => {
    const user = await requireUser();
    const overview = await getStore().overview(user);
    return Response.json({ ...overview, user: publicUser(overview.user) });
  });
}
