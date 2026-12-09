// VR's daylight: the sun where the site, date and time put it (casting shadows over the model wherever it is: walked,
// held or a dollhouse), the fill lights and the sky to suit, the day played through, and the Sun page's buttons
// (a month or a week on, an hour or a quarter, midsummer, sunrise...). Browser only (three.js); the sums are in
// src/geom/sun and ./vrSun.

import * as THREE from "three";
import type { VrSite, VrSun } from "../../doc/vr";
import { keyDate, shiftTime, sunDirection, sunPosition, sunriseSunset, sunTimeText, type SunTime } from "../../geom/sun";
import { lightFor, siteFor, startTime } from "./vrSun";

export class VrSunLight {
  /** The sun (casting shadows), a light from behind, and the fill: all in `group`, added to the scene by VR. */
  readonly sun = new THREE.DirectionalLight(0xffffff, 1.6);
  readonly back = new THREE.DirectionalLight(0xffffff, 0.6);
  readonly ambient = new THREE.AmbientLight(0xffffff, 0.9);
  readonly group = new THREE.Group();
  site: VrSite = { latitude: 35, longitude: 0, utcOffset: 0, north: 90 };
  siteGuessed = true;
  when: SunTime = { year: 2026, month: 6, day: 21, minutes: 720 };
  shadows = true;
  /** Playing the day: sun minutes per real second (0: still). */
  playing = 0;
  /** The model's box when VR started (mm, model axes): what the sun's shadows have to cover. */
  private modelBox = new THREE.Box3();
  /** Meshes made to cast and take shadows in VR, and how they were. */
  private shadowed: { mesh: THREE.Mesh; cast: boolean; receive: boolean }[] = [];
  private shadowMapWas = false;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.sun.name = "xr-sun";
    this.sun.position.set(30, 50, 20);
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.back.position.set(-25, 30, -40);
    this.group.add(this.sun, this.sun.target, this.back, this.ambient);
  }

  /** The sun as VR starts: the document's site (or a guess) and date and time (or now), shadows on, the model casting them. */
  start(doc: { site: VrSite | null; sun: VrSun | null }, model: THREE.Object3D, box: THREE.Box3, takers: THREE.Object3D[]): void {
    const offset = -new Date().getTimezoneOffset() / 60;
    let tz = "";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    } catch {
      tz = "";
    }
    const s = siteFor(doc.site, tz, offset);
    this.site = s.site;
    this.siteGuessed = s.guessed;
    this.when = startTime(doc.sun, new Date(), this.site.utcOffset);
    this.shadows = doc.sun?.shadows !== false;
    this.playing = 0;
    this.modelBox.copy(box);
    this.shadowMapWas = this.renderer.shadowMap.enabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.mark(model, takers);
    this.setShadows(this.shadows);
  }

  /** Every mesh of the model casts and takes shadows (edges and lines don't); `takers` (the ground) only take them. */
  mark(root: THREE.Object3D, takers: THREE.Object3D[] = []): void {
    const mark = (o: THREE.Object3D, cast: boolean) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || this.shadowed.some((x) => x.mesh === m)) return;
      this.shadowed.push({ mesh: m, cast: m.castShadow, receive: m.receiveShadow });
      m.castShadow = cast;
      m.receiveShadow = true;
    };
    root.traverse((o) => mark(o, true));
    for (const t of takers) mark(t, false);
  }

  /** Shadows on or off (the materials recompiled to suit). */
  setShadows(on: boolean): void {
    this.shadows = on;
    if (this.renderer.shadowMap.enabled !== on) {
      this.renderer.shadowMap.enabled = on;
      for (const { mesh } of this.shadowed) for (const mat of [mesh.material].flat()) mat.needsUpdate = true;
    }
    this.sun.castShadow = on;
  }

  /** Back as the desktop had it. */
  stop(): void {
    for (const { mesh, cast, receive } of this.shadowed) {
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
    }
    this.shadowed = [];
    this.playing = 0;
    this.setShadows(this.shadowMapWas);
    this.sun.castShadow = false;
  }

  /** The day played on by `dt` seconds (when it is playing): whether the time moved. */
  step(dt: number): boolean {
    if (!this.playing) return false;
    this.when = shiftTime(this.when, { minutes: this.playing * dt });
    return true;
  }

  /**
   * The sun where the site, date and time put it, over the model wherever it is now (`zup`: the model's frame in the
   * world): its light from that way, its shadow box over the model (longer when the sun is low), the sky and fill to suit.
   */
  update(zup: THREE.Object3D, scene: THREE.Scene): void {
    const p = sunPosition(this.site, this.when);
    const look = lightFor(p.elevation);
    const d = sunDirection(p.azimuth, Math.max(p.elevation, 0.5), this.site.north);
    zup.updateWorldMatrix(true, false);
    const box = this.modelBox.isEmpty() ? new THREE.Box3(new THREE.Vector3(-5000, -5000, 0), new THREE.Vector3(5000, 5000, 3000)) : this.modelBox;
    const centre = zup.localToWorld(box.getCenter(new THREE.Vector3()));
    const scale = new THREE.Vector3().setFromMatrixScale(zup.matrixWorld).x;
    const r = Math.max(0.5, (box.getSize(new THREE.Vector3()).length() / 2) * scale);
    const dir = new THREE.Vector3(...d).transformDirection(zup.matrixWorld);
    // A low sun throws long shadows: the box reaches further (up to three times the model's size).
    const reach = r * (1 + Math.min(2, 1 / Math.tan(Math.max(p.elevation, 5) * (Math.PI / 180)) / 2));
    const dist = r * 2 + 1;
    this.sun.position.copy(centre).addScaledVector(dir, dist);
    this.sun.target.position.copy(centre);
    const cam = this.sun.shadow.camera;
    if (cam.right !== reach || cam.far !== dist + reach) {
      cam.left = -reach;
      cam.right = reach;
      cam.top = reach;
      cam.bottom = -reach;
      cam.near = Math.max(0.05, dist - reach);
      cam.far = dist + reach;
      cam.updateProjectionMatrix();
    }
    this.sun.intensity = look.sun;
    this.sun.color.setHex(look.sunColor);
    this.sun.visible = look.sun > 0;
    this.ambient.intensity = look.ambient;
    this.back.intensity = look.back;
    if (scene.background instanceof THREE.Color) scene.background.setHex(look.sky);
  }

  /** Whether the sun is down (the sky dark): for a torch, and to say how to find the day. */
  get dark(): boolean {
    return sunPosition(this.site, this.when).elevation < -2;
  }

  /**
   * A button of the Sun page (its id after "sun:"), done: what to say, or null for nothing. Soft shading (ao) is VR's
   * own, not the sun's: left to the caller.
   */
  pick(what: string): string | null {
    const t = this.when;
    const step: Record<string, { minutes?: number; months?: number; days?: number }> = {
      "month-": { months: -1 },
      "month+": { months: 1 },
      "week-": { days: -7 },
      "week+": { days: 7 },
      "hour-": { minutes: -60 },
      "hour+": { minutes: 60 },
      "min-": { minutes: -15 },
      "min+": { minutes: 15 },
    };
    const to = (next: SunTime) => {
      this.when = next;
      return sunTimeText(next);
    };
    if (step[what]) return to(shiftTime(t, step[what]));
    if (what === "summer" || what === "winter" || what === "equinox") return to({ ...t, ...keyDate(t.year, this.site.latitude, what) });
    if (what === "now") return to(startTime(null, new Date(), this.site.utcOffset));
    if (what === "rise" || what === "set") {
      const rs = sunriseSunset(this.site, t);
      return rs ? to({ ...t, minutes: Math.round(what === "rise" ? rs.rise + 10 : rs.set - 10) }) : null;
    }
    if (what === "play") {
      // An hour of sun every two seconds.
      this.playing = this.playing ? 0 : 30;
      return this.playing ? "Playing the day: an hour every two seconds" : `Stopped at ${sunTimeText(this.when)}`;
    }
    if (what === "shadows") {
      this.setShadows(!this.shadows);
      return this.shadows ? "Shadows on" : "Shadows off (lighter on the headset)";
    }
    return null;
  }

  /** For tests: where the sun is and what it is doing; `zup` as for update. */
  state(zup: THREE.Object3D, scene: THREE.Scene) {
    const p = sunPosition(this.site, this.when);
    // The way the light comes from, in model axes (Z up), from where the light and its target are.
    const inv = new THREE.Matrix4().copy(zup.matrixWorld).invert();
    const from = this.sun.position.clone().applyMatrix4(inv).sub(this.sun.target.position.clone().applyMatrix4(inv)).normalize();
    return {
      when: sunTimeText(this.when),
      site: this.site,
      guessed: this.siteGuessed,
      azimuth: Math.round(p.azimuth * 10) / 10,
      elevation: Math.round(p.elevation * 10) / 10,
      from: from.toArray().map((v) => Math.round(v * 1000) / 1000),
      shadows: this.shadows,
      shadowMap: this.renderer.shadowMap.enabled,
      /** The shadow map has been drawn (the sun cast shadows in a frame). */
      drawnShadow: !!this.sun.shadow.map,
      casting: this.shadowed.filter((x) => x.mesh.castShadow).length,
      on: this.sun.visible,
      intensity: Math.round(this.sun.intensity * 100) / 100,
      sky: (scene.background as THREE.Color | null)?.getHex?.() ?? null,
      playing: this.playing,
    };
  }
}
