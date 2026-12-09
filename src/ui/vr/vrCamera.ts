// The camera in VR: held in the right hand, a small dark body with a lens at
// the front and a hinged screen at the back showing what it sees (live, at a
// low resolution, the rule-of-thirds grid over it). The trigger takes the
// photo: drawn again at full size (2400 px on its long side, antialiased) from
// the lens, without the hands, rays, menu or labels (pins and measures only if
// asked), turned to an sRGB JPEG and kept in the browser's photos
// (src/ui/photos/store). The lens is a full-frame equivalent focal length
// (16–85 mm, the stick zooms), the frame 3:2, 16:9, square or 4:5 portrait;
// "Level" takes the roll out (the horizon level whatever the wrist does) and
// "Upright" keeps the camera level and shifts the frame instead of tilting it,
// as an architectural shift lens does, so walls stay vertical in the photo.

import * as THREE from "three";

export const LENSES = [16, 24, 35, 50] as const;
export const FOCAL_MIN = 14;
export const FOCAL_MAX = 85;
export const SHAPES = {
  "3:2": { w: 3, h: 2, label: "3:2" },
  "16:9": { w: 16, h: 9, label: "16:9" },
  "1:1": { w: 1, h: 1, label: "Square" },
  "4:5": { w: 4, h: 5, label: "Portrait 4:5" },
} as const;
export type Shape = keyof typeof SHAPES;
export type Level = "free" | "level" | "upright";
export const LEVEL_WORDS: Record<Level, string> = { free: "Free", level: "Level horizon", upright: "Upright walls" };

const rad = Math.PI / 180;
/** The camera's size against life. */
const SIZE = 1.6;

/** The vertical field of view (degrees) of a full-frame lens of `focal` mm on a frame of this shape: the frame's long side spans the sensor's 36 mm. */
export function lensFov(focal: number, shape: Shape): number {
  const { w, h } = SHAPES[shape];
  const long = 36;
  const sensorH = h >= w ? long : (long * h) / w;
  return (2 * Math.atan(sensorH / 2 / focal)) / rad;
}

/** Upright: how far the frame shifts up (in half-heights of the frame, ±1 at most) to look `pitch` degrees up with the camera level. */
export function uprightShift(pitch: number, vfov: number): number {
  const s = Math.tan(pitch * rad) / Math.tan((vfov / 2) * rad);
  return Math.max(-1, Math.min(1, s));
}

/** The photo's size in pixels: `long` on its long side. */
export function shotSize(shape: Shape, long = 2400): { width: number; height: number } {
  const { w, h } = SHAPES[shape];
  return w >= h ? { width: long, height: Math.round((long * h) / w) } : { width: Math.round((long * w) / h), height: long };
}

/** "24 mm · 3:2 · upright". */
export function lensText(focal: number, shape: Shape, level: Level): string {
  return `${Math.round(focal)} mm · ${SHAPES[shape].label}${level === "upright" ? " · upright" : level === "level" ? " · level" : ""}`;
}

const SRGB = new THREE.ShaderMaterial({
  uniforms: { tex: { value: null } },
  vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
  fragmentShader:
    "uniform sampler2D tex; varying vec2 vUv; void main() { vec3 c = clamp(texture2D(tex, vUv).rgb, 0.0, 1.0); gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0); }",
  depthTest: false,
  depthWrite: false,
});

/** Draw `scene` from `cam` into a target, with `hide` hidden and VR's own camera out of the way, then put things back. */
function drawInto(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, target: THREE.WebGLRenderTarget, hide: THREE.Object3D[], shadows: boolean): void {
  const was = hide.map((o) => o.visible);
  for (const o of hide) o.visible = false;
  const prev = renderer.getRenderTarget();
  const xr = renderer.xr.enabled;
  const auto = renderer.shadowMap.autoUpdate;
  renderer.xr.enabled = false;
  if (!shadows) renderer.shadowMap.autoUpdate = false;
  try {
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, cam);
  } finally {
    renderer.setRenderTarget(prev);
    renderer.xr.enabled = xr;
    renderer.shadowMap.autoUpdate = auto;
    hide.forEach((o, i) => (o.visible = was[i]));
  }
}

