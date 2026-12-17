import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, role: "Admin" | "Technician" | "Viewer") {
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(role, "i") }).first().click();
  await page.waitForURL("**/dashboard");
}

test.beforeEach(async ({ request }) => {
  // Each test starts from the seeded demo dataset.
  const login = await request.post("/api/v1/auth/demo-login", { data: { account: "admin" } });
  expect(login.ok()).toBeTruthy();
  expect((await request.post("/api/v1/admin/reset-demo")).ok()).toBeTruthy();
});

test("unauthenticated users are sent to the login page", async ({ page }) => {
  await page.goto("/tickets");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
});

test("dashboard shows live metrics", async ({ page }) => {
  await signInAs(page, "Admin");
  await expect(page.getByRole("heading", { name: "Operations overview" })).toBeVisible();
  await expect(page.getByText("Open tickets").first()).toBeVisible();
  await expect(page.getByText("Needs attention").first()).toBeVisible();
});

test("technician creates a ticket and runs AI triage", async ({ page }) => {
  await signInAs(page, "Technician");
  await page.goto("/tickets/new");
  await page.getByLabel("Title").fill("Outlook stuck on Trying to connect");
  await page.getByLabel("Description").fill("Since this morning Outlook shows Disconnected. Webmail works fine from the same laptop.");
  await page.getByLabel("Requester name").fill("Priya Shah");
  await page.getByLabel("Requester email").fill("priya.shah@northwind.example");
  await page.getByRole("button", { name: /create ticket/i }).click();
  await page.waitForURL(/\/tickets\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Outlook stuck on Trying to connect" })).toBeVisible();

  await page.getByRole("button", { name: "Troubleshoot" }).click();
  await expect(page.getByText("Sources")).toBeVisible();
  await expect(page.getByText(/review before acting/i)).toBeVisible();
});

test("viewer cannot see write actions", async ({ page }) => {
  await signInAs(page, "Viewer");
  await page.goto("/tickets");
  await expect(page.getByRole("link", { name: "New ticket" })).toHaveCount(0);
  await page.goto("/audit");
  await expect(page.getByText(/don.t have access|not have permission/i)).toBeVisible();
});

test("workflow approval: technician requests, admin approves", async ({ page, request }) => {
  await signInAs(page, "Technician");
  await page.goto("/automation/employee-onboarding");
  await page.getByLabel("Full name").fill("Morgan Ellis");
  await page.getByLabel("Work email").fill("morgan.ellis@northwind.example");
  await page.getByLabel("Department").selectOption("Finance");
  await page.getByLabel("Job title").fill("Financial Analyst");
  await page.getByLabel("Manager email").fill("grace.liu@northwind.example");
  await page.getByLabel("Start date").fill("2027-01-04");

  await page.getByRole("button", { name: "Dry run" }).click();
  await expect(page.getByText("Dry run preview")).toBeVisible();

  await page.getByRole("button", { name: "Request run" }).click();
  const runLink = page.getByRole("link", { name: "Open run log" });
  await expect(runLink).toBeVisible();
  const href = await runLink.getAttribute("href");

  await page.context().clearCookies();
  await signInAs(page, "Admin");
  await page.goto(href!);
  await page.getByRole("button", { name: "Approve & run" }).click();
  await expect(page.getByText("Succeeded").first()).toBeVisible();
  await expect(page.getByText(/\[SIMULATED/).first()).toBeVisible();
  void request;
});

test("diagnostic sample import raises device alerts", async ({ page }) => {
  await signInAs(page, "Technician");
  await page.goto("/diagnostics");
  await page.getByRole("button", { name: /load sample/i }).click();
  await page.getByRole("button", { name: /^import/i }).click();
  await expect(page.getByText(/score \d+\/100/).first()).toBeVisible();
  await expect(page.getByText("NW-LT-0107").first()).toBeVisible();
});
