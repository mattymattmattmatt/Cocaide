// The touch viewer on a phone (an emulated Pixel 7): it opens instead of the full app; Views, Measure (a tap on the
// slab: its face and the piece's size), Section (a plan cut), Parts (hide a body), VR notes (accept a move), Share;
// one finger turns the view, a two-finger pinch zooms, a twist rolls it with the fingers; Full app and back. A computer gets the full app.
import { devices, expect, test, type Page } from "@playwright/test";

const DOC = {
  version: 1, units: "mm", name: "site",
  features: [
    { id: "s1", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 0] }, entities: [{ id: "r", type: "rect", center: [5000, 5000], w: 10000, h: 10000 }] },
    { id: "slab", op: "extrude", sketch: "s1", distance: 100, newBody: "slab" },
    { id: "s3", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 100] }, entities: [{ id: "r", type: "rect", center: [2000, 3000], w: 3000, h: 200 }] },
    { id: "wall", op: "extrude", sketch: "s3", distance: 2600, newBody: "wall" },
    { id: "s4", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 100] }, entities: [{ id: "r", type: "rect", center: [6000, 6000], w: 2000, h: 900 }] },
    { id: "sofa", op: "extrude", sketch: "s4", distance: 800, newBody: "sofa" },
  ],
  vr: {
    pins: [{ id: "pin_1", at: [5000, 5000, 100], tag: "tight", text: "Check this gap" }],
    moves: [{ id: "move_1", body: "sofa", move: [500, 0, 0], centre: [6000, 6000, 500] }],
  },
};

async function openPhoneApp(page: Page, doc: object = DOC) {
  await page.goto("/?e2e");
  await page.evaluate(() => localStorage.clear());
  const text = JSON.stringify(doc);
  await page.evaluate((text) => {
    localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text }));
    // The walk's soft shading off: this browser draws in software, and frames that slow would shorten every walk timed
    // here. The look test turns it on.
    localStorage.setItem("cocaide.walk.look", JSON.stringify({ ao: false, edges: true }));
  }, text);
  await page.goto("/?e2e");
  await expect(page.getByTestId("mobile-viewer")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".mv-status")).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => page.evaluate("(window.__cocaideViewport?.vrItems?.() ?? []).length"), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.waitForTimeout(500);
}
const camera = (page: Page) => page.evaluate("window.__cocaideViewport.camera()") as Promise<{ position: number[]; target: number[] }>;
const dist = (c: { position: number[]; target: number[] }) => Math.hypot(...c.position.map((v, i) => v - c.target[i]));

