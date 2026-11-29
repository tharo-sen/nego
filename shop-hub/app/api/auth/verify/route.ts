import { handle, publicUser } from "@/lib/handle";
import { HttpError, readJson } from "@/lib/http";
import { setSessionCookies } from "@/lib/session";
import { getStore } from "@/lib/store";

const TYPES = new Set(["signup", "email", "magiclink", "recovery", "invite"]);

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    const body = await readJson(request);
    if (!body || typeof body !== "object") throw new HttpError(400, "Expected JSON");
    const tokenHash = "tokenHash" in body && typeof body.tokenHash === "string" ? body.tokenHash : "";
    const type = "type" in body && typeof body.type === "string" ? body.type : "";
    if (!tokenHash || !TYPES.has(type)) throw new HttpError(400, "Confirmation link is invalid");
    const result = await getStore().exchangeVerification({ tokenHash, type });
    await setSessionCookies(result.accessToken, result.refreshToken);
    return Response.json({ user: publicUser(result.user) });
  });
}
