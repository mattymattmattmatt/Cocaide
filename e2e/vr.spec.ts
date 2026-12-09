// The VR walkthrough in a browser with an emulated Quest 3 (Meta's WebXR emulator, iwer): Settings > VR, the start
// point placed in the view (a floor, then a heading), the VR button, then in VR: standing at the start facing its way,
// teleporting along the floor with the trigger's arc, a snap turn, roof off, back to the start, and out again.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openApp, savedDocument, waitForRebuild } from "./helpers";
import { boxGlb } from "../tests/glb-fixture";

type Hook = {
  project(p: number[]): [number, number];
  vr(): { active: boolean; standing?: { at: number[]; heading: number }; roofOff?: boolean; drawn?: { calls: number; triangles: number }; marker: { at: number[]; heading: number } | null };
};
const hook = <T,>(page: Page, f: (h: Hook) => T) => page.evaluate(`(${f.toString()})(window.__cocaideViewport)`) as Promise<T>;
const vr = (page: Page) => hook(page, (h) => h.vr());
const device = (page: Page, js: string) => page.evaluate(`(() => { const d = window.__xrDevice; ${js} })()`);

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: readFileSync("node_modules/iwer/build/iwer.min.js", "utf8") });
  await page.addInitScript({ content: "window.__xrDevice = new IWER.XRDevice(IWER.metaQuest3); window.__xrDevice.installRuntime({ forceInstall: true });" });
  await openApp(page);
  // A 10 × 10 m slab, a 600 high platform on it (another level), a wall.
  const doc = {
    version: 1, units: "mm", name: "site",
    features: [
      { id: "s1", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 0] }, entities: [{ id: "r", type: "rect", center: [5000, 5000], w: 10000, h: 10000 }] },
      { id: "slab", op: "extrude", sketch: "s1", distance: 100, newBody: "slab" },
      { id: "s2", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 100] }, entities: [{ id: "r", type: "rect", center: [7500, 8000], w: 3000, h: 3000 }] },
      { id: "deck", op: "extrude", sketch: "s2", distance: 500, newBody: "deck" },
      { id: "s3", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 100] }, entities: [{ id: "r", type: "rect", center: [2000, 3000], w: 3000, h: 200 }] },
      { id: "wall", op: "extrude", sketch: "s3", distance: 2600, newBody: "wall" },
    ],
  };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
});

test("the start point placed in the view, then in VR: standing there, teleport, snap turn, roof off, back to the start, out", async ({ page }) => {
  // Settings > VR: this (emulated) headset can do VR; no start yet.
  await page.getByTestId("ask-settings-open").click();
  await page.getByTestId("settings-tab-vr").click();
  await expect(page.getByTestId("vr-support")).toContainText("This browser can do VR");
  await expect(page.getByTestId("vr-start-readout")).toContainText("Not set");
  await page.getByTestId("vr-start-place").click();
  await expect(page.getByTestId("vr-hint")).toContainText("Click the floor");
  // The floor at (3000, 6000) on the slab's top, then a point north of it: facing north (90°).
  const [x, y] = await hook(page, (h) => h.project([3000, 6000, 100]));
  await page.mouse.move(x, y);
  await expect.poll(async () => (await vr(page)).marker?.at.map((v) => Math.round(v / 50) * 50)).toEqual([3000, 6000, 100]);
  await page.mouse.click(x, y);
  await expect(page.getByTestId("vr-hint")).toContainText("the way you want to face");
  const [nx, ny] = await hook(page, (h) => h.project([3000, 9000, 100]));
  await page.mouse.move(nx, ny, { steps: 4 });
  await page.mouse.click(nx, ny);
  await expect(page.getByTestId("vr-hint")).toHaveCount(0);
  await expect.poll(async () => ((await savedDocument(page)) as { vr?: { start: { at: number[]; heading: number } } }).vr?.start.heading).toBe(90);
  const start = ((await savedDocument(page)) as { vr: { start: { at: number[]; heading: number } } }).vr.start;
  expect(start.at.map((v) => Math.round(v / 50) * 50)).toEqual([3000, 6000, 100]);
  // The marker stays, and nothing was selected by those clicks.
  await expect.poll(async () => (await vr(page)).marker?.heading).toBe(90);

  // The VR button (the emulator says this browser can do it): in VR, standing at the start, facing north.
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await page.waitForTimeout(500);
  let s = (await vr(page)).standing!;
  expect(Math.abs(s.at[0] - start.at[0])).toBeLessThan(60);
  expect(Math.abs(s.at[1] - start.at[1])).toBeLessThan(60);
  expect(Math.abs(s.heading - 90)).toBeLessThanOrEqual(2);
  // Looking up from where you stand still draws (nothing in the model is culled while you are in it).
  await device(page, "d.quaternion.set(0.3827, 0, 0, 0.9239);");
  await page.waitForTimeout(300);
  expect((await vr(page)).drawn!.calls).toBeGreaterThan(3);
  await device(page, "d.quaternion.set(0, 0, 0, 1);");

  // Teleport: the right controller (its tool is Teleport to begin with) pointed ahead and down, the trigger held then let go: about 1.5–2 m north.
  await device(page, "const c = d.controllers.right; c.position.set(0.2, 1.2, -0.3); c.quaternion.set(-0.2588, 0, 0, 0.9659); c.updateButtonValue('trigger', 1);");
  await page.waitForTimeout(400);
  await device(page, "d.controllers.right.updateButtonValue('trigger', 0);");
  await expect.poll(async () => (await vr(page)).standing!.at[1]).toBeGreaterThan(start.at[1] + 1000);
  s = (await vr(page)).standing!;
  expect(Math.abs(s.at[0] - start.at[0])).toBeLessThan(400);
  expect(Math.abs(s.at[2] - 100)).toBeLessThan(60); // still on the slab's level

  // A flick of the right stick: a 30° snap turn (to the right: facing 60°).
  await device(page, "d.controllers.right.updateAxes('thumbstick', 1, 0);");
  await page.waitForTimeout(250);
  await device(page, "d.controllers.right.updateAxes('thumbstick', 0, 0);");
  await expect.poll(async () => (await vr(page)).standing!.heading).toBe(60);

  // B (right): roof off; Y (left): back to the start, facing its way.
  await device(page, "d.controllers.right.updateButtonValue('b-button', 1);");
  await expect.poll(async () => (await vr(page)).roofOff).toBe(true);
  await device(page, "d.controllers.right.updateButtonValue('b-button', 0);");
  await device(page, "d.controllers.left.updateButtonValue('y-button', 1);");
  await expect.poll(async () => Math.abs((await vr(page)).standing!.at[1] - start.at[1])).toBeLessThan(60);
  await device(page, "d.controllers.left.updateButtonValue('y-button', 0);");
  expect(Math.abs((await vr(page)).standing!.heading - 90)).toBeLessThanOrEqual(2);
  // The headset's frames draw the model (the desktop view stays out of the way meanwhile).
  await page.waitForTimeout(300);
  expect((await vr(page)).drawn!.calls).toBeGreaterThan(3);

  // Out again: the desktop view as it was.
  await hook(page, (h) => (h as unknown as { exitVr(): void }).exitVr());
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  await expect(page.getByTestId("status")).toContainText("Rebuilt");
});

test("no VR button where the browser can't do VR", async ({ page }) => {
  await page.evaluate(() => (window as unknown as { __xrDevice: { uninstallRuntime(): void } }).__xrDevice.uninstallRuntime());
  await expect(page.getByTestId("view-fit")).toBeVisible();
  // (The check ran with the emulator in place; a page without it shows none.)
  const page2 = await page.context().newPage();
  await openApp(page2);
  await expect(page2.getByTestId("view-fit")).toBeVisible();
  await expect(page2.getByTestId("view-vr")).toHaveCount(0);
  await page2.close();
});

