import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { withHome } from "./helpers";

// Playwright runs from apps/web.
const fixture = (name: string) => join(process.cwd(), "test-fixtures", name);

test("first visit asks where home is, then shows conditions", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Where's home?" })).toBeVisible();
  await page.getByPlaceholder(/Kenora, Kamloops/).fill("Kamloops");
  await page.getByRole("button", { name: /Kamloops/ }).first().click();
  await expect(page.getByRole("button", { name: /^Air quality/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Fire danger/ })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("Checking");
  await expect(page.getByText(/adds to official alerts/)).toBeVisible();
});

test("map loads layers with counts", async ({ page }) => {
  await withHome(page);
  await page.goto("/map");
  // Four groups on the map, and every layer inside them with its own switch.
  const groups = page.getByRole("group", { name: "Map layers" });
  for (const g of ["Fire", "Smoke", "Official", "Plants"]) await expect(groups.getByRole("button", { name: new RegExp(`^${g}`) })).toHaveAttribute("aria-pressed", "true");
  await expect(groups.getByRole("button", { name: /^Smoke\s*\d+/ })).toBeVisible();
  await page.getByRole("button", { name: "All layers" }).click();
  const sheet = page.getByRole("dialog", { name: "What's on the map" });
  await expect(sheet.getByRole("switch")).toHaveCount(11);
  await expect(sheet.getByRole("switch", { name: /Air quality\s*\d+/ })).toBeVisible();
  // A count, or "unavailable" while the source is down. Never a silent zero.
  await expect(sheet.getByRole("switch", { name: /Fire areas\s*(\d+|unavailable)/ })).toBeVisible();
  await expect(sheet.getByRole("switch", { name: /Sylvia Nodes/ })).toBeVisible();
  await expect(sheet.getByRole("switch", { name: /Invasive plant sightings/ })).toBeVisible();
  // Switching on a layer in a group that's off brings the group back too.
  await sheet.getByRole("button", { name: "Close" }).click();
  await groups.getByRole("button", { name: /^Plants/ }).click();
  await expect(groups.getByRole("button", { name: /^Plants/ })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "All layers" }).click();
  await sheet.getByRole("switch", { name: /Invasive plant sightings/ }).click();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(groups.getByRole("button", { name: /^Plants/ })).toHaveAttribute("aria-pressed", "true");
});

test("map replay plays the fire, from an unverified advisory to the official order", async ({ page }) => {
  test.setTimeout(90_000);
  await withHome(page);
  await page.goto("/map");
  await page.getByRole("button", { name: "Replay a past fire" }).click();
  await expect(page.getByText(/Quilpituk Creek and Bradley Creek wildfires.*not live/)).toBeVisible();
  await expect(page.getByText("Level 1 · Advisory · Unverified · Replay")).toBeVisible({ timeout: 30_000 });
  // The first heat belongs to the fire 21 km away, and only that fire is named at this point.
  await expect(page.getByText("Bradley Creek FSR", { exact: true })).toBeVisible();
  await expect(page.getByText("Quilpituk Creek", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Level 3 · Official order · Replay")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Exit" }).click();
  await expect(page.locator('[aria-label="Map layers"]')).toBeVisible();
});

test("Ask Sylvia refuses to give evacuation routes and points to official sources", async ({ page }) => {
  await withHome(page);
  await page.goto("/");
  await page.getByLabel("Your question for Sylvia").fill("Which road should I take to get out of town?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText(/I can't give evacuation routes/)).toBeVisible();
});

test("reporting shows the emergency numbers first and needs a choice before sending", async ({ page }) => {
  await withHome(page);
  let sent: string | undefined;
  // Never writes a real report: the request is answered here.
  await page.route("**/api/reports", async (route) => {
    sent = route.request().postDataBuffer()?.toString("latin1");
    await route.fulfill({ json: { id: "test" } });
  });
  await page.goto("/map");
  await page.locator('[aria-label="Map layers"] button', { hasText: /\d/ }).first().waitFor();
  await page.getByRole("button", { name: "Report what you see" }).click();
  await expect(page.getByText("If you see flames, call 911.")).toBeVisible();
  await expect(page.getByRole("link", { name: /310-FIRE/ })).toHaveAttribute("href", "tel:3103473");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Choose what you see.")).toBeVisible();
  await page.getByText("Glow at night", { exact: true }).click();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText(/on the map for the next 6 hours/)).toBeVisible();
  expect(sent).toContain("glow");
});

