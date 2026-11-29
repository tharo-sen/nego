"use client";

import { useState } from "react";

export function AuthForm() {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setPending(true);
    const form = new FormData(event.currentTarget);
    const body = {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
      ...(mode === "signup" ? { displayName: String(form.get("name") ?? "") } : {}),
    };
    const response = await fetch(mode === "signup" ? "/api/auth/signup" : "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    setPending(false);
    if (!response.ok) {
      setError(data.error || "Could not sign in");
      return;
    }
    if (data.status === "confirm_email") {
      setNotice(`Check ${data.email} and confirm it. Then sign in here.`);
      return;
    }
    window.location.assign("/seller");
  }

  return (
    <form className="card grid" onSubmit={onSubmit}>
      <div>
        <p className="kicker">{mode === "signup" ? "New seller" : "Welcome back"}</p>
        <h1>{mode === "signup" ? "Create your seller account" : "Sign in"}</h1>
      </div>
      {mode === "signup" ? (
        <label>
          Name
          <input name="name" autoComplete="name" required maxLength={80} />
        </label>
      ) : null}
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={8} />
      </label>
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="note">{notice}</p> : null}
      <div className="row">
        <button className="btn" type="submit" disabled={pending}>
          {mode === "signup" ? "Create account" : "Sign in"}
        </button>
        <button
          className="btn secondary"
          type="button"
          onClick={() => {
            setMode(mode === "signup" ? "login" : "signup");
            setError("");
            setNotice("");
          }}
        >
          {mode === "signup" ? "I have an account" : "New seller"}
        </button>
      </div>
    </form>
  );
}
