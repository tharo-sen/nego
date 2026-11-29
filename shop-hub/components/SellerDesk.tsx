"use client";

import { useCallback, useEffect, useState } from "react";
import type { CampaignSummary, Overview, Product, WeekReport } from "@/lib/store/types";

function when(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function SellerDesk() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [report, setReport] = useState<WeekReport | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [link, setLink] = useState("");

  const load = useCallback(async () => {
    const [desk, week] = await Promise.all([fetch("/api/seller/overview"), fetch("/api/seller/video-report")]);
    if (desk.status === 401) {
      window.location.assign("/login");
      return;
    }
    const deskData = await desk.json();
    const weekData = await week.json();
    if (!desk.ok) {
      setError(deskData.error || "Could not load the desk");
      return;
    }
    setOverview(deskData);
    if (week.ok) setReport(weekData);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitProduct(event: React.FormEvent<HTMLFormElement>, publish: boolean) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setError("");
    const form = new FormData(formElement);
    const response = await fetch("/api/products", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: form.get("title"),
        priceLabel: form.get("price"),
        shopeeUrl: form.get("shopeeUrl"),
        description: form.get("description"),
        publish,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "Could not save the product");
      return;
    }
    formElement.reset();
    await load();
    setNotice(publish ? "Product published." : "Draft saved. Shoppers cannot see it yet.");
  }

  async function setPublished(product: Product, published: boolean) {
    setError("");
    const response = await fetch(`/api/products/${product.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ published }),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "Could not update the product");
      return;
    }
    await load();
  }

  async function createCampaign(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setError("");
    const form = new FormData(formElement);
    const response = await fetch("/api/campaigns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        productId: form.get("productId"),
        creatorName: form.get("creatorName"),
        creatorVideoUrl: form.get("creatorVideoUrl"),
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "Could not create the campaign");
      return;
    }
    const campaign = data.campaign as CampaignSummary;
    formElement.reset();
    await load();
    setLink(`${window.location.origin}${campaign.path}`);
    setNotice("Campaign link ready. A click on it is not a sale.");
  }

  async function importCsv(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const csv = String(new FormData(event.currentTarget).get("csv") ?? "");
    const response = await fetch("/api/orders/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ csv }),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "Could not import orders");
      return;
    }
    await load();
    setNotice(`Imported ${data.imported.length} verified order${data.imported.length === 1 ? "" : "s"}. Skipped ${data.skipped.length}.`);
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/");
  }

  if (!overview) return <p>Loading the seller desk…</p>;
  const published = overview.products.filter((product) => product.published);

  return (
    <div className="grid">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <p className="kicker">Seller desk</p>
          <h1>{overview.user.displayName}</h1>
          <p className="muted">{overview.user.email}</p>
        </div>
        <button className="btn secondary" type="button" onClick={signOut}>Sign out</button>
      </div>
      <p className="banner" data-testid="storage-mode">
        {overview.storage === "supabase"
          ? "Shared Supabase storage is on. A campaign link works on any device that can open this site."
          : "Supabase is not configured, so this server is sharing one local database. Another device needs SUPABASE_URL and SUPABASE_ANON_KEY."}
      </p>
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="note">{notice}</p> : null}

      <section className="grid two">
        <form
          className="card grid"
          data-testid="product-form"
          onSubmit={(event) => {
            const submitter = (event.nativeEvent as SubmitEvent).submitter;
            const publish = submitter instanceof HTMLButtonElement && submitter.value === "publish";
            void submitProduct(event, publish);
          }}
        >
          <h2>Product</h2>
          <label>Product title<input name="title" required maxLength={140} /></label>
          <label>Price<input name="price" maxLength={40} placeholder="45,000៛" /></label>
          <label>Shopee URL<input name="shopeeUrl" type="url" required placeholder="https://shopee.com.kh/..." /></label>
          <label>Description<textarea name="description" maxLength={2000} /></label>
          <div className="row">
            <button className="btn" type="submit" value="publish">Publish product</button>
            <button className="btn secondary" type="submit" value="draft">Save draft</button>
          </div>
        </form>

        <form className="card grid" data-testid="campaign-form" onSubmit={createCampaign}>
          <h2>Campaign link</h2>
          <label>
            Published product
            <select name="productId" data-testid="campaign-product" required defaultValue="">
              <option value="" disabled>Choose a product</option>
              {published.map((product) => (
                <option key={product.id} value={product.id}>{product.title}</option>
              ))}
            </select>
          </label>
          <label>Creator<input name="creatorName" required maxLength={80} /></label>
          <label>Creator video<input name="creatorVideoUrl" type="url" required placeholder="https://..." /></label>
          <button className="btn" type="submit" disabled={published.length === 0}>Create campaign link</button>
          {published.length === 0 ? <p className="muted">Publish a product before creating a link.</p> : null}
          {link ? (
            <label>
              Campaign link
              <input data-testid="campaign-link" readOnly value={link} />
            </label>
          ) : null}
        </form>
      </section>

      <section className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2>Your products</h2>
          <button className="btn secondary" type="button" onClick={() => void load()}>Refresh</button>
        </div>
        {overview.products.length === 0 ? <p data-testid="empty-products">No products yet.</p> : null}
        {overview.products.length > 0 ? (
          <table>
            <thead>
              <tr><th>Product</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {overview.products.map((product) => (
                <tr key={product.id} data-testid="product-row">
                  <td>{product.title}</td>
                  <td><span className={product.published ? "pill live" : "pill"}>{product.published ? "Published" : "Draft"}</span></td>
                  <td>
                    <button className="btn secondary" type="button" onClick={() => void setPublished(product, !product.published)}>
                      {product.published ? "Unpublish" : "Publish"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>

      <section className="card">
        <h2>Campaigns</h2>
        <p className="muted">Clicks and verified orders are separate. Import a Shopee CSV before an order appears.</p>
        {overview.campaigns.length === 0 ? <p data-testid="empty-campaigns">No campaign links yet.</p> : (
          <table>
            <thead>
              <tr><th>Creator</th><th>Video</th><th>Clicks</th><th>Verified orders</th><th>Link</th></tr>
            </thead>
            <tbody>
              {overview.campaigns.map((campaign) => (
                <tr key={campaign.id} data-testid={`campaign-${campaign.code}`}>
                  <td>{campaign.creatorName}</td>
                  <td><a href={campaign.creatorVideoUrl}>Video</a></td>
                  <td className="stat" data-testid="clicks">{campaign.clicks}</td>
                  <td className="stat" data-testid="orders">{campaign.verifiedOrders}</td>
                  <td><a href={campaign.path}>{campaign.path}</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card grid">
        <h2>This week in Phnom Penh</h2>
        <p className="muted">
          Week starts {report ? when(report.weekStartsAt) : "…"} ({report?.timeZone}). The top video is the one with the most Shopee clicks. Tied orders are verified orders matched to those clicks.
        </p>
        <p data-testid="top-video">
          {report?.topVideo
            ? `${report.topVideo.creatorName} · ${report.topVideo.creatorVideoUrl} · ${report.topVideo.shopeeClicks} Shopee ${report.topVideo.shopeeClicks === 1 ? "click" : "clicks"} · ${report.topVideo.clicksTiedToVerifiedOrders} tied to verified orders`
            : "No Shopee clicks yet this week."}
        </p>
        {report && report.clicks.length > 0 ? (
          <table>
            <thead>
              <tr><th>When</th><th>Creator</th><th>Click</th><th>Verified order</th></tr>
            </thead>
            <tbody>
              {report.clicks.map((click) => (
                <tr key={click.clickId} data-testid="week-click">
                  <td>{when(click.clickedAt)}</td>
                  <td>{click.creatorName}</td>
                  <td><code>{click.clickId}</code></td>
                  <td>{click.externalOrderId ?? "Click only"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>

      <form className="card grid" onSubmit={importCsv}>
        <h2>Import Shopee orders</h2>
        <p className="muted">
          CSV columns: <code>order_id</code>, <code>sub_id</code> (the click id on the Shopee link), optional <code>amount</code> and <code>currency</code>.
          Rows that are not your clicks are skipped.
        </p>
        <label>
          Order CSV
          <textarea name="csv" data-testid="order-csv" placeholder={"order_id,sub_id,amount,currency\nSP-1001,click-id,18.00,USD"} />
        </label>
        <button className="btn" type="submit">Import orders</button>
      </form>
    </div>
  );
}