test("in VR: the menu, a measure, a pin, a sofa carried and turned, undo, the dollhouse (stood in, then held and sized); then the notes reviewed at the desk", async ({ page }) => {
  // A sofa 1.5 m in front of the start, on the slab.
  const doc = (await savedDocument(page)) as { features: unknown[] };
  doc.features.push(
    { id: "s4", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 100] }, entities: [{ id: "r", type: "rect", center: [3000, 4500], w: 2000, h: 900 }] },
    { id: "sofa", op: "extrude", sketch: "s4", distance: 800, newBody: "sofa" },
    // A red cushion on it: the sofa is two colours.
    { id: "s5", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 900] }, entities: [{ id: "r", type: "rect", center: [3000, 4500], w: 1600, h: 600 }] },
    { id: "cushion", op: "extrude", sketch: "s5", distance: 120, body: "sofa", appearance: { color: "#c0392b" } },
  );
  (doc as Record<string, unknown>).vr = { start: { at: [3000, 3000, 100], heading: 90 } };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  type State = { tool: string; snap: boolean; pinTag: string; menu: boolean; dollhouse: boolean; measures: number[]; pins: { tag: string }[]; moved: { key: string; move: number[]; turn: number }[]; carrying: string | null; selected: string[]; hidden: string[]; showList: string[]; knobs: { turn: number; at: number[] }[] };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<State>;
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);

  // X opens the menu; X again closes it.
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await expect.poll(async () => (await st()).menu).toBe(true);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  // Pointed at the menu (in front of you, below your eyes): the ray stops on the panel, with a ball where it lands.
  {
    const from = [0.1, 1.2, -0.1];
    const to = [0, 1.4, -0.55];
    const d = to.map((v, i) => v - from[i]);
    const l = Math.hypot(...d);
    const b = d.map((v) => v / l);
    // The turn taking straight ahead (−Z) onto that way: axis (−Z × b), angle between them.
    const q = [b[1], -b[0], 0, 1 - b[2]];
    const ql = Math.hypot(...q);
    await device(page, `const c = d.controllers.right; c.position.set(${from.join(",")}); c.quaternion.set(${q.map((v) => v / ql).join(",")});`);
    type Dot = { menuDot: number[] | null; rayLength: number };
    await expect.poll(async () => ((await st()) as unknown as Dot).menuDot, { timeout: 15000 }).not.toBeNull();
    const m = (await st()) as unknown as Dot;
    expect(Math.abs(m.menuDot![2] - -550)).toBeLessThan(80);
    expect(Math.abs(m.rayLength - l * 1000)).toBeLessThan(80);
  }
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await expect.poll(async () => (await st()).menu).toBe(false);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");

  // Measure: two clicks on the floor, the second further along: a length between them.
  await press("tool:measure");
  await press("snap");
  expect((await st()).snap).toBe(false);
  const pose = (q: number[]) => device(page, `const c = d.controllers.right; c.position.set(0.6, 1.2, -0.3); c.quaternion.set(${q.join(",")});`);
  const click = async (btn = "trigger") => {
    // Held until a frame has seen it down (the state changes), even on a slow machine; then long enough to see it up.
    const was = JSON.stringify(await st());
    await device(page, `d.controllers.right.updateButtonValue('${btn}', 1);`);
    await expect.poll(async () => JSON.stringify(await st()) !== was, { timeout: 3000 }).toBe(true).catch(() => {});
    await device(page, `d.controllers.right.updateButtonValue('${btn}', 0);`);
    await page.waitForTimeout(250);
  };
  // Close the menu (pressing a button opened it): the right trigger then works the tool.
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await expect.poll(async () => (await st()).menu).toBe(false);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  await page.waitForTimeout(100);
  await pose([-0.5, 0, 0, 0.866]); // 60° down, to the right of the sofa
  await click();
  await pose([-0.3827, 0, 0, 0.9239]); // 45° down: further along
  await click();
  await expect.poll(async () => (await st()).measures.length).toBe(1);
  expect((await st()).measures[0]).toBeGreaterThan(300);

  // Pin: a note where the ray meets the floor. Dropping it opens a keyboard on the menu; what is typed (a capital to
  // start each sentence) goes on the pin.
  await press("tool:pin");
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await expect.poll(async () => (await st()).menu).toBe(false);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  expect((await st()).tool).toBe("pin");
  type Typing = { typing: string | null; menu: boolean; menuButtons: string[]; pins: { tag: string; text?: string }[] };
  const ts = () => st() as unknown as Promise<Typing>;
  await click();
  await expect.poll(async () => (await ts()).typing).toBe("");
  expect((await ts()).menu).toBe(true);
  // No preset pins in the menu any more: the note says it all.
  expect((await ts()).menuButtons.some((b) => b.startsWith("tag:"))).toBe(false);
  expect((await ts()).menuButtons).toEqual(expect.arrayContaining(["key:q", "key:space", "key:back", "key:done"]));
  for (const k of [..."door sticks."].map((c) => (c === " " ? "space" : c)).concat(["space", ..."fixx", "back"])) await press(`key:${k}`);
  expect((await ts()).typing).toBe("Door sticks. Fix");
  await press("key:done");
  await expect.poll(async () => (await ts()).menu).toBe(false);
  expect((await ts()).typing).toBe(null);
  expect((await ts()).pins).toEqual([{ tag: "note", at: expect.anything(), text: "Door sticks. Fix" }]);
  // A second pin, left without words; A takes it back (the rest goes on with the one pin).
  await click();
  await expect.poll(async () => (await ts()).typing).toBe("");
  await press("key:done");
  await expect.poll(async () => (await ts()).menu).toBe(false);
  await expect.poll(async () => (await ts()).pins.length).toBe(2);
  await click("a-button");
  await expect.poll(async () => (await ts()).pins.length).toBe(1);

  // The grip carries furniture only in Move: in Pin, gripping the sofa does nothing.
  await device(page, "const c = d.controllers.right; c.position.set(0, 1.2, -0.3); c.quaternion.set(-0.2588, 0, 0, 0.9659);");
  await device(page, "d.controllers.right.updateButtonValue('squeeze', 1);");
  await page.waitForTimeout(300);
  expect((await st()).carrying).toBe(null);
  await device(page, "d.controllers.right.updateButtonValue('squeeze', 0);");
  await page.waitForTimeout(100);
  await press("tool:move");
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await page.waitForTimeout(100);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  await expect.poll(async () => (await st()).menu).toBe(false);

  // The sofa, in Move: the right grip on it, the hand turned left, let go: moved west; the right stick while holding turns it.
  await device(page, "const c = d.controllers.right; c.position.set(0, 1.2, -0.3); c.quaternion.set(-0.2588, 0, 0, 0.9659);");
  await device(page, "d.controllers.right.updateButtonValue('squeeze', 1);");
  await expect.poll(async () => (await st()).carrying).toBe("sofa");
  await device(page, "d.controllers.right.quaternion.set(-0.2549, 0.1736 * 0.97, 0.0449, 0.9513);");
  await page.waitForTimeout(250);
  await device(page, "d.controllers.right.updateAxes('thumbstick', -1, 0);");
  await page.waitForTimeout(200);
  await device(page, "d.controllers.right.updateAxes('thumbstick', 0, 0);");
  await page.waitForTimeout(150);
  await device(page, "d.controllers.right.updateButtonValue('squeeze', 0);");
  await expect.poll(async () => (await st()).carrying).toBe(null);
  let moved = (await st()).moved;
  expect(moved.length).toBe(1);
  // Moved, it keeps its colours: the cushion's red as well as the sofa's own.
  expect(((await st()) as unknown as { colours: Record<string, number> }).colours.sofa).toBe(2);
  expect(moved[0].move[0]).toBeLessThan(-100);
  expect(moved[0].turn).toBe(10);
  // A second carry, then A undoes it: back to where the first left it.
  const first = moved[0];
  await device(page, "d.controllers.right.quaternion.set(-0.2588, 0, 0, 0.9659);");
  await device(page, "d.controllers.right.updateButtonValue('squeeze', 1);");
  await expect.poll(async () => (await st()).carrying).toBe("sofa");
  await device(page, "d.controllers.right.quaternion.set(-0.2549, -0.1736 * 0.97, -0.0449, 0.9513);");
  await page.waitForTimeout(250);
  await device(page, "d.controllers.right.updateButtonValue('squeeze', 0);");
  await expect.poll(async () => (await st()).moved[0].move[0]).not.toBe(first.move[0]);
  await click("a-button");
  await expect.poll(async () => (await st()).moved[0].move[0]).toBe(first.move[0]);

  // The trigger on the sofa lets it go (it stayed picked after the carry), again picks it (green).
  await press("tool:move");
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await page.waitForTimeout(100);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  await expect.poll(async () => (await st()).menu).toBe(false);
  expect((await st()).selected).toEqual(["sofa"]);
  await device(page, "d.controllers.right.quaternion.set(-0.2588, 0, 0, 0.9659);");
  await click();
  await expect.poll(async () => (await st()).selected).toEqual([]);
  expect((await st()).knobs).toEqual([]);
  await click();
  await expect.poll(async () => (await st()).selected).toEqual(["sofa"]);
  // A knob of the ring clicked: the sofa turns 10° its way; A undoes it.
  const knob = (await st()).knobs[0];
  expect((await st()).knobs.length).toBe(2);
  const from = [0, 1.2, -0.3];
  const dir = knob.at.map((v, i) => v - from[i]);
  const len = Math.hypot(...dir);
  const b = dir.map((v) => v / len);
  // The turn taking the controller's forward (0, 0, −1) onto the knob.
  const q = [b[1], -b[0], 0, 1 - b[2]];
  const ql = Math.hypot(...q);
  await device(page, `d.controllers.right.quaternion.set(${q.map((v) => v / ql).join(",")});`);
  await page.waitForTimeout(150);
  await click();
  await expect.poll(async () => (await st()).moved[0].turn).toBe(first.turn + 10 * knob.turn);
  await click("a-button");
  await expect.poll(async () => (await st()).moved[0].turn).toBe(first.turn);

  // Show / hide in the menu: the sofa hidden (and no longer picked), then everything shown again.
  await press("showhide");
  expect((await st()).showList).toContain("sofa");
  await press("show:sofa");
  await expect.poll(async () => (await st()).hidden).toEqual(["sofa"]);
  expect((await st()).selected).toEqual([]);
  await press("show:all");
  await expect.poll(async () => (await st()).hidden).toEqual([]);

  // The dollhouse: the model small in front of you; the left trigger on its floor puts you there, full size.
  await press("dollhouse");
  expect((await st()).dollhouse).toBe(true);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await page.waitForTimeout(100);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  await device(page, "const c = d.controllers.left; c.position.set(-0.1, 1.2, -0.3); c.quaternion.set(-0.3827, 0, 0, 0.9239);");
  await device(page, "d.controllers.left.updateButtonValue('trigger', 1);");
  await page.waitForTimeout(250);
  await device(page, "d.controllers.left.updateButtonValue('trigger', 0);");
  await expect.poll(async () => (await st()).dollhouse).toBe(false);

  // The dollhouse held like a part: a grip in it picks it up and carries it; both grips spread size it up.
  await press("dollhouse");
  type Held = { dollhouse: boolean; held: { scale: number; centre: number[]; holding: string[] } };
  const hs = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<Held>;
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await page.waitForTimeout(100);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  let h = await hs();
  expect(h.dollhouse).toBe(true);
  const k0 = h.held.scale;
  expect(k0).toBeLessThan(1);
  const d0 = h.held.centre;
  const hand = (side: string, p: number[]) => device(page, `const c = d.controllers.${side}; c.position.set(${p.map((v) => v / 1000).join(",")}); c.quaternion.set(0, 0, 0, 1);`);
  const squeeze = async (side: string, v: number) => {
    await device(page, `d.controllers.${side}.updateButtonValue('squeeze', ${v});`);
    await page.waitForTimeout(150);
  };
  await hand("right", d0);
  await page.waitForTimeout(100);
  await squeeze("right", 1);
  expect((await hs()).held.holding).toEqual(["right"]);
  await hand("right", [d0[0] + 150, d0[1] + 100, d0[2]]);
  await page.waitForTimeout(200);
  await squeeze("right", 0);
  h = await hs();
  expect(h.held.holding).toEqual([]);
  expect(Math.abs(h.held.centre[0] - (d0[0] + 150))).toBeLessThan(5);
  expect(Math.abs(h.held.centre[1] - (d0[1] + 100))).toBeLessThan(5);
  const d1 = h.held.centre;
  await hand("left", [d1[0] - 80, d1[1], d1[2]]);
  await hand("right", [d1[0] + 80, d1[1], d1[2]]);
  await page.waitForTimeout(100);
  await squeeze("left", 1);
  await squeeze("right", 1);
  await hand("left", [d1[0] - 160, d1[1], d1[2]]);
  await hand("right", [d1[0] + 160, d1[1], d1[2]]);
  await page.waitForTimeout(200);
  await squeeze("left", 0);
  await squeeze("right", 0);
  expect((await hs()).held.scale / k0).toBeCloseTo(2, 1);
  // Full size again: the model back in place, not held.
  await press("dollhouse");
  await expect.poll(async () => (await hs()).dollhouse).toBe(false);
  expect((await hs()).held.scale).toBe(1);

  // Out of VR: the pin and the move are in the file as proposals; the desktop shows the notes.
  await page.evaluate("window.__cocaideViewport.exitVr()");
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  const saved = (await savedDocument(page)) as { vr: { pins: { tag: string; id: string }[]; moves: { id: string; body: string; turn?: number }[] } };
  expect(saved.vr.pins.map((p) => p.tag)).toEqual(["note"]);
  expect(saved.vr.moves.map((m) => [m.body, m.turn])).toEqual([["sofa", 10]]);
  await expect(page.getByTestId("vr-review-chip")).toContainText("VR notes: 1 move, 1 pin");
  expect(await page.evaluate("window.__cocaideViewport.vrNotes()")).toBeGreaterThan(3);
  await page.getByTestId("vr-review-chip").click();
  // A note written on the pin; the move accepted: a Move feature, the proposal gone, the model rebuilt.
  const pinId = saved.vr.pins[0].id;
  await page.getByTestId(`vr-pin-text-${pinId}`).fill("door hits the sofa");
  await page.getByTestId(`vr-pin-text-${pinId}`).press("Enter");
  await expect.poll(async () => ((await savedDocument(page)) as typeof saved).vr.pins[0]).toMatchObject({ text: "door hits the sofa" });
  await page.getByTestId(`vr-accept-${saved.vr.moves[0].id}`).click();
  await expect.poll(async () => ((await savedDocument(page)) as { features: { op: string; bodies?: string[] }[] }).features.at(-1)).toMatchObject({ op: "move", bodies: ["sofa"] });
  await expect.poll(async () => ((await savedDocument(page)) as typeof saved).vr.moves).toBeUndefined();
  await waitForRebuild(page);
  await expect(page.getByTestId("status")).toContainText("Rebuilt");
  await expect(page.getByTestId("vr-review-chip")).toContainText("VR notes: 1 pin");
});

