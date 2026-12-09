// Words in VR: a label that always faces you (a dimension's length, a pin's
// note), and the menu panel, both drawn on a canvas. Browser only.

import * as THREE from "three";
import { noteWidth, wrapText } from "./wrap";

/** A label facing you: `w` wide in the units of whatever holds it (its height follows the text). */
export function textSprite(text: string, w: number, opts: { bg?: string; fg?: string; size?: number } = {}): THREE.Sprite {
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const size = opts.size ?? 56;
  g.font = `600 ${size}px system-ui, sans-serif`;
  const lines = text.split("\n");
  const tw = Math.max(...lines.map((l) => g.measureText(l).width));
  c.width = Math.ceil(tw + size * 1.2);
  c.height = Math.ceil(lines.length * size * 1.25 + size * 0.6);
  g.fillStyle = opts.bg ?? "rgba(20,22,26,0.85)";
  g.beginPath();
  g.roundRect(0, 0, c.width, c.height, size * 0.5);
  g.fill();
  g.font = `600 ${size}px system-ui, sans-serif`;
  g.fillStyle = opts.fg ?? "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  lines.forEach((l, i) => g.fillText(l, c.width / 2, size * 0.3 + size * 1.25 * (i + 0.5)));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(w, (w * c.height) / c.width, 1);
  s.renderOrder = 30;
  return s;
}

/** VR's colours: measures amber, pointing and hover cyan, the dark glass everything floats on. */
export const VR_COLORS = { measure: "#ffc53d", hover: "#4fc3f7", glass: "rgba(16,18,24,0.9)", text: "#f4f6fa", dim: "#97a1ae", accent: "#2f81f7" };

/**
 * A card facing you: a number big (`value`), a few words small under it (`caption`, optional), on dark glass with a
 * coloured bar down its left. Its size is set by its writing, not its width: `unit` is how big a pixel of the canvas is
 * in whatever holds it (mm in the model, m in the room), so every card's writing is the same size.
 */
export function cardSprite(value: string, caption: string, accent: string, unit: number, opts: { wrap?: number } = {}): THREE.Sprite {
  const c = document.createElement("canvas");
  drawCard(c, value, caption, accent, opts.wrap);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(c.width * unit, c.height * unit, 1);
  s.renderOrder = 37;
  return s;
}

const CARD = { big: 64, small: 40, pad: 26, bar: 10, r: 22 };
const cardFonts = { value: `700 ${CARD.big}px system-ui, sans-serif`, caption: `500 ${CARD.small}px system-ui, sans-serif` };

/** The value's lines: wrapped to `wrap` pixels (at most four lines) when given, else one line. */
function cardLines(g: CanvasRenderingContext2D, value: string, wrap?: number): string[] {
  g.font = cardFonts.value;
  return wrap ? wrapText(value, wrap, (t) => g.measureText(t).width, 4) : [value];
}

/** The card's size in canvas pixels for this writing. */
function cardSize(g: CanvasRenderingContext2D, lines: string[], caption: string): { w: number; h: number } {
  g.font = cardFonts.value;
  const vw = Math.max(...lines.map((l) => g.measureText(l).width));
  g.font = cardFonts.caption;
  const cw = caption ? g.measureText(caption).width : 0;
  const { big, small, pad, bar } = CARD;
  return { w: Math.ceil(bar + pad * 2 + Math.max(vw, cw)), h: Math.ceil(pad * 1.5 + big + (lines.length - 1) * big * 1.15 + (caption ? small * 1.35 : 0)) };
}

/** Paint the card at (x, y) of a canvas already sized for it. */
function paintCard(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lines: string[], caption: string, accent: string): void {
  const { big, small, pad, bar, r } = CARD;
  g.fillStyle = VR_COLORS.glass;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
  g.strokeStyle = "rgba(255,255,255,0.10)";
  g.lineWidth = 2;
  g.stroke();
  // The bar: the card's colour, down its left edge.
  g.save();
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.clip();
  g.fillStyle = accent;
  g.fillRect(x, y, bar, h);
  g.restore();
  g.textBaseline = "alphabetic";
  g.font = cardFonts.value;
  g.fillStyle = VR_COLORS.text;
  lines.forEach((l, i) => g.fillText(l, x + bar + pad, y + pad * 0.75 + big * 0.86 + i * big * 1.15));
  if (caption) {
    g.font = cardFonts.caption;
    g.fillStyle = VR_COLORS.dim;
    g.fillText(caption, x + bar + pad, y + pad * 0.75 + big + (lines.length - 1) * big * 1.15 + small * 1.05);
  }
}

/** A card drawn on a canvas sized to it. */
function drawCard(c: HTMLCanvasElement, value: string, caption: string, accent: string, wrap?: number): void {
  const g = c.getContext("2d")!;
  const lines = cardLines(g, value, wrap);
  const { w, h } = cardSize(g, lines, caption);
  c.width = w;
  c.height = h;
  paintCard(g, 0, 0, w, h, lines, caption, accent);
}