test("Sprout flags Japanese barberry as invasive in Ontario, offers swaps, and saves to My plants", async ({ page }) => {
  await page.goto("/sprout");
  await page.getByRole("radio", { name: "Ontario" }).click();
  await page.locator("#sprout-photo").setInputFiles(fixture("barberry.jpg"));
  await expect(page.getByRole("heading", { name: "Japanese barberry" })).toBeVisible();
  await expect(page.getByText("Invasive in Ontario")).toBeVisible();
  await expect(page.getByText("Recommended swap")).toBeVisible();
  await expect(page.getByText(/fireproof/i)).toHaveCount(0);

  await page.getByRole("button", { name: "Save to My plants" }).click();
  await expect(page.getByRole("button", { name: "Saved to My plants" })).toBeVisible();
  await page.goto("/profile");
  const item = page.locator("li", { hasText: "Japanese barberry" });
  await expect(item).toBeVisible();
  await item.getByRole("button", { name: /Remove/ }).click();
  await expect(item).toHaveCount(0);
});

test("Sprout says when a photo isn't a plant", async ({ page }) => {
  await page.goto("/sprout");
  await page.locator("#sprout-photo").setInputFiles(fixture("not-a-plant.jpg"));
  await expect(page.getByText("I don't see a plant in that photo.")).toBeVisible();
});

test("Replay walks from an unverified advisory to a relayed official order", async ({ page }) => {
  await withHome(page);
  await page.goto("/alerts");
  await page.getByRole("button", { name: "Start replay" }).click();
  for (let i = 0; i < 6; i++) {
    const next = page.getByRole("button", { name: "Next moment" });
    await expect(next).toBeEnabled();
    await next.click();
  }
  await expect(page.getByRole("button", { name: "Replay finished" })).toBeVisible();
  const history = page.locator("section", { has: page.getByRole("heading", { name: "Alert history" }) });
  await expect(history.getByText("Level 3 · Official order")).toBeVisible();
  await expect(history.getByText("Level 2 · Official alert")).toBeVisible();
  await expect(history.getByText("Level 1 · Advisory · Unverified")).toBeVisible();
  await expect(history.getByText("Fire activity near you")).toBeVisible(); // heat from the closer fire, early on Aug 2
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText(/Removed 4 replay alerts/)).toBeVisible();
});

test("checklist saves and survives a reload", async ({ page }) => {
  await withHome(page);
  await page.goto("/profile");
  // Only the progress card shows at first; the zones open from it, each with its own progress.
  await expect(page.locator("summary", { hasText: /roof/i })).toBeHidden();
  await page.getByRole("button", { name: "Show the 15 steps" }).click();
  const roof = page.locator("summary", { hasText: /roof/i });
  await expect(roof).toContainText("0 of");
  await roof.click();
  const box = page.getByLabel(/Roof and gutters are clear/);
  await box.check();
  await expect(page.getByText(/1 of 15 done · Saved/)).toBeVisible();
  await expect(roof).toContainText("1 of");
  await page.reload();
  await page.getByRole("button", { name: "Show the 15 steps" }).click();
  await page.locator("summary", { hasText: /roof/i }).click();
  await expect(page.getByLabel(/Roof and gutters are clear/)).toBeChecked();
  await page.getByLabel(/Roof and gutters are clear/).uncheck();
  await expect(page.getByText(/0 of 15 done · Saved/)).toBeVisible();
});

test("community page hides small groups and labels sample data", async ({ page }) => {
  await page.goto("/communities/central-okanagan");
  await expect(page.getByText(/Groups smaller than 5 are hidden/)).toBeVisible();
  await page.getByLabel("Show sample data (for demos)").check();
  await expect(page.getByText(/Sample data · made-up numbers/)).toBeVisible();
});

test("ticking a yard step is saved and changes the drawing", async ({ page }) => {
  await withHome(page);
  await page.goto("/profile");
  const step = page.getByRole("button", { name: "Swap bark mulch for gravel by the walls" });
  await expect(step).toBeEnabled();
  const before = await page.locator("svg ellipse, svg circle").count();
  await step.click();
  await expect(step).toHaveAttribute("aria-pressed", "true");
  expect(await page.locator("svg ellipse, svg circle").count()).toBeGreaterThan(before); // the gravel appears
  await expect(page.getByText(/1 of 15 done · Saved/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("1 of 15 steps done.");
});

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 860 }, screen: { width: 1440, height: 860 }, isMobile: false, hasTouch: false });
  test("the map lists what's around home, and choosing one keeps the list", async ({ page }) => {
    await withHome(page);
    await page.goto("/map");
    const around = page.locator("section", { has: page.getByRole("heading", { name: "Around you" }) });
    await expect(around.getByRole("button", { name: /^Air quality \d/ })).toBeVisible();
    const count = await around.getByRole("button").count();
    await around.getByRole("button").first().click();
    await page.waitForTimeout(3000);
    expect(await around.getByRole("button").count()).toBe(count);
    // Turning a group off takes its things out of the list too.
    await page.getByRole("group", { name: "Map layers" }).getByRole("button", { name: /^Smoke/ }).click();
    await expect(around.getByRole("button", { name: /^Air quality/ })).toHaveCount(0);
  });
});
