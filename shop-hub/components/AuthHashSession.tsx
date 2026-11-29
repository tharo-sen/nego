"use client";

import { useEffect } from "react";

export function AuthHashSession() {
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const accessToken = hash.get("access_token");
    if (!accessToken) return;
    const refreshToken = hash.get("refresh_token") ?? "";
    void fetch("/api/auth/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accessToken, refreshToken }),
    }).then((response) => {
      if (!response.ok) return;
      const next = `${window.location.pathname}${window.location.search}`;
      window.history.replaceState(null, "", next);
      if (!window.location.pathname.startsWith("/seller")) window.location.replace("/seller");
    });
  }, []);
  return null;
}
