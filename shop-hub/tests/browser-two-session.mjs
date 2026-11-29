import { spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const port = 3010;
const base = `http://127.0.0.1:${port}`;
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const artifacts = "/opt/cursor/artifacts";
const dbFile = path.join(root, "data", "browser-session.sqlite");

const chrome = {
  executablePath: "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
};

function fail(message) {
  throw new Error(message);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(artifacts, name), fullPage: true });
}

async function waitForServer(child) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode != null) fail(`server exited with ${child.exitCode}`);
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch {
      // still booting
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  fail("server did not start");
}

async function signUp(page, name, email) {
  await page.goto(`${base}/login`);
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/seller");
}

const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", String(port)], {
  cwd: root,
  env: {
    ...process.env,
    SUPABASE_URL: "",
    SUPABASE_ANON_KEY: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    SHOPEE_AFFILIATE_ID: "aff-test",
    SHOP_HUB_DB: dbFile,
    SHOP_HUB_COOKIE_SECURE: "0",
    PORT: String(port),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.on("data", (chunk) => process.stdout.write(chunk));
child.stderr.on("data", (chunk) => process.stderr.write(chunk));

try {
  await rm(dbFile, { force: true });
  await rm(`${dbFile}-wal`, { force: true });
  await rm(`${dbFile}-shm`, { force: true });
  await mkdir(artifacts, { recursive: true });
  await mkdir(path.dirname(dbFile), { recursive: true });
  await waitForServer(child);

  const sellerBrowser = await chromium.launch(chrome);
  const shopperBrowser = await chromium.launch(chrome);
  const otherBrowser = await chromium.launch(chrome);
  const sellerPage = await sellerBrowser.newPage({ viewport: { width: 1280, height: 900 } });
  const shopperPage = await shopperBrowser.newPage({ viewport: { width: 390, height: 844 } });
  const otherPage = await otherBrowser.newPage({ viewport: { width: 1280, height: 900 } });

  await signUp(sellerPage, "Malis Seller", "malis@shop.test");
  await sellerPage.getByLabel("Product title").fill("Hidden sample");
  await sellerPage.getByLabel("Shopee URL").fill("https://shopee.com.kh/hidden-sample");
  await sellerPage.getByRole("button", { name: "Save draft" }).click();
  await sellerPage.getByText("Draft saved").waitFor();

  await sellerPage.getByLabel("Product title").fill("Ceramic kettle");
  await sellerPage.getByLabel("Price").fill("45,000៛");
  await sellerPage.getByLabel("Shopee URL").fill("https://shopee.com.kh/ceramic-kettle");
  await sellerPage.getByLabel("Description").fill("Pour-over kettle for a creator demo.");
  await sellerPage.getByRole("button", { name: "Publish product" }).click();
  await sellerPage.getByText("Product published.").waitFor();

  await sellerPage.getByTestId("campaign-product").selectOption({ label: "Ceramic kettle" });
  await sellerPage.getByLabel("Creator", { exact: true }).fill("Dara Meas");
  await sellerPage.getByLabel("Creator video").fill("https://cdn.example.com/dara-kettle.mp4");
  await sellerPage.getByRole("button", { name: "Create campaign link" }).click();
  await sellerPage.getByTestId("campaign-link").waitFor();
  const link = await sellerPage.getByTestId("campaign-link").inputValue();
  if (!link.includes("/c/")) fail(`missing campaign link: ${link}`);
  const code = new URL(link).pathname.split("/").pop();
  const campaignRow = () => sellerPage.getByTestId(`campaign-${code}`);
  if ((await campaignRow().getByTestId("clicks").innerText()) !== "0") fail("new campaign should have 0 clicks");
  if ((await campaignRow().getByTestId("orders").innerText()) !== "0") fail("new campaign should have 0 orders");
  await shot(sellerPage, "shop-hub-seller-campaign.png");

  await sellerPage.getByRole("row", { name: /Ceramic kettle/ }).getByRole("button", { name: "Unpublish" }).click();
  await sellerPage.getByRole("row", { name: /Ceramic kettle/ }).getByText("Draft", { exact: true }).waitFor();
  await shopperPage.goto(link);
  await shopperPage.getByText("This campaign is not available").waitFor();
  await sellerPage.getByRole("row", { name: /Ceramic kettle/ }).getByRole("button", { name: "Publish" }).click();
  await sellerPage.getByRole("row", { name: /Ceramic kettle/ }).getByText("Published").waitFor();

  const loggedOut = await shopperPage.evaluate(async () => {
    const response = await fetch("/api/auth/me");
    return response.status;
  });
  if (loggedOut !== 401) fail(`shopper session was ${loggedOut}, expected 401`);
  await shopperPage.goto(link);
  await shopperPage.getByTestId("creator-name").waitFor();
  if ((await shopperPage.getByTestId("creator-name").innerText()) !== "Dara Meas") fail("wrong creator");
  if ((await shopperPage.getByTestId("product-title").innerText()) !== "Ceramic kettle") fail("wrong product");
  const videoHref = await shopperPage.getByTestId("creator-video").getAttribute("href");
  if (videoHref !== "https://cdn.example.com/dara-kettle.mp4") fail(`wrong video ${videoHref}`);
  await shot(shopperPage, "shop-hub-shopper.png");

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
  await shopperPage.waitForURL(/shopee\./);
  if (!click) fail("Buy did not record a click");
  if (click.recorded !== "click") fail(`click was not recorded: ${JSON.stringify(click)}`);
  if (click.creatorName !== "Dara Meas") fail("click creator mismatch");
  if (click.creatorVideoUrl !== "https://cdn.example.com/dara-kettle.mp4") fail("click video mismatch");
  if ("verifiedOrderId" in click || "externalOrderId" in click) fail("click response included an order");
  const redirect = new URL(click.redirectUrl);
  if (!redirect.hostname.includes("shopee")) fail(`redirect left Shopee: ${click.redirectUrl}`);
  if (redirect.searchParams.get("sub_id") !== click.clickId) fail("sub_id is not the click id");
  if (redirect.searchParams.get("affiliate_id") !== "aff-test") fail("affiliate id missing");
  if (!shopperPage.url().includes(`sub_id=${click.clickId}`)) fail(`browser did not open the Shopee redirect: ${shopperPage.url()}`);
  await shot(shopperPage, "shop-hub-shopper-redirect.png");

  await sellerPage.reload();
  await campaignRow().getByTestId("clicks").waitFor();
  if ((await campaignRow().getByTestId("clicks").innerText()) !== "1") fail("seller did not see the click");
  if ((await campaignRow().getByTestId("orders").innerText()) !== "0") fail("click was counted as an order");
  if (!(await sellerPage.getByTestId("top-video").innerText()).includes("1 Shopee click")) {
    fail(`week report missing the click: ${await sellerPage.getByTestId("top-video").innerText()}`);
  }
  if (!(await sellerPage.getByTestId("top-video").innerText()).includes("0 tied to verified orders")) {
    fail("week report tied a click to an order before import");
  }
  await shot(sellerPage, "shop-hub-seller-click.png");

  await signUp(otherPage, "Bopha Seller", "bopha@shop.test");
  const otherText = await otherPage.locator("body").innerText();
  for (const secret of ["Hidden sample", "Ceramic kettle", "Dara Meas"]) {
    if (otherText.includes(secret)) fail(`second seller saw ${secret}`);
  }
  if ((await otherPage.getByTestId("empty-products").count()) !== 1) fail("second seller product list was not empty");
  const productId = await sellerPage.evaluate(async () => {
    const data = await fetch("/api/seller/overview").then((response) => response.json());
    return data.products.find((product) => product.title === "Ceramic kettle").id;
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
  await shot(otherPage, "shop-hub-seller-b.png");

  const csv = `order_id,sub_id,amount,currency\nSP-1001,${click.clickId},18.00,USD\n`;
  await otherPage.getByTestId("order-csv").fill(csv);
  await otherPage.getByRole("button", { name: "Import orders" }).click();
  await otherPage.getByText("Imported 0 verified orders.").waitFor();

  await sellerPage.getByTestId("order-csv").fill(csv);
  await sellerPage.getByRole("button", { name: "Import orders" }).click();
  await sellerPage.getByText("Imported 1 verified order.").waitFor();
  if ((await campaignRow().getByTestId("clicks").innerText()) !== "1") fail("import changed the click count");
  if ((await campaignRow().getByTestId("orders").innerText()) !== "1") fail("verified order did not show on the campaign");
  const top = await sellerPage.getByTestId("top-video").innerText();
  if (!top.includes("dara-kettle.mp4") || !top.includes("1 tied to verified orders")) {
    fail(`week report did not tie the order to the video: ${top}`);
  }
  if (!(await sellerPage.getByTestId("week-click").innerText()).includes("SP-1001")) {
    fail("week table did not show the verified order id");
  }
  await shot(sellerPage, "shop-hub-seller-order.png");

  await sellerBrowser.close();
  await shopperBrowser.close();
  await otherBrowser.close();
  console.log("two-session browser test passed");
} finally {
  child.kill("SIGTERM");
}
