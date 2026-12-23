import { expect, test, type Page } from "@playwright/test";

const uid = (i: number) => "LBL-" + String(i).padStart(32, "0");
const user = { id: "operator", username: "test", fullName: "Test Operator", role: "StoreOperator" };
const session = { accessToken: "fresh", refreshToken: "next", user };

async function setup(page: Page) {
  const lookups: string[] = [];
  const writes: string[] = [];
  const state = {
    delay: 0,
    failure: "",
    refresh: 0,
    refreshStatus: 200,
    expired: false,
    expireOnPost: false,
  };
  await page.addInitScript((user) => {
    localStorage.setItem("trackgrn-access-token", "old");
    localStorage.setItem("trackgrn-refresh-token", "original");
    localStorage.setItem("trackgrn-user", JSON.stringify(user));
    const frequencies: number[] = [];
    Object.assign(window, { frequencies });
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (at) {
      frequencies.push(this.frequency.value);
      start.call(this, at);
    };
  }, user);
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const respond = (json: unknown, status = 200) => route.fulfill({ json, status });
    if (path.endsWith("/system/branding")) return respond({ appName: "TrackGRN" });
    if (path.endsWith("/auth/login")) return respond(session);
    if (path.endsWith("/auth/refresh")) {
      state.refresh++;
      await new Promise((done) => setTimeout(done, 140));
      return respond(state.refreshStatus === 200 ? session : {}, state.refreshStatus);
    }
    if (state.expireOnPost && path.endsWith("/issues")) state.expired = true;
    if (state.expired && request.headers()["authorization"] !== "Bearer fresh") {
      if (path.endsWith("/dashboard")) await new Promise((done) => setTimeout(done, 500));
      return respond({}, 401);
    }
    if (path.endsWith("/stations")) {
      return respond([
        { code: "STORE-EXIT-01", name: "Store", type: "Issue Station", status: "Active" },
      ]);
    }
    if (path.endsWith("/transactions")) return respond([]);
    if (path.includes("/labels/")) {
      const labelUid = path.split("/").pop()!;
      lookups.push(labelUid);
      if (state.delay) await new Promise((done) => setTimeout(done, state.delay));
      if (state.failure === "offline") return route.abort();
      if (state.failure === "blocked") return respond({ code: "BLOCKED" }, 409);
      if (state.failure === "unknown") return respond({ code: "NOT_FOUND" }, 404);
      if (writes.includes(labelUid)) return respond({ code: "ALREADY_ISSUED" }, 409);
      return respond({
        labelUid,
        status: "Inwarded",
        materialNumber: "PART",
        quantity: 10,
        uom: "PC",
      });
    }
    if (path.endsWith("/issues")) {
      if (state.failure === "race") return respond({ code: "ALREADY_ISSUED" }, 409);
      writes.push(request.postDataJSON().labelUid);
      if (state.failure === "lost") return route.abort();
      return respond({ ok: true, quantity: 10, uom: "PC", remaining: 100 });
    }
    return respond({ activity: [] });
  });
  const scanner = page.locator("#issue-label-scan");
  const alert = page.getByRole("alertdialog");
  const tones = () => page.evaluate(() => Reflect.get(window, "frequencies"));
  const start = async () => {
    await page.goto("/issue", { waitUntil: "domcontentloaded" });
    await expect(scanner).toBeFocused({ timeout: 20000 });
    await scanner.click();
  };
  const resume = async () => {
    await alert.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(alert).toBeHidden();
    await expect(scanner).toHaveValue("");
    await expect(scanner).toBeFocused();
  };
  return { start, scanner, alert, lookups, writes, state, tones, resume };
}

test("truncation never writes, manual entry and adjacent unsuffixed scans work", async ({
  page,
}) => {
  const { start, scanner, alert, lookups, writes, resume } = await setup(page);
  await start();
  await page.keyboard.insertText(uid(8).slice(0, -3));
  await expect(alert).toHaveAccessibleName("Invalid scan");
  expect(lookups).toEqual([]);
  await resume();
  await scanner.fill("LBL-00003450");
  await page.getByRole("button", { name: "Scan & Issue" }).click();
  await expect(page.getByText("LBL-00003450 issued to STORE-EXIT-01")).toBeVisible();
  await expect(scanner).toBeFocused();
  await page.keyboard.insertText(uid(7));
  await page.keyboard.insertText(uid(8));
  await expect(page.getByText(uid(8) + " issued to STORE-EXIT-01")).toBeVisible();
  expect(writes).toEqual(["LBL-00003450", uid(7), uid(8)]);
});

test("a new sign-in during scan validation never issues as the new operator", async ({ page }) => {
  const { start, scanner, writes, state, lookups, alert } = await setup(page);
  await start();
  state.delay = 1000;
  await scanner.fill(uid(3));
  await expect.poll(() => lookups.length).toBe(1);
  const other = await page.context().newPage();
  await other.goto("/login", { waitUntil: "commit" });
  await other.evaluate(() => localStorage.setItem("trackgrn-session", "other-session"));
  await expect(alert).toHaveAccessibleName("Session expired");
  await page.waitForTimeout(1100);
  expect(writes).toEqual([]);
  await other.close();
});