/**
 * A card whose number changes every frame (the length while a measure is being drawn): one canvas, texture and sprite
 * kept and painted again only when the writing changes, so nothing new is made (or left for the GPU to hold) each
 * frame. The canvas is a fixed size; the card is drawn in its middle, the rest clear.
 */
export class LiveCard {
  readonly sprite: THREE.Sprite;
  private canvas = document.createElement("canvas");
  private tex: THREE.CanvasTexture;
  private text = "";

  constructor(
    private accent: string,
    unit: number,
    width = 720,
  ) {
    this.canvas.width = width;
    this.canvas.height = Math.ceil(CARD.pad * 1.5 + CARD.big);
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: false, transparent: true }));
    this.sprite.scale.set(this.canvas.width * unit, this.canvas.height * unit, 1);
    this.sprite.renderOrder = 37;
  }

  set(value: string): void {
    if (value === this.text) return;
    this.text = value;
    const g = this.canvas.getContext("2d")!;
    const lines = [value];
    const { w, h } = cardSize(g, lines, "");
    const cw = Math.min(w, this.canvas.width);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    paintCard(g, (this.canvas.width - cw) / 2, 0, cw, Math.min(h, this.canvas.height), lines, "", this.accent);
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    disposeSprite(this.sprite);
  }
}

/**
 * A pin's label: its kind (Note, Too tight...) on the pin's colour, and under it what was written, wrapped to a tidy
 * block and sized to it (a word or two on one line; a longer note a few lines; at most eight, then "…"). `unit` is how
 * big a pixel of the canvas is in whatever holds it, so every label's writing is the same size.
 */
export function pinSprite(kind: string, text: string, color: string, unit: number): THREE.Sprite {
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const head = 46;
  const body = 52;
  const pad = 26;
  const lineH = body * 1.22;
  const hf = `700 ${head}px system-ui, sans-serif`;
  const bf = `500 ${body}px system-ui, sans-serif`;
  g.font = bf;
  const measure = (t: string) => g.measureText(t).width;
  const note = text.trim();
  const lines = note ? wrapText(note, noteWidth(note, measure, lineH, 860, 300), measure, 8) : [];
  const bodyW = lines.length ? Math.max(...lines.map(measure)) : 0;
  g.font = hf;
  const headW = g.measureText(kind).width;
  c.width = Math.ceil(pad * 2 + Math.max(headW, bodyW));
  c.height = Math.ceil(pad * 2 + head * 1.1 + (lines.length ? pad * 0.4 + lines.length * lineH : 0));
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(0, 0, c.width, c.height, 24);
  g.fill();
  g.textBaseline = "alphabetic";
  g.font = hf;
  g.fillStyle = "#ffffff";
  g.fillText(kind, pad, pad + head * 0.85);
  if (lines.length) {
    // What was written: on a darker band, so a long note reads as its own block under the kind.
    const top = pad + head * 1.1 + pad * 0.2;
    g.fillStyle = "rgba(0,0,0,0.28)";
    g.beginPath();
    g.roundRect(pad * 0.5, top, c.width - pad, c.height - top - pad * 0.5, 16);
    g.fill();
    g.font = bf;
    g.fillStyle = "#ffffff";
    lines.forEach((l, i) => g.fillText(l, pad, top + pad * 0.2 + lineH * (i + 0.8)));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(c.width * unit, c.height * unit, 1);
  s.renderOrder = 30;
  s.userData.lines = lines.length;
  return s;
}

export function disposeSprite(s: THREE.Sprite): void {
  s.material.map?.dispose();
  s.material.dispose();
}

/**
 * Objects drawn for VR's notes (measures, pins, glows, cards) taken away for good: out of the scene, and their
 * geometry, materials and textures given back to the GPU (three keeps those until told, whatever the garbage collector
 * does). Only for objects that own what they are drawn with.
 */
export function discard(objs: Iterable<THREE.Object3D>): void {
  for (const root of objs) {
    root.removeFromParent();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if ((o as THREE.Sprite).isSprite) return disposeSprite(o as THREE.Sprite);
      m.geometry?.dispose();
      for (const mat of [m.material ?? []].flat() as THREE.Material[]) {
        (mat as THREE.MeshBasicMaterial).map?.dispose();
        mat.dispose();
      }
    });
  }
}

export interface PanelButton {
  id: string;
  label: string;
  /** Pressed (a tool in use, a switch that is on). */
  on?: boolean;
  /** Its box on the panel, 0–1 across and down. */
  x: number;
  y: number;
  w: number;
  h: number;
  color?: string;
}

/**
 * A button's writing made to fit its width: at its own size if it fits, else a little smaller (down to `min` px), else
 * cut short with "…". `font(px)` sets the size and gives back a measure of text at it. Pure apart from the measure.
 */