test("a part in VR is held to inspect: in front of you at true size; grabbed, it follows the hand and stays when let go; two hands stretch it; a measure stays true; A undoes it, B back to 1:1, Y brings it back", async ({ page }) => {
  // A 200 × 100 × 50 block, no start point: VR holds it.
  const doc = { version: 1, units: "mm", name: "block", features: [
    { id: "s1", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 0] }, entities: [{ id: "r", type: "rect", center: [100, 50], w: 200, h: 100 }] },
    { id: "block", op: "extrude", sketch: "s1", distance: 50, newBody: "block" },
  ] };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  type Held = { scale: number; centre: number[]; holding: string[] };
  type State = { mode: string; tool: string; measures: number[]; menu: boolean; held: Held };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<State>;
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await st()).mode).toBe("inspect");
  // In front of you (the emulated head at 0, 1.6, 0 looking along −Z), a little below the eyes, at true size.
  await expect.poll(async () => (await st()).held.centre[2]).toBeLessThan(-300);
  let s = await st();
  expect(s.held.scale).toBe(1);
  expect(s.tool).toBe("measure");
  const c0 = s.held.centre;
  expect(Math.abs(c0[0])).toBeLessThan(20);
  expect(c0[1]).toBeGreaterThan(1200);
  expect(c0[1]).toBeLessThan(1500);
  const at = (hand: string, p: number[], q = [0, 0, 0, 1]) => device(page, `const c = d.controllers.${hand}; c.position.set(${p.map((v) => v / 1000).join(",")}); c.quaternion.set(${q.join(",")});`);
  const grip = async (hand: string, v: number) => {
    await device(page, `d.controllers.${hand}.updateButtonValue('squeeze', ${v});`);
    await page.waitForTimeout(150);
  };
  // One hand in it, gripped, moved 200 mm right and 100 up: the part goes with it, and stays when let go.
  await at("right", c0);
  await page.waitForTimeout(100);
  await grip("right", 1);
  expect((await st()).held.holding).toEqual(["right"]);
  await at("right", [c0[0] + 200, c0[1] + 100, c0[2]]);
  await page.waitForTimeout(200);
  await grip("right", 0);
  s = await st();
  expect(s.held.holding).toEqual([]);
  expect(Math.abs(s.held.centre[0] - (c0[0] + 200))).toBeLessThan(5);
  expect(Math.abs(s.held.centre[1] - (c0[1] + 100))).toBeLessThan(5);
  await at("right", [500, 500, 500]);
  await page.waitForTimeout(300);
  expect(Math.abs((await st()).held.centre[0] - (c0[0] + 200))).toBeLessThan(5);
  // Two hands either side of it, spread to twice as far apart: twice the size, about the same middle.
  const c1 = (await st()).held.centre;
  await at("left", [c1[0] - 80, c1[1], c1[2]]);
  await at("right", [c1[0] + 80, c1[1], c1[2]]);
  await page.waitForTimeout(100);
  await grip("left", 1);
  await grip("right", 1);
  expect((await st()).held.holding).toEqual(["left", "right"]);
  await at("left", [c1[0] - 160, c1[1], c1[2]]);
  await at("right", [c1[0] + 160, c1[1], c1[2]]);
  await page.waitForTimeout(200);
  await grip("left", 0);
  await grip("right", 0);
  s = await st();
  expect(s.held.scale).toBeCloseTo(2, 1);
  expect(Math.abs(s.held.centre[0] - c1[0])).toBeLessThan(5);
  // A measure along its top at twice the size: 200 mm, as it is. (Straight down onto points near each end's edge: they snap to it.)
  const scale = s.held.scale;
  const world = (p: number[]) => [s.held.centre[0] + (p[0] - 100) * scale, s.held.centre[1] + (p[2] - 25) * scale, s.held.centre[2] - (p[1] - 50) * scale];
  const down = [-0.7071068, 0, 0, 0.7071068];
  const click = async () => {
    await device(page, "d.controllers.right.updateButtonValue('trigger', 1);");
    await page.waitForTimeout(250);
    await device(page, "d.controllers.right.updateButtonValue('trigger', 0);");
    await page.waitForTimeout(250);
  };
  for (const p of [[2, 50, 50], [198, 50, 50]]) {
    const w = world(p);
    await at("right", [w[0], w[1] + 250, w[2]], down);
    await page.waitForTimeout(150);
    await click();
  }
  await expect.poll(async () => (await st()).measures).toEqual([200]);
  // A undoes the last measure (only that one); B: back to true size where it is; Y: brought back in front of you.
  await device(page, "d.controllers.right.updateButtonValue('a-button', 1);");
  await page.waitForTimeout(150);
  await device(page, "d.controllers.right.updateButtonValue('a-button', 0);");
  await expect.poll(async () => (await st()).measures).toEqual([]);
  expect((await st()).held.scale).toBeCloseTo(2, 1);
  await device(page, "d.controllers.right.updateButtonValue('b-button', 1);");
  await page.waitForTimeout(150);
  await device(page, "d.controllers.right.updateButtonValue('b-button', 0);");
  await expect.poll(async () => (await st()).held.scale).toBe(1);
  await device(page, "d.controllers.left.updateButtonValue('y-button', 1);");
  await page.waitForTimeout(150);
  await device(page, "d.controllers.left.updateButtonValue('y-button', 0);");
  await expect.poll(async () => Math.abs((await st()).held.centre[0] - c0[0])).toBeLessThan(20);
  // Walk in it, and hold it again (the menu).
  await press("walk");
  expect((await st()).mode).toBe("walk");
  expect((await st()).held.scale).toBe(1);
  await press("inspect");
  expect((await st()).mode).toBe("inspect");
  await page.evaluate("window.__cocaideViewport.exitVr()");
  await expect.poll(async () => (await vr(page)).active).toBe(false);
});

test("measuring faces in VR: point at a hole to read its size, click it and a post for the closest gap; two parallel faces give the gap square to them; A undoes", async ({ page }) => {
  // On the slab: a Ø100 hole through it, a 200 square post, and a screen 1050 behind the post's front.
  const doc = (await savedDocument(page)) as { features: unknown[] };
  doc.features.push(
    { id: "s4", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 0] }, entities: [{ id: "c", type: "circle", center: [3000, 6000], radius: 50 }] },
    { id: "hole", op: "cut", sketch: "s4", distance: 100 },
    { id: "s5", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 100] }, entities: [{ id: "r", type: "rect", center: [4000, 6500], w: 200, h: 200 }] },
    { id: "post", op: "extrude", sketch: "s5", distance: 800, newBody: "post" },
    { id: "s6", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 100] }, entities: [{ id: "r", type: "rect", center: [2000, 7500], w: 1000, h: 100 }] },
    { id: "screen", op: "extrude", sketch: "s6", distance: 1200, newBody: "screen" },
  );
  (doc as Record<string, unknown>).vr = { start: { at: [3000, 4500, 100], heading: 90 } };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  type State = { menu: boolean; measureMode: string; cards: string[]; faceHover: string | null };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<State>;
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  const click = async (btn = "trigger") => {
    await device(page, `d.controllers.right.updateButtonValue('${btn}', 1);`);
    await page.waitForTimeout(250);
    await device(page, `d.controllers.right.updateButtonValue('${btn}', 0);`);
    await page.waitForTimeout(250);
  };
  /** The right controller pointed at a point of the model (mm). */
  const aim = async (p: number[]) => {
    const w = (await page.evaluate(`window.__cocaideViewport.vrWorldOf(${JSON.stringify(p)})`)) as number[];
    const from = [0.3, 1.2, -0.3];
    const d = w.map((v, i) => v - from[i]);
    const l = Math.hypot(...d);
    const b = d.map((v) => v / l);
    const q = [b[1], -b[0], 0, 1 - b[2]];
    const ql = Math.hypot(...q);
    await device(page, `const c = d.controllers.right; c.position.set(${from.join(",")}); c.quaternion.set(${q.map((v) => v / ql).join(",")});`);
    await page.waitForTimeout(200);
  };
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await press("measure:faces");
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await page.waitForTimeout(100);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  await expect.poll(async () => (await st()).menu).toBe(false);
  expect((await st()).measureMode).toBe("faces");

  // Pointed at the hole's far wall: lit up and named with its size, before any click.
  await aim([3000, 6050, 70]);
  await expect.poll(async () => (await st()).faceHover).toBe("Ø100 hole");
  await click();
  await expect.poll(async () => (await st()).cards).toEqual(["Ø100 hole · 100 mm deep"]);
  // Then the post's front: the hole to the post, closest; the hover said so first.
  await aim([4000, 6400, 500]);
  await expect.poll(async () => (await st()).faceHover).toMatch(/^[\d,.]+ mm · (closest|from here) · click$/);
  await click();
  await expect.poll(async () => (await st()).cards[0]).toMatch(/^[\d,.]+ mm (closest|from here)/);

  // The post's front and the screen's: parallel, 1050 apart.
  await click();
  await expect.poll(async () => (await st()).cards.length).toBe(2);
  expect((await st()).cards[1]).toMatch(/ flat · plumb$/);
  await aim([1800, 7450, 600]);
  await click();
  await expect.poll(async () => (await st()).cards[1]).toBe("1,050 mm gap · offset, closest 1,750 mm");
  // A undoes the last measure; Points still measure point to point.
  await click("a-button");
  await expect.poll(async () => (await st()).cards.length).toBe(1);
  await press("measure:points");
  expect((await st()).measureMode).toBe("points");
});

