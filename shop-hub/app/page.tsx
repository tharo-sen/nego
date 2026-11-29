export default function HomePage() {
  return (
    <main className="grid">
      <section>
        <p className="kicker">Shopee creator campaigns</p>
        <h1>A campaign link that still works on the next phone.</h1>
        <p className="muted">
          Sellers publish a product, name the creator and the video, and share one link. Shoppers tap Buy on Shopee.
          That tap is a click. A verified order arrives only when a Shopee order CSV names that click.
        </p>
        <p><a className="btn" href="/login">Open the seller desk</a></p>
      </section>
      <section className="grid two">
        <article className="card">
          <h2>Clicks</h2>
          <p>Each Buy tap is stored on the campaign, the creator, and the creator video, then the shopper is sent to Shopee.</p>
        </article>
        <article className="card">
          <h2>Verified orders</h2>
          <p>Import a Shopee order CSV. Orders stay in their own table. A click is never counted as a sale.</p>
        </article>
      </section>
    </main>
  );
}