export function fitLabel(text: string, width: number, font: (px: number) => (t: string) => number, size = 29, min = 22): { text: string; px: number } {
  for (let px = size; px >= min; px--) if (font(px)(text) <= width) return { text, px };
  const measure = font(min);
  let t = text;
  while (t.length > 1 && measure(`${t}…`) > width) t = t.slice(0, -1);
  return { text: `${t.trimEnd()}…`, px: min };
}

/** A flat panel of buttons you point at: drawn on a canvas, hit by its uv. */
export class Panel {
  readonly mesh: THREE.Mesh;
  private canvas = document.createElement("canvas");
  private tex: THREE.CanvasTexture;
  buttons: PanelButton[] = [];
  hover: string | null = null;
  title = "";
  lines: string[] = [];
  /** A text box under the title (typing a note), with a caret at its end; null: none. */
  field: string | null = null;

  /** The panel is laid out on a 1024-wide page and drawn at this many canvas pixels to each of its pixels. */
  private static readonly SHARP = 1.5;

  constructor(widthM: number, heightM: number) {
    // 1536 pixels across: about what a headset shows of a half-metre panel at arm's length, so the writing is crisp.
    this.canvas.width = Math.round(1024 * Panel.SHARP);
    this.canvas.height = Math.round(((1024 * heightM) / widthM) * Panel.SHARP);
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthM, heightM), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false }));
    this.mesh.renderOrder = 40;
    this.mesh.name = "vr-menu";
  }

  draw(): void {
    const g = this.canvas.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(Panel.SHARP, 0, 0, Panel.SHARP, 0, 0);
    const W = this.canvas.width / Panel.SHARP;
    const H = this.canvas.height / Panel.SHARP;
    g.fillStyle = "rgba(16,18,24,0.95)";
    g.beginPath();
    g.roundRect(0, 0, W, H, 36);
    g.fill();
    g.strokeStyle = "rgba(255,255,255,0.10)";
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = "#f4f6fa";
    g.font = "700 38px system-ui, sans-serif";
    g.textBaseline = "middle";
    g.fillText(this.title, 36, 46);
    g.fillStyle = "rgba(255,255,255,0.08)";
    g.fillRect(36, 80, W - 72, 2);
    if (this.field !== null) {
      // The box, and the end of what is typed in it (the start runs off to the left, after "…").
      const [x, y, w, h] = [36, 96, W - 72, 64];
      g.fillStyle = "#0b0d12";
      g.beginPath();
      g.roundRect(x, y, w, h, 14);
      g.fill();
      g.strokeStyle = "#2f81f7";
      g.lineWidth = 3;
      g.stroke();
      g.font = "500 32px system-ui, sans-serif";
      g.fillStyle = this.field ? "#f4f6fa" : "#6b7480";
      let t = this.field || "Type your note…";
      const room = w - 40;
      if (this.field && g.measureText(t).width > room) {
        while (t.length > 1 && g.measureText(`…${t}`).width > room) t = t.slice(1);
        t = `…${t}`;
      }
      g.fillText(t, x + 18, y + h / 2 + 1);
      const cx = x + 18 + (this.field ? g.measureText(t).width + 4 : 0);
      g.fillStyle = "#4fc3f7";
      g.fillRect(cx, y + 14, 3, h - 28);
    }
    for (const b of this.buttons) {
      const [x, y, w, h] = [b.x * W, b.y * H, b.w * W, b.h * H];
      g.fillStyle = b.on ? (b.color ?? "#2f81f7") : this.hover === b.id ? "#303644" : "#222631";
      g.beginPath();
      g.roundRect(x, y, w, h, 18);
      g.fill();
      if (this.hover === b.id) {
        g.strokeStyle = "#4fc3f7";
        g.lineWidth = 4;
        g.stroke();
      }
      g.fillStyle = b.on ? "#fff" : "#dfe4ec";
      g.textAlign = "center";
      const fit = fitLabel(b.label, w - 20, (px) => {
        g.font = `${b.on ? 700 : 600} ${px}px system-ui, sans-serif`;
        return (t: string) => g.measureText(t).width;
      });
      g.font = `${b.on ? 700 : 600} ${fit.px}px system-ui, sans-serif`;
      g.fillText(fit.text, x + w / 2, y + h / 2 + 1);
      g.textAlign = "start";
    }
    g.fillStyle = "#8b95a3";
    g.font = "400 23px system-ui, sans-serif";
    this.lines.forEach((l, i) => g.fillText(fitLabel(l, W - 72, () => (t) => g.measureText(t).width, 23, 23).text, 36, H - 28 - (this.lines.length - 1 - i) * 32));
    this.tex.needsUpdate = true;
  }

  /** The button at a point of the panel (its uv). */
  at(uv: THREE.Vector2): PanelButton | null {
    const x = uv.x;
    const y = 1 - uv.y;
    return this.buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) ?? null;
  }
}