test("walking off a table in VR brings you down to the floor", async ({ page }) => {
  // A slab (top at 100) and a table on it (top at 800).
  const doc = {
    version: 1,
    units: "mm",
    name: "room",
    features: [
      { id: "s1", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 0] }, entities: [{ id: "r", type: "rect", center: [3000, 5000], w: 8000, h: 10000 }] },
      { id: "slab", op: "extrude", sketch: "s1", distance: 100, newBody: "slab" },
      { id: "s2", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 100] }, entities: [{ id: "r", type: "rect", center: [3000, 5000], w: 1200, h: 1000 }] },
      { id: "bench", op: "extrude", sketch: "s2", distance: 700, newBody: "bench" },
    ],
    vr: { start: { at: [3000, 3000, 100], heading: 90 } },
  };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  // Standing on the table (y 4500–5500), facing north; the left stick held walks off its edge.
  await hook(page, (h) => (h as unknown as { vrStandAt(at: number[], heading: number): void }).vrStandAt([3000, 4800, 800], 90));
  await page.waitForTimeout(200);
  expect(Math.abs((await vr(page)).standing!.at[2] - 800)).toBeLessThan(20);
  await device(page, "d.controllers.left.updateAxes('thumbstick', 0, 1);");
  await expect.poll(async () => Math.abs((await vr(page)).standing!.at[1] - 4800), { timeout: 10_000 }).toBeGreaterThan(900);
  await device(page, "d.controllers.left.updateAxes('thumbstick', 0, 0);");
  // Down on the slab, not hanging at the table's height.
  await expect.poll(async () => Math.abs((await vr(page)).standing!.at[2] - 100), { timeout: 5_000 }).toBeLessThan(20);
});

test("a .glb model in an assembly keeps its texture in VR, beside a plain white part", async ({ page }) => {
  // A white slab (this part) and a textured 2 × 0.5 × 1 m model, white too under its texture: VR must not take one for the other.
  const doc = {
    version: 1, units: "mm", name: "room", appearance: { color: "#ffffff" },
    features: [
      { id: "s1", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 0] }, entities: [{ id: "r", type: "rect", center: [3000, 5000], w: 8000, h: 10000 }] },
      { id: "slab", op: "extrude", sketch: "s1", distance: 100, newBody: "slab" },
    ],
    assembly: {
      parts: { sofa: { version: 1, units: "mm", name: "Sofa", features: [], mesh: { glb: Buffer.from(boxGlb(2, 0.5, 1)).toString("base64") } } },
      components: [{ id: "room", part: "self", fixed: true }, { id: "sofa-1", part: "sofa", at: [3000, 5000, 100] }],
    },
    vr: { start: { at: [3000, 3000, 100], heading: 90 } },
  };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  await page.getByTestId("mode-assembly").click();
  await expect.poll(async () => page.evaluate("window.__cocaideViewport.meshLooks()"), { timeout: 60_000 }).toEqual([expect.objectContaining({ texture: true, loaded: true, uv: true })]);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  type T = { textured: number; drawUv: boolean };
  await expect.poll(async () => ((await page.evaluate("window.__cocaideViewport.vrState()")) as T).textured).toBe(1);
  expect(((await page.evaluate("window.__cocaideViewport.vrState()")) as T).drawUv).toBe(true);
  // And it is furniture: it moves.
  expect(((await page.evaluate("window.__cocaideViewport.vrItems()")) as string[]).filter((s) => s.startsWith("sofa-1"))).toEqual(["sofa-1/model:true"]);
});

test("the right stick held up or down lifts you like a lift (a quick flick doesn't), walking keeps you at that height, and a teleport puts you back on the floor", async ({ page }) => {
  const doc = {
    version: 1,
    units: "mm",
    name: "room",
    features: [
      { id: "s1", op: "sketch", plane: { type: "datum", normal: [0, 0, 1], origin: [0, 0, 0] }, entities: [{ id: "r", type: "rect", center: [3000, 5000], w: 8000, h: 10000 }] },
      { id: "slab", op: "extrude", sketch: "s1", distance: 100, newBody: "slab" },
    ],
    vr: { start: { at: [3000, 3000, 100], heading: 90 } },
  };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  const lift = () => page.evaluate("window.__cocaideViewport.vrState().lift") as Promise<number>;
  const z = async () => (await vr(page)).standing!.at[2];
  await expect.poll(z).toBeLessThan(120);
  // A quick flick (under a quarter second, as on the way to a turn) doesn't lift you.
  await device(page, "d.controllers.right.updateAxes('thumbstick', 0, -1);");
  await page.waitForTimeout(80);
  await device(page, "d.controllers.right.updateAxes('thumbstick', 0, 0);");
  await page.waitForTimeout(300);
  expect(await lift()).toBe(0);
  // Up: the right stick held forward lifts you; let go, you stay there (not dropped back to the floor).
  await device(page, "d.controllers.right.updateAxes('thumbstick', 0, -1);");
  await expect.poll(lift, { timeout: 15_000 }).toBeGreaterThan(250);
  await device(page, "d.controllers.right.updateAxes('thumbstick', 0, 0);");
  await page.waitForTimeout(300);
  const up = await lift();
  await page.waitForTimeout(500);
  expect(await lift()).toBe(up);
  expect(Math.abs((await z()) - (100 + up))).toBeLessThan(25);
  // Down past the floor: lowered, as if sitting low.
  await device(page, "d.controllers.right.updateAxes('thumbstick', 0, 1);");
  await expect.poll(lift, { timeout: 15_000 }).toBeLessThan(-150);
  await device(page, "d.controllers.right.updateAxes('thumbstick', 0, 0);");
  await page.waitForTimeout(300);
  const down = await lift();
  // Walking keeps you lowered that far above (below) the floor.
  await device(page, "d.controllers.left.updateAxes('thumbstick', 0, -1);");
  await expect.poll(async () => (await vr(page)).standing!.at[1], { timeout: 5_000 }).toBeGreaterThan(3600);
  await device(page, "d.controllers.left.updateAxes('thumbstick', 0, 0);");
  await page.waitForTimeout(300);
  expect(await lift()).toBe(down);
  expect(Math.abs((await z()) - (100 + down))).toBeLessThan(25);
  // A teleport: back on the floor at your own height.
  await device(page, "const c = d.controllers.left; c.position.set(-0.2, 1.2, -0.3); c.quaternion.set(-0.2588, 0, 0, 0.9659); c.updateButtonValue('trigger', 1);");
  await page.waitForTimeout(400);
  await device(page, "d.controllers.left.updateButtonValue('trigger', 0);");
  await expect.poll(lift).toBe(0);
  await expect.poll(async () => Math.abs((await z()) - 100)).toBeLessThan(25);
});

test("the sun in VR: the site and a date set at the desk, the sun where it is in the sky there, casting shadows; the menu's Sun page moves it through the day and year", async ({ page }) => {
  // A pin first: setting the site and sun must keep it (and the start).
  const doc = (await savedDocument(page)) as Record<string, unknown>;
  doc.vr = { start: { at: [3000, 3000, 100], heading: 90 }, pins: [{ id: "pin_1", at: [1000, 1000, 100], tag: "note" }] };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  type Vr = { vr?: { start?: unknown; pins?: unknown[]; site?: Record<string, number>; sun?: Record<string, unknown> } };
  const saved = async () => ((await savedDocument(page)) as Vr).vr;

  // Settings > VR: Sydney, +Y north, midwinter noon.
  await page.getByTestId("ask-settings-open").click();
  await page.getByTestId("settings-tab-vr").click();
  await page.getByTestId("vr-site-latlon").fill("-33.87, 151.21");
  await page.getByTestId("vr-site-latlon").press("Enter");
  await expect.poll(async () => (await saved())?.site).toEqual({ latitude: -33.87, longitude: 151.21, utcOffset: 10, north: 90 });
  await page.getByTestId("vr-sun-date").fill("2026-06-21");
  await page.getByTestId("vr-sun-time").fill("12:00");
  await expect.poll(async () => (await saved())?.sun).toEqual({ month: 6, day: 21, minutes: 720 });
  const kept = await saved();
  expect(kept?.pins).toHaveLength(1);
  expect(kept?.start).toBeTruthy();
  await page.getByTestId("ask-settings").getByRole("button", { name: "Cancel" }).click();

  type Sun = { when: string; guessed: boolean; azimuth: number; elevation: number; from: number[]; shadows: boolean; shadowMap: boolean; drawnShadow: boolean; casting: number; on: boolean; sky: number; playing: number; lines: string[] };
  const sun = async () => ((await page.evaluate("window.__cocaideViewport.vrState()")) as { sun: Sun }).sun;
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);

  // Midwinter noon in Sydney: the sun low in the north (about 33° up), so the light comes from +Y and above.
  let s = await sun();
  expect(s.when).toBe("21 Jun 12:00");
  expect(s.guessed).toBe(false);
  expect(Math.abs(s.elevation - 32.7)).toBeLessThan(1);
  expect(Math.min(s.azimuth, 360 - s.azimuth)).toBeLessThan(5);
  expect(s.from[1]).toBeGreaterThan(0.8);
  expect(Math.abs(s.from[0])).toBeLessThan(0.1);
  expect(Math.abs(s.from[2] - Math.sin((32.7 * Math.PI) / 180))).toBeLessThan(0.03);
  // Shadows: on, the model casting them, the shadow map drawn.
  expect(s.shadows).toBe(true);
  expect(s.shadowMap).toBe(true);
  expect(s.casting).toBeGreaterThan(0);
  await expect.poll(async () => (await sun()).drawnShadow).toBe(true);

  // The Sun page: an hour on, then midsummer (December down here): the sun far higher.
  await press("sun");
  expect(((await page.evaluate("window.__cocaideViewport.vrState()")) as { page: string }).page).toBe("sun");
  await press("sun:hour+");
  expect((await sun()).when).toBe("21 Jun 13:00");
  await press("sun:summer");
  s = await sun();
  expect(s.when).toBe("21 Dec 13:00");
  expect(s.elevation).toBeGreaterThan(70);
  expect(s.lines[0]).toMatch(/^21 Dec 13:00 · sun \d+° up in the \w+ · up 04:\d\d, down 19:\d\d$/);
  expect(s.lines[1]).toMatch(/^Site 33\.9° S 151\.2° E, UTC\+10/);
  // Sunset: low, warm; at night, no sun and a dark sky.
  await press("sun:set");
  s = await sun();
  expect(s.elevation).toBeGreaterThan(0);
  expect(s.elevation).toBeLessThan(5);
  expect(s.azimuth).toBeGreaterThan(220);
  await press("sun:hour+");
  await press("sun:hour+");
  s = await sun();
  expect(s.on).toBe(false);
  expect(s.sky).toBe(0x18233a);
  // A month back, a week on: the date moves, the time stays.
  await press("sun:month-");
  await press("sun:week+");
  expect((await sun()).when).toMatch(/^28 Nov /);
  // Play the day: the clock runs; stop it.
  await press("sun:play");
  const before = (await sun()).when;
  await expect.poll(async () => (await sun()).when, { timeout: 10_000 }).not.toBe(before);
  await press("sun:play");
  expect((await sun()).playing).toBe(0);
  // Shadows off (lighter for a big model), back on.
  await press("sun:shadows");
  s = await sun();
  expect(s.shadows).toBe(false);
  expect(s.shadowMap).toBe(false);
  await press("sun:shadows");
  expect((await sun()).shadowMap).toBe(true);
  // Soft shading: an occlusion field built (in a worker) from the model, read by its materials and the lawn's; off and
  // on again from the Sun page; built again when what is shown changes (a body hidden from the list).
  type Ao = { on: boolean; ready: boolean; building: boolean; cells: number; builds: number; materials: number; compiled: number; drawing: boolean; failure: string | null };
  const ao = async () => ((await page.evaluate("window.__cocaideViewport.vrState()")) as { ao: Ao }).ao;
  await expect.poll(async () => (await ao()).ready, { timeout: 30_000 }).toBe(true);
  let a = await ao();
  expect(a).toMatchObject({ on: true, drawing: true });
  expect(a.cells).toBeGreaterThan(1000);
  expect(a.materials).toBeGreaterThanOrEqual(2);
  expect(a.compiled).toBeGreaterThanOrEqual(a.materials);
  expect(a.failure).toBeNull();
  // Off: out of the materials altogether; on: back in them.
  await press("sun:ao");
  expect(await ao()).toMatchObject({ on: false, drawing: false, materials: 0 });
  await press("sun:ao");
  a = await ao();
  expect(a).toMatchObject({ on: true, drawing: true });
  expect(a.materials).toBeGreaterThanOrEqual(2);
  const builds = a.builds;
  await press("show:wall");
  await expect.poll(async () => (await ao()).builds, { timeout: 30_000 }).toBeGreaterThan(builds);
  await press("show:wall");
  await press("sun:back");

  // Out again: the desktop draws as it did, without shadows; nothing about the sun was written to the file.
  await page.evaluate("window.__cocaideViewport.exitVr()");
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  expect(((await page.evaluate("window.__cocaideViewport.vrState()")) as { sun: Sun }).sun.shadowMap).toBe(false);
  expect((await saved())?.sun).toEqual({ month: 6, day: 21, minutes: 720 });
});