export class VrCamera {
  /** The body, held by the right hand (added to its grip). */
  readonly device = new THREE.Group();
  /** The lens: where the photo is drawn from. */
  readonly lens = new THREE.PerspectiveCamera(40, 1.5, 0.05, 2000);
  focal = 24;
  shape: Shape = "3:2";
  level: Level = "level";
  /** Pins and measures drawn in the photo. */
  notes = false;
  /** The next photo is a 360° panorama (from where you stand, all round) instead of through the lens. */
  pano = false;
  grid = true;
  private screen: THREE.Mesh;
  private screenMat: THREE.MeshBasicMaterial;
  private gridLines: THREE.LineSegments;
  private label: THREE.Mesh;
  private labelCanvas = document.createElement("canvas");
  private labelTex: THREE.CanvasTexture;
  private hinge = new THREE.Group();
  private preview: THREE.WebGLRenderTarget | null = null;
  private frameNo = 0;
  /** The screen holds the photo just taken until then (ms, page clock). */
  private reviewUntil = 0;
  private flashUntil = 0;
  private labelText = "";
  private audio: AudioContext | null = null;
  /** A photo is being drawn and saved. */
  busy = false;
  /** How big the model is shown against life (1 walking; ~1/15 as a dollhouse): the lens's near clip shrinks with it. */
  scale = 1;
  private glass: THREE.Mesh;

