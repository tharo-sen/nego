"use client";

import { useEffect, useState } from "react";

export default function AuthCallbackPage() {
  const [message, setMessage] = useState("Confirming your email…");

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const finish = async () => {
      let response: Response;
      if (query.get("token_hash")) {
        response = await fetch("/api/auth/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ tokenHash: query.get("token_hash"), type: query.get("type") || "signup" }),
        });
      } else if (hash.get("access_token")) {
        response = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            accessToken: hash.get("access_token"),
            refreshToken: hash.get("refresh_token"),
          }),
        });
      } else {
        setMessage("This confirmation link is missing its token.");
        return;
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setMessage(data.error || "Confirmation failed");
        return;
      }
      window.location.replace("/seller");
    };
    void finish();
  }, []);

  return (
    <main className="card">
      <h1>Seller account</h1>
      <p>{message}</p>
    </main>
  );
}