test("back in VR after the desk built new programs for the model (X-ray on and off), the soft shading still draws: no texture-unit clash leaving only the edges", async ({ page }) => {
  const glErrors: string[] = [];
  page.on("console", (m) => {
    if (/INVALID_OPERATION/.test(m.text())) glErrors.push(m.text());
  });
  type Ao = { ready: boolean; materials: number };
  const ao = async () => ((await page.evaluate("window.__cocaideViewport.vrState()")) as { ao: Ao }).ao;
  for (let visit = 1; visit <= 2; visit++) {
    await page.getByTestId("view-vr").click();
    await expect.poll(async () => (await vr(page)).active).toBe(true);
    await expect.poll(async () => (await ao()).ready, { timeout: 30_000 }).toBe(true);
    expect((await ao()).materials).toBeGreaterThanOrEqual(2);
    await page.waitForTimeout(800);
    await page.evaluate("window.__cocaideViewport.exitVr()");
    await expect.poll(async () => (await vr(page)).active).toBe(false);
    // The desk draws the model see-through and back: new plain programs for its materials.
    await page.getByTestId("view-xray").click();
    await page.waitForTimeout(300);
    await page.getByTestId("view-xray").click();
    await page.waitForTimeout(300);
  }
  expect(glErrors).toEqual([]);
});

test("the model rebuilt while in VR (an undo at the desk) still shows its surfaces at the desk afterwards, in the style it had", async ({ page }) => {
  type Surf = { shown: boolean; colour: boolean; style: string };
  const surfaces = () => page.evaluate("window.__cocaideViewport.surfaces()") as Promise<Surf>;
  await page.getByPlaceholder("name", { exact: true }).fill("k");
  await page.getByPlaceholder("value", { exact: true }).fill("5");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForTimeout(500);
  const before = await surfaces();
  expect(before).toMatchObject({ shown: true, colour: true });
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await expect.poll(async () => ((await page.evaluate("window.__cocaideViewport.vrState()")) as { ao: { builds: number } }).ao.builds, { timeout: 30_000 }).toBeGreaterThan(0);
  const builds = ((await page.evaluate("window.__cocaideViewport.vrState()")) as { ao: { builds: number } }).ao.builds;
  // The parameter undone: the model rebuilt (a new mesh) while VR draws it.
  await page.locator("body").press("Control+z");
  await expect.poll(async () => ((await page.evaluate("window.__cocaideViewport.vrState()")) as { ao: { builds: number } }).ao.builds, { timeout: 30_000 }).toBeGreaterThan(builds);
  await page.evaluate("window.__cocaideViewport.exitVr()");
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  expect(await surfaces()).toEqual(before);
});

test("the camera in VR: held in the right hand, its lens level or upright, zoomed with the stick; the trigger takes a photo (no hands in it) kept in the browser; at the desk the Photos button opens them", async ({ page }) => {
  // Midday (the site guessed): the photos' sky checks below need daylight whatever the clock says.
  const day = (await savedDocument(page)) as Record<string, unknown>;
  day.vr = { sun: { month: 3, day: 21, minutes: 720 } };
  const dayText = JSON.stringify(day);
  await page.evaluate((t) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text: t, savedText: t })), dayText);
  await page.reload();
  await waitForRebuild(page);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  type Cam = { held: boolean; focal: number; shape: string; level: string; photos: number; last: { width: number; height: number; caption: string; bytes: number } | null; fov: number; looks: number[]; roll: number; shift: number };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<{ tool: string; page: string; menu: boolean; camera: Cam }>;
  const cam = async () => (await st()).camera;
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  const pose = (q: number[]) => device(page, `const c = d.controllers.right; c.position.set(0.1, 1.5, -0.3); c.quaternion.set(${q.join(",")});`);
  const xButton = async () => {
    await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
    await page.waitForTimeout(150);
    await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
    await page.waitForTimeout(150);
  };
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await hook(page, (h) => (h as unknown as { vrStandAt(a: number[], b: number): void }).vrStandAt([5000, 1500, 100], 90));

  // The menu's Camera: the tool, its page (lens, shape, level), the camera in the right hand.
  await press("tool:camera");
  let s = await st();
  expect(s.tool).toBe("camera");
  expect(s.page).toBe("camera");
  await expect.poll(async () => (await cam()).held).toBe(true);
  expect(s.camera).toMatchObject({ focal: 24, shape: "3:2", level: "level", photos: 0 });
  expect(s.camera.fov).toBeCloseTo(53.1, 0);

  // Level: the wrist rolled 20°, the photo's horizon stays level; Free: it rolls with the hand.
  const r10 = Math.sin((10 * Math.PI) / 180);
  const c10 = Math.cos((10 * Math.PI) / 180);
  await pose([0, 0, r10, c10]);
  await expect.poll(async () => Math.abs((await cam()).roll)).toBeLessThan(0.5);
  await press("camera:level:free");
  await expect.poll(async () => Math.abs((await cam()).roll)).toBeGreaterThan(15);
  // Upright: tipped up 20°, the camera stays level (walls stay straight up) and the frame shifts up instead.
  await press("camera:level:upright");
  await pose([r10, 0, 0, c10]);
  await expect.poll(async () => Math.abs((await cam()).looks[1])).toBeLessThan(0.01);
  s = await st();
  expect(s.camera.shift).toBeGreaterThan(0.6);
  expect(s.camera.shift).toBeLessThan(0.85);
  // The lens presets; then, the menu closed, the right stick pushed up zooms in.
  await press("camera:lens:50");
  expect((await cam()).focal).toBe(50);
  await expect.poll(async () => (await cam()).fov).toBeCloseTo(27, 0);
  await press("camera:level:level");
  await pose([0, 0, 0, 1]);
  await xButton();
  expect((await st()).menu).toBe(false);
  await device(page, "d.controllers.right.updateAxes('thumbstick', 0, -1);");
  await page.waitForTimeout(700);
  await device(page, "d.controllers.right.updateAxes('thumbstick', 0, 0);");
  const zoomed = (await cam()).focal;
  expect(zoomed).toBeGreaterThan(55);
  // Zooming didn't lift you (the stick's other job when not holding the camera).
  expect(((await page.evaluate("window.__cocaideViewport.vrState()")) as { lift: number }).lift).toBe(0);

  // The trigger takes the photo: 2400 × 1600 at 3:2, kept with its lens and the sun's time.
  await device(page, "d.controllers.right.updateButtonValue('trigger', 1);");
  await page.waitForTimeout(120);
  await device(page, "d.controllers.right.updateButtonValue('trigger', 0);");
  await expect.poll(async () => (await cam()).photos, { timeout: 30_000 }).toBe(1);
  s = await st();
  expect(s.camera.last).toMatchObject({ width: 2400, height: 1600 });
  expect(s.camera.last!.caption).toMatch(/^\d+ mm · 3:2 · level · sun \d+ \w+ \d\d:\d\d$/);
  // Portrait, by the test hook: 1920 × 2400.
  await press("camera:shape:4:5");
  const shot = (await page.evaluate("window.__cocaideViewport.vrShoot()")) as { width: number; height: number } | null;
  expect(shot).toMatchObject({ width: 1920, height: 2400 });

  // In the browser's photos: JPEGs that picture the scene (the sky and the lawn, not black or blank).
  const stored = (await page.evaluate(`(async () => {
    const db = await new Promise((res) => { const q = indexedDB.open("cocaide-photos"); q.onsuccess = () => res(q.result); });
    const all = await new Promise((res) => { const r = db.transaction("photos").objectStore("photos").getAll(); r.onsuccess = () => res(r.result); });
    const out = [];
    for (const p of all) {
      const bmp = await createImageBitmap(p.blob);
      const c = document.createElement("canvas"); c.width = 60; c.height = 60;
      const g = c.getContext("2d"); g.drawImage(bmp, 0, 0, 60, 60);
      const d = g.getImageData(0, 0, 60, 60).data;
      const top = [0, 0, 0], bottom = [0, 0, 0];
      for (let y = 0; y < 10; y++) for (let x = 0; x < 60; x++) for (let k = 0; k < 3; k++) { top[k] += d[(y * 60 + x) * 4 + k] / 600; bottom[k] += d[((59 - y) * 60 + x) * 4 + k] / 600; }
      out.push({ type: p.blob.type, size: p.blob.size, w: bmp.width, h: bmp.height, from: p.from, project: p.project, top: top.map(Math.round), bottom: bottom.map(Math.round) });
    }
    return out;
  })()`)) as { type: string; size: number; w: number; h: number; from: string; project: string; top: number[]; bottom: number[] }[];
  expect(stored).toHaveLength(2);
  for (const p of stored) {
    expect(p).toMatchObject({ type: "image/jpeg", from: "vr", project: "site" });
    expect(p.size).toBeGreaterThan(20_000);
    // Looking level from 1.6 m: sky (blue more than red) at the top, the slab or lawn below.
    expect(p.top[2]).toBeGreaterThan(p.top[0]);
    expect(Math.max(...p.top)).toBeGreaterThan(120);
    expect(p.bottom.join()).not.toBe(p.top.join());
  }
  expect(stored.map((p) => `${p.w}x${p.h}`).sort()).toEqual(["1920x2400", "2400x1600"]);

  // Another tool puts the camera away.
  await press("tool:teleport");
  await expect.poll(async () => (await cam()).held).toBe(false);
  // From the camera's page, back to the main menu with the camera still in hand; "Put camera away" from its page.
  await press("tool:camera");
  await expect.poll(async () => (await cam()).held).toBe(true);
  await press("camera:menu");
  s = await st();
  expect(s).toMatchObject({ tool: "camera", page: "main" });
  expect(s.camera.held).toBe(true);
  await press("tool:camera");
  expect((await st()).page).toBe("camera");
  await press("camera:away");
  s = await st();
  expect(s).toMatchObject({ tool: "teleport", page: "main" });
  expect(s.camera.held).toBe(false);

  // At the desk: Photos (2) in the view's bar opens the gallery; one opens full size; deleted (asked twice).
  await page.evaluate("window.__cocaideViewport.exitVr()");
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  await expect(page.getByTestId("view-photos")).toHaveText(/Photos \(2\)/);
  await page.getByTestId("view-photos").click();
  await expect(page.getByTestId("photo-gallery")).toBeVisible();
  await expect(page.locator(".pg-grid li")).toHaveCount(2);
  await page.locator(".pg-grid li button").first().click();
  await expect(page.getByTestId("photo-counter")).toHaveText("1 of 2");
  await expect.poll(() => page.getByTestId("photo-full").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(1000);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("photo-counter")).toHaveText("2 of 2");
  await page.getByTestId("photo-delete").click();
  await expect(page.getByTestId("photo-delete")).toHaveText(/Delete\?/);
  await page.getByTestId("photo-delete").click();
  await expect(page.getByTestId("photo-viewer")).toHaveCount(0);
  await expect(page.locator(".pg-grid li")).toHaveCount(1);
  await page.getByTestId("photos-close").click();
  await expect(page.getByTestId("view-photos")).toHaveText(/Photos \(1\)/);
  expect(problems).toEqual([]);
});

