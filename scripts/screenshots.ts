/**
 * Captures the README screenshots from a running OpsDesk instance in demo mode.
 *   npm run build && npm run start -- --port 3200
 *   SCREENSHOT_URL=http://localhost:3200 npm run screenshots
 * Set E2E_CHANNEL=chrome (or msedge) to use an installed browser instead of Playwright's Chromium.
 */
import { chromium, type Page } from "@playwright/test";
import path from "node:path";

const BASE = process.env.SCREENSHOT_URL ?? "http://localhost:3200";
const OUT = path.resolve("docs/screenshots");

async function login(page: Page, account: "admin" | "technician") {
  await page.context().clearCookies();
  const res = await page.request.post(`${BASE}/api/v1/auth/demo-login`, { data: { account } });
  if (!res.ok()) throw new Error(`demo login failed: ${res.status()}`);
}

async function shot(page: Page, url: string, name: string, prepare?: (p: Page) => Promise<void>) {
  await page.goto(`${BASE}${url}`, { waitUntil: "networkidle" });
  if (prepare) await prepare(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(`saved ${name}.png`);
}

async function main() {
  const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || undefined });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: "light" });
  const page = await context.newPage();

  await login(page, "admin");
  await page.request.post(`${BASE}/api/v1/admin/reset-demo`);
  await login(page, "admin");

  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(`${BASE}/dashboard`);
    await page.evaluate((t) => localStorage.setItem("theme", t), theme);
    await shot(page, "/dashboard", `dashboard-${theme}`);
  }
  await page.evaluate(() => localStorage.setItem("theme", "light"));

  await shot(page, "/tickets", "tickets");
  const first = await page.request.get(`${BASE}/api/v1/tickets?status=in_progress&pageSize=5`).then((r) => r.json());
  const ticketId = first.items?.[0]?.id;
  if (ticketId) {
    await shot(page, `/tickets/${ticketId}`, "ticket-detail", async (p) => {
      await p.getByRole("button", { name: "Troubleshoot" }).click();
      await p.getByText("Sources").waitFor();
    });
  }
  await shot(page, "/automation", "automation");

  await login(page, "technician");
  await shot(page, "/automation/employee-onboarding", "workflow-dry-run", async (p) => {
    await p.getByLabel("Full name").fill("Morgan Ellis");
    await p.getByLabel("Work email").fill("morgan.ellis@northwind.example");
    await p.getByLabel("Department").selectOption("Finance");
    await p.getByLabel("Job title").fill("Financial Analyst");
    await p.getByLabel("Manager email").fill("grace.liu@northwind.example");
    await p.getByLabel("Start date").fill("2027-01-04");
    await p.getByRole("button", { name: "Dry run" }).click();
    await p.getByText("Dry run preview").scrollIntoViewIfNeeded();
  });
  await shot(page, "/diagnostics", "diagnostics", async (p) => {
    await p.getByRole("button", { name: /load sample/i }).click();
    await p.getByRole("button", { name: /^import report/i }).click();
    await p.getByText(/score \d+\/100/).first().waitFor();
  });
  await shot(page, "/assistant", "assistant", async (p) => {
    await p.getByRole("textbox").first().fill("VPN connects but I can't reach the finance file share. What should I check?");
    await p.keyboard.press("Enter");
    await p.getByText(/sources/i).first().waitFor({ timeout: 15_000 });
  });

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
