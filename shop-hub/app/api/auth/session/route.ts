import { handle, publicUser } from "@/lib/handle";
import { HttpError, readJson } from "@/lib/http";
import { setSessionCookies } from "@/lib/session";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    const body = await readJson(request);
    if (!body || typeof body !== "object") throw new HttpError(400, "Expected JSON");
    const access = "accessToken" in body && typeof body.accessToken === "string" ? body.accessToken : "";
    const refresh = "refreshToken" in body && typeof body.refreshToken === "string" ? body.refreshToken : null;
    if (!access) throw new HttpError(400, "Missing access token");
    const user = await getStore().establishSession(access, refresh);
    await setSessionCookies(access, refresh);
    return Response.json({ user: publicUser(user) });
  });
}
