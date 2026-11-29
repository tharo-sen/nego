import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const port = 3010;
const base = `http://127.0.0.1:${port}`;
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const artifacts = "/opt/cursor/artifacts";
const supabaseUrl = process.env.SUPABASE_URL ?? "";
const anonKey = process.env.SUPABASE_ANON_KEY ?? "";
const sellerA = {
  email: process.env.LIVE_SELLER_A_EMAIL ?? "",
  password: process.env.LIVE_SELLER_A_PASSWORD ?? "",
};
const sellerBPassword = "Live-test-pass-1";
const stamp = Date.now();
const sellerB = {
  email: `shophub-b-${stamp}@mailinator.com`,
  password: sellerBPassword,
  name: "Shop Hub test Bopha",
};

const chrome = {
  executablePath: "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
};

function fail(message) {
  throw new Error(message);
}

function required(name, value) {
  if (!value) fail(`${name} is required`);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(artifacts, name), fullPage: true });
}

async function waitForServer(child) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode != null) fail(`server exited with ${child.exitCode}`);
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) {
        const body = await response.json();
        if (body.storage !== "supabase") fail(`server storage is ${body.storage}`);
        return;
      }
    } catch {
      // still booting
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  fail("server did not start");
}

async function signIn(page, email, password) {
  await page.goto(`${base}/login`);
  await page.getByRole("button", { name: "I have an account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/seller");
}

async function authToken(email, password) {
  const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  const body = await response.json();
  if (!response.ok || !body.access_token) fail(`password sign-in failed for ${email}`);
  return body.access_token;
}

async function productTitles(token) {
  const response = await fetch(`${supabaseUrl}/rest/v1/products?select=title,published`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) fail(`product read failed: ${response.status}`);
  return response.json();
}

async function confirmSignup(email) {
  const inbox = email.split("@")[0];
  let messageId = "";
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await fetch(`https://mailinator.com/api/v2/domains/public/inboxes/${inbox}`);
    const body = await response.json();
    const message = (body.msgs ?? []).find((item) => /confirm/i.test(item.subject ?? ""));
    if (message) {
      messageId = message.id;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!messageId) fail(`no confirmation email for ${email}`);
  const message = await fetch(`https://mailinator.com/api/v2/domains/public/messages/${messageId}`).then((response) => response.json());
  const text = (message.parts ?? []).map((part) => part.body ?? "").join("");
  const raw = text.match(/https?:\/\/[^\s"'<>]+/)?.[0]?.replaceAll("&amp;", "&");
  if (!raw) fail("confirmation email had no link");
  const verify = await fetch(raw, { redirect: "manual" });
  const location = verify.headers.get("location") ?? "";
  const target = new URL(location);
  return {
    status: verify.status,
    host: target.host,
    path: target.pathname,
    hasAccessToken: new URLSearchParams(target.hash.replace(/^#/, "")).has("access_token"),
  };
}

async function signUpSellerB(page) {
  await page.goto(`${base}/login`);
  await page.getByLabel("Name").fill(sellerB.name);
  await page.getByLabel("Email").fill(sellerB.email);
  await page.getByLabel("Password").fill(sellerB.password);
  await page.getByRole("button", { name: "Create account" }).click();
  const notice = page.getByText("Then sign in here.");
  const rateLimit = page.getByText(/rate limit/i);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (page.url().includes("/seller")) return "session";
    if (await notice.isVisible().catch(() => false)) return "confirm";
    if (await rateLimit.isVisible().catch(() => false)) {
      fail("signup hit the built-in email rate limit. Turn Confirm email off, or wait an hour, then retry.");
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  fail(`seller B signup did not finish: ${await page.locator("body").innerText()}`);
}

required("SUPABASE_URL", supabaseUrl);
required("SUPABASE_ANON_KEY", anonKey);
required("LIVE_SELLER_A_EMAIL", sellerA.email);
required("LIVE_SELLER_A_PASSWORD", sellerA.password);

const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", String(port)], {
  cwd: root,
  env: {
    ...process.env,
    SUPABASE_URL: supabaseUrl,
    SUPABASE_ANON_KEY: anonKey,
    SUPABASE_SERVICE_ROLE_KEY: "",
    SHOPEE_AFFILIATE_ID: "",
    SHOP_HUB_ORIGIN: base,
    SHOP_HUB_COOKIE_SECURE: "0",
    PORT: String(port),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.on("data", (chunk) => process.stdout.write(chunk));
child.stderr.on("data", (chunk) => process.stderr.write(chunk));

try {
  await mkdir(artifacts, { recursive: true });
  await waitForServer(child);

  const sellerBrowser = await chromium.launch(chrome);
  const shopperBrowser = await chromium.launch(chrome);
  const otherBrowser = await chromium.launch(chrome);
  const sellerPage = await sellerBrowser.newPage({ viewport: { width: 1280, height: 900 } });
  const shopperPage = await shopperBrowser.newPage({ viewport: { width: 390, height: 844 } });
  const otherPage = await otherBrowser.newPage({ viewport: { width: 1280, height: 900 } });

  await signIn(sellerPage, sellerA.email, sellerA.password);
  await sellerPage.getByTestId("storage-mode").waitFor();
  if (!(await sellerPage.getByTestId("storage-mode").innerText()).toLowerCase().includes("supabase")) {
    fail("seller desk is not on Supabase");
  }

  await sellerPage.getByLabel("Product title").fill("Shop Hub hidden draft");
  await sellerPage.getByLabel("Shopee URL").fill("https://shopee.com.kh/shop-hub-hidden-draft");
  await sellerPage.getByRole("button", { name: "Save draft" }).click();
  await sellerPage.getByText("Draft saved").waitFor();

  await sellerPage.getByLabel("Product title").fill("Shop Hub live kettle");
  await sellerPage.getByLabel("Price").fill("45,000៛");
  await sellerPage.getByLabel("Shopee URL").fill("https://shopee.com.kh/shop-hub-live-kettle");
  await sellerPage.getByLabel("Description").fill("Live Supabase seller test.");
  await sellerPage.getByRole("button", { name: "Publish product" }).click();
  await sellerPage.getByText("Product published.").waitFor();

  await sellerPage.getByTestId("campaign-product").selectOption({ label: "Shop Hub live kettle" });
  await sellerPage.getByLabel("Creator", { exact: true }).fill("Dara Meas");
  await sellerPage.getByLabel("Creator video").fill("https://cdn.example.com/dara-kettle.mp4");
  await sellerPage.getByRole("button", { name: "Create campaign link" }).click();
  await sellerPage.getByTestId("campaign-link").waitFor();
  const link = await sellerPage.getByTestId("campaign-link").inputValue();
  if (!link.includes("/c/")) fail(`missing campaign link: ${link}`);
  const code = new URL(link).pathname.split("/").pop();
  const campaignRow = () => sellerPage.getByTestId(`campaign-${code}`);
  if ((await campaignRow().getByTestId("clicks").innerText()) !== "0") fail("new campaign should have 0 clicks");
  await shot(sellerPage, "shop-hub-live-seller-campaign.png");

  const anonProducts = await productTitles(anonKey);
  const anonTitles = anonProducts.map((product) => product.title);
  if (!anonTitles.includes("Shop Hub live kettle")) fail("anon cannot read the published product");
  if (anonTitles.includes("Shop Hub hidden draft")) fail("anon can read the draft");

  await shopperPage.goto(base);
  const loggedOut = await shopperPage.evaluate(async () => {
    const response = await fetch("/api/auth/me");
    return response.status;
  });
  if (loggedOut !== 401) fail(`shopper session was ${loggedOut}, expected 401`);
  await shopperPage.goto(link);
  await shopperPage.getByTestId("creator-name").waitFor();
  if ((await shopperPage.getByTestId("product-title").innerText()) !== "Shop Hub live kettle") fail("wrong product");
  await shot(shopperPage, "shop-hub-live-shopper.png");

  await shopperPage.route(/shopee\./, async (route) => {
    const url = route.request().url();
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<!doctype html><title>Shopee</title><h1>Shopee redirect landed</h1><p>${url}</p>`,
    });
  });
  let click = null;
  await shopperPage.route(/\/click$/, async (route) => {
    const response = await route.fetch();
    click = await response.json();
    await route.fulfill({ response });
  });
  await shopperPage.getByTestId("buy-shopee").click();
  try {
    await shopperPage.waitForURL(/shopee\./, { timeout: 15000 });
  } catch (error) {
    const status = await shopperPage.getByTestId("buy-status").innerText().catch(() => "");
    fail(`Shopee did not open (${status || "no status"}). ${error instanceof Error ? error.message : ""}`);
  }
  if (!click || click.recorded !== "click") fail("Buy did not record a click");
  const redirect = new URL(click.redirectUrl);
  if (redirect.searchParams.get("sub_id") !== click.clickId) fail("sub_id is not the click id");
  if (redirect.searchParams.get("affiliate_id")) fail("affiliate id was sent without SHOPEE_AFFILIATE_ID");
  await shot(shopperPage, "shop-hub-live-shopper-redirect.png");

  await sellerPage.reload();
  if ((await campaignRow().getByTestId("clicks").innerText()) !== "1") fail("seller did not see the click");
  if ((await campaignRow().getByTestId("orders").innerText()) !== "0") fail("click was counted as an order");
  await shot(sellerPage, "shop-hub-live-seller-click.png");
  console.log("seller A live flow recorded the click");

  const signup = await signUpSellerB(otherPage);
  if (signup === "confirm") {
    const confirmation = await confirmSignup(sellerB.email);
    if (confirmation.status !== 303 || !confirmation.hasAccessToken) fail("confirmation link did not return a session");
    console.log(`confirmation redirect host=${confirmation.host} path=${confirmation.path || "/"}`);
    await signIn(otherPage, sellerB.email, sellerB.password);
  }
  await otherPage.getByTestId("empty-products").waitFor();
  const otherText = await otherPage.locator("body").innerText();
  for (const secret of ["Shop Hub hidden draft", "Shop Hub live kettle", "Dara Meas"]) {
    if (otherText.includes(secret)) fail(`second seller saw ${secret}`);
  }
  if ((await otherPage.getByTestId("empty-products").count()) !== 1) fail("second seller product list was not empty");

  const sellerAToken = await authToken(sellerA.email, sellerA.password);
  const sellerBToken = await authToken(sellerB.email, sellerB.password);
  const ownTitles = (await productTitles(sellerAToken)).map((product) => product.title);
  const otherTitles = (await productTitles(sellerBToken)).map((product) => product.title);
  if (!ownTitles.includes("Shop Hub live kettle") || !ownTitles.includes("Shop Hub hidden draft")) {
    fail(`seller A cannot read their own products: ${ownTitles.join(", ")}`);
  }
  if (otherTitles.length !== 0) fail(`seller B read products through Postgres: ${otherTitles.join(", ")}`);

  const productId = await sellerPage.evaluate(async () => {
    const data = await fetch("/api/seller/overview").then((response) => response.json());
    return data.products.find((product) => product.title === "Shop Hub live kettle").id;
  });
  const stolen = await otherPage.evaluate(async (id) => {
    const response = await fetch(`/api/products/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Stolen" }),
    });
    return response.status;
  }, productId);
  if (stolen !== 404) fail(`second seller patch returned ${stolen}`);
  await shot(otherPage, "shop-hub-live-seller-b.png");

  const csv = `order_id,sub_id,amount,currency\nSP-LIVE-1001,${click.clickId},18.00,USD\n`;
  await otherPage.getByTestId("order-csv").fill(csv);
  await otherPage.getByRole("button", { name: "Import orders" }).click();
  await otherPage.getByText("Imported 0 verified orders.").waitFor();

  await sellerPage.getByTestId("order-csv").fill(csv);
  await sellerPage.getByRole("button", { name: "Import orders" }).click();
  await sellerPage.getByText("Imported 1 verified order.").waitFor();
  if ((await campaignRow().getByTestId("clicks").innerText()) !== "1") fail("import changed the click count");
  if ((await campaignRow().getByTestId("orders").innerText()) !== "1") fail("verified order did not show on the campaign");
  const top = await sellerPage.getByTestId("top-video").innerText();
  if (!top.includes("1 tied to verified orders")) fail(`week report did not tie the order: ${top}`);
  if (!(await sellerPage.getByTestId("week-click").innerText()).includes("SP-LIVE-1001")) {
    fail("week table did not show the verified order id");
  }
  await shot(sellerPage, "shop-hub-live-seller-order.png");

  await sellerBrowser.close();
  await shopperBrowser.close();
  await otherBrowser.close();
  console.log(`live supabase test passed sellerB=${sellerB.email}`);
} finally {
  child.kill("SIGTERM");
}
