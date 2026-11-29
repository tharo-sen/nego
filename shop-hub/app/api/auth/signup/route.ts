import { handle, publicUser } from "@/lib/handle";
import { HttpError } from "@/lib/http";
import { readJson } from "@/lib/http";
import { setSessionCookies } from "@/lib/session";
import { getStore } from "@/lib/store";
import { parseCredentials } from "@/lib/validate";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    const credentials = parseCredentials(await readJson(request));
    if (!credentials.displayName) throw new HttpError(400, "Name is required");
    const result = await getStore().signUp({
      email: credentials.email,
      password: credentials.password,
      displayName: credentials.displayName,
    });
    if (result.status === "confirm_email") {
      return Response.json({ status: "confirm_email", email: result.email });
    }
    await setSessionCookies(result.accessToken, result.refreshToken);
    return Response.json({ status: "session", user: publicUser(result.user) });
  });
}