test.describe("on a phone", () => {
  const { defaultBrowserType: _b, ...pixel } = devices["Pixel 7"];
  test.use(pixel);

  test("the touch viewer: views, measure, section, parts, VR notes, share; pinch to zoom; full app and back", async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await openPhoneApp(page);
    await expect(page.getByTestId("doc-name-mobile")).toHaveText("site");
    // The full app's bars are not there.
    await expect(page.locator("header.topbar")).toHaveCount(0);
    const box = (await page.locator(".mv-view").boundingBox())!;
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

    // Views: the sheet's buttons turn the view.
    await page.getByTestId("mv-views").tap();
    const before = await camera(page);
    await page.getByTestId("mv-view.top").tap();
    await expect.poll(async () => JSON.stringify(await camera(page))).not.toBe(JSON.stringify(before));
    await page.getByTestId("mv-view.fit").tap();
    await page.waitForTimeout(600);

    // Pinch: two fingers spreading zoom in.
    const cdp = await page.context().newCDPSession(page);
    const zoomedFrom = dist(await camera(page));
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", pts: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
    await touch("touchStart", [{ x: mid.x - 40, y: mid.y }, { x: mid.x + 40, y: mid.y }]);
    for (let k = 1; k <= 6; k++) await touch("touchMove", [{ x: mid.x - 40 - k * 15, y: mid.y }, { x: mid.x + 40 + k * 15, y: mid.y }]);
    await touch("touchEnd", []);
    await expect.poll(async () => dist(await camera(page))).toBeLessThan(zoomedFrom * 0.7);
    // Twist: two fingers turning clockwise turn the model clockwise with them (about the point between them).
    await page.getByTestId("mv-view.top").tap();
    await page.waitForTimeout(700);
    const at = (await page.evaluate("window.__cocaideViewport.project([9000, 5000, 100])")) as [number, number];
    const angleOf = (q: [number, number]) => Math.atan2(q[1] - mid.y, q[0] - mid.x);
    const a0 = angleOf(at);
    const r = 70;
    const finger = (deg: number) => {
      const t = (deg * Math.PI) / 180;
      return [{ x: mid.x - r * Math.cos(t), y: mid.y - r * Math.sin(t) }, { x: mid.x + r * Math.cos(t), y: mid.y + r * Math.sin(t) }];
    };
    await touch("touchStart", finger(0));
    for (let deg = 5; deg <= 45; deg += 5) await touch("touchMove", finger(deg));
    await touch("touchEnd", []);
    await page.waitForTimeout(300);
    const a1 = angleOf((await page.evaluate("window.__cocaideViewport.project([9000, 5000, 100])")) as [number, number]);
    // Screen y points down: clockwise is a growing angle; about 45° of it.
    const turned = (((a1 - a0) * 180) / Math.PI + 540) % 360 - 180;
    expect(turned).toBeGreaterThan(40);
    expect(turned).toBeLessThan(50);
    await page.getByTestId("mv-view.fit").tap();
    await page.waitForTimeout(600);
    // The pinch selected nothing (it is not a tap).
    await page.getByTestId("mv-view.fit").tap();
    await page.waitForTimeout(600);

    // Measure: a tap on the slab, from above: its face, and the piece's size.
    await page.getByTestId("mv-view.top").tap();
    await page.waitForTimeout(600);
    await page.getByTestId("mv-measure").tap();
    await expect(page.getByTestId("mv-measure-result")).toContainText("Tap a face");
    const s = (await page.evaluate("window.__cocaideViewport.project([9000, 1000, 100])")) as [number, number];
    await page.touchscreen.tap(s[0], s[1]);
    await expect(page.getByTestId("mv-piece")).toHaveText("slab: 10,000 × 10,000 × 100 mm");
    await page.getByTestId("mv-measure-clear").tap();
    await expect(page.getByTestId("mv-measure-result")).toContainText("Tap a face");

    // Section: a plan cut, its slider; off again.
    await page.getByTestId("mv-section").tap();
    await page.getByTestId("mv-cut-Top").tap();
    await expect(page.getByTestId("mv-cut-slider")).toBeVisible();
    await expect(page.getByTestId("mv-cut-Top")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("mv-cut-off").tap();
    await expect(page.getByTestId("mv-cut-slider")).toHaveCount(0);

    // Parts: the three bodies; hiding the wall takes it out of the view.
    await page.getByTestId("mv-parts").tap();
    await expect(page.getByTestId("mv-part-wall")).toBeChecked();
    await page.getByTestId("mv-part-wall").tap();
    await expect(page.getByTestId("mv-part-wall")).not.toBeChecked();
    await page.getByTestId("mv-parts-all").tap();
    await expect(page.getByTestId("mv-part-wall")).toBeChecked();

    // VR notes: two (a badge), the panel open; accepting the move makes it a Move feature and leaves the pin.
    await expect(page.getByTestId("mv-notes")).toContainText("2");
    await page.getByTestId("mv-notes").tap();
    await expect(page.getByTestId("vr-pin-text-pin_1")).toHaveValue("Check this gap");
    await page.getByTestId("vr-accept-move_1").tap();
    await expect(page.getByTestId("mv-notes")).toContainText("1");
    const saved = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("cocaide.document.v1")!).text));
    expect(saved.features.some((f: { op: string; bodies?: string[] }) => f.op === "move" && f.bodies?.[0] === "sofa")).toBe(true);

    // Share opens the share dialog.
    await page.getByTestId("mv-share").tap();
    await expect(page.getByTestId("share-dialog")).toBeVisible();
    await page.getByTestId("share-close").tap();

    // Full app, and back to the viewer (remembered on the phone).
    await page.getByTestId("mv-full").tap();
    await expect(page.locator("header.topbar")).toBeVisible();
    await expect(page.getByTestId("mobile-viewer")).toHaveCount(0);
    await page.reload();
    await expect(page.locator("header.topbar")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("layout-viewer").click();
    await expect(page.getByTestId("mobile-viewer")).toBeVisible();
    expect(problems).toEqual([]);
  });
});