test("auto-issue, distinct sounds, duplicate lock and immediate rescan after Continue", async ({
  page,
}) => {
  const { start, scanner, alert, writes, tones, resume } = await setup(page);
  await start();
  await page.keyboard.type(uid(1));
  await expect(page.getByText(uid(1) + " issued to STORE-EXIT-01")).toBeVisible();
  await expect.poll(tones).toEqual([1046]);
  await expect(scanner).toBeFocused();
  await page.keyboard.insertText(uid(1));
  await expect(alert).toHaveAccessibleName("Duplicate Found");
  await expect.poll(tones).toEqual([1046, 330, 220]);
  await page.keyboard.type(uid(2));
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(alert).toBeVisible();
  expect(writes).toEqual([uid(1)]);
  await resume();
  await page.keyboard.type(uid(2));
  await page.keyboard.press("Tab");
  await expect(page.getByText(uid(2) + " issued to STORE-EXIT-01")).toBeVisible();
  await expect(scanner).toBeFocused();
  expect(writes).toEqual([uid(1), uid(2)]);
  await expect.poll(tones).toEqual([1046, 330, 220, 1046]);
});

test("processes rapid scans once, in order, and never issues past a rejection", async ({
  page,
}) => {
  const { start, scanner, state, writes, lookups, alert, resume } = await setup(page);
  state.delay = 300;
  await start();
  for (const id of [1, 2, 3]) {
    await page.keyboard.insertText(uid(id));
    await page.keyboard.press("Enter");
  }
  await expect(page.getByText(uid(3) + " issued to STORE-EXIT-01")).toBeVisible();
  expect(writes).toEqual([uid(1), uid(2), uid(3)]);
  state.delay = 700;
  await scanner.fill(uid(1));
  await scanner.press("Enter");
  await page.keyboard.insertText(uid(4));
  await page.keyboard.press("Enter");
  await expect(alert).toHaveAccessibleName("Duplicate Found");
  await expect(alert).toContainText("1 later scan");
  await resume();
  await page.waitForTimeout(400);
  expect(lookups).toEqual([uid(1), uid(2), uid(3), uid(1)]);
  expect(writes).toHaveLength(3);
});

test("wrong scans, failed reads, concurrent duplicate and uncertain write all pause", async ({
  page,
}) => {
  const { start, scanner, alert, state, writes, lookups, resume, tones } = await setup(page);
  await start();
  await scanner.fill("WRONG-BARCODE");
  await expect(alert).toHaveAccessibleName("Invalid scan");
  expect(lookups).toEqual([]);
  await resume();
  for (const [failure, title] of [
    ["blocked", "Scan rejected"],
    ["unknown", "Scan rejected"],
    ["offline", "Scan failed"],
    ["race", "Duplicate Found"],
    ["lost", "Issue not confirmed"],
  ] as const) {
    state.failure = failure;
    await scanner.fill(uid(1));
    await expect(alert).toHaveAccessibleName(title);
    await resume();
  }
  expect(writes).toEqual([uid(1)]);
  expect(await tones()).toEqual(Array(6).fill([330, 220]).flat());
});

test("simultaneous and late 401 responses share a single refresh", async ({ page }) => {
  const { start, scanner, state, writes } = await setup(page);
  state.expired = true;
  await start();
  await scanner.fill(uid(9));
  await expect(page.getByText(uid(9) + " issued to STORE-EXIT-01")).toBeVisible();
  await page.waitForTimeout(650);
  expect(state.refresh).toBe(1);
  expect(writes).toEqual([uid(9)]);
  expect(await page.evaluate(() => localStorage.getItem("trackgrn-refresh-token"))).toBe("next");
});

test("an expired access token on submit refreshes once and only commits once", async ({ page }) => {
  const { start, scanner, state, writes } = await setup(page);
  state.expireOnPost = true;
  await start();
  await scanner.fill(uid(5));
  await expect(page.getByText(uid(5) + " issued to STORE-EXIT-01")).toBeVisible();
  expect(state.refresh).toBe(1);
  expect(writes).toEqual([uid(5)]);
});

test("a temporary refresh error retains login, expiry requires sign-in and never replays a scan", async ({
  page,
}) => {
  const { start, scanner, state, alert, writes, resume } = await setup(page);
  await start();
  state.expired = true;
  state.refreshStatus = 500;
  await scanner.fill(uid(1));
  await expect(alert).toContainText("Could not refresh");
  expect(await page.evaluate(() => localStorage.getItem("trackgrn-refresh-token"))).toBe(
    "original",
  );
  await resume();
  state.refreshStatus = 401;
  await scanner.fill(uid(2));
  await expect(alert).toHaveAccessibleName("Session expired");
  await alert.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Username").fill("test");
  await page.getByLabel("Password").fill("test");
  await page.getByRole("button", { name: "Login" }).click();
  await expect(scanner).toBeFocused();
  expect(writes).toEqual([]);
  await scanner.fill(uid(3));
  await expect(page.getByText(uid(3) + " issued to STORE-EXIT-01")).toBeVisible();
  expect(writes).toEqual([uid(3)]);
});