test("next pin stands you on the floor in front of it, facing it (a pin on a wall or a deck); a measure being drawn makes nothing new each frame and is kept for the desk; at the desk a pin ticked off, a note looked at, Accept all takes every move", async ({ page }) => {
  const doc = (await savedDocument(page)) as Record<string, unknown>;
  // A note on the wall's south face at eye height, and one on the deck (its top at 600).
  doc.vr = {
    start: { at: [2000, 1000, 100], heading: 90 },
    pins: [
      { id: "p1", at: [2000, 2900, 1500], tag: "note", text: "switch here" },
      { id: "p2", at: [7500, 8000, 600], tag: "tight" },
    ],
  };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  // Facing away from the wall first: the pin is still seen from its own side, not from behind the wall.
  await hook(page, (h) => (h as unknown as { vrStandAt(at: number[], heading: number): void }).vrStandAt([2000, 1000, 100], -90));
  await press("nextPin");
  await page.waitForTimeout(150);
  let s = (await vr(page)).standing!;
  expect(Math.abs(s.at[2] - 100)).toBeLessThan(20); // on the slab, not 1.5 m up at the pin's height
  expect(s.at[1]).toBeLessThan(2900); // the wall's south side, where the pin is
  expect(Math.hypot(s.at[0] - 2000, s.at[1] - 2900)).toBeGreaterThan(500);
  expect(Math.hypot(s.at[0] - 2000, s.at[1] - 2900)).toBeLessThan(1100);
  expect(Math.abs(((s.heading - 90 + 540) % 360) - 180)).toBeLessThan(10); // facing north, at it
  await press("nextPin");
  await page.waitForTimeout(150);
  s = (await vr(page)).standing!;
  expect(Math.abs(s.at[2] - 600)).toBeLessThan(20); // on the deck beside its pin
  expect(Math.hypot(s.at[0] - 7500, s.at[1] - 8000)).toBeLessThan(1100);

  // A measure started on the floor, then the hand swept about for a while: the GPU holds no more than at the start.
  type Gpu = { gpu: { textures: number; geometries: number }; menu: boolean; measuring: boolean; measures: number[] };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<Gpu>;
  await hook(page, (h) => (h as unknown as { vrStandAt(at: number[], heading: number): void }).vrStandAt([5000, 5000, 100], 0));
  await press("measure:points");
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await page.waitForTimeout(100);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  await expect.poll(async () => (await st()).menu).toBe(false);
  await device(page, "const c = d.controllers.right; c.position.set(0.3, 1.2, -0.3); c.quaternion.set(-0.5, 0, 0, 0.866);");
  // Each click held until VR has seen it (a slow frame under load can't drop it).
  await device(page, "d.controllers.right.updateButtonValue('trigger', 1);");
  await expect.poll(async () => (await st()).measuring).toBe(true);
  await device(page, "d.controllers.right.updateButtonValue('trigger', 0);");
  await page.waitForTimeout(300);
  let before = (await st()).gpu;
  for (let k = 0; k < 20; k++) {
    const a = -0.3 - (k % 5) * 0.03;
    await device(page, `d.controllers.right.quaternion.set(${a}, ${(k % 3) * 0.05}, 0, ${Math.sqrt(1 - a * a - ((k % 3) * 0.05) ** 2)});`);
    await page.waitForTimeout(40);
    if (k === 2) before = (await st()).gpu; // the live line made (once) by now
  }
  const after = (await st()).gpu;
  expect(after.textures).toBeLessThanOrEqual(before.textures);
  expect(after.geometries).toBeLessThanOrEqual(before.geometries);
  // The measure finished on the floor further along: kept in the file when you leave.
  await device(page, "d.controllers.right.quaternion.set(-0.3827, 0, 0, 0.9239);");
  await page.waitForTimeout(100);
  await device(page, "d.controllers.right.updateButtonValue('trigger', 1);");
  await expect.poll(async () => (await st()).measures.length).toBe(1);
  await device(page, "d.controllers.right.updateButtonValue('trigger', 0);");
  await page.waitForTimeout(100);
  await hook(page, (h) => (h as unknown as { exitVr(): void }).exitVr());
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  type Kept = { vr: { pins: { id: string; done?: boolean }[]; measures?: { id: string; a: number[]; b: number[] }[] } };
  await expect.poll(async () => ((await savedDocument(page)) as Kept).vr.measures?.length).toBe(1);
  await expect(page.getByTestId("vr-review-chip")).toContainText("2 pins, 1 measure");
  await page.getByTestId("vr-review-chip").click();
  // A pin ticked off: saved as done, listed last, counted as dealt with.
  await page.getByTestId("vr-pin-done-p1").check();
  await expect.poll(async () => ((await savedDocument(page)) as Kept).vr.pins.find((p) => p.id === "p1")?.done).toBe(true);
  await expect(page.getByTestId("vr-review-chip")).toContainText("1 of 2 pins open");
  await expect(page.locator(".vr-review-pin").last()).toHaveAttribute("data-testid", "vr-pin-p1");
  // The magnifier on the deck's pin: the view glides to look at it.
  const cam = () => page.evaluate("window.__cocaideViewport.camera()") as Promise<{ target: number[] }>;
  await page.getByTestId("vr-look-p2").click();
  await expect.poll(async () => Math.hypot((await cam()).target[0] - 7500, (await cam()).target[1] - 8000), { timeout: 5000 }).toBeLessThan(50);
  // The measure taken away.
  const mid = ((await savedDocument(page)) as Kept).vr.measures![0].id;
  await page.getByTestId(`vr-measure-delete-${mid}`).click();
  await expect.poll(async () => ((await savedDocument(page)) as Kept).vr.measures).toBeUndefined();

  // At the desk: two moves proposed; Accept all makes both Move features in one go, the proposals gone.
  const now = (await savedDocument(page)) as Record<string, unknown>;
  now.vr = { moves: [
    { id: "m1", body: "deck", move: [500, 0, 0], centre: [7500, 8000, 350] },
    { id: "m2", body: "wall", move: [0, -200, 0], centre: [2000, 3000, 1400] },
  ] };
  const t2 = JSON.stringify(now);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), t2);
  await page.reload();
  await waitForRebuild(page);
  await page.getByTestId("vr-review-chip").click();
  await page.getByTestId("vr-accept-all").click();
  await expect.poll(async () => ((await savedDocument(page)) as { features: { id: string }[] }).features.filter((f) => f.id.startsWith("vr_move")).length).toBe(2);
  expect("vr" in ((await savedDocument(page)) as object)).toBe(false);
});

test("Go to: a spot saved in VR is kept in the file, renamed at the desk, and stood at again on the next visit; the torch lights up the hand", async ({ page }) => {
  const doc = (await savedDocument(page)) as Record<string, unknown>;
  doc.vr = { start: { at: [2000, 1000, 100], heading: 90 } }; // walked in, not held to inspect
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  type St = { sun: { torch: boolean } };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<St>;
  // The torch: on, then off.
  await press("sun:torch");
  await expect.poll(async () => (await st()).sun.torch).toBe(true);
  await press("sun:torch");
  await expect.poll(async () => (await st()).sun.torch).toBe(false);
  // Stand somewhere, save it, go back to the start.
  await hook(page, (h) => (h as unknown as { vrStandAt(at: number[], heading: number): void }).vrStandAt([6000, 7000, 100], 180));
  await press("goto");
  await press("goto:save");
  await press("goto:start");
  await page.waitForTimeout(150);
  expect(Math.hypot((await vr(page)).standing!.at[0] - 6000, (await vr(page)).standing!.at[1] - 7000)).toBeGreaterThan(500);
  await hook(page, (h) => (h as unknown as { exitVr(): void }).exitVr());
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  type Kept = { vr?: { views?: { id: string; name: string; at: number[]; heading: number }[] } };
  await expect.poll(async () => ((await savedDocument(page)) as Kept).vr?.views?.length).toBe(1);
  const v = ((await savedDocument(page)) as Kept).vr!.views![0];
  expect(v.name).toBe("Spot 1");
  expect(Math.hypot(v.at[0] - 6000, v.at[1] - 7000)).toBeLessThan(50); // where your head was
  expect(Math.round(v.heading)).toBe(180);
  // At the desk: renamed in Settings > VR.
  await page.getByTestId("ask-settings-open").click();
  await page.getByTestId("settings-tab-vr").click();
  const name = page.getByTestId(`vr-view-name-${v.id}`);
  await name.fill("Kitchen bench");
  await name.press("Enter");
  await expect.poll(async () => ((await savedDocument(page)) as Kept).vr?.views?.[0].name).toBe("Kitchen bench");
  await page.getByTestId("ask-settings").getByRole("button", { name: "Cancel" }).click();
  // Next visit: Go to lists it; clicking it stands you there, facing the same way.
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await press("goto");
  await press(`goto:view:${v.id}`);
  await page.waitForTimeout(150);
  const s = (await vr(page)).standing!;
  expect(Math.hypot(s.at[0] - 6000, s.at[1] - 7000)).toBeLessThan(30);
  expect(Math.abs(((s.heading - 180 + 540) % 360) - 180)).toBeLessThan(5);
  await hook(page, (h) => (h as unknown as { exitVr(): void }).exitVr());
});

