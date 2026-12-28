import { expect, test, type Page } from "@playwright/test";
import { KAMLOOPS, withHome } from "./helpers";

// What people see when a data source stops working. The answers are set here, so these don't depend on a real outage.
const src = { name: "Natural Resources Canada (CWFIS)", url: "https://cwfis.cfs.nrcan.gc.ca/" };
const conditions = (extra: object) => ({
  at: { lat: KAMLOOPS.lat, lon: KAMLOOPS.lon },
  regionCode: "CA-BC",
  fireDanger: { level: null, unreachable: true, reason: "Natural Resources Canada isn't responding right now", source: src },
  hotspots: { count: 0, radiusKm: 50, source: { name: "NASA FIRMS", url: "https://firms.modaps.eosdis.nasa.gov/" } },
  fires: { count: 0, radiusKm: 100, source: src },
  pm25Note: "Smoke sensor readings aren't available right now.",
  summary: "The air is clean today.",
  step: { id: "go-bag", when: "This week", text: "Pack a grab-and-go bag.", why: "It's easier now.", source: { name: "Get Prepared", url: "https://www.getprepared.gc.ca/" } },
  generatedAt: new Date().toISOString(),
  ...extra,
});
const serve = (page: Page, extra: object) => page.route("**/api/conditions?**", (r) => r.fulfill({ json: conditions(extra) }));
const down = [{ id: "purpleair", label: "Smoke sensors", state: "down" }, { id: "firms", label: "Satellite heat", state: "down", lastOkAt: "2026-12-28T10:00:00Z" }];

test("a broken source is shown as unavailable, never as none nearby", async ({ page }) => {
  await withHome(page);
  await serve(page, { down });
  await page.goto("/");
  await expect(page.getByText("Satellite heat isn't available right now.")).toBeVisible();
  await expect(page.getByText(/None within/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "One thing to do this week" })).toBeVisible();
  await page.getByRole("button", { name: /^Air quality/ }).click();
  await expect(page.getByText("Smoke sensor readings aren't available right now.")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Fire danger/ }).click();
  await expect(page.getByText("Natural Resources Canada isn't responding right now.")).toBeVisible();
  await expect(page.getByRole("link", { name: "BC Wildfire Service" })).toBeVisible();
});

test("an earlier fire danger reading says where and when it's from", async ({ page }) => {
  await withHome(page);
  await serve(page, { fireDanger: { level: "Moderate", source: src, observedAt: new Date(Date.now() - 20 * 3600e3).toISOString(), lastKnown: { place: "Kamloops" } } });
  await page.goto("/");
  const row = page.getByRole("button", { name: /^Fire danger/ });
  await expect(row).toContainText("Moderate (earlier)");
  await expect(row).toContainText("20 hours ago");
  await row.click();
  await expect(page.getByText(/last official reading, from Kamloops.*may be different/)).toBeVisible();
});

const notice = { kind: "order", agency: "Test Regional District", areaName: "Test Road", issuedAt: new Date(Date.now() - 6 * 60e3).toISOString(), url: "https://www.emergencyinfobc.gov.bc.ca/", source: { name: "BC Emergency Management", url: "https://www.emergencyinfobc.gov.bc.ca/" } };

test("an official evacuation order takes over Home and names who issued it", async ({ page }) => {
  await withHome(page);
  await serve(page, { notices: [notice] });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Evacuation order for your area.");
  await expect(page.getByText(/Test Regional District issued it for Test Road/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Read the official order" })).toHaveAttribute("href", notice.url);
  await expect(page.getByRole("link", { name: "Call 911" })).toHaveAttribute("href", "tel:911");
  await expect(page.getByRole("heading", { name: "One thing to do this week" })).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-mood", "order");
});

test("Home says when evacuation notices can't be checked", async ({ page }) => {
  await withHome(page);
  await serve(page, { down: [{ id: "alert-ready", label: "Evacuation notices" }] });
  await page.goto("/");
  await expect(page.getByText(/Evacuation notices can't be checked right now/)).toBeVisible();
});

test("ticking the weekly step is remembered", async ({ page }) => {
  await withHome(page);
  await serve(page, {});
  await page.goto("/");
  const tick = page.getByRole("button", { name: /^Done:/ });
  await tick.click();
  await expect(page.getByText("Done. The lights are on.")).toBeVisible();
  await page.reload();
  await expect(tick).toHaveAttribute("aria-pressed", "true");
});

test("Alerts says which checks aren't running", async ({ page }) => {
  await withHome(page);
  await page.route("**/api/feeds", (r) => r.fulfill({ json: { feeds: down } }));
  await page.goto("/alerts");
  await expect(page.getByRole("heading", { name: "Some checks aren't running" })).toBeVisible();
  await expect(page.getByText(/Satellite heat: last worked/)).toBeVisible();
  await expect(page.getByText("Smoke sensors: not working right now")).toBeVisible();
});

test("the map marks a layer with no working source", async ({ page }) => {
  await withHome(page);
  await page.route("**/api/map?**", async (r) => {
    const body = await (await r.fetch()).json();
    await r.fulfill({ json: { ...body, pm25: { type: "FeatureCollection", features: [] }, down } });
  });
  await page.goto("/map");
  await expect(page.locator('[aria-label="Map layers"] button', { hasText: "Smoke sensors" })).toContainText("unavailable");
});

test("Sprout opens on the home's province", async ({ page }) => {
  await withHome(page);
  await page.goto("/sprout");
  await expect(page.getByRole("radio", { name: "BC" })).toHaveAttribute("aria-checked", "true");
  await page.evaluate(() => localStorage.setItem("sylvia.region", "CA-ON"));
  await page.reload();
  await expect(page.getByRole("radio", { name: "BC" })).toHaveAttribute("aria-checked", "true");
});

test("missing coordinates are refused, not answered for the wrong place", async ({ request }) => {
  expect((await request.get("/api/conditions?lat=50.67&name=Kamloops")).status()).toBe(400);
  expect((await request.get("/api/conditions?lat=&lon=")).status()).toBe(400);
  expect((await request.get("/api/map?bbox=,,,&zoom=7")).status()).toBe(400);
});
