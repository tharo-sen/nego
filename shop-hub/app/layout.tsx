import type { Metadata } from "next";
import { AuthHashSession } from "@/components/AuthHashSession";
import "./globals.css";

export const metadata: Metadata = {
  title: "SlideLabs Shop Hub",
  description: "Publish a Shopee product, share a creator campaign link, and keep clicks separate from verified orders.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <header className="top">
            <a className="brand" href="/">SlideLabs <span>Shop Hub</span></a>
            <nav className="row">
              <a href="/login">Seller desk</a>
            </nav>
          </header>
          <AuthHashSession />
          {children}
        </div>
      </body>
    </html>
  );
}
