import { handle } from "@/lib/handle";
import { accessToken, clearSessionCookies } from "@/lib/session";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export function POST() {
  return handle(async () => {
    const token = await accessToken();
    if (token) await getStore().signOut(token);
    await clearSessionCookies();
    return Response.json({ ok: true });
  });
}
