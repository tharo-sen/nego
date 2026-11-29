import { handle, publicUser } from "@/lib/handle";
import { readJson } from "@/lib/http";
import { setSessionCookies } from "@/lib/session";
import { getStore } from "@/lib/store";
import { parseCredentials } from "@/lib/validate";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    const credentials = parseCredentials(await readJson(request));
    const result = await getStore().signIn({ email: credentials.email, password: credentials.password });
    if (result.status !== "session") throw new Error("Sign in did not return a session");
    await setSessionCookies(result.accessToken, result.refreshToken);
    return Response.json({ status: "session", user: publicUser(result.user) });
  });
}