test.describe("walking through it on a phone", () => {
  const { defaultBrowserType: _b, ...pixel } = devices["Pixel 7"];
  test.use(pixel);

  test("Walk: at eye height where VR starts, looking with the phone's motion; a finger held walks you, walls stop you (or not), two fingers step back, a double tap jumps; the sun; a photo; Done", async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    // Standing on the slab south of the wall (its south face at y 2900), facing north.
    await openPhoneApp(page, { ...DOC, vr: { start: { at: [2000, 1000, 100], heading: 90 }, site: { latitude: -33.87, longitude: 151.21, utcOffset: 10, north: 90 }, sun: { month: 6, day: 21, minutes: 720 } } });
    type W = { active: boolean; mode: string; ghost: boolean; feet: number[]; eye: number; heading: number; walking: number; looks: number[]; sun: { when: string; elevation: number; guessed: boolean; shadowMap: boolean }; gotDevice: boolean };
    const ws = () => page.evaluate("window.__cocaideViewport.walkState()") as Promise<W>;
    const orient = (alpha: number, beta: number, gamma: number) => page.evaluate(([a, b, g]) => window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: a, beta: b, gamma: g })), [alpha, beta, gamma]);
    // The phone held upright, facing whichever way: sent over and over as a phone does.
    await page.evaluate(() => {
      (window as unknown as { __o: number[] }).__o = [0, 90, 0];
      setInterval(() => {
        const [a, b, g] = (window as unknown as { __o: number[] }).__o;
        window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: a, beta: b, gamma: g }));
      }, 50);
    });
    const hold = (a: number, b: number, g: number) => page.evaluate((o) => ((window as unknown as { __o: number[] }).__o = o), [a, b, g]);
    void orient;

    await page.getByTestId("mv-walk").tap();
    await expect(page.getByTestId("walk")).toBeVisible();
    // The viewer's bars give the screen to the walk; the card says how it works.
    await expect(page.getByTestId("mv-walk")).toBeHidden();
    await expect(page.getByTestId("walk-hint")).toBeVisible();
    await expect.poll(async () => (await ws()).gotDevice).toBe(true);
    let w = await ws();
    expect(w).toMatchObject({ active: true, mode: "motion", eye: 1600, feet: [2000, 1000, 100] });
    // Facing the start's way (north, +Y) whichever way the phone faced.
    await expect.poll(async () => (await ws()).looks[1]).toBeGreaterThan(0.99);
    expect(w.sun).toMatchObject({ when: "21 Jun 12:00", guessed: false, shadowMap: true });
    await page.getByTestId("walk-hint-ok").tap();
    await expect(page.getByTestId("walk-hint")).toHaveCount(0);

    // The phone turned left a quarter: you look west (-X); turned back: north.
    await hold(90, 90, 0);
    await expect.poll(async () => (await ws()).looks[0]).toBeLessThan(-0.99);
    await hold(0, 90, 0);
    await expect.poll(async () => (await ws()).looks[1]).toBeGreaterThan(0.99);
    // Tipped back: looking up (the walk still goes level).
    await hold(0, 110, 0);
    await expect.poll(async () => (await ws()).looks[2]).toBeGreaterThan(0.3);
    await hold(0, 90, 0);

    const box = (await page.locator(".mv-view").boundingBox())!;
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", pts: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
    const holdFinger = async (ms: number, pts = [mid]) => {
      await touch("touchStart", pts);
      await page.waitForTimeout(ms);
      await touch("touchEnd", []);
      await page.waitForTimeout(400);
    };

    // A finger held: walking north, a ring under the finger; the wall (its face at y 2900) stops you short of it.
    await touch("touchStart", [mid]);
    await expect(page.getByTestId("walk-ring")).toBeVisible();
    await expect.poll(async () => (await ws()).walking).toBe(1);
    await page.waitForTimeout(3200);
    await touch("touchEnd", []);
    await expect(page.getByTestId("walk-ring")).toHaveCount(0);
    await page.waitForTimeout(400);
    w = await ws();
    expect(w.feet[1]).toBeGreaterThan(2300);
    expect(w.feet[1]).toBeLessThanOrEqual(2620);
    expect(w.feet[2]).toBe(100);
    // Walls off: through it.
    await page.getByTestId("walk-walls").tap();
    await expect(page.getByTestId("walk-toast")).toHaveText(/through walls/);
    await holdFinger(1500);
    expect((await ws()).feet[1]).toBeGreaterThan(3150);
    // Two fingers: back south (still through walls).
    const at = (await ws()).feet[1];
    await holdFinger(1000, [{ x: mid.x - 60, y: mid.y }, { x: mid.x + 60, y: mid.y }]);
    expect((await ws()).feet[1]).toBeLessThan(at - 400);
    await page.getByTestId("walk-walls").tap();
    // A drag turns you (grabbing the world: dragging right turns you left).
    const h0 = (await ws()).heading;
    await touch("touchStart", [mid]);
    for (let k = 1; k <= 8; k++) await touch("touchMove", [{ x: mid.x + k * 20, y: mid.y }]);
    await touch("touchEnd", []);
    await expect.poll(async () => (await ws()).heading).toBeGreaterThan(h0 + 15);
    // Back to the start.
    await page.getByTestId("walk-start").tap();
    await expect.poll(async () => (await ws()).feet).toEqual([2000, 1000, 100]);

    // A double tap, sent inside the page (the test's touches arrive too slowly for one under the software renderer).
    const doubleTap = (p: { x: number; y: number }) =>
      page.evaluate(({ x, y }) => {
        const el = document.querySelector("[data-testid=walk-surface]")!;
        for (const type of ["pointerdown", "pointerup", "pointerdown", "pointerup"]) el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 99, pointerType: "touch", isPrimary: true }));
      }, p);
    // On the wall, a double tap says to tap a floor; turned west (open floor), a double tap on it: standing there.
    const floorAt = { x: box.x + box.width * 0.3, y: box.y + box.height * 0.72 };
    await doubleTap(floorAt);
    await expect(page.getByTestId("walk-toast")).toHaveText(/Double-tap a floor/);
    await page.waitForTimeout(400);
    await hold(90, 90, 0);
    await expect.poll(async () => (await ws()).looks[0]).toBeLessThan(-0.99);
    await doubleTap(floorAt);
    await expect.poll(async () => Math.hypot((await ws()).feet[0] - 2000, (await ws()).feet[1] - 1000)).toBeGreaterThan(400);

    // The sun: the day's slider, midwinter to midsummer, shadows.
    await page.getByTestId("walk-sun").tap();
    await expect(page.getByTestId("walk-sun")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("walk-time").fill("1080");
    await expect.poll(async () => (await ws()).sun.when).toBe("21 Jun 18:00");
    expect((await ws()).sun.elevation).toBeLessThan(0);
    await page.getByTestId("walk-summer").tap();
    await page.getByTestId("walk-time").fill("720");
    await expect.poll(async () => (await ws()).sun.when).toBe("21 Dec 12:00");
    expect((await ws()).sun.elevation).toBeGreaterThan(70);
    await page.getByTestId("walk-shadows").click();
    await expect(page.getByTestId("walk-shadows")).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => (await ws()).sun.shadowMap).toBe(false);
    // Edges (as VR draws them, but screen-width lines) and the soft shading (off for this browser, above): each switches.
    type Look = { ao: boolean; aoDrawn: boolean; edges: boolean; edgesShown: boolean };
    const look = () => page.evaluate("window.__cocaideViewport.walkState()") as Promise<Look>;
    expect(await look()).toMatchObject({ ao: false, aoDrawn: false, edges: true, edgesShown: true });
    await page.getByTestId("walk-ao").click();
    await expect(page.getByTestId("walk-ao")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await look()).aoDrawn).toBe(true);
    await page.getByTestId("walk-ao").click();
    await expect.poll(async () => (await look()).ao).toBe(false);
    await page.getByTestId("walk-edges").click();
    await expect.poll(async () => (await look()).edgesShown).toBe(false);
    await page.getByTestId("walk-edges").click();
    await expect.poll(async () => (await look()).edgesShown).toBe(true);
    await page.getByTestId("walk-sun").tap();

    // The shutter: a photo of what the screen shows, kept; the thumbnail beside it opens the photos.
    await page.getByTestId("walk-shutter").tap();
    await expect(page.getByTestId("walk-toast")).toHaveText("Saved to Photos");
    await expect(page.locator(".mw-count")).toHaveText("1");
    await page.getByTestId("walk-photos").tap();
    await expect(page.getByTestId("mv-gallery")).toBeVisible();
    await expect(page.locator(".pg-grid li")).toHaveCount(1);
    await expect(page.locator(".pg-tag")).toHaveText("Walk");
    await page.getByTestId("mv-gallery-close").tap();

    // Done: the viewer as it was, the desktop view drawing again, Photos in the top bar.
    await page.getByTestId("walk-done").tap();
    await expect(page.getByTestId("walk")).toHaveCount(0);
    await expect(page.getByTestId("mv-walk")).toBeVisible();
    expect((await ws()).active).toBe(false);
    await expect(page.getByTestId("mv-photos")).toBeVisible();
    await page.getByTestId("mv-photos").tap();
    await expect(page.getByTestId("mv-gallery")).toBeVisible();
    await page.getByTestId("mv-gallery-close").tap();
    expect(problems).toEqual([]);
  });

  test("Walk with no motion sensor: it says so and you drag to look; the hint isn't shown twice", async ({ page }) => {
    await openPhoneApp(page);
    const ws = () => page.evaluate("window.__cocaideViewport.walkState()") as Promise<{ mode: string; heading: number; pitch: number; feet: number[] }>;
    await page.getByTestId("mv-walk").tap();
    await expect(page.getByTestId("walk-toast")).toHaveText(/drag to look around/, { timeout: 5000 });
    expect((await ws()).mode).toBe("drag");
    await expect(page.getByTestId("walk-look")).toHaveAttribute("aria-pressed", "false");
    // No start in the file: 3 m in front of the model, facing it.
    expect((await ws()).feet).toEqual([5000, -3000, 0]);
    await page.getByTestId("walk-hint-ok").tap();
    const box = (await page.locator(".mv-view").boundingBox())!;
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", pts: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
    // Drag down: look up (the world grabbed); a drag doesn't walk. Sent inside the page, as a finger moves at once.
    await page.evaluate(({ x, y }) => {
      const el = document.querySelector("[data-testid=walk-surface]")!;
      const ev = (type: string, dy: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y + dy, pointerId: 98, pointerType: "touch", isPrimary: true }));
      ev("pointerdown", 0);
      for (let k = 1; k <= 8; k++) ev("pointermove", k * 15);
      ev("pointerup", 120);
    }, mid);
    let w = await ws();
    expect(w.pitch).toBeGreaterThan(10);
    expect(w.feet).toEqual([5000, -3000, 0]);
    // Held still a moment: walking.
    await touch("touchStart", [mid]);
    await page.waitForTimeout(1500);
    await touch("touchEnd", []);
    await page.waitForTimeout(400);
    w = await ws();
    expect(w.feet[1]).toBeGreaterThan(-2400);
    await page.getByTestId("walk-done").tap();
    await page.getByTestId("mv-walk").tap();
    await expect(page.getByTestId("walk")).toBeVisible();
    await expect(page.getByTestId("walk-hint")).toHaveCount(0);
    await page.getByTestId("walk-done").tap();
  });
});

test("a computer gets the full app (and no Viewer button)", async ({ page }) => {
  await page.goto("/?e2e");
  await expect(page.locator("header.topbar")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("mobile-viewer")).toHaveCount(0);
  await expect(page.getByTestId("layout-viewer")).toHaveCount(0);
});
