import { cookies } from "next/headers";
import { HttpError } from "./http";
import { getStore } from "./store";
import type { SessionUser } from "./store/types";

const ACCESS = "sh_access";
const REFRESH = "sh_refresh";

function secureCookie(): boolean {
  if (process.env.SHOP_HUB_COOKIE_SECURE === "1") return true;
  if (process.env.SHOP_HUB_COOKIE_SECURE === "0") return false;
  return (process.env.SHOP_HUB_ORIGIN ?? "").startsWith("https://");
}

export async function setSessionCookies(accessToken: string, refreshToken: string | null) {
  const jar = await cookies();
  const secure = secureCookie();
  jar.set(ACCESS, accessToken, { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge: 60 * 60 });
  if (refreshToken) {
    jar.set(REFRESH, refreshToken, { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge: 60 * 60 * 24 * 30 });
  } else {
    jar.delete(REFRESH);
  }
}

export async function clearSessionCookies() {
  const jar = await cookies();
  jar.delete(ACCESS);
  jar.delete(REFRESH);
}

export async function accessToken(): Promise<string> {
  return (await cookies()).get(ACCESS)?.value ?? "";
}

export async function requireUser(): Promise<SessionUser> {
  const jar = await cookies();
  const store = getStore();
  const access = jar.get(ACCESS)?.value;
  if (access) {
    const user = await store.userFromAccessToken(access);
    if (user) return { ...user, accessToken: access };
  }
  const refresh = jar.get(REFRESH)?.value;
  if (refresh) {
    const next = await store.refresh(refresh);
    if (next) {
      await setSessionCookies(next.accessToken, next.refreshToken);
      return { ...next.user, accessToken: next.accessToken };
    }
  }
  throw new HttpError(401, "Sign in required");
}
