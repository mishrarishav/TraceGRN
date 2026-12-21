import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, beforeLogin?: () => Promise<void>) {
  const user = { id: "test", username: "test", fullName: "Test Operator", role: "Admin" };
  const dashboard = {
    kpis: [],
    activity: [],
    receivedVsIssued: [],
    labelStatus: [],
    topMaterials: [],
    importTrend: [],
  };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/login")) {
      return route.fulfill({ json: { user, accessToken: "local-test-token" } });
    }
    if (path.endsWith("/dashboard")) return route.fulfill({ json: dashboard });
    return route.fulfill({ json: path.endsWith("/auth/me") ? user : {} });
  });
  await page.goto("/login");
  const login = page.getByRole("button", { name: "Login" });
  await expect(login).toBeEnabled();
  await beforeLogin?.();
  await page.getByLabel("Username").fill("test");
  await page.getByLabel("Password").fill("test");
  await login.click();
  await expect(page.getByTestId("app-footer")).toBeVisible();
}

async function offerInstall(page: Page, outcome: "accepted" | "dismissed" | "error") {
  const captured = await page.evaluate((result) => {
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: async () => {
        const root = document.documentElement;
        root.dataset.promptCalls = String(Number(root.dataset.promptCalls ?? 0) + 1);
        if (result === "error") throw new Error("Install prompt expired");
      },
      userChoice: Promise.resolve({ outcome: result }),
    });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }, outcome);
  expect(captured).toBe(true);
}

async function openMenu(page: Page) {
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) {
    await menu.click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
  }
  return page.getByRole("button", { name: "Download App" });
}

test("closing the banner keeps the login prompt available in the menu", async ({ page }) => {
  await signIn(page, () => offerInstall(page, "dismissed"));
  await page.getByRole("button", { name: "Dismiss install prompt" }).click();
  await expect(page.getByRole("button", { name: "Install App" })).toBeHidden();
  const download = await openMenu(page);
  await expect(download).toBeInViewport();
  await download.click();
  await expect(page.locator("html")).toHaveAttribute("data-prompt-calls", "1");
  await expect(page.getByRole("dialog")).toBeHidden();

  // A dismissed native prompt is spent. Offer help until the browser sends another.
  await (await openMenu(page)).click();
  const help = page.getByRole("dialog", { name: "Install TrackGRN" });
  await expect(help).toBeVisible();
  await expect(help).toContainText(/Add to Home screen|address bar/);
  await expect(page.locator("html")).toHaveAttribute("data-prompt-calls", "1");
  await offerInstall(page, "accepted");
  await help.getByRole("button", { name: "Install App" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-prompt-calls", "2");
  await expect(help).toBeHidden();
  await expect(await openMenu(page)).toBeHidden();
});

test("expired prompt opens instructions and appinstalled clears the menu action", async ({
  page,
}) => {
  await signIn(page);
  await offerInstall(page, "error");
  await page.getByRole("button", { name: "User menu" }).click();
  await page.getByRole("menuitem", { name: "Download App" }).click();
  const help = page.getByRole("dialog", { name: "Install TrackGRN" });
  await expect(help).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(help).toBeHidden();
  await expect(await openMenu(page)).toBeHidden();
});

test("a standalone app does not advertise a second install", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await signIn(page);
  await expect(await openMenu(page)).toBeHidden();
});

test("iPhone users get Safari steps without a native prompt", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone) Safari" }),
  );
  await signIn(page);
  await (await openMenu(page)).click();
  const help = page.getByRole("dialog", { name: "Install TrackGRN" });
  await expect(help).toContainText("Safari");
  await expect(help).toContainText("Add to Home Screen");
  await help.getByRole("button", { name: "Close" }).click();
  await expect(help).toBeHidden();
  await expect(await openMenu(page)).toBeVisible();
});