test("Finish: the wall painted sage in VR (a skin over it, the floor and wall still there to point at), kept as a proposal, shown again next visit, accepted at the desk as the wall's appearance", async ({ page }) => {
  const doc = (await savedDocument(page)) as Record<string, unknown>;
  doc.vr = { start: { at: [2000, 1000, 100], heading: 90 } };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  type St = { menu: boolean; finishes: { key: string; color: string; fresh: boolean; skin: boolean }[] };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<St>;
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  const click = async () => {
    await device(page, "d.controllers.right.updateButtonValue('trigger', 1);");
    await page.waitForTimeout(200);
    await device(page, "d.controllers.right.updateButtonValue('trigger', 0);");
    await page.waitForTimeout(200);
  };
  const aim = async (p: number[]) => {
    const w = (await page.evaluate(`window.__cocaideViewport.vrWorldOf(${JSON.stringify(p)})`)) as number[];
    const from = [0.3, 1.2, -0.3];
    const d = w.map((v, i) => v - from[i]);
    const l = Math.hypot(...d);
    const b = d.map((v) => v / l);
    const q = [b[1], -b[0], 0, 1 - b[2]];
    const ql = Math.hypot(...q);
    await device(page, `const c = d.controllers.right; c.position.set(${from.join(",")}); c.quaternion.set(${q.map((v) => v / ql).join(",")});`);
    await page.waitForTimeout(200);
  };
  const closeMenu = async () => {
    await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
    await page.waitForTimeout(100);
    await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
    await expect.poll(async () => (await st()).menu).toBe(false);
  };
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await press("tool:finish");
  await press("finish:look:0:3"); // Paint: Sage
  await closeMenu();
  await aim([2000, 2900, 1500]);
  await click();
  await expect.poll(async () => (await st()).finishes).toEqual([{ key: "wall", color: "#9caf88", fresh: true, skin: true }]);
  // Undo takes it off, the trigger puts it back on.
  await press("undo");
  await expect.poll(async () => (await st()).finishes).toEqual([]);
  await closeMenu();
  await click();
  await expect.poll(async () => (await st()).finishes.length).toBe(1);
  await hook(page, (h) => (h as unknown as { exitVr(): void }).exitVr());
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  type Kept = { vr?: { finishes?: { id: string; body: string; look: { color: string; finish?: string } }[] }; bodyAppearances?: Record<string, unknown> };
  await expect.poll(async () => ((await savedDocument(page)) as Kept).vr?.finishes?.length).toBe(1);
  const f = ((await savedDocument(page)) as Kept).vr!.finishes![0];
  expect(f.body).toBe("wall");
  expect(f.look).toEqual({ color: "#9caf88", finish: "matte" });

  // Next visit: shown on the wall again (not tried on again: nothing new goes to the file).
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await expect.poll(async () => (await st()).finishes).toEqual([{ key: "wall", color: "#9caf88", fresh: false, skin: true }]);
  // The wall's own faces aren't drawn under the skin (they'd flicker against it), though rays still find the wall.
  expect(((await st()) as unknown as { finishCovers: boolean[] }).finishCovers).toEqual([true]);
  await hook(page, (h) => (h as unknown as { exitVr(): void }).exitVr());
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  await page.waitForTimeout(300);
  expect(((await savedDocument(page)) as Kept).vr?.finishes?.length).toBe(1);

  // At the desk: listed, then accepted: the wall's own appearance, the proposal gone.
  await expect(page.getByTestId("vr-review-chip")).toContainText("1 finish");
  await page.getByTestId("vr-review-chip").click();
  await expect(page.getByTestId(`vr-finish-${f.id}`)).toContainText("Sage");
  await page.getByTestId(`vr-finish-accept-${f.id}`).click();
  await expect.poll(async () => ((await savedDocument(page)) as Kept).bodyAppearances?.wall).toEqual({ color: "#9caf88", finish: "matte" });
  expect(((await savedDocument(page)) as Kept).vr?.finishes).toBeUndefined();
});

test("a spoken note: Speak on the pin's keyboard records it (and types what is made out), kept on the pin and played back at the desk", async ({ page }) => {
  // A microphone (a tone) and a recogniser that hears one phrase.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const out = ctx.createMediaStreamDestination();
      osc.connect(out);
      osc.start();
      return out.stream;
    };
    const w = window as unknown as { webkitSpeechRecognition: unknown; SpeechRecognition: unknown };
    w.SpeechRecognition = w.webkitSpeechRecognition = class {
      onresult: ((e: unknown) => void) | null = null;
      onerror = null;
      lang = "";
      continuous = false;
      interimResults = false;
      start() {
        setTimeout(() => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: " sill too low " }], { isFinal: true })] }), 300);
      }
      stop() {}
    };
  });
  const doc = (await savedDocument(page)) as Record<string, unknown>;
  doc.vr = { start: { at: [2000, 1000, 100], heading: 90 } };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  type St = { menu: boolean; typing: string | null; menuButtons: string[]; menuLabels?: string[] };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<St>;
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await press("tool:pin");
  await press("tag:note");
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await page.waitForTimeout(100);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  await expect.poll(async () => (await st()).menu).toBe(false);
  await device(page, "const c = d.controllers.right; c.position.set(0.3, 1.2, -0.3); c.quaternion.set(0, 0, 0, 1);");
  await device(page, "d.controllers.right.updateButtonValue('trigger', 1);");
  await page.waitForTimeout(200);
  await device(page, "d.controllers.right.updateButtonValue('trigger', 0);");
  await expect.poll(async () => (await st()).typing).toBe("");
  expect((await st()).menuButtons).toContain("key:voice");
  await press("key:voice");
  await expect.poll(async () => (await st()).typing).toBe("sill too low"); // heard and typed in
  await page.waitForTimeout(1200);
  await press("key:done"); // still recording: kept as it finishes
  await expect.poll(async () => (await st()).menu).toBe(false);
  await page.waitForTimeout(500);
  await hook(page, (h) => (h as unknown as { exitVr(): void }).exitVr());
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  type Kept = { vr?: { pins?: { id: string; text?: string; audio?: string }[] } };
  await expect.poll(async () => ((await savedDocument(page)) as Kept).vr?.pins?.[0]?.audio?.slice(0, 11)).toBe("data:audio/");
  const pin = ((await savedDocument(page)) as Kept).vr!.pins![0];
  expect(pin.text).toBe("sill too low");
  await page.getByTestId("vr-review-chip").click();
  await expect(page.getByTestId(`vr-pin-audio-${pin.id}`)).toBeVisible();
});

test("a 360° photo: the camera's 360° setting takes the whole view round you, a 4096 × 2048 panorama tagged for photo apps, looked round in the gallery", async ({ page }) => {
  const doc = (await savedDocument(page)) as Record<string, unknown>;
  doc.vr = { start: { at: [5000, 5000, 100], heading: 90 } };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await press("tool:camera");
  await press("camera:pano");
  const shot = (await page.evaluate("window.__cocaideViewport.vrShoot()")) as { width: number; height: number; caption: string } | null;
  expect(shot).toMatchObject({ width: 4096, height: 2048 });
  expect(shot!.caption).toMatch(/^360° panorama · sun /);
  const stored = (await page.evaluate(`(async () => {
    const db = await new Promise((res) => { const q = indexedDB.open("cocaide-photos"); q.onsuccess = () => res(q.result); });
    const [p] = await new Promise((res) => { const r = db.transaction("photos").objectStore("photos").getAll(); r.onsuccess = () => res(r.result); });
    const bytes = new Uint8Array(await p.blob.arrayBuffer());
    const head = new TextDecoder().decode(bytes.subarray(0, 3000));
    const bmp = await createImageBitmap(p.blob);
    const c = document.createElement("canvas"); c.width = 64; c.height = 32;
    const g = c.getContext("2d"); g.drawImage(bmp, 0, 0, 64, 32);
    const d = g.getImageData(0, 0, 64, 32).data;
    const px = (x, y) => [0, 1, 2].map((k) => d[(y * 64 + x) * 4 + k]);
    return { pano: p.pano, xmp: head.includes("GPano:ProjectionType>equirectangular"), w: bmp.width, h: bmp.height, top: px(32, 1), bottom: px(32, 30), wall: px(32, 14) };
  })()`)) as { pano: boolean; xmp: boolean; w: number; h: number; top: number[]; bottom: number[]; wall: number[] };
  expect(stored).toMatchObject({ pano: true, xmp: true, w: 4096, h: 2048 });
  // Straight up: the sky, the colour it is at this hour; straight down: the slab.
  const sky = (await page.evaluate("window.__cocaideViewport.vrState().sun.sky")) as number;
  [sky >> 16, (sky >> 8) & 255, sky & 255].forEach((v, k) => expect(Math.abs(stored.top[k] - v)).toBeLessThan(8));
  expect(stored.bottom.join()).not.toBe(stored.top.join());
  await page.evaluate("window.__cocaideViewport.exitVr()");
  await expect.poll(async () => (await vr(page)).active).toBe(false);
  await page.getByTestId("view-photos").click();
  await page.locator(".pg-grid li button").first().click();
  await expect(page.getByTestId("photo-pano").locator("canvas")).toBeVisible();
  await expect(page.getByTestId("photo-full")).toHaveCount(0);
});