  constructor() {
    const dark = new THREE.MeshLambertMaterial({ color: 0x23262d });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.034), dark);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.074, 0.044), new THREE.MeshLambertMaterial({ color: 0x15171b }));
    grip.position.set(0.046, 0, -0.004);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.04, 28).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x15171b }));
    barrel.position.set(-0.008, 0, -0.035);
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.017, 28), new THREE.MeshBasicMaterial({ color: 0x0d2a3a }));
    glass.rotation.y = Math.PI;
    glass.position.set(-0.008, 0, -0.0552);
    this.glass = glass;
    const shutter = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.006, 20), new THREE.MeshLambertMaterial({ color: 0xc23b3b }));
    shutter.position.set(0.04, 0.038, -0.002);
    // The screen on a hinge at the body's top back edge, tilted up towards your eyes.
    this.screenMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.screenMat);
    this.gridLines = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(
        [1 / 3, 2 / 3].flatMap((k) => [new THREE.Vector3(k - 0.5, -0.5, 0), new THREE.Vector3(k - 0.5, 0.5, 0), new THREE.Vector3(-0.5, k - 0.5, 0), new THREE.Vector3(0.5, k - 0.5, 0)]),
      ),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 }),
    );
    this.gridLines.position.z = 0.0004;
    this.screen.add(this.gridLines);
    const bezel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x0b0c0f }));
    bezel.position.z = -0.0004;
    bezel.name = "bezel";
    this.screen.add(bezel);
    this.labelCanvas.width = 512;
    this.labelCanvas.height = 72;
    this.labelTex = new THREE.CanvasTexture(this.labelCanvas);
    this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.014), new THREE.MeshBasicMaterial({ map: this.labelTex, transparent: true, toneMapped: false }));
    this.hinge.position.set(0, 0.035, 0.017);
    this.hinge.rotation.x = -0.55;
    this.hinge.add(this.screen, this.label);
    this.device.add(body, grip, barrel, glass, shutter, this.hinge);
    // Held above the controller, as you would hold a camera in front of you; a bit bigger than life, so the screen reads.
    this.device.scale.setScalar(SIZE);
    this.device.position.set(0, 0.048, -0.03);
    this.device.name = "vr-camera";
    this.fitScreen();
  }

  /** The screen sized to the frame's shape (inside 98 × 66 mm), its label under it. */
  private fitScreen(): void {
    const { w, h } = SHAPES[this.shape];
    const k = Math.min(0.098 / w, 0.066 / h);
    const sw = w * k;
    const sh = h * k;
    this.screen.scale.set(sw, sh, 1);
    this.screen.position.set(0, sh / 2 + 0.004, 0.001);
    const bezel = this.screen.getObjectByName("bezel")!;
    bezel.scale.set(1 + 0.008 / sw, 1 + 0.008 / sh, 1);
    this.label.position.set(0, sh + 0.016, 0.001);
    this.preview?.dispose();
    this.preview = null;
  }

  setShape(s: Shape): void {
    this.shape = s;
    this.fitScreen();
  }

  /** The lens placed where the device points (from the grip's world matrix), by the level setting. */
  aim(grip: THREE.Object3D): void {
    grip.updateWorldMatrix(true, false);
    const m = grip.matrixWorld;
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(m);
    // From the lens glass itself (the device in the hand, or where it would be), so a small model lines up with it.
    this.device.updateMatrix();
    const pos = this.glass.position.clone().applyMatrix4(this.device.matrix).applyMatrix4(m);
    const { w, h } = SHAPES[this.shape];
    const lens = this.lens;
    lens.aspect = w / h;
    lens.fov = lensFov(this.focal, this.shape);
    lens.position.copy(pos);
    lens.near = Math.max(0.002, Math.min(0.05, 0.05 * this.scale));
    lens.far = lens.near * 40000;
    lens.clearViewOffset();
    const pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y))) / rad;
    if (this.level === "free" || Math.abs(pitch) > 85) lens.quaternion.setFromRotationMatrix(new THREE.Matrix4().extractRotation(m));
    else if (this.level === "level") {
      lens.up.set(0, 1, 0);
      lens.lookAt(pos.clone().add(fwd));
    } else {
      // Upright: level, looking the way the device does across the floor, the frame shifted up or down to where it points.
      // Pointed further up or down than the frame can shift (looking down into a dollhouse), it tilts the rest.
      const flat = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
      const s = uprightShift(pitch, lens.fov);
      const raw = Math.tan(pitch * rad) / Math.tan((lens.fov / 2) * rad);
      const tilt = Math.abs(raw) > 1 ? (pitch - Math.sign(raw) * (lens.fov / 2)) * rad : 0;
      const dir = flat.clone().multiplyScalar(Math.cos(tilt)).add(new THREE.Vector3(0, Math.sin(tilt), 0));
      lens.up.set(0, 1, 0);
      lens.lookAt(pos.clone().add(dir));
      const W = 1000 * lens.aspect;
      const H = 1000;
      lens.setViewOffset(W, H, 0, (-s * H) / 2, W, H);
    }
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld(true);
  }

  /** The screen redrawn (every other frame, at a low resolution; held still a moment after a photo). */
  drawPreview(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hide: THREE.Object3D[], count: number): void {
    const now = performance.now();
    this.gridLines.visible = this.grid;
    const text = `${lensText(this.focal, this.shape, this.level)} · ${count} photo${count === 1 ? "" : "s"}${this.busy ? " · saving…" : now < this.reviewUntil ? " · saved ✓" : ""}`;
    if (text !== this.labelText) this.drawLabel(text);
    if (now < this.flashUntil) {
      this.screenMat.map = null;
      this.screenMat.color.setHex(0xffffff);
      this.screenMat.needsUpdate = true;
      return;
    }
    if (now < this.reviewUntil && this.preview) return;
    if (this.frameNo++ % 2 && this.preview) return;
    const { w, h } = SHAPES[this.shape];
    const pw = w >= h ? 480 : Math.round((480 * w) / h);
    const ph = w >= h ? Math.round((480 * h) / w) : 480;
    if (!this.preview) {
      this.preview = new THREE.WebGLRenderTarget(pw, ph, { samples: 2 });
      this.screenMat.map = this.preview.texture;
      this.screenMat.color.setHex(0xffffff);
      this.screenMat.needsUpdate = true;
    }
    if (this.screenMat.map !== this.preview.texture) {
      this.screenMat.map = this.preview.texture;
      this.screenMat.needsUpdate = true;
    }
    drawInto(renderer, scene, this.lens, this.preview, [...hide, this.device], false);
  }

  private drawLabel(text: string): void {
    this.labelText = text;
    const c = this.labelCanvas;
    const g = c.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = "rgba(11,12,15,0.92)";
    g.beginPath();
    g.roundRect(0, 0, c.width, c.height, 18);
    g.fill();
    g.fillStyle = "#f4f6fa";
    g.font = "600 34px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, c.width / 2, c.height / 2 + 1);
    this.labelTex.needsUpdate = true;
  }

  /** The photo: drawn at full size from the lens, turned to sRGB, read back. RGBA rows bottom first. */
  async shoot(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hide: THREE.Object3D[]): Promise<{ pixels: Uint8Array; width: number; height: number }> {
    const { width, height } = shotSize(this.shape);
    const floatOk = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
    const linear = new THREE.WebGLRenderTarget(width, height, { samples: 4, type: floatOk ? THREE.HalfFloatType : THREE.UnsignedByteType });
    const out = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, depthBuffer: false });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), SRGB);
    const quadScene = new THREE.Scene();
    quadScene.add(quad);
    const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const clearAlpha = renderer.getClearAlpha();
    try {
      renderer.setClearAlpha(1);
      drawInto(renderer, scene, this.lens, linear, [...hide, this.device], true);
      SRGB.uniforms.tex.value = linear.texture;
      const prev = renderer.getRenderTarget();
      const xr = renderer.xr.enabled;
      const clip = renderer.clippingPlanes;
      renderer.xr.enabled = false;
      renderer.clippingPlanes = [];
      try {
        renderer.setRenderTarget(out);
        renderer.render(quadScene, flat);
      } finally {
        renderer.setRenderTarget(prev);
        renderer.xr.enabled = xr;
        renderer.clippingPlanes = clip;
      }
      const pixels = new Uint8Array(width * height * 4);
      try {
        await renderer.readRenderTargetPixelsAsync(out, 0, 0, width, height, pixels);
      } catch {
        renderer.readRenderTargetPixels(out, 0, 0, width, height, pixels);
      }
      return { pixels, width, height };
    } finally {
      renderer.setClearAlpha(clearAlpha);
      SRGB.uniforms.tex.value = null;
      linear.dispose();
      out.dispose();
      quad.geometry.dispose();
    }
  }

  /** The screen flashes white, then holds the photo a moment; a shutter's click. */
  flash(): void {
    const now = performance.now();
    this.flashUntil = now + 90;
    this.reviewUntil = now + 1400;
    this.click();
  }

  private click(): void {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.audio ??= new Ctx();
      const a = this.audio;
      if (a.state === "suspended") void a.resume();
      // Two short bursts of filtered noise: the shutter opening and closing.
      for (const [at, len, gain] of [
        [0, 0.035, 0.5],
        [0.07, 0.05, 0.35],
      ] as const) {
        const n = Math.ceil(a.sampleRate * len);
        const buf = a.createBuffer(1, n, a.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
        const src = a.createBufferSource();
        src.buffer = buf;
        const f = a.createBiquadFilter();
        f.type = "bandpass";
        f.frequency.value = 2400;
        f.Q.value = 0.8;
        const g = a.createGain();
        g.gain.value = gain;
        src.connect(f).connect(g).connect(a.destination);
        src.start(a.currentTime + at);
      }
    } catch {
      /* no sound: the flash says it */
    }
  }

  dispose(): void {
    this.preview?.dispose();
    this.preview = null;
    this.device.removeFromParent();
  }
}
