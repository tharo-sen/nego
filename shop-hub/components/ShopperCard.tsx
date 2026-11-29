"use client";

import { useState } from "react";
import type { PublicCampaign } from "@/lib/store/types";

export function ShopperCard({ campaign }: { campaign: PublicCampaign }) {
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function buy() {
    setPending(true);
    setMessage("Recording the click…");
    const response = await fetch(`/api/campaigns/${campaign.code}/click`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.recorded !== "click" || typeof data.redirectUrl !== "string") {
      setPending(false);
      setMessage(data.error || "The click was not recorded, so Shopee was not opened.");
      return;
    }
    setMessage("Click recorded. Opening Shopee…");
    window.location.assign(data.redirectUrl);
  }

  return (
    <article className="card grid">
      <p className="kicker">Shared by a creator</p>
      <h1 data-testid="product-title">{campaign.title}</h1>
      {campaign.priceLabel ? <p>{campaign.priceLabel}</p> : null}
      {campaign.description ? <p className="muted">{campaign.description}</p> : null}
      <p>
        Creator <strong data-testid="creator-name">{campaign.creatorName}</strong>
      </p>
      <p>
        <a data-testid="creator-video" href={campaign.creatorVideoUrl}>
          Watch the creator video
        </a>
      </p>
      <button className="buy" type="button" data-testid="buy-shopee" onClick={buy} disabled={pending}>
        Buy on Shopee
      </button>
      <p className="muted">A tap records a click for this creator and video. It does not place or confirm an order.</p>
      {message ? <p data-testid="buy-status">{message}</p> : null}
    </article>
  );
}