test("the plan on the left wrist: shown (always, by the setting), the trigger on the deck in it stands you on the deck; the menu held on the left hand, then floating again", async ({ page }) => {
  const doc = (await savedDocument(page)) as Record<string, unknown>;
  doc.vr = { start: { at: [2000, 1000, 100], heading: 90 } };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => {
    localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text }));
    localStorage.setItem("cocaide.vrPrefs.v1", JSON.stringify({ wristMap: "always" }));
  }, text);
  await page.reload();
  await waitForRebuild(page);
  type St = { menu: boolean; map: { shown: boolean; onIt: boolean; menuOnHand: boolean; rect: { x0: number; y0: number; size: number } | null } };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<St>;
  const press = (id: string) => page.evaluate(`window.__cocaideViewport.vrPress(${JSON.stringify(id)})`);
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await expect.poll(async () => (await st()).map.shown).toBe(true);
  // The plan on the wrist: the left hand's "Teleport · X menu" label makes way for it.
  type Vis = { hands: Record<"left" | "right", { label: boolean; cone: boolean; ray: boolean }> };
  const vis = async () => ((await st()) as unknown as Vis).hands;
  await expect.poll(async () => (await vis()).left.label).toBe(false);
  expect((await vis()).right.label).toBe(true);
  // The deck's middle (7500, 8000) on the plan: the right hand pointed at it there.
  const r = (await st()).map.rect!;
  const [u, v] = [(7500 - r.x0) / r.size, (8000 - r.y0) / r.size];
  const w = (await page.evaluate(`window.__cocaideViewport.vrMapWorldOf(${u}, ${v})`)) as number[];
  const from = [0.3, 1.2, -0.3];
  const d = w.map((x, i) => x - from[i]);
  const l = Math.hypot(...d);
  const b = d.map((x) => x / l);
  const q = [b[1], -b[0], 0, 1 - b[2]];
  const ql = Math.hypot(...q);
  await device(page, `const c = d.controllers.right; c.position.set(${from.join(",")}); c.quaternion.set(${q.map((x) => x / ql).join(",")});`);
  await expect.poll(async () => (await st()).map.onIt).toBe(true);
  await device(page, "d.controllers.right.updateButtonValue('trigger', 1);");
  await page.waitForTimeout(200);
  await device(page, "d.controllers.right.updateButtonValue('trigger', 0);");
  await expect.poll(async () => Math.hypot((await vr(page)).standing!.at[0] - 7500, (await vr(page)).standing!.at[1] - 8000)).toBeLessThan(150);
  expect(Math.abs((await vr(page)).standing!.at[2] - 600)).toBeLessThan(20); // on the deck, not the slab under it
  // The menu on the left hand: it goes on the hand (the plan makes way), then back in front of you.
  await press("menuHand");
  await expect.poll(async () => (await st()).map.menuOnHand).toBe(true);
  expect((await st()).map.shown).toBe(false);
  await press("menuHand");
  await expect.poll(async () => (await st()).map.menuOnHand).toBe(false);
  expect((await st()).menu).toBe(true);
  // Settings in the menu: the plan off (gone from the wrist), the hand labels off; kept as the desk keeps them.
  await press("settings");
  await press("set:map:off");
  await press("set:hints");
  await press("set:turn:45");
  const prefs = JSON.parse((await page.evaluate(() => localStorage.getItem("cocaide.vrPrefs.v1"))) ?? "{}");
  expect(prefs).toMatchObject({ wristMap: "off", hints: false, snapTurn: 45 });
  await press("settings:back");
  await press("set:menu:hand");
  await expect.poll(async () => (await st()).map.menuOnHand).toBe(true);
  await press("set:menu:float");
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await expect.poll(async () => (await st()).menu).toBe(false);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  expect((await st()).map.shown).toBe(false);
  expect(((await st()) as unknown as { hands: { left: { label: boolean } } }).hands.left.label).toBe(false);
  // The camera out, the menu shut: no cones or rays on either hand; the menu open, the right ray is back to point with.
  await press("tool:camera");
  if ((await st()).menu) {
    await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
    await expect.poll(async () => (await st()).menu).toBe(false);
    await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  }
  await expect.poll(async () => JSON.stringify(await vis())).toContain('"cone":false');
  for (const h of Object.values(await vis())) expect([h.cone, h.ray]).toEqual([false, false]);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 1);");
  await expect.poll(async () => (await st()).menu).toBe(true);
  await device(page, "d.controllers.left.updateButtonValue('x-button', 0);");
  await expect.poll(async () => (await vis()).right.ray).toBe(true);
  await hook(page, (h) => (h as unknown as { exitVr(): void }).exitVr());
});

test("bare hands: drawn as hands; a left pinch teleports, the left palm-up pinch opens the menu (no teleport), a right thumb swipe turns, a fist is the grip, not a pinch", async ({ page }) => {
  const doc = (await savedDocument(page)) as Record<string, unknown>;
  doc.vr = { start: { at: [2000, 1000, 100], heading: 90 } };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  type Hand = { bare: boolean; fist: boolean; joints: number; mesh: boolean; balls: boolean; cone: boolean; label: boolean };
  type St = { menu: boolean; hands: { left: Hand; right: Hand } };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<St>;
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  await device(page, "d.primaryInputMode = 'hand';");
  await expect.poll(async () => (await st()).hands.left.bare && (await st()).hands.right.bare).toBe(true);
  await expect.poll(async () => (await st()).hands.right.joints).toBe(25);
  // Drawn as hands (the skinned hand models, served with the app), not as balls.
  await expect.poll(async () => (await st()).hands.right.mesh && (await st()).hands.left.mesh).toBe(true);
  // Nothing of the controllers: no balls, no cones, no button labels, and no rays pointing at nothing.
  type HandRay = { ray: boolean };
  await expect.poll(async () => ((await st()).hands.right as unknown as HandRay).ray).toBe(false);
  for (const h of [(await st()).hands.left, (await st()).hands.right]) expect([h.balls, h.cone, h.label, (h as unknown as HandRay).ray]).toEqual([false, false, false, false]);
  // The left pinch, aimed at the floor ahead, teleports there.
  const at0 = (await vr(page)).standing!;
  await device(page, "const h = d.hands.left; h.position.set(-0.2, 1.2, -0.3); h.quaternion.set(-0.2588, 0, 0, 0.9659); h.updatePinchValue(1);");
  await page.waitForTimeout(300);
  await device(page, "d.hands.left.updatePinchValue(0);");
  await expect.poll(async () => Math.hypot((await vr(page)).standing!.at[0] - at0.at[0], (await vr(page)).standing!.at[1] - at0.at[1])).toBeGreaterThan(1000);
  // The palm-up pinch: the menu opens, and you stay where you are; again, it closes.
  const at1 = (await vr(page)).standing!;
  const menuGesture = async () => {
    await device(page, "d.hands.left.updateGestureButton('menu', 1);");
    await page.waitForTimeout(150);
    await device(page, "d.hands.left.updateGestureButton('menu', 0);");
  };
  await menuGesture();
  await expect.poll(async () => (await st()).menu).toBe(true);
  // Pointed at the open menu: the right hand's ray shows, to see what it points at.
  {
    const from = [0.1, 1.2, -0.1];
    const to = [0, 1.4, -0.55];
    const d = to.map((v, i) => v - from[i]);
    const l = Math.hypot(...d);
    const b = d.map((v) => v / l);
    const q = [b[1], -b[0], 0, 1 - b[2]];
    const ql = Math.hypot(...q);
    await device(page, `const h = d.hands.right; h.position.set(${from.join(",")}); h.quaternion.set(${q.map((v) => v / ql).join(",")});`);
    await expect.poll(async () => ((await st()).hands.right as unknown as { ray: boolean }).ray).toBe(true);
  }
  await page.waitForTimeout(200);
  expect((await vr(page)).standing!.at).toEqual(at1.at);
  await menuGesture();
  await expect.poll(async () => (await st()).menu).toBe(false);
  // A right thumb swipe to the right: a snap turn.
  const h0 = (await vr(page)).standing!.heading;
  await device(page, "d.hands.right.updateGestureButton('swipe-right', 1);");
  await page.waitForTimeout(150);
  await device(page, "d.hands.right.updateGestureButton('swipe-right', 0);");
  await expect.poll(async () => Math.abs((((await vr(page)).standing!.heading - h0 + 540) % 360) - 180)).toBeGreaterThan(10);
  // A fist is the grip; a pinch is not.
  await device(page, "d.hands.right.poseId = 'fist';");
  await expect.poll(async () => (await st()).hands.right.fist).toBe(true);
  await device(page, "d.hands.right.poseId = 'default'; d.hands.right.updatePinchValue(1);");
  await expect.poll(async () => (await st()).hands.right.fist).toBe(false);
  await device(page, "d.hands.right.updatePinchValue(0);");
  // The controllers picked up again: back to buttons, the hands' balls gone.
  await device(page, "d.primaryInputMode = 'controller';");
  await expect.poll(async () => (await st()).hands.right.bare || (await st()).hands.right.joints > 0).toBe(false);
  await hook(page, (h) => (h as unknown as { exitVr(): void }).exitVr());
});

test("a spoken pin left by someone before you: point at it, the trigger plays the recording; again stops it", async ({ page }) => {
  // Half a second of quiet as a WAV: a real recording to play.
  const rate = 8000;
  const n = rate / 2;
  const wav = Buffer.alloc(44 + n);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + n, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(n, 40);
  wav.fill(128, 44);
  const doc = (await savedDocument(page)) as Record<string, unknown>;
  doc.vr = { start: { at: [3000, 3000, 100], heading: 90 }, pins: [{ id: "pin-said", at: [3000, 5500, 100], tag: "note", text: "Window here", audio: `data:audio/wav;base64,${wav.toString("base64")}` }] };
  const text = JSON.stringify(doc);
  await page.evaluate((text) => localStorage.setItem("cocaide.document.v1", JSON.stringify({ text, savedText: text })), text);
  await page.reload();
  await waitForRebuild(page);
  type St = { audio: { at: string | null; playing: string | null }; said: string };
  const st = () => page.evaluate("window.__cocaideViewport.vrState()") as Promise<St>;
  await page.getByTestId("view-vr").click();
  await expect.poll(async () => (await vr(page)).active).toBe(true);
  // The right hand pointed at the pin's head.
  const w = (await page.evaluate(`window.__cocaideViewport.vrWorldOf([3000, 5500, 570])`)) as number[];
  const from = [0.3, 1.2, -0.3];
  const d = w.map((x, i) => x - from[i]);
  const l = Math.hypot(...d);
  const b = d.map((x) => x / l);
  const q = [b[1], -b[0], 0, 1 - b[2]];
  const ql = Math.hypot(...q);
  await device(page, `const c = d.controllers.right; c.position.set(${from.join(",")}); c.quaternion.set(${q.map((x) => x / ql).join(",")});`);
  await expect.poll(async () => (await st()).audio.at).toBe("pin-said");
  const pull = async () => {
    await device(page, "d.controllers.right.updateButtonValue('trigger', 1);");
    await page.waitForTimeout(200);
    await device(page, "d.controllers.right.updateButtonValue('trigger', 0);");
    await page.waitForTimeout(200);
  };
  await pull();
  await expect.poll(async () => (await st()).said).toContain("Window here");
  expect((await st()).audio.playing).toBe("pin-said");
  await pull();
  await expect.poll(async () => (await st()).audio.playing).toBeNull();
  expect((await st()).said).toBe("Stopped");
  // Pointed away: nothing to play, the trigger is the tool again.
  await device(page, "d.controllers.right.quaternion.set(-0.5, 0, 0, 0.866);");
  await expect.poll(async () => (await st()).audio.at).toBeNull();
  await hook(page, (h) => (h as unknown as { exitVr(): void }).exitVr());
});
