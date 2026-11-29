import { handle, publicUser } from "@/lib/handle";
import { requireUser } from "@/lib/session";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export function GET() {
  return handle(async () => {
    const user = await requireUser();
    return Response.json({ user: publicUser(user), storage: getStore().mode });
  });
}
