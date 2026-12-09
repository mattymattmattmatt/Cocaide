// The VR walkthrough (WebXR, immersive-vr): the model at 1:1 around you, the
// floor where your feet are, standing where the document says to start
// (Settings > VR > Set the start point, else in front of the model, facing it).
//
//   Left hand:  trigger: aim the arc, let go to teleport (onto floors only, any
//               level); stick: walk (Settings > VR); X: the menu; Y: back to
//               the start.
//   Right hand: trigger: the tool in use (the menu picks it): Teleport, Measure
//               (point to point; it snaps to corners and edges unless that's
//               switched off), Pin (a note where you point: "too tight here"),
//               Move (the trigger picks pieces of furniture, green, and lets
//               them go: a group; on the ring's knobs it turns them 10° a
//               click, or sweep a knob round); stick: snap turn, or
//               turn what you carry; up and down, a lift (down to sit on
//               a sofa at its height; a teleport puts you back on the
//               floor); A: undo; B: roof off.
//   Either grip: in Move, carry what is picked (or the piece you point at), put it
//               down where you let go.
//               Camera: the right hand holds a camera, its screen showing what
//               it sees; the trigger takes a photo (kept in the browser's
//               photos), the stick up and down zooms.
//   Bare hands (hand tracking, src/ui/vr/hands.ts): a pinch is the trigger, a
//               fist the grip, the left palm turned up and pinched opens the
//               menu, a right thumb swipe turns you.
//   Menu: tools, snapping, the pin's kind, roof, back to the start, the
//   dollhouse (the model small in front of you, to hold like a part: grip to
//   pick it up, both grips to turn and size it; point at a floor in it and
//   let go of the trigger to stand there), the next pin, undo, leave VR.
//
// Pins and moved furniture are proposals: they are handed to the document
// when you leave VR (src/doc/vr.ts), drawn on the desktop as notes and onion
// skin, and accepted (a Move feature) or rejected there.
//
// The viewport hands over its renderer, scene and model group. While you are
// in VR the model is held by a rig that turns it Y-up and scales it to metres
// (the view itself is Z-up, in mm); everything else in the scene is put away
// and comes back as it was when you leave.

import * as THREE from "three";
import { niceName, PIN_AUDIO_MAX, PIN_COLORS, PIN_WORDS, type PinTag, type VrMove, type VrMeasure, type VrNotes, type VrPin, type VrSite, type VrStart, type VrSun, type VrView, type VrFinish, freeViewName } from "../../doc/vr";
import { appearanceKey, finishLight, sameAppearance, type Appearance } from "../../appearance";
import { sunTimeText } from "../../geom/sun";
import { btn, cameraPage, finishPage, gotoPage, settingsPage, VR_FINISHES, keysPage, NOTE_MAX, showPage, sunButtonLabel, sunPage, typeKey, type MenuPage, type Typing } from "./vrMenus";
import { VrSunLight } from "./sunLight";
import { canRecord, clock, VOICE_MAX_S, VoiceNote } from "./voiceNote";
import { shootPano, withPanoXmp } from "./pano";
import { MAP_SIZE, planRect, WristMap, type PlanRect } from "./wristMap";
import { setVrPrefs } from "./vrPrefs";
import { addHandMesh, handAsController, handMeshShown, HandView } from "./hands";
import { dropDrawCopy, hideInCopy, makeDrawCopy, type DrawCopy } from "./drawCopy";
import type { Vec3 } from "../../doc/types";
import type { RebuildView } from "../../worker/protocol";
import { centreOf, itemOfFace, itemOfMove, itemsOf, itemTriangles, itemUvs, type VrItem } from "./items";
import { cardSprite, discard, disposeSprite, LiveCard, Panel, pinSprite, textSprite, VR_COLORS } from "./vrText";
import { scaledAbout, scaleText, startScale, twoHandPose, type HeldPose } from "./inspect";
import { VR_QUALITY, type VrPrefs } from "./vrPrefs";
import { RayIndex } from "./rayIndex";
import { faceCard, faceName, mm, pairCard, type FaceCard } from "./vrMeasure";
import { closestOnTriangle, meshClosest, primitives } from "../evaluate/meshDistance";
import type { FaceInfo } from "../../kernel/topology";
import { FOCAL_MAX, FOCAL_MIN, lensText, VrCamera, type Level, type Shape } from "./vrCamera";
import { pixelsToJpeg, savePhoto } from "../photos/store";
import { VrAo, type AoSource } from "./vrAo";
import { SolidSurfaces } from "./solidSurfaces";

const LOOK_KEY = "cocaide.vr.look";

export interface XrHost {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  model: THREE.Group;
  /** The desktop frame, drawn again when you come out. */
  render(): void;
  prefs(): VrPrefs;
  start(): VrStart | null;
  /** The view on screen (its faces and mesh) and the mesh drawing it. */
  view(): RebuildView | null;
  mesh(): THREE.Mesh | null;
  /** Hides these faces of the model's mesh (and their edges); null shows everything again. */
  hideFaces(faces: number[] | null): void;
  /** The document's pins and moves so far. */
  notes(): VrNotes;
  /** Told when VR starts and ends. */
  onChange(inVr: boolean): void;
  /** What was added in VR (pins, and moves on top of the document's), when you leave. */
  onDone(notes: Partial<VrNotes>): void;
  /** A part (the Model tab): it can be held and inspected. */
  canInspect?(): boolean;
  /** Start by holding it (a part with no start point to stand at); else walk through it. */
  startInspecting?(): boolean;
  /** The document's site (for the sun) and the date and time VR starts at. */
  sun?(): { site: VrSite | null; sun: VrSun | null };
  /** The project's name, for the photos taken. */
  project?(): string;
}

export type VrTool = "teleport" | "measure" | "pin" | "move" | "camera" | "finish";

/** A model point (mm, Z up) as the rig's child sees it (m, Y up). */
export const toXr = (p: [number, number, number]) => new THREE.Vector3(p[0] / 1000, p[2] / 1000, -p[1] / 1000);

/**
 * Where the rig goes so that `start` is under your feet (the reference space's origin) and you face its heading:
 * its turn about Y and its position.
 */
export function rigFor(start: VrStart): { rotY: number; position: THREE.Vector3 } {
  const rotY = ((90 - start.heading) * Math.PI) / 180;
  const p = toXr(start.at).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
  return { rotY, position: p.multiplyScalar(-1) };
}

/** A start in front of the model's bounding box (3 m south of it, on its lowest level), facing north. */
export function defaultStart(box: THREE.Box3): VrStart {
  if (box.isEmpty()) return { at: [0, -3000, 0], heading: 90 };
  return { at: [(box.min.x + box.max.x) / 2, box.min.y - 3000, box.min.z], heading: 90 };
}

/** A length as a dimension reads: "2,350 mm" (and metres past 1 m: "2,350 mm (2.35 m)"). */
export function lengthText(mm: number): string {
  const r = Math.round(mm);
  const s = r.toLocaleString("en-AU");
  return r >= 1000 ? `${s} mm (${(r / 1000).toFixed(2)} m)` : `${s} mm`;
}

/** The point of a triangle a measure snaps to near p: a corner within 60 mm, else the nearest point of an edge within 40 mm, else p (other reaches: a part held small or large). */
export function snapPoint(p: Vec3, tri: [Vec3, Vec3, Vec3], reach: { corner: number; edge: number } = { corner: 60, edge: 40 }): { at: Vec3; kind: "corner" | "edge" | "surface" } {
  const d = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  let best: Vec3 | null = null;
  let bd = reach.corner;
  for (const v of tri) if (d(p, v) < bd) [best, bd] = [v, d(p, v)];
  if (best) return { at: [...best] as Vec3, kind: "corner" };
  bd = reach.edge;
  for (let i = 0; i < 3; i++) {
    const a = tri[i];
    const b = tri[(i + 1) % 3];
    const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
    if (!l2) continue;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l2));
    const q: Vec3 = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
    if (d(p, q) < bd) [best, bd] = [q, d(p, q)];
  }
  return best ? { at: best, kind: "edge" } : { at: p, kind: "surface" };
}

const UP = new THREE.Vector3(0, 1, 0);
/**
 * A finish drawn over a surface: pushed back from the eye exactly as the model's own faces are (Viewport: factor 1,
 * units 1), so the black edges, drawn unpushed, stay in front of it. The faces under it aren't drawn (VR's copy of the
 * model leaves them out, see hide), so nothing at its depth flickers against it. Without a copy (a model of one look)
 * the faces are drawn and it goes a hair nearer than them instead.
 */
const FINISH_OVER = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 } as const;
const FINISH_OVER_NO_COPY = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 0.5, depthFunc: THREE.LessEqualDepth } as const;
const BUTTONS = { trigger: 0, squeeze: 1, stick: 3, a: 4, b: 5 } as const;
const stamp = () => new Date().toISOString().slice(0, 19);
let nextId = 0;
const newId = (p: string) => `${p}_${Date.now().toString(36)}${(nextId++).toString(36)}`;

interface Controller {
  grip: THREE.Group;
  ray: THREE.Line;
  arc: THREE.Line;
  hand: "left" | "right";
  hint?: THREE.Sprite;
  /** The hand's own little model (hidden while it holds the camera). */
  knob?: THREE.Mesh;
  /** The hand as tracked without a controller: its space (joints, three.js keeps them), drawn as balls. */
  handSpace?: THREE.Group;
  handView?: HandView;
  /** Tracked as a bare hand right now (not a controller). */
  bare?: boolean;
  /** The input this slot follows now (three.js gives one slot to each input the session reports). */
  source?: XRInputSource;
  /** The input that works this hand: a hand and a controller both reported for one side (the controller put down, a
   * Quest still tracking it), the hand works it and the controller's slot is put away. */
  active?: boolean;
}
interface Measure {
  a: Vec3;
  b: Vec3;
  objs: THREE.Object3D[];
  /** A Faces measure: its headline ("Hole Ø12", "Gap 245 mm"). */
  text?: string;
}
interface Placed {
  item: VrItem;
  /** Turned about its middle (degrees), then moved (mm): in total, and as the document had it. */
  move: Vec3;
  turn: number;
  base: { move: Vec3; turn: number };
  centre: Vec3;
  ghost: THREE.Mesh;
}
type Undo = { kind: "pin"; id: string } | { kind: "measure" } | { kind: "move"; was: Map<string, { move: Vec3; turn: number }> } | { kind: "finish"; key: string; was: Finished | null };
/** A finish on an item in VR: its look, and whether it was tried on this visit (to go to the document) or kept from before. */
type Finished = { item: VrItem; look: Appearance; fresh: boolean; skin: THREE.Mesh | null };
/** Each selected piece's move and turn when a drag or a turn began. */
type Starts = Map<string, { move: Vec3; turn: number }>;
const SELECTED = 0x30a46c;
/** A turn handle's step (degrees). */
/** How far below your feet walking looks for a floor to come down to (m), and the most it drops a frame. */
const FALL_REACH = 6;
const FALL_STEP = 0.12;
/** The right stick up and down lifts you like a lift: how fast at full tilt (m/s), and how far down and up it goes (m). */
const LIFT_SPEED = 0.6;
const LIFT_MIN = -1.4;
const LIFT_MAX = 3;
/** How long (s) the right stick must be held up or down before it lifts: a quick flick, or one on the way to a turn, doesn't. */
const LIFT_DELAY = 0.25;
const TURN_STEP = 10;

/** The line drawn while a measure is started: kept and moved, not made again each frame. */
interface LiveDim {
  line: THREE.Line;
  dot: THREE.Mesh;
  card: LiveCard;
}
const liveObjs = (l: LiveDim): THREE.Object3D[] => [l.line, l.dot, l.card.sprite];

/** How long a message stays up: long enough to read (about 18 characters a second after a glance), 1.8–7 s. */
export const toastMs = (text: string): number => Math.min(7000, Math.max(1800, 900 + text.length * 55));

/**
 * A sloping measure's parts, under its length: across (level) and up or down (plumb), when it is neither: "↔ 1,200 mm
 * · ↕ 820 mm". Empty for one that is level or plumb (within a centimetre).
 */
export function splitCaption(a: Vec3, b: Vec3): string {
  const across = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const up = Math.abs(b[2] - a[2]);
  return across > 10 && up > 10 ? `↔ ${mm(across)} · ↕ ${mm(up)}` : "";
}

export class XrWalk {
  private session: XRSession | null = null;
  private rig = new THREE.Group();
  private zup = new THREE.Group();
  /** Pins, measures and carried furniture: in the model's own frame (mm, Z up), on the rig. */
  private notesGroup = new THREE.Group();
  private lights = new THREE.Group();
  private ground: THREE.Mesh;
  private put: { obj: THREE.Object3D; visible: boolean }[] = [];
  private background: THREE.Scene["background"] = null;
  private hemiAt = new THREE.Vector3();
  private controllers: Controller[] = [];
  private target: THREE.Mesh;
  private aiming: { hand: "left" | "right" } | null = null;
  private hit: THREE.Vector3 | null = null;
  private turned = { left: false, right: false };
  private roofOff = false;
  private pressed = new Set<string>();
  private last = 0;
  private toast: THREE.Sprite | null = null;
  /** What the toast last said (for tests). */
  private said = "";
  private toastUntil = 0;
  /** When the Sun page was last redrawn while the day plays (page clock, ms). */
  private sunDrawn = 0;
  /** This frame's meeting of the right ray and the menu (see frame). */
  private menuAt: THREE.Intersection | null = null;
  private menuRay = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1), 0, 5);
  private startNow: VrStart = { at: [0, 0, 0], heading: 90 };
  private culled: THREE.Object3D[] = [];
  /** What VR draws of the model: its triangles sorted by look (./drawCopy). */
  private draw: DrawCopy | null = null;
  /** The model's triangles in a tree for rays (src/ui/vr/rayIndex), built once a view; the triangles hidden in VR skipped. */
  private rays: { view: RebuildView; index: RayIndex; skip: Uint8Array; faceOf: Int32Array } | null = null;
  // Tools.
  tool: VrTool = "teleport";
  snap = true;
  /** Measure: point to point (snapping), or faces (a face's size; two faces' gap, centres, closest points, angle). */
  measureMode: "points" | "faces" = "points";
  /** Faces: the first face picked, waiting for a second (its measure is the last one). */
  private faceFirst: { index: number; face: FaceInfo; at: Vec3 } | null = null;
  /** Faces: the face the ray is on now, lit up, with a label saying what it is (or what it is to the first). */
  private faceHover: { index: number; objs: THREE.Object3D[]; label: THREE.Sprite; text: string } | null = null;
  pinTag: PinTag = "note";
  private items: VrItem[] = [];
  private placed = new Map<string, Placed>();
  /** The pieces picked (green): moved together by a grip, turned together by the handles. */
  private selected = new Set<string>();
  /** Carrying the selection with a grip: where the ray met the floor they stand on, and each piece's place then. */
  private carry: { key: string; hand: "left" | "right"; grab: Vec3; height: number; starts: Starts } | null = null;
  /** Turning the selection by a handle: the trigger held on it. */
  private turning: { hand: "left" | "right"; dir: 1 | -1; a0: number; centre: Vec3; starts: Starts; by: number; swept: boolean } | null = null;
  /** The turn handles round the selection (in the model's frame): a ring on the floor and a knob each way. */
  private gizmo = new THREE.Group();
  /** Show / hide: what is hidden in VR (components in an assembly, bodies in a part), and the menu's page of it. */
  private hiddenGroups = new Set<string>();
  private page: "main" | "show" | "keys" | "sun" | "camera" | "goto" | "finish" | "settings" = "main";
  /** The Finish tool: the swatch group shown, the finish the trigger puts on (null: takes one off), what is finished. */
  private finishGroup = 0;
  private finishLook: Appearance | null = VR_FINISHES[0].swatches[0].appearance;
  private finished = new Map<string, Finished>();
  /** A spoken note being recorded on the keyboard, and when its clock was last drawn. */
  private voice: VoiceNote | null = null;
  /** The floor plan on the left wrist, the model's square in plan, whether you are looking at it, and where the right ray meets it. */
  private map = new WristMap();
  private planBox: PlanRect | null = null;
  private mapLooking = false;
  private mapAt: THREE.Intersection | null = null;
  /** The spoken pin the right hand points at (its id), to play with the trigger; and the note playing now. */
  private audioAt: string | null = null;
  /** The left wrist turned toward your eyes (worked out each frame with the plan). */
  private wristUp = false;
  private playing: { id: string; audio: HTMLAudioElement } | null = null;
  /** The label made bigger while pointed at (put back as it was when the hand moves off). */
  private audioLabel: THREE.Object3D | null = null;
  private voiceDrawn = 0;
  private lookMats = new Map<string, THREE.MeshStandardMaterial>();
  private gotoPageNo = 0;
  /** Places saved in this visit (Go to > Save this spot): to the document when you leave. */
  private newViews: VrView[] = [];
  /** The camera (the Camera tool): held in the right hand; the photos taken this visit. */
  private cam = new VrCamera();
  private photosTaken = 0;
  private lastPhoto: { width: number; height: number; caption: string; bytes: number } | null = null;
  /** The daylight: the sun (casting shadows) where the site, date and time put it, the fill, the sky (./sunLight). */
  private light: VrSunLight;
  private torch: THREE.SpotLight;
  /** The torch's glass, on the left hand while it is on. */
  private torchLens: THREE.Mesh;
  /** Soft shading: an occlusion field from what is shown, read by the materials (src/ui/vr/vrAo.ts). */
  private ao = new VrAo(
    () => this.aoSources(),
    () => this.aoMaterials(),
  );
  /** The model's surfaces drawn whatever the desktop's display style (a lines style would leave only edges). */
  private solid = new SolidSurfaces();
  /** The lawn's height in the model's frame (mm): the ground the soft shading darkens towards. */
  private aoGround = 0;
  /** Typing a note's words (the menu shows a keyboard): the pin, what is typed so far, shift for the next letter. */
  private typing: Typing | null = null;
  private showPage = 0;
  private greenMat = new THREE.MeshLambertMaterial({ color: SELECTED, emissive: SELECTED, emissiveIntensity: 0.35 });
  private pins: VrPin[] = [];
  private pinObjs = new Map<string, THREE.Object3D[]>();
  private measures: Measure[] = [];
  /** A measure started: its first point, and the line to where you point now (made once, moved each frame). */
  /** Measuring points, before the first click: how high the point aimed at is above the floor under it. */
  private heightCard: LiveCard | null = null;
  private heightKey = "";
  /** What is drawn of the measures kept in the document from earlier visits. */
  private keptMeasures: THREE.Object3D[] = [];
  private measuring: { a: Vec3; marker: THREE.Object3D; live: LiveDim | null; pressedAt: number } | null = null;
  private undo: Undo[] = [];
  private pinCursor = -1;
  private menu: Panel;
  private menuOpen = false;
  private dollhouse: { rot: number; pos: THREE.Vector3; lift: number } | null = null;
  private vignette: THREE.Mesh;
  private pointer: THREE.Mesh;
  /** Where the right hand's ray meets the menu: a small ball on the panel, drawn over it. */
  private menuDot: THREE.Mesh;
  // Inspecting a part (src/ui/vr/inspect): held in the air, turned and scaled, instead of walked through.
  private inspecting = false;
  /** What holds the model: moved, turned and scaled while inspecting; as it is (nothing) while walking. */
  private hold = new THREE.Group();
  /** The floor while inspecting: a lawn and a metre grid at your feet (the model's own floor is wherever it is held). */
  private floor = new THREE.Group();
  private needsPlace = false;
  /** Each hand holding the part: where the part is from the hand. */
  private grabs: Partial<Record<"left" | "right", THREE.Matrix4>> = {};
  /** Both hands holding: where they gripped, and the part's pose then. */
  private two: { a0: THREE.Vector3; b0: THREE.Vector3; from: HeldPose } | null = null;
  private spin = false;
  /** Coming down off something, a frame at a time, until the floor is under you. */
  private falling = false;
  /** How far the right stick has lifted you (m, up positive; down to sit on a sofa at its real height), till you teleport. */
  private lift = 0;
  /** The right stick is lifting you now (when it lets go, how far is said). */
  private lifting = false;
  /** How long (s) the right stick has been held up or down (it lifts once this reaches LIFT_DELAY). */
  private liftHold = 0;

  constructor(private host: XrHost) {
    this.zup.rotation.x = -Math.PI / 2;
    this.zup.scale.setScalar(0.001);
    this.zup.add(this.notesGroup);
    this.hold.add(this.zup);
    this.rig.add(this.hold);
    const lawn = new THREE.Mesh(new THREE.CircleGeometry(400, 64).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x8aa66a }));
    lawn.name = "xr-floor";
    const grid = new THREE.GridHelper(20, 20, 0x3f5a2f, 0x55703f);
    grid.position.y = 0.002;
    this.floor.add(lawn, grid);
    this.rig.name = "xr-rig";
    this.light = new VrSunLight(host.renderer);
    // A torch for the dark: a spotlight from the left hand, where it points (switched on the Sun page).
    this.torch = new THREE.SpotLight(0xfff1dc, 30, 0, 0.42, 0.55, 1.2);
    this.torch.name = "xr-torch";
    this.torch.visible = false;
    this.torchLens = new THREE.Mesh(new THREE.CircleGeometry(0.012, 20), new THREE.MeshBasicMaterial({ color: 0xfff6e0 }));
    // In the room, not the hand: a photo leaves the hands out, but not the light they shine.
    this.lights.add(this.torch, this.torch.target);
    this.lights.add(this.light.group);
    this.ground = new THREE.Mesh(new THREE.CircleGeometry(400000, 64), new THREE.MeshLambertMaterial({ color: 0x8aa66a }));
    this.ground.name = "xr-ground";
    this.target = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.24, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4fc3f7, transparent: true, opacity: 0.9, depthTest: false }));
    this.target.visible = false;
    this.target.renderOrder = 10;
    this.menu = new Panel(0.5, 0.42);
    this.vignette = new THREE.Mesh(new THREE.RingGeometry(0.09, 0.6, 48), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthTest: false, side: THREE.DoubleSide }));
    this.vignette.renderOrder = 50;
    this.vignette.visible = false;
    // Where a tool's ray meets the model: a small dot (the snapped point when measuring).
    this.pointer = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffc53d, depthTest: false }));
    this.pointer.renderOrder = 35;
    this.menuDot = new THREE.Mesh(new THREE.SphereGeometry(0.007, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
    this.menuDot.renderOrder = 46;
    this.menuDot.visible = false;
    this.pointer.visible = false;
  }

  get active() {
    return !!this.session;
  }

  async enter(): Promise<void> {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr || this.session) return;
    const session = await xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"] });
    const { renderer, scene, model } = this.host;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local-floor");
    // How finely to draw (Settings > VR > Picture): set before the session's layer is made.
    const quality = VR_QUALITY[this.host.prefs().quality ?? "standard"];
    renderer.xr.setFramebufferScaleFactor(quality.scale);
    await renderer.xr.setSession(session);
    renderer.xr.setFoveation(quality.foveation);
    this.session = session;
    // The scene as VR wants it: the model on the rig, the rest put away, a sky, a lawn, daylight.
    const box = new THREE.Box3().setFromObject(model);
    this.put = scene.children.map((obj) => ({ obj, visible: obj.visible }));
    for (const { obj } of this.put) obj.visible = false;
    for (const l of this.put) if ((l.obj as THREE.Light).isLight) l.obj.visible = l.visible;
    const hemi = scene.children.find((o) => (o as THREE.HemisphereLight).isHemisphereLight);
    if (hemi) {
      this.hemiAt.copy(hemi.position);
      hemi.position.set(0, 1, 0);
    }
    this.zup.add(model);
    model.visible = true;
    // Held before VR draws its copy, so the way out gives the desktop its own visibility back.
    this.solid.hold(this.host.mesh(), false);
    this.buildDraw();
    // Standing inside the model, a mesh's bounding sphere can miss you (and the whole house be culled when you
    // look up): nothing in the model is culled while you are in it; the scene is small enough not to need it.
    this.culled = [];
    model.traverse((o) => {
      if (o.frustumCulled) {
        o.frustumCulled = false;
        this.culled.push(o);
      }
    });
    this.ground.position.set(0, 0, box.isEmpty() ? -5 : box.min.z - 5);
    scene.add(this.rig, this.lights, this.target, this.vignette, this.pointer, this.menuDot);
    this.background = scene.background;
    scene.background = new THREE.Color(0xbfd9ef);
    this.light.start(this.host.sun?.() ?? { site: null, sun: null }, model, box, [this.ground, ...this.floor.children]);
    this.startNow = this.host.start() ?? defaultStart(box);
    this.planBox = box.isEmpty() ? null : planRect([box.min.x, box.min.y], [box.max.x, box.max.y]);
    if (this.host.startInspecting?.()) this.toInspect(false);
    else this.toWalk(false);
    // What can be picked up, and what was moved and pinned before (drawn where they were proposed).
    this.items = itemsOf(this.host.view());
    const notes = this.host.notes();
    for (const p of notes.pins) this.drawPin(p);
    // Measures kept from earlier visits: drawn as they were (taken away at the desk, not here).
    for (const m of notes.measures) this.keptMeasures.push(...this.dimension(m.a, m.b, m.text ? { value: m.text, caption: "" } : undefined));
    for (const m of notes.moves) {
      const it = itemOfMove(this.items, m);
      if (it) this.place(it, m.move, m.turn ?? 0, { move: m.move, turn: m.turn ?? 0 }, m.centre);
    }
    // Finishes proposed before: shown on what they finish.
    for (const f of notes.finishes) {
      const it = itemOfMove(this.items, f);
      if (it) this.setFinish(it, { item: it, look: f.look, fresh: false, skin: null });
    }
    this.applyHidden();
    // Soft shading, as last chosen (on the first time).
    this.aoGround = box.isEmpty() ? -5 : box.min.z - 5;
    let lookAo = true;
    try {
      lookAo = (JSON.parse(localStorage.getItem(LOOK_KEY) ?? "{}") as { ao?: boolean }).ao ?? true;
    } catch {
      /* on */
    }
    this.ao.setOn(lookAo);
    this.ao.start();
    this.addControllers();
    session.addEventListener("end", () => this.leave());
    this.last = performance.now();
    renderer.setAnimationLoop(() => this.frame());
    this.host.onChange(true);
    this.say(this.inspecting ? "Grip to hold it · both grips: turn it, stretch to size it · A: true size" : this.light.dark ? "Welcome: it's night at the site now · X, then Sun, for another time of day or a torch" : "Welcome: X for the menu");
  }

  exit(): void {
    void this.session?.end();
  }

  private leave(): void {
    const { renderer, scene, model } = this.host;
    renderer.setAnimationLoop(null);
    renderer.xr.enabled = false;
    renderer.clippingPlanes = [];
    this.roofOff = false;
    // What was added in VR goes to the document: new pins, and each moved piece's move on top of what it had.
    const moves: VrMove[] = [];
    for (const p of this.placed.values()) {
      const dm: Vec3 = [p.move[0] - p.base.move[0], p.move[1] - p.base.move[1], p.move[2] - p.base.move[2]];
      const dt = p.turn - p.base.turn;
      if (Math.hypot(...dm) < 1 && Math.abs(dt) < 0.01) continue;
      const it = p.item;
      moves.push({ id: newId("move"), body: it.partBody ?? it.body, ...(it.partBody !== undefined ? { component: it.body } : {}), move: dm.map((v) => Math.round(v)) as Vec3, ...(dt ? { turn: Math.round(dt * 10) / 10 } : {}), centre: p.centre.map((v) => Math.round(v)) as Vec3, made: stamp() });
    }
    // A recording still going when you leave: thrown away (it can't finish in time to be kept).
    this.voice?.cancel();
    this.voice = null;
    this.stopPlaying();
    this.audioAt = null;
    this.audioLabel = null;
    // A note still being typed when you leave: its words kept on its pin.
    if (this.typing) {
      const t = this.typing;
      const p = this.pins.find((x) => x.id === t.pin);
      if (p && t.text.trim()) p.text = t.text.trim();
      this.typing = null;
    }
    const pins = this.pins;
    // The measures taken (points and faces), kept for the desk.
    // The finishes tried on, each body's last.
    const finishes: VrFinish[] = [...this.finished.values()]
      .filter((f) => f.fresh)
      .map(({ item: it, look }) => ({ id: newId("finish"), body: it.partBody ?? it.body, ...(it.partBody !== undefined ? { component: it.body } : {}), look, centre: centreOf(it).map((v) => Math.round(v)) as Vec3, made: stamp() }));
    const measures: VrMeasure[] = this.measures.map((m) => ({ id: newId("measure"), a: m.a.map((v) => Math.round(v)) as Vec3, b: m.b.map((v) => Math.round(v)) as Vec3, ...(m.text ? { text: m.text } : {}), made: stamp() }));
    for (const c of this.controllers) {
      c.grip.removeFromParent();
      c.arc.removeFromParent();
      c.handSpace?.removeFromParent();
      c.handView?.dispose();
      if (c.hint) disposeSprite(c.hint);
    }
    this.controllers = [];
    this.cam.dispose();
    this.torch.visible = false;
    this.torchLens.removeFromParent();
    if (this.tool === "camera") this.tool = "teleport";
    this.clearNotes();
    this.hide(null);
    this.dropDraw();
    // After what could ask for another build (showing everything again).
    this.ao.stop();
    this.solid.release();
    this.rays = null;
    this.light.stop();
    scene.add(model);
    for (const o of this.culled) o.frustumCulled = true;
    this.culled = [];
    this.zup.remove(this.ground);
    this.rig.remove(this.floor);
    this.inspecting = false;
    this.grabs = {};
    this.two = null;
    this.spin = false;
    this.hold.position.set(0, 0, 0);
    this.hold.quaternion.identity();
    this.hold.scale.setScalar(1);
    scene.remove(this.rig, this.lights, this.target, this.vignette, this.pointer, this.menuDot);
    this.menu.mesh.removeFromParent();
    this.map.group.removeFromParent();
    this.map.group.visible = false;
    this.mapAt = null;
    this.menuOpen = false;
    this.dollhouse = null;
    this.rig.scale.setScalar(1);
    if (this.toast) scene.remove(this.toast);
    for (const { obj, visible } of this.put) obj.visible = visible;
    const hemi = scene.children.find((o) => (o as THREE.HemisphereLight).isHemisphereLight);
    if (hemi) hemi.position.copy(this.hemiAt);
    scene.background = this.background;
    this.session = null;
    this.host.onChange(false);
    const views = this.newViews;
    this.newViews = [];
    if (pins.length || moves.length || measures.length || views.length || finishes.length) this.host.onDone({ pins, moves, measures, views, finishes });
    this.host.render();
  }

  /** Everything drawn for notes, gone (leaving VR). */
  private clearNotes(): void {
    for (const p of this.placed.values()) {
      p.ghost.geometry.dispose();
      for (const c of p.ghost.children) (c as THREE.LineSegments).geometry?.dispose();
      p.ghost.removeFromParent();
    }
    this.placed.clear();
    for (const f of this.finished.values()) if (f.skin) this.dropSkin(f);
    this.finished.clear();
    for (const m of this.lookMats.values()) m.dispose();
    this.lookMats.clear();
    for (const objs of this.pinObjs.values()) discard(objs);
    this.pinObjs.clear();
    for (const m of this.measures) discard(m.objs);
    this.measures = [];
    discard(this.keptMeasures);
    this.keptMeasures = [];
    if (this.heightCard) {
      this.heightCard.sprite.removeFromParent();
      this.heightCard.dispose();
      this.heightCard = null;
      this.heightKey = "";
    }
    if (this.measuring) this.dropMeasuring();
    this.measuring = null;
    this.faceFirst = null;
    this.clearFaceHover();
    this.pins = [];
    this.undo = [];
    this.carry = null;
    this.turning = null;
    this.selected.clear();
    this.hiddenGroups.clear();
    this.placeGizmo();
  }

  /** The rig placed so the start is under your feet, facing its way. */
  private goStart(): void {
    this.leaveDollhouse();
    this.lift = 0;
    const { rotY, position } = rigFor(this.startNow);
    this.rig.rotation.set(0, rotY, 0);
    this.rig.position.copy(position);
  }

  private addControllers(): void {
    const { renderer, scene } = this.host;
    // Four slots: a Quest can report both hands and both controllers at once (the controllers put down).
    for (let i = 0; i < 4; i++) {
      const grip = renderer.xr.getController(i);
      const ray = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
      ray.scale.z = 0.6;
      const arc = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x4fc3f7 }));
      arc.frustumCulled = false;
      arc.visible = false;
      const knob = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.06, 12).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x2a2d33 }));
      grip.add(ray, knob);
      // The same input as a bare hand: three.js keeps its joints in this space.
      const handSpace = renderer.xr.getHand(i);
      const handView = new HandView();
      scene.add(grip, arc, handSpace, handView.mesh);
      const c: Controller = { grip, ray, arc, knob, hand: i === 0 ? "left" : "right", handSpace, handView };
      // The hand drawn as a hand (a skinned mesh on its joints); balls only until it has loaded.
      addHandMesh(handSpace);
      grip.addEventListener("connected", (e) => {
        const src = (e as unknown as { data: XRInputSource }).data;
        c.source = src;
        if (src.handedness === "left" || src.handedness === "right") c.hand = src.handedness;
        this.hintFor(c);
      });
      grip.addEventListener("disconnected", () => {
        c.source = undefined;
        c.active = false;
      });
      this.controllers.push(c);
      this.hintFor(c);
    }
  }

  /** A word above the hand: what its trigger does now. */
  private hintFor(c: Controller): void {
    if (c.hint) {
      c.hint.removeFromParent();
      disposeSprite(c.hint);
      c.hint = undefined;
    }
    // Bare hands go without (their gestures are in the menu's lines and the README); and none if switched off.
    if (c.bare || this.host.prefs().hints === false) return;
    const tool = this.tool === "pin" ? "Pin a note" : this.tool === "measure" ? `Measure ${this.measureMode}` : this.tool === "camera" ? "Trigger: photo · stick ↕ zoom" : this.tool[0].toUpperCase() + this.tool.slice(1);
    const words = this.inspecting
      ? c.hand === "left"
        ? "Grip holds · X menu"
        : this.menuOpen
          ? "Point and click"
          : `${tool} · A undo · B 1:1`
      : c.hand === "left"
        ? "Teleport · X menu"
        : this.menuOpen
          ? "Point and click"
          : `${tool} · A undo`;
    c.hint = cardSprite(words, "", c.hand === "left" ? VR_COLORS.hover : VR_COLORS.measure, 0.00022);
    // Holding the camera, the words go under the hand, clear of its screen.
    c.hint.position.set(0, this.tool === "camera" && c.hand === "right" ? -0.045 : 0.05, 0.02);
    c.grip.add(c.hint);
  }

  private controller(hand: "left" | "right"): Controller | undefined {
    return this.controllers.find((c) => c.active && c.hand === hand) ?? this.controllers.find((c) => c.hand === hand && !c.source) ?? this.controllers.find((c) => c.hand === hand);
  }

  /**
   * Which slot works each hand this frame: the one whose input is in the session, a tracked hand before a controller of
   * the same side. The others are put away (their ray, cone, label and hand drawn nowhere).
   */
  private pickActive(): void {
    const live = new Set(this.session ? [...this.session.inputSources] : []);
    for (const side of ["left", "right"] as const) {
      const mine = this.controllers.filter((c) => c.source && live.has(c.source) && c.source.handedness === side);
      const pick = mine.find((c) => !!c.source!.hand) ?? mine[0];
      for (const c of mine) c.active = c === pick;
    }
    for (const c of this.controllers) {
      if (c.source && !live.has(c.source)) c.active = false;
      if (!c.active) {
        c.ray.visible = false;
        if (c.knob) c.knob.visible = false;
        if (c.hint) c.hint.visible = false;
        c.arc.visible = false;
        if (c.handView?.joints) c.handView.update(null);
      } else {
        c.ray.visible = true;
        // The left hand's label makes way for the plan on that wrist (and whenever that wrist is turned to you).
        if (c.hint) c.hint.visible = !(c.hand === "left" && (this.map.group.visible || this.wristUp));
      }
    }
  }

  /** What the plan and the hand-held menu go on: the left controller, or the wrist of a bare left hand. */
  private leftMount(): THREE.Object3D | null {
    const left = this.controller("left");
    if (!left) return null;
    const wrist = left.bare ? (left.handSpace as (THREE.Group & { joints?: Record<string, THREE.Object3D> }) | undefined)?.joints?.wrist : undefined;
    return wrist ?? left.grip;
  }

  /** What else rays land on besides the model (whose triangles go through the ray tree): what was moved, the handles, the lawn unless `noGround`. */
  private targets(noGround = false): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const p of this.placed.values()) if (p.ghost.visible) out.push(p.ghost);
    return noGround ? out : [...out, this.inspecting ? this.floor.children[0] : this.ground];
  }

  /** The ray tree for the view on screen (built when the view changes). */
  private rayTree(): { index: RayIndex; skip: Uint8Array; faceOf: Int32Array } | null {
    const view = this.host.view();
    if (!view?.mesh) return null;
    if (this.rays?.view !== view) {
      const index = new RayIndex(view.mesh.positions, view.mesh.indices);
      // Each triangle's face, for the Faces measure.
      const faceOf = new Int32Array(index.triangles).fill(-1);
      view.mesh.faceRanges.forEach((r, f) => faceOf.fill(f, r.start / 3, (r.start + r.count) / 3));
      this.rays = { view, index, skip: new Uint8Array(index.triangles), faceOf };
      this.markHidden(this.hiddenNow);
    }
    return this.rays;
  }

  /** The nearest thing a ray (world, unit direction) meets within `far` (m): the model, through its tree, or anything else. */
  private rayHit(o: THREE.Vector3, d: THREE.Vector3, far: number, noGround = false, near = 0): THREE.Intersection | null {
    let best: THREE.Intersection | null = null;
    const m = this.host.mesh();
    const tree = m ? this.rayTree() : null;
    if (m && tree) {
      m.updateWorldMatrix(true, false);
      const inv = new THREE.Matrix4().copy(m.matrixWorld).invert();
      const lo = o.clone().applyMatrix4(inv);
      const le = o.clone().addScaledVector(d, far).applyMatrix4(inv);
      const ld = le.clone().sub(lo);
      const h = tree.index.cast([lo.x, lo.y, lo.z], [ld.x, ld.y, ld.z], 1, tree.skip);
      if (h && h.t * far >= near) {
        const I = this.rays!.view.mesh!.indices;
        const face = { a: I[h.tri * 3], b: I[h.tri * 3 + 1], c: I[h.tri * 3 + 2], normal: new THREE.Vector3(...h.normal), materialIndex: 0 };
        best = { distance: h.t * far, point: o.clone().addScaledVector(d, h.t * far), object: m, face, faceIndex: h.tri } as THREE.Intersection;
      }
    }
    const others = this.targets(noGround);
    if (others.length) {
      const ray = new THREE.Raycaster(o, d, near, best ? best.distance : far);
      const h = ray.intersectObjects(others, false)[0];
      if (h && (!best || h.distance < best.distance)) best = h;
    }
    return best;
  }

  /** A controller's straight ray into the model: the nearest hit. */
  private cast(c: Controller, noGround = false): THREE.Intersection | null {
    const o = new THREE.Vector3().setFromMatrixPosition(c.grip.matrixWorld);
    const d = new THREE.Vector3(0, 0, -1).transformDirection(c.grip.matrixWorld);
    return this.rayHit(o, d, 60, noGround, 0.01);
  }

  /** A world point in the model's frame (mm, Z up). */
  private toModel(p: THREE.Vector3): Vec3 {
    const q = this.zup.worldToLocal(p.clone());
    return [q.x, q.y, q.z];
  }

  /** The teleport arc from a controller: a throw under gravity, and the floor it lands on (null: not a floor). */
  private aim(c: Controller): THREE.Vector3[] {
    const o = new THREE.Vector3().setFromMatrixPosition(c.grip.matrixWorld);
    const d = new THREE.Vector3(0, 0, -1).transformDirection(c.grip.matrixWorld);
    const small = !!this.dollhouse;
    // In the dollhouse, a straight ray: the model is small and close.
    const v = d.multiplyScalar(small ? 40 : 7);
    const g = small ? 0 : 9.8;
    const pts = [o.clone()];
    this.hit = null;
    let p = o.clone();
    for (let k = 0; k < 60; k++) {
      const dt = 0.03;
      const q = p.clone().add(v.clone().multiplyScalar(dt));
      v.y -= g * dt;
      const seg = q.clone().sub(p);
      const h = this.rayHit(p, seg.clone().normalize(), seg.length(), small);
      if (h) {
        pts.push(h.point.clone());
        const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : UP;
        // Level, met coming down (whichever way its triangles wind): a floor or a top. Met going up, it is the underside
        // of something (a wall cabinet, a shelf), not somewhere to stand.
        if (Math.abs(n.dot(UP)) > 0.7 && seg.y < 0 && (small || h.point.y < o.y + 0.5)) this.hit = h.point.clone();
        break;
      }
      pts.push(q);
      p = q;
    }
    return pts;
  }

  private teleport(): void {
    const t = this.hit;
    if (!t) return;
    // A teleport stands you on the floor pointed at again, however far the right stick had lifted you.
    this.lift = 0;
    if (this.dollhouse) {
      // From the dollhouse: stand at the spot pointed at, full size, facing the way the model faces you now (however
      // it has been turned in your hands).
      const at = this.toModel(t);
      const yaw = this.heldYaw();
      this.leaveDollhouse();
      this.rig.rotation.set(0, yaw, 0);
      this.rig.updateMatrixWorld(true);
      const head = this.head();
      const p = toXr(at).applyAxisAngle(UP, yaw);
      this.rig.position.set(head.x - p.x, -p.y, head.z - p.z);
      this.say("Full size");
      return;
    }
    const head = this.head();
    // The world moves so the spot is under your head, its floor where your feet are.
    this.rig.position.add(new THREE.Vector3(head.x - t.x, -t.y, head.z - t.z));
  }

  /** The way the head faces, about the vertical (radians, 0 = -Z). */
  private headYaw(): number {
    const cam = this.host.renderer.xr.getCamera();
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    return Math.atan2(-f.x, -f.z);
  }

  private head(): THREE.Vector3 {
    const cam = this.host.renderer.xr.getCamera();
    return new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
  }

  private pulse(hand: "left" | "right", v = 0.4, ms = 40): void {
    const src = this.session ? [...this.session.inputSources].find((s) => s.handedness === hand) : undefined;
    const act = (src?.gamepad as unknown as { hapticActuators?: { pulse(v: number, ms: number): void }[] } | undefined)?.hapticActuators?.[0];
    act?.pulse(v, ms);
  }

  /** A word in front of you for a moment ("Roof off"). */
  private say(text: string): void {
    this.said = text;
    if (this.toast) {
      this.host.scene.remove(this.toast);
      disposeSprite(this.toast);
    }
    // Wrapped to a block about 0.65 m wide (a comfortable glance at 1.1 m), and up long enough to read.
    this.toast = cardSprite(text, "", VR_COLORS.hover, 0.0005, { wrap: 1300 });
    this.host.scene.add(this.toast);
    this.toastUntil = performance.now() + toastMs(text);
  }

  private setRoof(off: boolean, quiet = false): void {
    this.roofOff = off;
    this.host.renderer.clippingPlanes = off ? [this.roofPlane()] : [];
    if (!quiet) this.say(off ? "Roof off" : "Roof on");
  }
  /**
   * Where the roof is cut: the cut height above the floor you stand on; in the dollhouse, that far above the start's
   * floor in the model, wherever it is held and however it is turned.
   */
  private roofPlane(): THREE.Plane {
    const cut = this.host.prefs().cutAbove;
    if (!this.dollhouse) return new THREE.Plane(new THREE.Vector3(0, -1, 0), cut / 1000);
    this.zup.updateWorldMatrix(true, false);
    const up = new THREE.Vector3(0, 0, 1).transformDirection(this.zup.matrixWorld);
    const at = this.zup.localToWorld(new THREE.Vector3(this.startNow.at[0], this.startNow.at[1], this.startNow.at[2] + cut));
    return new THREE.Plane().setFromNormalAndCoplanarPoint(up.negate(), at);
  }

  // ------------------------------------------------------------------ furniture

  /** An item moved (in total) and turned about its middle: its copy drawn there, the original hidden. */
  private place(item: VrItem, move: Vec3, turn: number, base?: { move: Vec3; turn: number }, centre?: Vec3): Placed {
    let p = this.placed.get(item.key);
    if (!p) {
      const view = this.host.view()!;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(itemTriangles(view, item), 3));
      // A mesh part's texture coordinates, so its copy keeps its texture.
      const uv = itemUvs(view, item);
      if (uv) g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      g.computeVertexNormals();
      // Each face in the colour the model draws it (a chair's frame and its cushion), in runs of one material.
      const { materials, groups } = this.materialsOf(item);
      for (const gr of groups) g.addGroup(gr.start, gr.count, gr.index);
      const ghost = new THREE.Mesh(g, materials);
      // Its edges in black, as the model draws them (a mesh part, a .glb model, has none drawn: only its texture).
      if (!item.faces.some((f) => view.faces[f]?.mesh)) {
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), new THREE.LineBasicMaterial({ color: 0x1d1e20 }));
        edges.raycast = () => {};
        ghost.add(edges);
      }
      ghost.matrixAutoUpdate = false;
      ghost.frustumCulled = false;
      ghost.userData.item = item.key;
      this.notesGroup.add(ghost);
      p = { item, move: [0, 0, 0], turn: 0, base: base ?? { move: [0, 0, 0], turn: 0 }, centre: centre ?? centreOf(item), ghost };
      this.placed.set(item.key, p);
      // A finish tried on it before it moved: on its copy now, the skin gone.
      if (this.finished.has(item.key)) this.drawFinish(item);
    }
    p.move = move;
    p.turn = turn;
    const c = new THREE.Vector3(...p.centre);
    p.ghost.matrix
      .makeTranslation(c.x + move[0], c.y + move[1], c.z + move[2])
      .multiply(new THREE.Matrix4().makeRotationZ((turn * Math.PI) / 180))
      .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    p.ghost.matrixWorldNeedsUpdate = true;
    this.ao.dirty();
    return p;
  }

  /**
   * The materials the model draws an item's faces with, and the runs of its copy's points (as itemTriangles lays them
   * out, face after face) each drawn with one of them.
   */
  private materialsOf(item: VrItem): { materials: THREE.Material[]; groups: { start: number; count: number; index: number }[] } {
    const mesh = this.host.mesh();
    const view = this.host.view();
    const mats = mesh ? [mesh.material].flat() : [];
    const materials = mats.length ? mats : [new THREE.MeshLambertMaterial({ color: 0x999999 })];
    const groups: { start: number; count: number; index: number }[] = [];
    let at = 0;
    for (const i of item.faces) {
      const r = view?.mesh?.faceRanges[i];
      if (!r) continue;
      const g = mesh?.geometry.groups.find((gr) => r.start >= gr.start && r.start < gr.start + gr.count);
      const index = Math.min(g?.materialIndex ?? 0, materials.length - 1);
      const last = groups[groups.length - 1];
      if (last && last.index === index && last.start + last.count === at) last.count += r.count;
      else groups.push({ start: at, count: r.count, index });
      at += r.count;
    }
    return { materials, groups };
  }

  private applyHidden(): void {
    // The model's own drawing of what was moved (its copy is drawn instead), and everything hidden from the list.
    const faces = [...this.placed.values()].flatMap((p) => p.item.faces);
    for (const it of this.items) if (this.hiddenGroups.has(it.body)) faces.push(...it.faces);
    for (const p of this.placed.values()) p.ghost.visible = !this.hiddenGroups.has(p.item.body);
    for (const f of this.finished.values()) if (f.skin) f.skin.visible = !this.hiddenGroups.has(f.item.body);
    this.hide(faces.length ? faces : null);
  }

  /** What the show / hide list lists: the components of an assembly, or the bodies of a part, by name. */
  private showList(): string[] {
    return [...new Set(this.items.map((it) => it.body))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  private toggleShown(name: string): void {
    if (this.hiddenGroups.has(name)) this.hiddenGroups.delete(name);
    else this.hiddenGroups.add(name);
    // Something hidden can't stay picked.
    for (const k of [...this.selected]) if (this.hiddenGroups.has(this.placed.get(k)?.item.body ?? "")) this.selected.delete(k);
    this.applyHidden();
    this.paintSelection();
    this.placeGizmo();
  }

  // ------------------------------------------------------------------ finishes

  /** How many finishes were tried on this visit. */
  private freshFinishes(): number {
    return [...this.finished.values()].filter((f) => f.fresh).length;
  }

  /** The material a finish is drawn with (one for each look, kept for the visit). */
  private lookMaterial(look: Appearance, over: boolean): THREE.MeshStandardMaterial {
    const covers = over && !!this.draw;
    const key = `${appearanceKey(look)}|${over ? (covers ? 2 : 1) : 0}`;
    let m = this.lookMats.get(key);
    if (!m) {
      const l = finishLight(look.finish);
      m = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.color), roughness: l.roughness, metalness: l.metalness, ...(over ? (covers ? FINISH_OVER : FINISH_OVER_NO_COPY) : {}) });
      this.lookMats.set(key, m);
    }
    return m;
  }

  /** The trigger with the Finish tool: what the ray hits takes the finish (or, taking finishes off, loses the one it was given). */
  private finishAt(c: Controller, hand: "left" | "right"): void {
    const it = this.itemAt(this.cast(c, true), true);
    if (!it) return void this.say("Point at a wall, a floor or a piece");
    const was = this.finished.get(it.key) ?? null;
    const look = this.finishLook;
    if (!look) {
      if (!was) return void this.say("No finish on that to take off");
      this.setFinish(it, null);
    } else {
      if (was && sameAppearance(was.look, look)) return void this.say("Already that finish");
      this.setFinish(it, { item: it, look, fresh: true, skin: null });
    }
    this.undo.push({ kind: "finish", key: it.key, was: was ? { ...was, skin: null } : null });
    this.pulse(hand, 0.3, 20);
    this.layoutMenuIfOpen();
    const name = niceName(it.partBody ?? it.body);
    this.say(look ? `${name}: ${VR_FINISHES.flatMap((g) => g.swatches).find((w) => sameAppearance(w.appearance, look))?.name ?? look.color}` : `${name}: as it was`);
  }

  /**
   * An item drawn with a finish (null: as the model draws it). A piece moved in VR has its copy drawn in it; anything
   * else gets a skin over its faces, drawn just in front of them, so rays, measures and teleporting still go to the
   * model's own faces under it.
   */
  private setFinish(it: VrItem, f: Finished | null): void {
    const old = this.finished.get(it.key);
    if (old?.skin) this.dropSkin(old);
    if (f) this.finished.set(it.key, { ...f, skin: null });
    else this.finished.delete(it.key);
    this.drawFinish(it);
    // A finish taken off: its faces drawn again.
    if (!f) this.hide(this.hiddenNow);
  }

  /** An item's finish drawn as things stand: on its moved copy if it has one, else as a skin. */
  private drawFinish(it: VrItem): void {
    const f = this.finished.get(it.key);
    const p = this.placed.get(it.key);
    if (p) {
      if (p.ghost.userData.base === undefined) p.ghost.userData.base = p.ghost.userData.own ?? p.ghost.material;
      p.ghost.userData.own = f ? this.lookMaterial(f.look, false) : p.ghost.userData.base;
      this.paintSelection();
    }
    if (!f) return;
    if (f.skin) this.dropSkin(f);
    if (p) return;
    const view = this.host.view();
    if (!view?.mesh) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(itemTriangles(view, it), 3));
    g.computeVertexNormals();
    const skin = new THREE.Mesh(g, this.lookMaterial(f.look, true));
    skin.raycast = () => {};
    skin.receiveShadow = true;
    skin.visible = !this.hiddenGroups.has(it.body);
    skin.name = "vr-finish";
    this.notesGroup.add(skin);
    f.skin = skin;
    this.hide(this.hiddenNow);
  }

  private dropSkin(f: Finished): void {
    f.skin?.removeFromParent();
    f.skin?.geometry.dispose();
    f.skin = null;
  }

  /** The menu drawn again if it is open (what a page says changed). */
  private layoutMenuIfOpen(): void {
    if (this.menuOpen) this.layoutMenu();
  }

  /** The movable item a ray hits (the model's own mesh, or a moved copy); any item, movable or not, with `any`. */
  private itemAt(h: THREE.Intersection | null, any = false): VrItem | null {
    if (!h) return null;
    if (h.object.userData.item) return this.placed.get(h.object.userData.item as string)?.item ?? null;
    if (h.object !== this.host.mesh() || h.faceIndex === undefined || h.faceIndex === null) return null;
    const view = this.host.view();
    if (!view?.mesh) return null;
    const tri = h.faceIndex * 3;
    const face = view.mesh.faceRanges.findIndex((r) => tri >= r.start && tri < r.start + r.count);
    const it = face >= 0 ? itemOfFace(this.items, face) : null;
    return it && (any || it.movable) ? it : null;
  }

  // Picking: the trigger on a piece selects it (green) or, selected, lets it go; the selection is a group.
  private toggleSelect(hand: "left" | "right"): void {
    const c = this.controller(hand);
    if (!c) return;
    const h = this.cast(c, true);
    const it = this.itemAt(h);
    if (!it) return void this.say(this.selected.size ? (h ? "Only furniture moves · click a green piece to let it go" : "Point at a piece of furniture") : h ? "Only furniture moves" : "Point at a piece of furniture");
    if (this.selected.has(it.key)) this.selected.delete(it.key);
    else {
      if (!this.placed.has(it.key)) {
        this.place(it, [0, 0, 0], 0);
        this.applyHidden();
      }
      this.selected.add(it.key);
    }
    this.paintSelection();
    this.placeGizmo();
    this.pulse(hand, 0.4, 25);
    const n = this.selected.size;
    this.say(n ? `${n === 1 ? niceName([...this.selected].map((k) => this.placed.get(k)!.item).map((i) => i.partBody ?? i.body)[0]) : `${n} pieces`} selected · grip moves · handles turn ${TURN_STEP}°` : "Nothing selected");
  }

  /** The selected pieces drawn green; the others as they are. */
  private paintSelection(): void {
    for (const [key, p] of this.placed) {
      if (p.ghost.userData.own === undefined) p.ghost.userData.own = p.ghost.material;
      p.ghost.material = this.selected.has(key) ? this.greenMat : (p.ghost.userData.own as THREE.Material);
    }
  }

  private starts(): Starts {
    const out: Starts = new Map();
    for (const k of this.selected) {
      const p = this.placed.get(k);
      if (p) out.set(k, { move: [...p.move] as Vec3, turn: p.turn });
    }
    return out;
  }

  /** The selection's middle now, and the floor it stands on (the lowest of its pieces), in the model's frame. */
  private selectionFrame(): { centre: Vec3; floor: number; reach: number } | null {
    const ps = [...this.selected].map((k) => this.placed.get(k)).filter((p): p is Placed => !!p);
    if (!ps.length) return null;
    const at = ps.map((p) => [p.centre[0] + p.move[0], p.centre[1] + p.move[1]]);
    const centre: Vec3 = [at.reduce((a, q) => a + q[0], 0) / at.length, at.reduce((a, q) => a + q[1], 0) / at.length, 0];
    const floor = Math.min(...ps.map((p) => p.item.min[2] + p.move[2]));
    centre[2] = floor;
    const reach = Math.max(...ps.map((p, i) => Math.hypot(at[i][0] - centre[0], at[i][1] - centre[1]) + Math.hypot(p.item.max[0] - p.item.min[0], p.item.max[1] - p.item.min[1]) / 2));
    return { centre, floor, reach };
  }

  /** The turn handles put round the selection: a ring on its floor and a knob each way, on the sides you see. */
  private placeGizmo(): void {
    for (const o of [...this.gizmo.children]) {
      o.removeFromParent();
      if ((o as THREE.Sprite).isSprite) disposeSprite(o as THREE.Sprite);
      else (o as THREE.Mesh).geometry?.dispose();
    }
    const f = this.selectionFrame();
    if (!f) {
      this.gizmo.removeFromParent();
      return;
    }
    const r = f.reach + 150;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 10, 8, 96), new THREE.MeshBasicMaterial({ color: SELECTED, transparent: true, opacity: 0.8, depthTest: false }));
    ring.renderOrder = 30;
    this.gizmo.add(ring);
    // The knobs square to where you look from, so both are in front of you.
    const head = this.toModel(this.head());
    const look = Math.atan2(head[1] - f.centre[1], head[0] - f.centre[0]);
    for (const dir of [1, -1] as const) {
      const a = look - dir * (Math.PI / 2.6);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(70, 16, 12), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: SELECTED, emissiveIntensity: 0.6, depthTest: false }));
      knob.renderOrder = 31;
      knob.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
      knob.userData.turn = dir;
      const label = textSprite(dir > 0 ? `⟲ ${TURN_STEP}°` : `⟳ ${TURN_STEP}°`, 260);
      label.position.set(Math.cos(a) * r, Math.sin(a) * r, 190);
      this.gizmo.add(knob, label);
    }
    this.gizmo.position.set(f.centre[0], f.centre[1], f.floor + 20);
    if (!this.gizmo.parent) this.notesGroup.add(this.gizmo);
  }

  /** The turn handle a controller points at (+1 anticlockwise, −1 clockwise), if any. */
  private handleAt(c: Controller): 1 | -1 | null {
    if (!this.gizmo.parent || !this.selected.size) return null;
    const o = new THREE.Vector3().setFromMatrixPosition(c.grip.matrixWorld);
    const d = new THREE.Vector3(0, 0, -1).transformDirection(c.grip.matrixWorld);
    const knobs = this.gizmo.children.filter((k) => k.userData.turn !== undefined);
    const h = new THREE.Raycaster(o, d, 0, 60).intersectObjects(knobs, false)[0];
    return h ? (h.object.userData.turn as 1 | -1) : null;
  }

  /** Where a controller's ray meets the level `z` (model frame), or null. */
  private onLevel(c: Controller, z: number): Vec3 | null {
    const o = new THREE.Vector3().setFromMatrixPosition(c.grip.matrixWorld);
    const d = new THREE.Vector3(0, 0, -1).transformDirection(c.grip.matrixWorld);
    const lvl = this.zup.localToWorld(new THREE.Vector3(0, 0, z));
    if (Math.abs(d.y) < 1e-4) return null;
    const t = (lvl.y - o.y) / d.y;
    if (t <= 0 || t > 40) return null;
    return this.toModel(o.add(d.multiplyScalar(t)));
  }

  /** The selection turned by `deg` about `centre` from where each piece was (`starts`). */
  private turnSelection(starts: Starts, centre: Vec3, deg: number): void {
    const a = (deg * Math.PI) / 180;
    for (const [k, st] of starts) {
      const p = this.placed.get(k);
      if (!p) continue;
      const x = p.centre[0] + st.move[0] - centre[0];
      const y = p.centre[1] + st.move[1] - centre[1];
      const nx = centre[0] + x * Math.cos(a) - y * Math.sin(a);
      const ny = centre[1] + x * Math.sin(a) + y * Math.cos(a);
      this.place(p.item, [Math.round(nx - p.centre[0]), Math.round(ny - p.centre[1]), st.move[2]], st.turn + deg);
    }
  }

  private startTurn(hand: "left" | "right", dir: 1 | -1): void {
    const c = this.controller(hand);
    const f = this.selectionFrame();
    if (!c || !f) return;
    const q = this.onLevel(c, f.floor) ?? f.centre;
    this.turning = { hand, dir, a0: Math.atan2(q[1] - f.centre[1], q[0] - f.centre[0]), centre: f.centre, starts: this.starts(), by: 0, swept: false };
    this.pulse(hand, 0.4, 20);
  }

  /** Turning: the knob swept round the ring turns the selection with it, in 10° steps. */
  private dragTurn(): void {
    const tn = this.turning;
    const c = tn && this.controller(tn.hand);
    if (!tn || !c) return;
    const q = this.onLevel(c, tn.centre[2]);
    if (!q) return;
    let da = ((Math.atan2(q[1] - tn.centre[1], q[0] - tn.centre[0]) - tn.a0) * 180) / Math.PI;
    da = ((da + 540) % 360) - 180;
    const by = Math.round(da / TURN_STEP) * TURN_STEP;
    if (by !== 0) tn.swept = true;
    if (by !== tn.by) {
      tn.by = by;
      this.turnSelection(tn.starts, tn.centre, by);
      this.gizmo.rotation.z = (by * Math.PI) / 180;
      this.pulse(tn.hand, 0.25, 12);
    }
  }

  private endTurn(): void {
    const tn = this.turning;
    if (!tn) return;
    this.turning = null;
    // A click on a knob (no sweep): one step its way.
    if (!tn.swept) this.turnSelection(tn.starts, tn.centre, tn.dir * TURN_STEP);
    this.gizmo.rotation.z = 0;
    const by = tn.swept ? tn.by : tn.dir * TURN_STEP;
    if (by) {
      this.undo.push({ kind: "move", was: tn.starts });
      this.say(`Turned ${by > 0 ? `${by}° anticlockwise` : `${-by}° clockwise`}`);
    }
    this.placeGizmo();
  }

  /** A grip: carry the selection (or, with nothing selected, the piece pointed at, selected first). */
  private grab(hand: "left" | "right"): void {
    const c = this.controller(hand);
    if (!c || this.carry || this.turning) return;
    if (!this.selected.size) {
      const it = this.itemAt(this.cast(c, true));
      if (!it) return void this.say("Point at a piece of furniture, or click pieces with the trigger first");
      if (!this.placed.has(it.key)) this.place(it, [0, 0, 0], 0);
      this.applyHidden();
      this.selected.add(it.key);
      this.paintSelection();
      this.placeGizmo();
    }
    const f = this.selectionFrame()!;
    const at = this.onLevel(c, f.floor) ?? f.centre;
    this.carry = { key: [...this.selected][0], hand, grab: at, height: f.floor, starts: this.starts() };
    this.pulse(hand, 0.5, 30);
  }

  /** Carrying: the selection slides along the floor it stands on, following where the ray meets that floor (10 mm steps). */
  private drag(): void {
    if (!this.carry) return;
    const c = this.controller(this.carry.hand);
    if (!c) return;
    const q = this.onLevel(c, this.carry.height);
    if (!q) return;
    const dm = [Math.round((q[0] - this.carry.grab[0]) / 10) * 10, Math.round((q[1] - this.carry.grab[1]) / 10) * 10];
    for (const [k, st] of this.carry.starts) {
      const p = this.placed.get(k);
      if (p) this.place(p.item, [st.move[0] + dm[0], st.move[1] + dm[1], st.move[2]], p.turn);
    }
    const f = this.selectionFrame();
    if (f) this.gizmo.position.set(f.centre[0], f.centre[1], f.floor + 20);
  }

  private drop(): void {
    if (!this.carry) return;
    const first = this.carry.starts.get(this.carry.key);
    const p = this.placed.get(this.carry.key);
    if (p && first) {
      this.undo.push({ kind: "move", was: this.carry.starts });
      const moved = Math.hypot(p.move[0] - first.move[0], p.move[1] - first.move[1]);
      const turned = p.turn - first.turn;
      const what = this.carry.starts.size > 1 ? `${this.carry.starts.size} pieces` : niceName(p.item.partBody ?? p.item.body);
      if (moved > 5 || turned) this.say(`${what}: moved ${lengthText(moved)}${turned ? `, turned ${Math.round(turned)}°` : ""}`);
    }
    this.pulse(this.carry.hand, 0.3, 20);
    this.carry = null;
    this.placeGizmo();
  }

  /** The stick while carrying: the selection turned 10° about its middle. */
  private stickTurn(deg: number): void {
    const f = this.selectionFrame();
    if (!f || !this.carry) return;
    this.turnSelection(this.starts(), f.centre, deg);
    // Carrying on from here.
    const c = this.controller(this.carry.hand);
    const at = c ? this.onLevel(c, this.carry.height) : null;
    this.carry.starts = new Map([...this.carry.starts].map(([k]) => [k, { move: [...this.placed.get(k)!.move] as Vec3, turn: this.placed.get(k)!.turn }]));
    if (at) this.carry.grab = at;
  }

  // ------------------------------------------------------------------ measure and pins

  /** Where a ray meets the model for a measure: snapped to a corner or edge when snapping is on. */
  private measurePoint(c: Controller): Vec3 | null {
    const h = this.cast(c);
    if (!h) return null;
    const at = this.toModel(h.point);
    if (!this.snap || !h.face || h.object === this.ground || h.object === this.floor.children[0]) return at.map((v) => Math.round(v)) as Vec3;
    const pos = (h.object as THREE.Mesh).geometry.getAttribute("position");
    const corner = (i: number): Vec3 => {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(h.object.matrixWorld);
      return this.toModel(v);
    };
    // Held small or large, the snap reaches as far as it looks: about a centimetre and a half of what you see.
    const k = this.inspecting ? this.heldPose().scale : 1;
    const reach = this.inspecting ? { corner: 15 / k, edge: 10 / k } : undefined;
    return snapPoint(at, [corner(h.face.a), corner(h.face.b), corner(h.face.c)], reach).at;
  }

  private dot(at: Vec3, color = 0xffc53d): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.SphereGeometry(14, 12, 8), new THREE.MeshBasicMaterial({ color, depthTest: false }));
    m.position.set(...at);
    m.renderOrder = 34;
    this.notesGroup.add(this.sized(m));
    return m;
  }

  /** A measure's card, in the model (mm): the same writing size everywhere; kept readable from afar (sizeCards). */
  private card(value: string, caption: string, at: Vec3, accent: string = VR_COLORS.measure): THREE.Sprite {
    const sp = cardSprite(value, caption, accent, 0.85);
    // Hung just above its point, so the line or face under it stays in sight.
    sp.center.set(0.5, -0.25);
    sp.position.set(...at);
    sp.userData.card = true;
    this.notesGroup.add(this.sized(sp));
    return sp;
  }

  /** A dimension: the line and its ends, with its length on a card at its middle (or `label` there; null: no card). */
  private dimension(a: Vec3, b: Vec3, label?: { value: string; caption: string } | null): THREE.Object3D[] {
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]), new THREE.LineBasicMaterial({ color: 0xffc53d, depthTest: false }));
    line.renderOrder = 33;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const out: THREE.Object3D[] = [line, this.dot(a), this.dot(b)];
    this.notesGroup.add(line);
    if (label !== null) {
      const l = label ?? { value: mm(len), caption: "" };
      out.push(this.card(l.value, l.caption, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]));
    }
    return out;
  }

  private measureDown(c: Controller): void {
    const at = this.measurePoint(c);
    if (!at) return;
    if (!this.measuring) this.measuring = { a: at, marker: this.dot(at), live: null, pressedAt: performance.now() };
    else this.finishMeasure(at);
    this.pulse(c.hand, 0.2, 15);
  }

  /** Let go: a held trigger draws a tape from where it was pressed to here; a click waits for the second point. */
  private measureUp(c: Controller): void {
    if (!this.measuring) return;
    const at = this.measurePoint(c);
    const held = performance.now() - this.measuring.pressedAt > 350;
    if (held && at && Math.hypot(at[0] - this.measuring.a[0], at[1] - this.measuring.a[1], at[2] - this.measuring.a[2]) > 20) this.finishMeasure(at);
  }

  private finishMeasure(b: Vec3): void {
    const m = this.measuring!;
    this.dropMeasuring();
    if (Math.hypot(b[0] - m.a[0], b[1] - m.a[1], b[2] - m.a[2]) < 1) return;
    this.measures.push({ a: m.a, b, objs: this.dimension(m.a, b, { value: mm(Math.hypot(b[0] - m.a[0], b[1] - m.a[1], b[2] - m.a[2])), caption: splitCaption(m.a, b) }) });
    this.undo.push({ kind: "measure" });
  }

  /** While a measure is started: the line to where you point, with its length. */
  private liveMeasure(c: Controller): void {
    const m = this.measuring;
    if (!m) return;
    const at = this.measurePoint(c);
    if (!at) {
      if (m.live) for (const o of liveObjs(m.live)) o.visible = false;
      return;
    }
    if (!m.live) {
      const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffc53d, depthTest: false }));
      line.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
      line.renderOrder = 33;
      line.frustumCulled = false;
      this.notesGroup.add(line);
      const card = new LiveCard(VR_COLORS.measure, 0.85);
      card.sprite.center.set(0.5, -0.25);
      card.sprite.userData.card = true;
      this.notesGroup.add(this.sized(card.sprite));
      m.live = { line, dot: this.dot(at), card };
    }
    const { line, dot, card } = m.live;
    const pos = line.geometry.getAttribute("position") as THREE.BufferAttribute;
    pos.setXYZ(0, ...m.a);
    pos.setXYZ(1, ...at);
    pos.needsUpdate = true;
    dot.position.set(...at);
    card.sprite.position.set((m.a[0] + at[0]) / 2, (m.a[1] + at[1]) / 2, (m.a[2] + at[2]) / 2);
    card.set(mm(Math.hypot(at[0] - m.a[0], at[1] - m.a[1], at[2] - m.a[2])));
    for (const o of liveObjs(m.live)) o.visible = true;
  }

  /**
   * Measuring points, pointing but not yet clicked: a small card at the point saying how high it is above the floor
   * under it (a switch, a benchtop, a window sill), when it is more than a couple of centimetres up. `c` null: none.
   */
  private showHeight(c: Controller | null): void {
    const at = c ? this.measurePoint(c) : null;
    if (!at) {
      if (this.heightCard) this.heightCard.sprite.visible = false;
      return;
    }
    // Worked out again only when the point has moved (a few rays down to the floor).
    const key = at.map((v) => Math.round(v / 3)).join(",");
    if (key !== this.heightKey) {
      this.heightKey = key;
      const floor = this.floorUnder([at[0], at[1]], at[2] - 10, 0);
      const up = floor === null ? 0 : at[2] - floor;
      if (!this.heightCard) {
        this.heightCard = new LiveCard(VR_COLORS.hover, 0.6, 1000);
        this.heightCard.sprite.center.set(0.5, -0.5);
        this.heightCard.sprite.userData.card = true;
        this.notesGroup.add(this.sized(this.heightCard.sprite));
      }
      this.heightCard.sprite.userData.up = up;
      if (up > 20) this.heightCard.set(`↕ ${mm(up)} above floor`);
    }
    const card = this.heightCard!;
    card.sprite.visible = (card.sprite.userData.up as number) > 20;
    card.sprite.position.set(...at);
  }

  /** The measure being drawn, gone (finished, undone or left): its first dot and the live line, given back. */
  private dropMeasuring(): void {
    const m = this.measuring;
    if (!m) return;
    this.measuring = null;
    discard([m.marker]);
    if (m.live) {
      discard([m.live.line, m.live.dot]);
      m.live.card.sprite.removeFromParent();
      m.live.card.dispose();
    }
  }

  // Faces: point at a face to see what it is; click it, then another, for what they are to each other.

  /** The face of the model a controller points at, and where (model mm); null on nothing, the lawn or a moved piece. */
  private faceAt(c: Controller): { index: number; face: FaceInfo; at: Vec3 } | { moved: true } | null {
    const h = this.cast(c, true);
    if (!h) return null;
    if (h.object.userData.item) return { moved: true };
    const view = this.host.view();
    const tri = h.faceIndex;
    const f = this.rays && h.object === this.host.mesh() && tri !== undefined && tri !== null ? this.rays.faceOf[tri] : -1;
    if (!view || f < 0 || !view.faces[f]) return null;
    return { index: f, face: view.faces[f], at: this.toModel(h.point) };
  }

  /** The point of a face nearest a point (model mm), from the view's mesh. */
  private nearestOnFace(index: number, p: Vec3): Vec3 | null {
    const mesh = this.host.view()?.mesh;
    if (!mesh) return null;
    let best: Vec3 | null = null;
    let bd = Infinity;
    for (const pr of primitives(mesh, { kind: "face", index })) {
      if (!pr.tri) continue;
      const q = closestOnTriangle(p, pr.tri);
      const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  /** A face lit up: its triangles drawn over it in a see-through colour. */
  private faceGlow(index: number, color: number, opacity: number): THREE.Mesh | null {
    const view = this.host.view();
    if (!view?.mesh) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(itemTriangles(view, { faces: [index] } as VrItem), 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    m.renderOrder = 32;
    m.frustumCulled = false;
    this.notesGroup.add(m);
    return m;
  }

  /** A card of what was measured, above a point. */
  private faceCardSprite(card: FaceCard, at: Vec3): THREE.Sprite {
    return this.card(card.value, card.caption, at);
  }

  private clearFaceHover(): void {
    if (!this.faceHover) return;
    discard([...this.faceHover.objs, this.faceHover.label]);
    this.faceHover = null;
  }

  /** While measuring faces: the face pointed at lit up, labelled with what it is, or what it is to the first face picked. */
  private hoverFace(c: Controller): void {
    const f = this.faceAt(c);
    if (!f || "moved" in f) return this.clearFaceHover();
    if (this.faceHover?.index !== f.index) {
      this.clearFaceHover();
      const first = this.faceFirst;
      const view = this.host.view();
      // What it is; with a face picked, what the two are (before the click says so).
      const pc = first && first.index !== f.index && view?.mesh ? pairCard(first, f, meshClosest(view.mesh, { kind: "face", index: first.index }, { kind: "face", index: f.index }), { at: first.at, onB: this.nearestOnFace(f.index, first.at) }) : null;
      const [value, caption] = pc ? [pc.value, `${pc.caption.split(" · ")[0]} · click`] : [faceName(f.face), ""];
      const text = caption ? `${value} · ${caption}` : value;
      const glow = this.faceGlow(f.index, 0x4fc3f7, 0.22);
      const label = this.card(value, caption, f.at, VR_COLORS.hover);
      label.renderOrder = 38;
      this.faceHover = { index: f.index, objs: glow ? [glow] : [], label, text };
    }
    this.faceHover.label.position.set(...f.at);
  }

  /** A click on a face: the first is measured on its own (and waits for a second); the second measures the two together. */
  private pickFace(c: Controller): void {
    const f = this.faceAt(c);
    if (!f) return;
    if ("moved" in f) return void this.say("A moved piece: measure it with Points");
    const view = this.host.view()!;
    const first = this.faceFirst;
    this.pulse(c.hand, 0.25, 15);
    if (!first || first.index === f.index) {
      if (first) {
        // The same face again: done with it; the next click starts afresh.
        this.faceFirst = null;
        return void this.say("Now click a face to start again");
      }
      const card = faceCard(f.face);
      const glow = this.faceGlow(f.index, 0xffc53d, 0.3);
      const sprite = this.faceCardSprite(card, f.at);
      this.measures.push({ a: f.at, b: f.at, objs: [...(glow ? [glow] : []), sprite], text: card.title });
      this.undo.push({ kind: "measure" });
      this.faceFirst = { index: f.index, face: f.face, at: f.at };
      this.clearFaceHover();
      return;
    }
    // The second: the first's card gives way to the two together, with the dimension drawn.
    const closest = view.mesh ? meshClosest(view.mesh, { kind: "face", index: first.index }, { kind: "face", index: f.index }) : null;
    const card = pairCard(first, { index: f.index, face: f.face }, closest, { at: first.at, onB: this.nearestOnFace(f.index, first.at) });
    const m = this.measures.at(-1)!;
    const old = m.objs.find((o) => (o as THREE.Sprite).isSprite);
    if (old) {
      old.removeFromParent();
      disposeSprite(old as THREE.Sprite);
    }
    const glow = this.faceGlow(f.index, 0xffc53d, 0.3);
    const objs = m.objs.filter((o) => o !== old);
    if (glow) objs.push(glow);
    // One card: on the dimension line when there is one, else at the face.
    if (card.line) {
      objs.push(...this.dimension(card.line.from, card.line.to, { value: card.value, caption: card.caption }));
      m.a = card.line.from;
      m.b = card.line.to;
    } else objs.push(this.faceCardSprite(card, f.at));
    m.objs = objs;
    m.text = card.title;
    this.faceFirst = null;
    this.clearFaceHover();
    this.say(card.title);
  }

  private drawPin(p: VrPin): void {
    // A pin dealt with at the desk: grey, its label ticked.
    const color = p.done ? 0x8b95a3 : PIN_COLORS[p.tag];
    // One group at the point, so a held part's pins can be sized as one (see sized).
    const g = new THREE.Group();
    g.position.set(...p.at);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 450, 8).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x444444 }));
    stick.position.set(0, 0, 225);
    const head = new THREE.Mesh(new THREE.SphereGeometry(55, 16, 12), new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.35 }));
    head.position.set(0, 0, 470);
    // The label sits on the head and grows upward with what it says (wrapped and sized to it).
    const label = pinSprite(`${p.done ? "✓ " : ""}${PIN_WORDS[p.tag]}${p.audio ? " 🔊" : ""}`, p.text ?? "", `#${color.toString(16).padStart(6, "0")}${p.done ? "99" : "ee"}`, 1.1);
    label.center.set(0.5, 0);
    label.position.set(0, 0, 540);
    // A spoken pin: point at it and pull the trigger to hear it.
    if (p.audio) head.userData.audioPin = label.userData.audioPin = p.id;
    g.add(stick, head, label);
    this.notesGroup.add(this.sized(g));
    this.pinObjs.set(p.id, [g]);
  }

  /** The spoken pin a hand points at (its head or label, and nothing nearer in the way), or null. */
  private audioPinAt(c: Controller): string | null {
    const targets: THREE.Object3D[] = [];
    for (const objs of this.pinObjs.values())
      for (const o of objs)
        o.traverse((x) => {
          if (x.userData.audioPin && x.visible) targets.push(x);
        });
    if (!targets.length || !this.notesGroup.visible) return null;
    const o = new THREE.Vector3().setFromMatrixPosition(c.grip.matrixWorld);
    const d = new THREE.Vector3(0, 0, -1).transformDirection(c.grip.matrixWorld);
    const ray = new THREE.Raycaster(o, d, 0, 60);
    // Sprites (the labels) need the eye to be hit.
    ray.camera = this.host.renderer.xr.getCamera();
    const h = ray.intersectObjects(targets, false)[0];
    if (!h) return null;
    const wall = this.cast(c, true);
    return wall && wall.distance < h.distance - 0.05 ? null : (h.object.userData.audioPin as string);
  }

  /** Plays a spoken pin's recording (again: stops it). */
  private playPin(id: string): void {
    const was = this.playing?.id;
    this.stopPlaying();
    if (was === id) return void this.say("Stopped");
    const pin = [...this.pins, ...this.host.notes().pins].find((p) => p.id === id);
    if (!pin?.audio) return;
    const audio = new Audio(pin.audio);
    this.playing = { id, audio };
    audio.onended = () => {
      if (this.playing?.audio === audio) this.playing = null;
    };
    audio.play().then(
      () => this.say(`▶ ${PIN_WORDS[pin.tag]}${pin.text ? `: ${pin.text}` : ""} · trigger again to stop`),
      () => {
        if (this.playing?.audio === audio) this.playing = null;
        this.say("Couldn't play this note here");
      },
    );
  }

  private stopPlaying(): void {
    if (!this.playing) return;
    this.playing.audio.pause();
    this.playing.audio.onended = null;
    this.playing = null;
  }

  private dropPin(c: Controller): void {
    const h = this.cast(c);
    if (!h) return;
    const pin: VrPin = { id: newId("pin"), at: this.toModel(h.point).map((v) => Math.round(v)) as Vec3, tag: this.pinTag, made: stamp() };
    this.pins.push(pin);
    this.drawPin(pin);
    this.undo.push({ kind: "pin", id: pin.id });
    this.pulse(c.hand, 0.4, 30);
    if (pin.tag === "note") this.startTyping(pin.id);
    else this.say(`Pinned: ${PIN_WORDS[pin.tag]}`);
  }

  // ------------------------------------------------------------------ typing a note

  /** A note pin's words: the menu becomes a keyboard (point and pull the trigger on the keys), Done puts them on the pin. */
  private startTyping(pin: string): void {
    const p = this.pins.find((x) => x.id === pin);
    this.typing = { pin, text: p?.text ?? "", shift: false };
    if (this.menuOpen) this.toggleMenu();
    this.toggleMenu("keys");
    this.say("Type the note · Done puts it on the pin");
  }
  /** A key pressed (see typeKey in ./vrMenus). */
  private typeKey(key: string): void {
    if (!this.typing) return;
    typeKey(this.typing, key);
    this.layoutMenu();
  }
  /** Speak on the keyboard: the microphone on (what is made out typed in as it is heard), or off and the recording on the pin. */
  private async toggleVoice(): Promise<void> {
    if (!this.typing) return;
    if (this.voice?.recording) return this.stopVoice();
    const pin = this.typing.pin;
    const v = new VoiceNote();
    this.voice = v;
    try {
      await v.start((words) => {
        const t = this.typing;
        if (!t || t.pin !== pin || !words) return;
        const joined = `${t.text}${t.text && !/\s$/.test(t.text) ? " " : ""}${words}`;
        t.text = joined.slice(0, NOTE_MAX);
        if (this.menuOpen && this.page === "keys") this.layoutMenu();
      });
      this.voiceDrawn = performance.now();
      this.say(`Recording · say the note (up to ${VOICE_MAX_S} s)`);
    } catch (e) {
      this.voice = null;
      this.say(`No microphone: ${e instanceof Error && e.name === "NotAllowedError" ? "not allowed in this browser" : "none to record with"}`);
    }
    if (this.menuOpen && this.page === "keys") this.layoutMenu();
  }

  /** The recording stopped and put on its pin (when it finishes: a moment later). */
  private async stopVoice(): Promise<void> {
    const v = this.voice;
    const pin = this.typing?.pin;
    if (!v) return;
    const secs = v.seconds;
    this.voice = null;
    const url = await v.stop();
    const p = this.pins.find((x) => x.id === pin);
    if (p && url && url.length <= PIN_AUDIO_MAX) {
      p.audio = url;
      if (!this.typing || this.typing.pin !== p.id) {
        discard(this.pinObjs.get(p.id) ?? []);
        this.drawPin(p);
      }
      this.say(`Recorded ${clock(secs)} · played back at the desk`);
    } else this.say(url ? "Too long to keep: try a shorter note" : "Nothing recorded");
    if (this.menuOpen && this.page === "keys") this.layoutMenu();
  }

  /** Done: the words on the pin (none: just "Note"), the keyboard put away. */
  private finishTyping(keep = true): void {
    const t = this.typing;
    if (!t) return;
    // Still recording: kept (it lands on the pin as soon as it is done).
    if (this.voice?.recording) {
      if (keep) void this.stopVoice();
      else this.voice.cancel();
      if (!keep) this.voice = null;
    }
    this.typing = null;
    const p = this.pins.find((x) => x.id === t.pin);
    if (p && keep) {
      const text = t.text.trim();
      if (text) p.text = text;
      else delete p.text;
      discard(this.pinObjs.get(p.id) ?? []);
      this.drawPin(p);
      this.say(text ? `Note: ${text.length > 40 ? `${text.slice(0, 40)}…` : text}` : "Pinned: Note");
    }
    if (this.menuOpen) this.toggleMenu();
  }

  private undoLast(): void {
    const u = this.undo.pop();
    if (!u) return void this.say("Nothing to undo");
    if (u.kind === "pin") {
      this.pins = this.pins.filter((p) => p.id !== u.id);
      discard(this.pinObjs.get(u.id) ?? []);
      this.pinObjs.delete(u.id);
      this.say("Pin taken back");
    } else if (u.kind === "finish") {
      const it = this.finished.get(u.key)?.item ?? u.was?.item;
      if (it) this.setFinish(it, u.was);
      this.layoutMenuIfOpen();
      this.say(u.was ? "Finish put back" : "Finish taken off");
    } else if (u.kind === "measure") {
      const m = this.measures.pop();
      discard(m?.objs ?? []);
      this.faceFirst = null;
      this.say("Measure taken back");
    } else {
      for (const [k, w] of u.was) {
        const p = this.placed.get(k);
        if (p) this.place(p.item, w.move, w.turn);
      }
      this.placeGizmo();
      this.say("Move taken back");
    }
  }

  /** Teleport to the next pin (dropped now or before): on the floor a metre or so from it, on its open side, facing it. */
  private nextPin(): void {
    // The pins still open (those ticked off at the desk skipped), or all of them when every one is done.
    const every = [...this.host.notes().pins, ...this.pins];
    const open = every.filter((x) => !x.done);
    const all = open.length ? open : every;
    if (!all.length) return void this.say("No pins yet");
    this.pinCursor = (this.pinCursor + 1) % all.length;
    const p = all[this.pinCursor];
    this.leaveDollhouse();
    this.lift = 0;
    const { at, floor } = this.standNear(p.at);
    this.standFacing([at[0], at[1], floor], p.at);
    this.say(`${PIN_WORDS[p.tag]}${p.text ? `: ${p.text}` : ""} (${this.pinCursor + 1} of ${all.length})`);
  }

  /**
   * Where to stand to look at a point of the model (mm): up to a metre from it across the floor, on the side with room
   * (the way you are now first, then round in eighths: a pin on a wall is seen from the room it was dropped from, not
   * from behind the wall), and the floor there (under the point's height: a pin on a ceiling stands you in the room
   * below it, not on the roof).
   */
  standNear(p: Vec3): { at: [number, number]; floor: number } {
    this.zup.updateWorldMatrix(true, true);
    const world = (q: Vec3) => this.zup.localToWorld(new THREE.Vector3(...q));
    const here = this.toModel(this.head());
    const toYou = Math.atan2(here[1] - p[1], here[0] - p[0]);
    const z = p[2] + 150;
    let best = { a: toYou, room: -1 };
    for (let k = 0; k < 8; k++) {
      const a = toYou + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 4);
      const d: Vec3 = [Math.cos(a), Math.sin(a), 0];
      const from = world([p[0] + d[0] * 20, p[1] + d[1] * 20, z]);
      const dir = world([p[0] + d[0] * 1020, p[1] + d[1] * 1020, z]).sub(from);
      const len = dir.length();
      const h = this.rayHit(from, dir.normalize(), len * 1.3, true);
      const room = h ? (h.distance / len) * 1000 : 1300;
      if (room > best.room) best = { a, room };
      if (room >= 900) break;
    }
    const dist = Math.max(250, Math.min(1000, best.room - 300));
    const at: [number, number] = [p[0] + Math.cos(best.a) * dist, p[1] + Math.sin(best.a) * dist];
    return { at, floor: this.floorUnder(at, p[2]) ?? p[2] };
  }

  /** The highest floor (an upward face) at a point of the plan no higher than `below` (mm), if there is one. */
  private floorUnder(at: [number, number], below: number, startAbove = 200): number | null {
    let top = below + startAbove;
    for (let k = 0; k < 6; k++) {
      const from = this.zup.localToWorld(new THREE.Vector3(at[0], at[1], top));
      const to = this.zup.localToWorld(new THREE.Vector3(at[0], at[1], top - 8000));
      const dir = to.sub(from);
      const h = this.rayHit(from, dir.clone().normalize(), dir.length());
      if (!h) return null;
      const z = this.toModel(h.point)[2];
      const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : UP;
      if (z <= below + 20 && n.dot(UP) > 0.7) return z;
      top = z - 5;
    }
    return null;
  }

  /** Stand at a point of the model (mm, its floor's height), turned to look towards another, full size. */
  private standFacing(stand: Vec3, look: Vec3): void {
    const head = this.head();
    const d = toXr([look[0] - stand[0], look[1] - stand[1], 0]);
    const yaw = d.lengthSq() > 1e-9 ? this.headYaw() - Math.atan2(-d.x, -d.z) : this.rig.rotation.y;
    this.rig.rotation.set(0, yaw, 0);
    this.rig.scale.setScalar(1);
    const q = toXr(stand).applyAxisAngle(UP, yaw);
    this.rig.position.set(head.x - q.x, -q.y, head.z - q.z);
    this.rig.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------------ inspecting a part

  /** How big notes (dots, lengths, pins) are drawn: as made for walking about a house, or a hand's size whatever the held part's scale. */
  private noteScale(): number {
    return this.inspecting ? 0.25 / this.heldPose().scale : 1;
  }
  /** A note's own size remembered, then drawn at the note scale (again each frame: see sizeNotes). */
  private sized<T extends THREE.Object3D>(o: T): T {
    o.userData.base = o.scale.clone();
    o.scale.multiplyScalar(this.noteScale());
    return o;
  }
  /** Measure cards keep a readable size however far away they are: as big as at 1.5 m, at least. */
  private sizeCards(): void {
    const head = this.head();
    const f = this.noteScale();
    const p = new THREE.Vector3();
    for (const o of this.notesGroup.children) {
      const base = o.userData.base as THREE.Vector3 | undefined;
      if (!o.userData.card || !base) continue;
      const d = o.getWorldPosition(p).distanceTo(head) / (this.inspecting ? this.heldPose().scale : 1);
      o.scale.copy(base).multiplyScalar(f * Math.min(3, Math.max(1, d / 2)));
    }
  }
  private sizeNotes(): void {
    const f = this.noteScale();
    for (const o of this.notesGroup.children) {
      const base = o.userData.base as THREE.Vector3 | undefined;
      if (base) o.scale.copy(base).multiplyScalar(f);
    }
  }
  /** The part as held: where it is in the world, its turn, how big it is shown. */
  private heldPose(): HeldPose {
    this.hold.updateMatrixWorld(true);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    this.hold.matrixWorld.decompose(pos, quat, sc);
    return { pos, quat, scale: sc.x };
  }
  private setHeld(p: HeldPose): void {
    this.setHeldMatrix(new THREE.Matrix4().compose(p.pos, p.quat, new THREE.Vector3(p.scale, p.scale, p.scale)));
  }
  /** The part's place in the world (the holder's matrix there), set in the rig. */
  private setHeldMatrix(world: THREE.Matrix4): void {
    this.rig.updateMatrixWorld(true);
    new THREE.Matrix4().copy(this.rig.matrixWorld).invert().multiply(world).decompose(this.hold.position, this.hold.quaternion, this.hold.scale);
    this.hold.updateMatrixWorld(true);
  }
  /** The part's box in its own frame (mm). */
  private partBox(): THREE.Box3 {
    const mesh = this.host.mesh();
    const box = new THREE.Box3();
    if (mesh) {
      mesh.geometry.computeBoundingBox();
      box.copy(mesh.geometry.boundingBox!);
    }
    return box;
  }
  /** The part's middle, in the world. */
  private heldCentre(): THREE.Vector3 {
    this.hold.updateMatrixWorld(true);
    return this.zup.localToWorld(this.partBox().getCenter(new THREE.Vector3()));
  }
  /** The part in front of you, as it is drawn (Z up), its front to you, at its starting size (true size up to 1.2 m). */
  private bringBack(): void {
    const box = this.partBox();
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const s = startScale(Math.max(size.x, size.y, size.z));
    const span = (Math.max(size.x, size.y, size.z) / 1000) * s;
    const head = this.head();
    const yaw = this.headYaw();
    const fwd = new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, yaw);
    // Half a metre away (further for a big one), a little below your eyes, clear of the floor.
    const at = head.clone().addScaledVector(fwd, Math.max(0.45, span * 0.7 + 0.25));
    at.y = Math.max(head.y - 0.25, (size.z / 1000) * s * 0.5 + 0.1);
    const quat = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const mid = toXr(box.getCenter(new THREE.Vector3()).toArray() as Vec3).multiplyScalar(s).applyQuaternion(quat);
    this.grabs = {};
    this.two = null;
    this.setHeld({ pos: at.sub(mid), quat, scale: s });
  }
  /** Back to true size, about its middle (where it is). */
  private oneToOne(): void {
    this.setHeld(scaledAbout(this.heldPose(), this.heldCentre(), 1));
    this.say("True size (1:1)");
  }
  /** Hold the part: the floor at your feet, the part in front of you. */
  private toInspect(announce = true): void {
    this.leaveDollhouse();
    this.inspecting = true;
    this.lift = 0;
    this.zup.remove(this.ground);
    this.rig.add(this.floor);
    this.setRoof(false);
    this.dollhouse = null;
    this.rig.scale.setScalar(1);
    this.rig.position.set(0, 0, 0);
    this.rig.rotation.set(0, 0, 0);
    this.tool = "measure";
    this.needsPlace = true;
    this.sizeNotes();
    if (announce) this.say("Holding it: grip to pick it up");
  }
  /** Walk through it: at full size on its floor, at the start. */
  private toWalk(announce = true): void {
    this.inspecting = false;
    this.grabs = {};
    this.two = null;
    this.spin = false;
    this.hold.position.set(0, 0, 0);
    this.hold.quaternion.identity();
    this.hold.scale.setScalar(1);
    this.rig.remove(this.floor);
    this.zup.add(this.ground);
    if (this.tool === "measure" && announce) this.tool = "teleport";
    this.goStart();
    this.sizeNotes();
    if (announce) this.say("Walking: full size, at the start");
  }
  /** Is a hand within reach of the part (inside its box, give or take 5 cm)? */
  private handNear(c: Controller): boolean {
    const box = this.partBox();
    if (box.isEmpty()) return false;
    this.hold.updateMatrixWorld(true);
    const local = this.zup.worldToLocal(new THREE.Vector3().setFromMatrixPosition(c.grip.matrixWorld));
    return box.clone().expandByScalar(50 / this.heldPose().scale).containsPoint(local);
  }
  private handAt(hand: "left" | "right"): THREE.Vector3 {
    const c = this.controller(hand);
    return c ? new THREE.Vector3().setFromMatrixPosition(c.grip.matrixWorld) : new THREE.Vector3();
  }
  /** A grip pressed: the part taken by that hand (pointed at, or within reach), or by both. */
  private grabPart(hand: "left" | "right"): void {
    const c = this.controller(hand);
    if (!c) return;
    const other = hand === "left" ? "right" : "left";
    this.hold.updateMatrixWorld(true);
    const rel = new THREE.Matrix4().copy(c.grip.matrixWorld).invert().multiply(this.hold.matrixWorld);
    if (this.grabs[other]) {
      this.grabs[hand] = rel;
      this.two = { a0: this.handAt("left"), b0: this.handAt("right"), from: this.heldPose() };
      this.pulse(hand, 0.5, 30);
      return;
    }
    if (!this.cast(c, true) && !this.handNear(c)) return void this.say(`Point at the ${this.dollhouse ? "model" : "part"} (or reach into it), then grip`);
    this.grabs[hand] = rel;
    this.spin = false;
    this.pulse(hand, 0.5, 30);
  }
  /** A grip let go: the part stays where it is; the other hand, if it still holds, carries on alone. */
  private releasePart(hand: "left" | "right"): void {
    if (!this.grabs[hand]) return;
    delete this.grabs[hand];
    if (this.two) {
      const s = this.heldPose().scale;
      if (Math.abs(s - this.two.from.scale) > 0.01) this.say(`Shown ${scaleText(s)}: measures stay true size · A: 1:1`);
      this.two = null;
      const other = hand === "left" ? "right" : "left";
      const c = this.controller(other);
      if (c && this.grabs[other]) {
        this.hold.updateMatrixWorld(true);
        this.grabs[other] = new THREE.Matrix4().copy(c.grip.matrixWorld).invert().multiply(this.hold.matrixWorld);
      }
    }
  }
  /** Each frame while held: with the hand (as gripped), or between both. */
  private dragPart(): void {
    const { left, right } = this.grabs;
    if (this.two && left && right) return this.setHeld(twoHandPose(this.two.a0, this.two.b0, this.two.from, this.handAt("left"), this.handAt("right")));
    const hand = left ? "left" : right ? "right" : null;
    const c = hand && this.controller(hand);
    if (!hand || !c) return;
    this.setHeldMatrix(new THREE.Matrix4().copy(c.grip.matrixWorld).multiply(this.grabs[hand]!));
  }
  /** Spinning: a slow turn about the vertical through its middle (a turntable). */
  private spinPart(dt: number): void {
    const p = this.heldPose();
    const c = this.heldCentre();
    const q = new THREE.Quaternion().setFromAxisAngle(UP, dt * 0.5);
    this.setHeld({ pos: p.pos.sub(c).applyQuaternion(q).add(c), quat: q.multiply(p.quat), scale: p.scale });
  }

  // ------------------------------------------------------------------ dollhouse

  /**
   * The dollhouse: the model small in front of you (its longest side 1.2 m, its floor at table height), held like a
   * part (the inspect mode's grips: one hand carries and turns it, both turn and size it), your own floor under you.
   * Point at a floor in it and let go of the trigger to stand there, full size.
   */
  private toggleDollhouse(): void {
    if (this.dollhouse) {
      const back = this.dollhouse;
      this.leaveDollhouse();
      this.rig.rotation.y = back.rot;
      this.rig.position.copy(back.pos);
      this.lift = back.lift;
      return void this.say("Full size");
    }
    // The model's box in its own frame (mm), from the mesh's points.
    const box = this.partBox();
    if (box.isEmpty()) return void this.say("Nothing to make small");
    this.dollhouse = { rot: this.rig.rotation.y, pos: this.rig.position.clone(), lift: this.lift };
    this.lift = 0;
    const size = box.getSize(new THREE.Vector3());
    const k = Math.min(1, 1.2 / (Math.max(size.x, size.y, size.z, 1) / 1000));
    // Your own floor at your feet (the rig back at the room's origin), the model held instead.
    this.zup.remove(this.ground);
    this.rig.add(this.floor);
    this.rig.scale.setScalar(1);
    this.rig.position.set(0, 0, 0);
    this.rig.rotation.set(0, 0, 0);
    this.rig.updateMatrixWorld(true);
    // The model's middle 0.9 m in front of you, its floor at table height (0.8 m), the same way round as you faced it.
    const quat = new THREE.Quaternion().setFromAxisAngle(UP, this.dollhouse.rot);
    const mid = toXr(box.getCenter(new THREE.Vector3()).toArray() as Vec3).multiplyScalar(k).applyQuaternion(quat);
    const head = this.head();
    const at = head.clone().add(new THREE.Vector3(0, 0, -0.9).applyAxisAngle(UP, this.headYaw()));
    const pos = new THREE.Vector3(at.x - mid.x, 0.8 - toXr([0, 0, box.min.z]).y * k, at.z - mid.z);
    this.grabs = {};
    this.two = null;
    this.setHeld({ pos, quat, scale: k });
    if (this.roofOff) this.setRoof(true, true);
    this.say("Dollhouse: grip to pick it up, both grips to turn and size it · trigger on a floor to stand there");
  }
  /** Out of the dollhouse (if in it): the model back at full size in the rig, the ground back under it. */
  private leaveDollhouse(): void {
    if (!this.dollhouse) return;
    this.dollhouse = null;
    this.grabs = {};
    this.two = null;
    this.hold.position.set(0, 0, 0);
    this.hold.quaternion.identity();
    this.hold.scale.setScalar(1);
    this.rig.remove(this.floor);
    if (!this.inspecting) this.zup.add(this.ground);
    this.rig.scale.setScalar(1);
    if (this.roofOff) this.setRoof(true, true);
  }
  /** Which way the held model faces, about the vertical: the turn the rig takes to face it the same way at full size. */
  private heldYaw(): number {
    const v = new THREE.Vector3(1, 0, 0).applyQuaternion(this.heldPose().quat);
    return Math.atan2(-v.z, v.x);
  }

  // ------------------------------------------------------------------ menu

  private layoutMenu(): void {
    const n = this.host.notes();
    const b = btn;
    const row = (y: number) => y;
    const show = (pg: MenuPage) => {
      this.menu.title = pg.title;
      this.menu.field = pg.field;
      this.menu.buttons = pg.buttons;
      this.menu.lines = pg.lines;
      this.menu.draw();
    };
    if (this.page === "keys" && this.typing) {
      const pin = this.pins.find((x) => x.id === this.typing!.pin);
      return show(keysPage(this.typing, canRecord() ? { recording: !!this.voice?.recording, seconds: this.voice?.seconds ?? 0, has: !!pin?.audio } : null));
    }
    this.menu.field = null;
    if (this.page === "settings") {
      const p = this.host.prefs();
      return show(settingsPage({ wristMap: p.wristMap ?? "auto", menuOnHand: p.menuOnHand, hints: p.hints !== false, snapTurn: p.snapTurn, smooth: p.smooth, vignette: p.vignette }));
    }
    if (this.inspecting) {
      const s = this.heldPose().scale;
      this.menu.title = "Cocaide VR · holding the part";
      this.menu.buttons = [
        b("tool:measure", "Measure", 0.035, row(0.14), 0.455, this.tool === "measure"),
        b("tool:pin", "Pin", 0.51, row(0.14), 0.455, this.tool === "pin"),
        ...this.measureButtons(b),
        b("oneToOne", `True size (now ${scaleText(s)})`, 0.035, row(0.4), 0.3, Math.abs(s - 1) < 0.005),
        b("bringBack", "Bring it back", 0.35, row(0.4), 0.3),
        b("spin", this.spin ? "Stop spinning" : "Spin it", 0.665, row(0.4), 0.3, this.spin),
        b("walk", "Walk in it", 0.035, row(0.53), 0.3),
        b("undo", "Undo", 0.35, row(0.53), 0.3),
        b("exit", "Leave VR", 0.665, row(0.53), 0.3, false),
      ];
      this.menu.lines = [`Shown ${scaleText(s)} · measures stay true size`, "Grip holds · both grips turn and size · A undo · B 1:1 · Y bring back"];
      this.menu.draw();
      return;
    }
    if (this.page === "finish") return show(finishPage({ group: this.finishGroup, look: this.finishLook, count: this.freshFinishes() }));
    if (this.page === "goto") {
      const pg = gotoPage(this.places(), this.gotoPageNo, this.host.prefs().wristMap ?? "auto");
      this.gotoPageNo = pg.page;
      return show(pg);
    }
    if (this.page === "show") {
      const pg = showPage(this.showList(), this.hiddenGroups, this.showPage, this.roofOff, niceName);
      this.showPage = pg.page;
      return show(pg);
    }
    if (this.page === "camera") {
      const c = this.cam;
      return show(cameraPage({ focal: c.focal, shape: c.shape, level: c.level, notes: c.notes, grid: c.grid, photos: this.photosTaken, when: this.light.when, playing: this.light.playing, pano: c.pano }));
    }
    if (this.page === "sun") {
      const l = this.light;
      return show(sunPage({ site: l.site, siteGuessed: l.siteGuessed, when: l.when, playing: l.playing, shadows: l.shadows, ao: { on: this.ao.on, failure: this.ao.failure }, torch: this.torch.visible }));
    }
    const tools: [VrTool, string][] = [["teleport", "Teleport"], ["measure", "Measure"], ["pin", "Pin"], ["move", "Move"], ["finish", "Finish"], ["camera", "Camera"]];
    this.menu.title = "Cocaide VR";
    this.menu.buttons = [
      b("settings", "Settings", 0.79, 0.015, 0.175, false, undefined, 0.075),
      ...tools.map(([t, l], i) => b(`tool:${t}`, l, 0.035 + i * 0.157, row(0.14), 0.147, this.tool === t)),
      ...this.measureButtons(b),
      b("showhide", this.hiddenGroups.size ? `Show / hide (${this.hiddenGroups.size} hidden)` : "Show / hide", 0.035, row(0.4), 0.3, this.hiddenGroups.size > 0),
      b("goto", "Go to…", 0.35, row(0.4), 0.3),
      this.host.canInspect?.() ? b("inspect", "Hold it", 0.665, row(0.4), 0.3) : b("dollhouse", this.dollhouse ? "Full size" : "Dollhouse", 0.665, row(0.4), 0.3, !!this.dollhouse),
      b("nextPin", `Next pin (${n.pins.filter((x) => !x.done).length + this.pins.length})`, 0.035, row(0.53), 0.22),
      b("undo", "Undo", 0.27, row(0.53), 0.22),
      b("sun", sunButtonLabel(this.light.when), 0.505, row(0.53), 0.22, this.light.playing !== 0),
      b("exit", "Leave VR", 0.74, row(0.53), 0.225, false),
    ];
    const moved = [...this.placed.values()].filter((p) => Math.hypot(...p.move) > 0.5 || p.turn).length;
    this.menu.lines = [
      `${this.pins.length} pin${this.pins.length === 1 ? "" : "s"} · ${moved} moved · ${this.measures.length} measured · ${this.freshFinishes()} finished · kept for the desk when you leave`,
      this.controllers.some((c) => c.active && c.bare)
        ? "Hands: pinch = trigger · fist = grip · left palm up + pinch = menu · right thumb swipe = turn"
        : this.dollhouse
          ? "Dollhouse: grip holds it · both grips turn and size it · trigger on a floor: stand there"
          : "Trigger: the tool · Grip: carry · A undo · B cut above · Y start",
    ];
    this.menu.draw();
  }

  /** The menu's measure row: Points or Faces, snapping (points), clear. */
  private measureButtons(b: (id: string, label: string, x: number, y: number, w: number, on?: boolean) => { id: string; label: string; x: number; y: number; w: number; h: number }) {
    const on = this.tool === "measure";
    return [
      b("measure:points", "Points", 0.035, 0.27, 0.22, on && this.measureMode === "points"),
      b("measure:faces", "Faces · holes", 0.27, 0.27, 0.22, on && this.measureMode === "faces"),
      b("snap", this.snap ? "Snap: on" : "Snap: off", 0.505, 0.27, 0.22, this.snap && on && this.measureMode === "points"),
      b("clearMeasures", `Clear (${this.measures.length})`, 0.74, 0.27, 0.225),
    ];
  }

  private toggleMenu(page: "main" | "keys" = "main"): void {
    // Closing the keyboard (X) keeps what was typed.
    if (this.menuOpen && this.typing && page === "main") return this.finishTyping();
    this.menuOpen = !this.menuOpen;
    // Holding the camera, the menu opens on its settings.
    this.page = page === "main" && this.tool === "camera" ? "camera" : page === "main" && this.tool === "finish" ? "finish" : page;
    if (this.menuOpen) {
      this.layoutMenu();
      const m = this.menu.mesh;
      const mount = this.leftMount();
      if (this.host.prefs().menuOnHand && mount) {
        // Held on the left hand like a tablet: above it, tilted towards you, small enough to hold; it goes where the hand goes.
        mount.add(m);
        m.position.set(0, 0.13, -0.02);
        m.rotation.set(-0.75, 0, 0);
        m.scale.setScalar(0.62);
      } else {
        const head = this.head();
        const fwd = new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, this.headYaw());
        m.scale.setScalar(1);
        m.rotation.set(0, 0, 0);
        m.position.copy(head).add(fwd.multiplyScalar(0.55)).add(new THREE.Vector3(0, -0.2, 0));
        m.lookAt(head.x, m.position.y + 0.08, head.z);
        this.host.scene.add(m);
      }
    } else this.menu.mesh.removeFromParent();
    for (const c of this.controllers) this.hintFor(c);
  }

  private menuPick(id: string): void {
    if (id === "key:done") return this.finishTyping();
    if (id === "key:voice") return void this.toggleVoice();
    if (id.startsWith("key:")) return this.typeKey(id.slice(4));
    if (id.startsWith("tool:")) {
      this.tool = id.slice(5) as VrTool;
      // Out of Move: nothing stays picked (green), so the grip can't carry it from another tool.
      if (this.tool !== "move" && this.selected.size) {
        this.selected.clear();
        this.paintSelection();
        this.placeGizmo();
      }
      if (this.tool === "camera") this.page = "camera";
      else if (this.tool === "finish") this.page = "finish";
      else this.say(`${this.tool[0].toUpperCase()}${this.tool.slice(1)}`);
      this.holdCamera();
    } else if (id === "camera:menu") {
      // The whole menu (the camera stays in hand until another tool is picked).
      this.page = "main";
    } else if (id === "camera:away") {
      this.tool = "teleport";
      this.page = "main";
      this.holdCamera();
      this.say("Camera put away");
    } else if (id.startsWith("camera:")) {
      this.cameraPick(id.slice(7));
    } else if (id === "showhide") {
      this.page = "show";
      this.showPage = 0;
    } else if (id === "finish:menu" || id === "show:back" || id === "goto:back") this.page = "main";
    else if (id === "finish:away") return this.toggleMenu();
    else if (id.startsWith("finish:group:")) this.finishGroup = Number(id.slice(13)) || 0;
    else if (id.startsWith("finish:look:")) {
      const [g, i] = id.slice(12).split(":").map(Number);
      const w = VR_FINISHES[g]?.swatches[i];
      if (w) {
        this.finishLook = w.appearance;
        this.say(`${w.name}: trigger on what to finish`);
      }
    } else if (id === "finish:off") {
      this.finishLook = null;
      this.say("Trigger on a finish to take it off");
    }
    else if (id === "goto") {
      this.page = "goto";
      this.gotoPageNo = 0;
    } else if (id === "goto:start") {
      this.goStart();
      this.say("At the start");
    } else if (id.startsWith("goto:view:")) {
      const v = this.places().find((x) => x.id === id.slice(10));
      if (v) {
        if (this.inspecting) this.toWalk(false);
        this.leaveDollhouse();
        this.lift = 0;
        // Your head where it was when saved (not the room's middle), looking the same way.
        const h = (v.heading * Math.PI) / 180;
        this.standFacing(v.at, [v.at[0] + Math.cos(h) * 1000, v.at[1] + Math.sin(h) * 1000, v.at[2]]);
        this.say(v.name);
      }
    } else if (id === "goto:save") this.saveSpot();
    else if (id === "goto:map") {
      const p = this.host.prefs();
      const next = p.wristMap === "auto" ? "always" : p.wristMap === "always" ? "off" : "auto";
      setVrPrefs({ ...p, wristMap: next });
      this.say(next === "auto" ? "The plan shows when you look at your left wrist" : next === "always" ? "The plan stays on your left wrist" : "No plan on the wrist");
    } else if (id === "menuHand" || id === "set:menu:float" || id === "set:menu:hand") {
      const p = this.host.prefs();
      const onHand = id === "menuHand" ? !p.menuOnHand : id === "set:menu:hand";
      if (onHand !== p.menuOnHand) {
        setVrPrefs({ ...p, menuOnHand: onHand });
        // Put where it now belongs (closed and opened again, on the same page).
        const page = this.page;
        this.toggleMenu();
        this.toggleMenu();
        this.page = page;
        this.layoutMenu();
        this.say(onHand ? "The menu is on your left hand: point at it with the right" : "The menu floats in front of you");
      }
      return;
    } else if (id === "settings") this.page = "settings";
    else if (id === "settings:back") this.page = "main";
    else if (id.startsWith("set:")) this.settingPick(id.slice(4));
    else if (id === "goto:prev") this.gotoPageNo = Math.max(0, this.gotoPageNo - 1);
    else if (id === "goto:next") this.gotoPageNo = (this.gotoPageNo + 1) % Math.max(1, Math.ceil((this.places().length + 1) / 10));
    else if (id === "sun:back") this.page = this.tool === "camera" ? "camera" : "main";
    else if (id === "sun") this.page = "sun";
    else if (id.startsWith("sun:")) this.sunPick(id.slice(4));
    else if (id === "show:prev") this.showPage = Math.max(0, this.showPage - 1);
    else if (id === "show:next") this.showPage = (this.showPage + 1) % Math.max(1, Math.ceil(this.showList().length / 12));
    else if (id === "show:all") {
      this.hiddenGroups.clear();
      this.applyHidden();
    } else if (id.startsWith("show:")) this.toggleShown(id.slice(5));
    else if (id === "measure:points" || id === "measure:faces") {
      this.measureMode = id === "measure:faces" ? "faces" : "points";
      this.tool = "measure";
      this.faceFirst = null;
      this.say(this.measureMode === "faces" ? "Measure faces: point at one to see it, click two for the gap" : "Measure points: click two points");
    } else if (id === "snap") this.snap = !this.snap;
    else if (id === "clearMeasures") {
      for (const m of this.measures) discard(m.objs);
      this.measures = [];
      this.faceFirst = null;
      this.undo = this.undo.filter((u) => u.kind !== "measure");
    } else if (id === "roof") this.setRoof(!this.roofOff);
    else if (id === "start") {
      this.goStart();
      this.say("Back to the start");
    } else if (id === "dollhouse") this.toggleDollhouse();
    else if (id === "oneToOne") this.oneToOne();
    else if (id === "bringBack") this.bringBack();
    else if (id === "spin") this.spin = !this.spin;
    else if (id === "walk") this.toWalk();
    else if (id === "inspect") this.toInspect();
    else if (id === "nextPin") this.nextPin();
    else if (id === "undo") this.undoLast();
    else if (id === "exit") return this.exit();
    this.layoutMenu();
    for (const c of this.controllers) this.hintFor(c);
  }

  /** A choice on the Settings page, kept as the desk keeps it. */
  private settingPick(what: string): void {
    const p = this.host.prefs();
    const [k, v] = what.split(":");
    if (k === "map") setVrPrefs({ ...p, wristMap: v === "always" || v === "off" ? v : "auto" });
    else if (k === "hints") setVrPrefs({ ...p, hints: !(p.hints !== false) });
    else if (k === "turn") setVrPrefs({ ...p, snapTurn: v === "45" ? 45 : v === "90" ? 90 : 30 });
    else if (k === "smooth") setVrPrefs({ ...p, smooth: !p.smooth });
    else if (k === "vignette") setVrPrefs({ ...p, vignette: !p.vignette });
  }

  /** The places to go to: those in the document, then those saved in this visit. */
  private places(): VrView[] {
    return [...this.host.notes().views, ...this.newViews];
  }

  /** Where you stand now, the way you face, kept as a place to come back to ("Spot 3"). */
  private saveSpot(): void {
    if (this.dollhouse || this.inspecting) return void this.say("Stand in it at full size to save a spot");
    const s = this.standing();
    const name = freeViewName(this.places());
    this.newViews.push({ id: newId("view"), name, at: s.at.map((v) => Math.round(v)) as Vec3, heading: s.heading });
    this.say(`Saved: ${name} (rename it at the desk: Settings > VR)`);
  }

  /** A button of the Camera page. */
  private cameraPick(what: string): void {
    const c = this.cam;
    const at = what.indexOf(":");
    const kind = at < 0 ? what : what.slice(0, at);
    const value = at < 0 ? "" : what.slice(at + 1);
    if (kind === "lens") c.focal = Number(value);
    else if (kind === "shape") c.setShape(value as Shape);
    else if (kind === "level") c.level = value as Level;
    else if (kind === "notes") c.notes = !c.notes;
    else if (kind === "grid") c.grid = !c.grid;
    else if (kind === "pano") {
      c.pano = !c.pano;
      this.say(c.pano ? "360° photo: the trigger takes the whole view round you" : "Back to the lens");
    } else if (kind === "lens" || kind === "shape" || kind === "level") c.pano = false;
  }

  /** The camera in the right hand while the Camera tool is in use, put away otherwise. */
  private holdCamera(): void {
    const r = this.controller("right");
    if (this.tool === "camera" && r) {
      if (this.cam.device.parent !== r.grip) r.grip.add(this.cam.device);
    } else this.cam.device.removeFromParent();
  }

  /**
   * The 360° photo: all round from your eyes, level, the way you face in its middle (walking); held into a dollhouse
   * or round a part, from the camera's lens instead, the way it points.
   */
  private shootPano(): Promise<{ pixels: Uint8Array; width: number; height: number }> {
    const small = !!this.dollhouse || this.inspecting;
    const at = small ? new THREE.Vector3().setFromMatrixPosition(this.cam.lens.matrixWorld) : this.head();
    let yaw = this.headYaw();
    if (small) {
      const f = new THREE.Vector3(0, 0, -1).transformDirection(this.cam.lens.matrixWorld);
      if (Math.hypot(f.x, f.z) > 1e-6) yaw = Math.atan2(-f.x, -f.z);
    }
    return shootPano(this.host.renderer, this.host.scene, at, yaw, 0.05 * this.cam.scale, [...this.photoHides(), this.cam.device]);
  }

  /** What a photo leaves out: hands, rays, the menu, labels, handles; pins and measures unless asked. */
  private photoHides(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [this.target, this.vignette, this.pointer, this.menuDot, this.menu.mesh, this.gizmo, this.map.group];
    for (const c of this.controllers) out.push(c.grip, c.arc, ...(c.handView ? [c.handView.mesh] : []), ...(c.handSpace ? [c.handSpace] : []));
    if (this.toast) out.push(this.toast);
    if (this.faceHover) out.push(...this.faceHover.objs, this.faceHover.label);
    if (this.measuring) out.push(this.measuring.marker, ...(this.measuring.live ? liveObjs(this.measuring.live) : []));
    if (this.heightCard) out.push(this.heightCard.sprite);
    if (!this.cam.notes) {
      for (const objs of this.pinObjs.values()) out.push(...objs);
      for (const m of this.measures) out.push(...m.objs);
      out.push(...this.keptMeasures);
    }
    return out;
  }

  /** Take a photo with the camera: drawn at full size, kept in the browser's photos. */
  async takePhoto(): Promise<{ width: number; height: number; caption: string; bytes: number } | null> {
    const r = this.controller("right");
    if (!r || this.cam.busy || !this.session) return null;
    this.cam.busy = true;
    this.cam.scale = this.dollhouse || this.inspecting ? this.heldPose().scale : 1;
    this.cam.aim(r.grip);
    this.cam.flash();
    this.pulse("right", 0.8, 60);
    try {
      const pano = this.cam.pano;
      const shot = pano ? await this.shootPano() : await this.cam.shoot(this.host.renderer, this.host.scene, this.photoHides());
      let blob = await pixelsToJpeg(shot.pixels, shot.width, shot.height);
      // Tagged as a panorama, so photo apps and sites let you look round it.
      if (pano) blob = new Blob([withPanoXmp(new Uint8Array(await blob.arrayBuffer()), shot.width, shot.height) as BlobPart], { type: "image/jpeg" });
      const caption = `${pano ? "360° panorama" : lensText(this.cam.focal, this.cam.shape, this.cam.level)} · sun ${sunTimeText(this.light.when)}`;
      await savePhoto({ project: this.host.project?.() ?? "Cocaide", taken: new Date().toISOString(), width: shot.width, height: shot.height, from: "vr", caption, blob, ...(pano ? { pano: true } : {}) });
      this.photosTaken++;
      this.lastPhoto = { width: shot.width, height: shot.height, caption, bytes: blob.size };
      this.say(`Photo ${this.photosTaken} saved`);
      if (this.menuOpen && this.page === "camera") this.layoutMenu();
      return this.lastPhoto;
    } catch (e) {
      this.say(`The photo didn't work: ${(e as Error).message}`);
      return null;
    } finally {
      this.cam.busy = false;
    }
  }

  /** A button of the Sun page. */
  private sunPick(what: string): void {
    if (what === "torch") {
      this.torch.visible = !this.torch.visible;
      return this.say(this.torch.visible ? "Torch on: it lights where your left hand points" : "Torch off");
    }
    const said = this.light.pick(what);
    if (said) this.say(said);
    if (what === "ao" && this.ao.failure) this.say("Soft shading can't run on this headset");
    else if (what === "ao") {
      this.ao.setOn(!this.ao.on);
      try {
        localStorage.setItem(LOOK_KEY, JSON.stringify({ ao: this.ao.on }));
      } catch {
        /* not kept */
      }
      this.say(this.ao.on ? "Soft shading on: corners and the floor by walls darken a little" : "Soft shading off");
    }
  }

  // ------------------------------------------------------------------ the plan on the wrist

  /** The wrist's plan shown or not (looking at the hand, or always), drawn again now and then, and where the right ray meets it. */
  private updateMap(): void {
    const m = this.map;
    const p = this.host.prefs();
    const mode = p.wristMap ?? "auto";
    const mount = this.leftMount();
    if (mount && m.group.parent !== mount) mount.add(m.group);
    // The menu held on the hand follows it from controller to bare hand and back.
    if (this.menuOpen && p.menuOnHand && mount && this.menu.mesh.parent && this.menu.mesh.parent !== this.host.scene && this.menu.mesh.parent !== mount) mount.add(this.menu.mesh);
    // The left wrist turned toward you (where the plan goes, whatever its setting): the left hand's label makes way.
    m.board.updateWorldMatrix(true, false);
    {
      const n = new THREE.Vector3(0, 0, 1).transformDirection(m.board.matrixWorld);
      const toHead = this.head().sub(new THREE.Vector3().setFromMatrixPosition(m.board.matrixWorld)).normalize();
      this.wristUp = !!mount && n.dot(toHead) > (this.wristUp ? 0.45 : 0.6);
    }
    const can = !!mount && !!this.planBox && !this.dollhouse && !this.inspecting && mode !== "off" && !(this.menuOpen && p.menuOnHand);
    let show = false;
    if (can && mode === "always") show = true;
    else if (can) {
      // Looking at the wrist: the board faces your eyes (a little hysteresis, so it doesn't flicker at the edge).
      m.board.updateWorldMatrix(true, false);
      const n = new THREE.Vector3(0, 0, 1).transformDirection(m.board.matrixWorld);
      const toHead = this.head().sub(new THREE.Vector3().setFromMatrixPosition(m.board.matrixWorld)).normalize();
      this.mapLooking = n.dot(toHead) > (this.mapLooking ? 0.55 : 0.75);
      show = this.mapLooking;
    }
    if (show && this.planBox) {
      const s = this.standing();
      const now = performance.now();
      if (!m.group.visible || now - m.drawnAt > 1500 || Math.abs(s.at[2] - m.drawnFloor) > 300) {
        m.draw(this.host.renderer, this.host.scene, this.planBox, s.at[2], 1200, (q) => this.zup.localToWorld(new THREE.Vector3(...q)), this.mapHides());
        m.drawnAt = now;
      }
      m.setYou(s.at[0], s.at[1], s.heading);
    }
    m.group.visible = show;
    this.mapAt = null;
    const r = this.controller("right");
    if (show && r && !this.menuOpen) {
      const ray = this.menuRay;
      ray.ray.origin.setFromMatrixPosition(r.grip.matrixWorld);
      ray.ray.direction.set(0, 0, -1).transformDirection(r.grip.matrixWorld);
      this.mapAt = ray.intersectObject(m.board, false)[0] ?? null;
    }
    m.pointAt(this.mapAt?.uv ?? null);
  }

  /** What the wrist's plan leaves out: what a photo does, and the notes (pins and measures). */
  private mapHides(): THREE.Object3D[] {
    const out = [...this.photoHides(), ...this.keptMeasures];
    for (const objs of this.pinObjs.values()) out.push(...objs);
    for (const m of this.measures) out.push(...m.objs);
    return out;
  }

  /** The trigger on the wrist's plan: stand there (on a floor at about your level), facing the way you face. */
  private mapTeleport(uv: THREE.Vector2): void {
    const xy = this.map.modelAt(uv);
    if (!xy) return;
    const feet = this.standing().at[2];
    const z = this.floorUnder(xy, feet + 1500);
    if (z === null) return void this.say("No floor there");
    this.lift = 0;
    const t = this.zup.localToWorld(new THREE.Vector3(xy[0], xy[1], z));
    const head = this.head();
    this.rig.position.add(new THREE.Vector3(head.x - t.x, -t.y, head.z - t.z));
    this.rig.updateMatrixWorld(true);
    this.pulse("right", 0.3, 20);
  }

  /** For tests: a spot on the wrist's plan (0–1 across and up) in the room, to aim at. */
  mapWorldOf(u: number, v: number): number[] {
    this.map.board.updateWorldMatrix(true, false);
    return this.map.board.localToWorld(new THREE.Vector3((u - 0.5) * MAP_SIZE, (v - 0.5) * MAP_SIZE, 0)).toArray();
  }

  /** Where the right hand's ray meets the open menu, if it does. */
  private menuHit(): THREE.Intersection | null {
    const c = this.controller("right");
    if (!c || !this.menuOpen) return null;
    const r = this.menuRay;
    r.ray.origin.setFromMatrixPosition(c.grip.matrixWorld);
    r.ray.direction.set(0, 0, -1).transformDirection(c.grip.matrixWorld);
    return r.intersectObject(this.menu.mesh, false)[0] ?? null;
  }

  // ------------------------------------------------------------------ the frame

  /** A button's press (true once, on the frame it goes down) or release. */
  private edge(hand: string, b: number, down: boolean): "press" | "release" | null {
    const key = `${hand}:${b}`;
    if (down && !this.pressed.has(key)) {
      this.pressed.add(key);
      return "press";
    }
    if (!down && this.pressed.has(key)) {
      this.pressed.delete(key);
      return "release";
    }
    return null;
  }

  /** The model's mesh copied with its triangles sorted by look (see `draw`); the mesh hidden while VR draws the copy. */
  /** What the soft shading is worked out from: the model as shown (hidden faces collapsed) and the moved pieces where they are. */
  private aoSources(): AoSource[] {
    const m = this.host.mesh();
    const pos = m?.geometry.getAttribute("position");
    const out: AoSource[] = [];
    if (m && pos && m.geometry.index) out.push({ pos: pos.array, index: m.geometry.index.array });
    for (const p of this.placed.values()) {
      const gp = p.ghost.geometry.getAttribute("position");
      if (p.ghost.visible && gp) out.push({ pos: gp.array, index: null, matrix: p.ghost.matrix });
    }
    return out;
  }
  /** The materials that take the soft shading: the model's (shared by what VR draws of it), the moved pieces', the lawn's. */
  private aoMaterials(): THREE.Material[] {
    const m = this.host.mesh();
    const out = m ? [m.material].flat() : [];
    for (const p of this.placed.values()) out.push(...[p.ghost.material].flat());
    out.push(this.ground.material as THREE.Material);
    return out;
  }

  private buildDraw(): void {
    this.dropDraw();
    const m = this.host.mesh();
    this.draw = m ? makeDrawCopy(m) : null;
  }
  private dropDraw(): void {
    if (this.draw) dropDrawCopy(this.draw);
    this.draw = null;
  }
  /** Faces hidden (what is being carried) from the model and from what VR draws of it; null shows them all again. */
  private hiddenNow: number[] | null = null;
  /** The ray tree skips these faces' triangles (null: none). */
  private markHidden(faces: number[] | null): void {
    const r = this.rays;
    if (!r) return;
    r.skip.fill(0);
    const ranges = r.view.mesh?.faceRanges ?? [];
    for (const f of faces ?? []) {
      const g = ranges[f];
      if (g) r.skip.fill(1, g.start / 3, (g.start + g.count) / 3);
    }
  }
  private hide(faces: number[] | null): void {
    this.hiddenNow = faces;
    this.markHidden(faces);
    this.host.hideFaces(faces);
    this.ao.dirty();
    // VR's copy also leaves out the faces under a finish's skin (the skin is drawn in their place; rays still find them).
    if (this.draw) {
      const skinned = [...this.finished.values()].filter((f) => f.skin).flatMap((f) => f.item.faces);
      const all = [...(faces ?? []), ...skinned];
      hideInCopy(this.draw, all.length ? all : null, this.host.view()?.mesh?.faceRanges ?? []);
    }
  }

  private frame(): void {
    // Timed by the page's own clock: the frame's time can be on another clock (an emulator's), and a step back in
    // it would walk you backwards.
    const t = performance.now();
    const dt = Math.max(0, Math.min(0.1, (t - this.last) / 1000));
    this.last = t;
    if (this.voice?.recording) {
      if (this.voice.seconds >= VOICE_MAX_S) void this.stopVoice();
      else if (t - this.voiceDrawn > 500 && this.menuOpen && this.page === "keys") {
        this.voiceDrawn = t;
        this.layoutMenu();
      }
    }
    if (this.light.step(dt)) {
      // The Sun page's clock kept up a few times a second, not every frame (each redraw sends the panel to the GPU).
      if (this.menuOpen && this.page === "sun" && t - this.sunDrawn > 200) {
        this.sunDrawn = t;
        this.layoutMenu();
      }
    }
    this.light.update(this.zup, this.host.scene);
    const am = this.host.mesh();
    if (am) this.ao.update(am.matrixWorld, this.inspecting ? null : this.aoGround);
    // The model rebuilt while in VR: draw the new one (sorted again); shown again by the desktop's display style: hide it.
    const m = this.host.mesh();
    // Seen first as the desk left it (a model rebuilt meanwhile too), before VR's copy hides it: that is what leaving
    // puts back.
    this.solid.hold(m, false);
    if (this.draw && m !== this.draw.from) {
      this.buildDraw();
      this.applyHidden();
      this.light.mark(this.host.model, [this.ground, ...this.floor.children]);
      this.ao.dirty();
    } else if (this.draw?.from.visible) this.draw.from.visible = false;
    this.solid.hold(m, !this.draw);
    // Holding a part: it goes in front of you once the headset knows where you are.
    if (this.inspecting && this.needsPlace && this.head().lengthSq() > 0.01) {
      this.needsPlace = false;
      this.bringBack();
    }
    const prefs = this.host.prefs();
    let walking = 0;
    // Where the right ray meets the menu: worked out once a frame, for the hover and the ray's look below.
    this.menuAt = this.menuHit();
    const hover = this.menuAt?.uv ? (this.menu.at(this.menuAt.uv)?.id ?? null) : null;
    if (hover !== this.menu.hover && this.menuOpen) {
      this.menu.hover = hover;
      this.menu.draw();
      // A light tick in the hand as the pointer comes onto a button.
      if (hover) this.pulse("right", 0.12, 8);
    }
    this.updateMap();
    this.pickActive();
    {
      const r = this.controller("right");
      const at = r && !this.menuOpen && !this.mapAt && this.tool !== "camera" && !this.carry && !this.inspecting ? this.audioPinAt(r) : null;
      if (at !== this.audioAt) {
        // A light tick as the hand comes onto a pin that speaks, its label a little bigger while pointed at.
        this.audioLabel?.scale.multiplyScalar(1 / 1.15);
        this.audioLabel = at ? (this.pinObjs.get(at)?.[0]?.children.find((x) => (x as THREE.Sprite).isSprite) ?? null) : null;
        this.audioLabel?.scale.multiplyScalar(1.15);
        if (at) this.pulse("right", 0.15, 10);
        this.audioAt = at;
      }
    }
    for (const c of this.controllers) {
      const src = c.source;
      if (!c.active || !src) continue;
      const gp = src.gamepad;
      const hand = src.handedness;
      if (hand !== "left" && hand !== "right") continue;
      // A bare hand stands in for the controller: a pinch the trigger, a fist the grip, its gestures the buttons.
      const bare = !!src.hand;
      if (bare !== !!c.bare) {
        c.bare = bare;
        this.hintFor(c);
      }
      // A bare hand has no controller to draw: no cone.
      if (c.knob && (hand === "left" || this.tool !== "camera")) c.knob.visible = !bare;
      let btn: (b: number) => boolean;
      let sx: number;
      let sy: number;
      if (bare) {
        c.handView?.update(c.handSpace ?? null);
        const h = handAsController(hand, (i) => !!gp?.buttons[i]?.pressed, !gp && !!c.handView?.pinch, !!c.handView?.fist);
        btn = (b) => (b === BUTTONS.trigger ? h.trigger : b === BUTTONS.squeeze ? h.squeeze : b === BUTTONS.a ? h.a : b === BUTTONS.b ? h.b : false);
        [sx, sy] = [h.sx, h.sy];
      } else {
        // The slot was a bare hand a moment ago: its joints go.
        if (c.handView?.joints) c.handView.update(null);
        if (!gp) continue;
        btn = (b) => !!gp.buttons[b]?.pressed;
        [sx, sy] = [gp.axes[2] ?? 0, gp.axes[3] ?? 0];
      }
      // Grip: hold the part (inspecting), or pick up and put down furniture.
      const g = this.edge(hand, BUTTONS.squeeze, btn(BUTTONS.squeeze));
      if (g === "press") {
        if (this.inspecting || this.dollhouse) this.grabPart(hand);
        else if (this.tool === "move") this.grab(hand);
        else if (this.itemAt(this.cast(c, true))?.movable) this.say("To move furniture, pick Move in the menu (X)");
      } else if (g === "release") {
        if (this.inspecting || this.dollhouse) this.releasePart(hand);
        else if (this.carry?.hand === hand) this.drop();
      }
      // Trigger.
      const tr = this.edge(hand, BUTTONS.trigger, btn(BUTTONS.trigger));
      if (hand === "right" && this.menuOpen) {
        if (tr === "press" && hover) this.menuPick(hover);
      } else if (hand === "right" && this.mapAt) {
        if (tr === "press" && this.mapAt.uv) this.mapTeleport(this.mapAt.uv);
      } else if (hand === "right" && this.audioAt) {
        if (tr === "press") this.playPin(this.audioAt);
      } else if (hand === "left" || this.tool === "teleport") {
        if (tr === "press") this.aiming = { hand };
        else if (tr === "release" && this.aiming?.hand === hand) {
          this.aiming = null;
          c.arc.visible = false;
          this.target.visible = false;
          this.teleport();
          this.pulse(hand);
        }
      } else if (this.tool === "measure") {
        if (this.measureMode === "faces") {
          if (tr === "press") this.pickFace(c);
        } else if (tr === "press") this.measureDown(c);
        else if (tr === "release") this.measureUp(c);
      } else if (this.tool === "camera") {
        if (tr === "press") void this.takePhoto();
      } else if (this.tool === "pin") {
        if (tr === "press") this.dropPin(c);
      } else if (this.tool === "finish") {
        if (tr === "press") this.finishAt(c, hand);
      } else if (this.tool === "move") {
        // The trigger picks pieces (and lets them go), or turns the selection on a handle; the grip moves it.
        if (tr === "press") {
          const knob = this.handleAt(c);
          if (knob) this.startTurn(hand, knob);
          else this.toggleSelect(hand);
        } else if (tr === "release" && this.turning?.hand === hand) this.endTurn();
      }
      // Holding the part in one hand: that hand's stick pushes it away or pulls it in, along the hand.
      const holding = (this.inspecting || !!this.dollhouse) && !!this.grabs[hand] && !this.two;
      if (holding && Math.abs(sy) > 0.2) this.grabs[hand]!.premultiply(new THREE.Matrix4().makeTranslation(0, 0, sy * dt * 0.8));
      // Sticks: the right turns you (or what you carry), the left walks.
      if (!holding && (hand === "right" || (this.carry && this.carry.hand === hand))) {
        if (Math.abs(sx) > 0.7 && !this.turned[hand]) {
          this.turned[hand] = true;
          if (this.carry) this.stickTurn(sx > 0 ? -TURN_STEP : TURN_STEP);
          else if (hand === "right") {
            const head = this.head();
            const a = ((sx > 0 ? 1 : -1) * prefs.snapTurn * Math.PI) / 180;
            this.rig.position.sub(head).applyAxisAngle(UP, a).add(head);
            this.rig.rotation.y += a;
          }
        } else if (Math.abs(sx) < 0.3) this.turned[hand] = false;
      }
      // The right stick up and down: up and down like a lift (to sit on a sofa or stand at a bench at its real height),
      // until a teleport puts you back on the floor.
      // With the camera: the right stick up and down zooms instead.
      if (hand === "right" && this.tool === "camera" && !this.menuOpen && Math.abs(sy) > 0.25 && Math.abs(sx) < 0.5 && !this.turned.right) {
        this.cam.focal = Math.min(FOCAL_MAX, Math.max(FOCAL_MIN, this.cam.focal * Math.exp(-sy * dt * 1.1)));
      } else if (hand === "right" && this.tool !== "camera" && !holding && !this.inspecting && !this.dollhouse && this.carry?.hand !== "right") {
        // Held up or down (not sideways, and not straight after a turn) for a moment before it lifts.
        const wants = Math.abs(sy) > 0.25 && Math.abs(sx) < 0.5 && !this.turned.right;
        this.liftHold = wants ? this.liftHold + dt : 0;
        if (wants && this.liftHold >= LIFT_DELAY) {
          const to = Math.min(LIFT_MAX, Math.max(LIFT_MIN, this.lift - sy * LIFT_SPEED * dt));
          this.rig.position.y -= to - this.lift;
          this.lift = to;
          this.lifting = true;
          this.falling = false;
        } else if (this.lifting && Math.abs(sy) < 0.2) {
          this.lifting = false;
          const cm = Math.round(Math.abs(this.lift) * 100);
          this.say(cm < 2 ? "At your own height" : `${this.lift > 0 ? "Up" : "Down"} ${cm} cm (teleport to stand on the floor again)`);
        }
      }
      if (hand === "left" && prefs.smooth && !this.dollhouse && Math.hypot(sx, sy) > 0.15 && !(this.carry?.hand === "left") && !holding) {
        // Walk the way you look (level), the world sliding the other way; the floor followed up a step or a stair.
        const yaw = this.headYaw();
        const fwd = new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, yaw);
        const right = new THREE.Vector3().crossVectors(fwd, UP);
        const move = fwd.multiplyScalar(-sy).add(right.multiplyScalar(sx)).multiplyScalar(prefs.speed * dt);
        this.rig.position.sub(move);
        if (!this.inspecting) this.followFloor();
        walking = Math.min(1, Math.hypot(sx, sy));
      }
      // Buttons: X menu, Y start (left); A undo, B roof (right). Holding a part: Y undo; A true size, B bring it back.
      if (this.edge(hand, BUTTONS.a, btn(BUTTONS.a)) === "press") {
        if (hand === "left") {
          // A bare hand's palm-up pinch may have begun as a pinch: it opens the menu, it doesn't teleport.
          if (bare && this.aiming?.hand === "left") this.aiming = null;
          this.toggleMenu();
        }
        else this.undoLast();
      }
      if (this.edge(hand, BUTTONS.b, btn(BUTTONS.b)) === "press") {
        if (hand === "left") {
          if (this.inspecting) {
            this.bringBack();
            this.say("Brought back in front of you");
          } else {
            this.goStart();
            this.say("Back to the start");
          }
        } else if (this.inspecting) this.oneToOne();
        else this.setRoof(!this.roofOff);
      }
    }
    if (this.falling && !walking && !this.inspecting && !this.dollhouse) this.followFloor();
    if (this.carry) this.drag();
    if (this.turning) this.dragTurn();
    if (this.inspecting) {
      this.dragPart();
      if (this.spin && !this.grabs.left && !this.grabs.right) this.spinPart(dt);
      this.sizeNotes();
    } else if (this.dollhouse) {
      this.dragPart();
      if (this.roofOff && this.host.renderer.clippingPlanes[0]) this.host.renderer.clippingPlanes[0].copy(this.roofPlane());
    }
    if (this.measures.length || this.faceHover) this.sizeCards();
    // The arc while a trigger is held for teleporting.
    for (const c of this.controllers) if (!this.aiming || this.aiming.hand !== c.hand) c.arc.visible = false;
    if (this.aiming) {
      const c = this.controller(this.aiming.hand);
      if (c) {
        const pts = this.aim(c);
        c.arc.geometry.setFromPoints(pts);
        (c.arc.material as THREE.LineBasicMaterial).color.set(this.hit ? 0x4fc3f7 : 0xe5484d);
        c.arc.visible = true;
        this.target.visible = !!this.hit;
        if (this.hit) this.target.position.copy(this.hit).add(new THREE.Vector3(0, 0.01, 0));
      }
    }
    // The right hand's ray: long when it points at the menu or a tool needs it, with a dot where it lands.
    const r = this.controller("right");
    this.pointer.visible = false;
    this.menuDot.visible = false;
    if (r) {
      // The camera aims by itself: no ray, no ball where it lands, and the hand's own model put away for it.
      const holding = this.tool === "camera";
      const tooled = !this.menuOpen && !this.mapAt && this.tool !== "teleport" && !holding;
      if (r.knob) r.knob.visible = !holding && !r.bare;
      let len = this.menuOpen ? 2 : 0.6;
      // On the menu: the ray stops at the panel and is drawn over it, a ball where it lands (lit over a button), as
      // menus in VR games do; else drawn among the model as usual.
      const onMenu = this.menuAt;
      const rayMat = r.ray.material as THREE.LineBasicMaterial;
      rayMat.depthTest = !this.menuOpen;
      rayMat.opacity = onMenu ? 0.9 : 0.55;
      r.ray.renderOrder = this.menuOpen ? 45 : 0;
      if (!onMenu && this.mapAt) len = this.mapAt.distance;
      if (onMenu) {
        len = onMenu.distance;
        this.menuDot.position.copy(onMenu.point);
        (this.menuDot.material as THREE.MeshBasicMaterial).color.set(this.menu.hover ? VR_COLORS.hover : 0xffffff);
        this.menuDot.visible = true;
      }
      if (tooled) {
        const h = this.cast(r, this.tool === "move");
        if (h) {
          len = h.distance;
          const snapAt = this.tool === "measure" && this.measureMode === "points" ? this.measurePoint(r) : null;
          const p = snapAt ? new THREE.Vector3(...snapAt).applyMatrix4(this.zup.matrixWorld) : h.point;
          this.pointer.position.copy(p);
          this.pointer.visible = true;
          (this.pointer.material as THREE.MeshBasicMaterial).color.set(this.tool === "move" ? (this.handleAt(r) ? 0xffc53d : this.itemAt(h) ? 0x30a46c : 0xe5484d) : 0xffc53d);
        }
      }
      r.ray.scale.z = len;
      r.ray.visible = !holding || this.menuOpen;
      // Taking photos (the menu shut): no cones or rays on either hand, nothing in the way of framing the shot.
      if (holding && !this.menuOpen)
        for (const c of this.controllers)
          if (c.active) {
            c.ray.visible = false;
            if (c.knob) c.knob.visible = false;
          }
      // Bare hands: no rays hanging off your fingers. The right one shows only while it points at something it can
      // work: the menu, the wrist plan, a spoken pin, or what the tool lands on. The left never (its arc shows as you aim).
      for (const c of this.controllers) {
        if (!c.active || !c.bare) continue;
        c.ray.visible = c === r && (this.menuDot.visible || !!this.mapAt || !!this.audioAt || this.pointer.visible);
      }
      if (this.tool === "measure" && !this.menuOpen && this.measureMode === "points") this.liveMeasure(r);
      this.showHeight(this.tool === "measure" && !this.menuOpen && this.measureMode === "points" && !this.measuring && !this.inspecting && !this.dollhouse ? r : null);
      if (this.tool === "measure" && !this.menuOpen && this.measureMode === "faces") this.hoverFace(r);
      else this.clearFaceHover();
    }
    // The comfort vignette while walking with the stick.
    if (prefs.vignette && walking > 0) {
      const cam = this.host.renderer.xr.getCamera();
      this.vignette.position.copy(this.head()).add(new THREE.Vector3(0, 0, -0.25).applyQuaternion(cam.quaternion));
      this.vignette.quaternion.copy(cam.quaternion);
      (this.vignette.material as THREE.MeshBasicMaterial).opacity = 0.55 * walking;
      this.vignette.visible = true;
    } else this.vignette.visible = false;
    if (this.toast) {
      if (performance.now() > this.toastUntil) {
        this.host.scene.remove(this.toast);
        disposeSprite(this.toast);
        this.toast = null;
      } else {
        const cam = this.host.renderer.xr.getCamera();
        const fwd = new THREE.Vector3(0, -0.18, -1).applyQuaternion(cam.quaternion);
        this.toast.position.copy(this.head()).add(fwd.multiplyScalar(1.1));
      }
    }
    // The torch shines from the left hand, the way it points, while it is on.
    const left = this.controller("left");
    if (this.torch.visible && left) {
      if (this.torchLens.parent !== left.grip) left.grip.add(this.torchLens);
      this.torch.position.setFromMatrixPosition(left.grip.matrixWorld);
      this.torch.target.position.set(0, 0, -1).applyMatrix4(left.grip.matrixWorld);
      this.torch.target.updateMatrixWorld();
    }
    this.torchLens.visible = this.torch.visible;
    // The camera's screen: what its lens sees now.
    if (this.tool === "camera" && r) {
      if (this.cam.device.parent !== r.grip) this.holdCamera();
      this.cam.scale = this.dollhouse || this.inspecting ? this.heldPose().scale : 1;
      this.cam.aim(r.grip);
      this.cam.drawPreview(this.host.renderer, this.host.scene, this.photoHides(), this.photosTaken);
    }
    this.host.renderer.render(this.host.scene, this.host.renderer.xr.getCamera());
    if (this.ao.check(this.host.renderer)) {
      this.say("Soft shading couldn't run on this headset, so it's off (Sun page says why)");
      if (this.menuOpen) this.layoutMenu();
    }
  }

  /** Walking: a floor up to 400 below or above your feet becomes the floor you stand on (steps, stairs, a deck). */
  /**
   * Walking: up a step (up to 0.45 m) onto what is under you, or down to whatever is below when you walk off something
   * (a table, a deck, a stair): a short drop at once, a longer one quickly but not in one jump.
   */
  private followFloor(): void {
    const head = this.head();
    // Lifted (or lowered) by the right stick, the floor you stand on is that far below (or above) your feet.
    const feet = -this.lift;
    const h = this.rayHit(new THREE.Vector3(head.x, feet + 0.45, head.z), new THREE.Vector3(0, -1, 0), 0.45 + FALL_REACH);
    if (!h) return;
    const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : UP;
    const dy = h.point.y - feet;
    if (n.dot(UP) <= 0.7 || Math.abs(dy) <= 0.005) return;
    this.falling = dy < -FALL_STEP;
    this.rig.position.y -= dy < -0.3 ? Math.max(dy, -FALL_STEP) : dy;
  }

  // ------------------------------------------------------------------ for tests

  /** Where you stand in the model (mm, Z up) and the way you face (degrees from +X). */
  standing(): { at: [number, number, number]; heading: number } {
    const head = this.head();
    const inv = new THREE.Matrix4().copy(this.zup.matrixWorld).invert();
    const p = new THREE.Vector3(head.x, 0, head.z).applyMatrix4(inv);
    const cam = this.host.renderer.xr.getCamera();
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const f = fwd.clone().add(head).applyMatrix4(inv).sub(new THREE.Vector3().copy(head).applyMatrix4(inv));
    return { at: [Math.round(p.x), Math.round(p.y), Math.round(p.z)], heading: Math.round((Math.atan2(f.y, f.x) * 180) / Math.PI) };
  }
  roof(): boolean {
    return this.roofOff;
  }
  state() {
    return {
      tool: this.tool,
      said: this.said,
      audio: { at: this.audioAt, playing: this.playing?.id ?? null },
      hands: Object.fromEntries((["left", "right"] as const).map((h) => {
        const c = this.controller(h);
        return [h, { bare: !!c?.bare, fist: !!c?.handView?.fist, joints: c?.handView?.joints ?? 0, mesh: handMeshShown(c?.handSpace), balls: !!c?.handView?.mesh.visible, cone: !!c?.knob?.visible, label: !!c?.hint?.visible, ray: !!c?.ray.visible }];
      })),
      map: { shown: this.map.group.visible, onIt: !!this.mapAt, rect: this.planBox, menuOnHand: !!this.menu.mesh.parent && this.menu.mesh.parent !== this.host.scene },
      finishes: [...this.finished.entries()].map(([key, f]) => ({ key, color: f.look.color, fresh: f.fresh, skin: !!f.skin?.parent })),
      // Whether VR's copy of the model leaves out the faces under each skin (nothing for it to flicker against).
      finishCovers: [...this.finished.values()].filter((f) => f.skin).map((f) => {
        const d = this.draw;
        const ranges = this.host.view()?.mesh?.faceRanges ?? [];
        if (!d) return false;
        const idx = d.mesh.geometry.index!.array;
        return f.item.faces.every((face) => {
          const r = ranges[face];
          if (!r) return true;
          const k = d.at[r.start / 3];
          return k < 0 || (idx[k * 3 + 1] === idx[k * 3] && idx[k * 3 + 2] === idx[k * 3]);
        });
      }),
      snap: this.snap,
      pinTag: this.pinTag,
      menu: this.menuOpen,
      menuButtons: this.menuOpen ? this.menu.buttons.map((b) => b.id) : [],
      hover: this.menu.hover,
      /** The ball where the right ray meets the menu (null: not on it), and how long the ray is drawn (m). */
      menuDot: this.menuDot.visible ? this.menuDot.position.toArray().map((v) => Math.round(v * 1000)) : null,
      rayLength: Math.round((this.controller("right")?.ray.scale.z ?? 0) * 1000),
      dollhouse: !!this.dollhouse,
      /** Soft shading: on, built (the field's cells and cell size, mm), how long it took, how many times. */
      ao: { on: this.ao.on, ready: !!this.ao.field, building: this.ao.building, cells: this.ao.field ? this.ao.field.dims.reduce((a, b) => a * b, 1) : 0, cell: Math.round(this.ao.field?.cell ?? 0), ms: this.ao.ms, builds: this.ao.builds, ...this.ao.info() },
      /** What the GPU holds for the page (three's count of textures and geometries): steady while you measure. */
      gpu: { textures: this.host.renderer.info.memory.textures, geometries: this.host.renderer.info.memory.geometries },
      /** How far the right stick has lifted you (mm; negative: lowered). */
      lift: Math.round(this.lift * 1000),
      measures: this.measures.map((m) => Math.round(Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]))),
      measureMode: this.measureMode,
      measuring: !!this.measuring,
      cards: this.measures.filter((m) => m.text).map((m) => m.text),
      faceHover: this.faceHover?.text ?? null,
      /** Measuring points: the height above the floor shown at the pointer (mm), null when none is. */
      heightShown: this.heightCard?.sprite.visible ? Math.round(this.heightCard.sprite.userData.up as number) : null,
      pins: this.pins.map((p) => ({ tag: p.tag, at: p.at, ...(p.text ? { text: p.text } : {}) })),
      typing: this.typing?.text ?? null,
      moved: [...this.placed.values()].map((p) => ({ key: p.item.key, move: p.move, turn: p.turn })),
      /** How many of the materials VR draws the model with carry a texture (a .glb model's). */
      textured: ([(this.draw?.mesh ?? this.host.mesh())?.material ?? []].flat() as THREE.MeshStandardMaterial[]).filter((m) => !!m.map).length,
      /** Whether VR's copy of the model has texture coordinates. */
      drawUv: !!(this.draw?.mesh ?? this.host.mesh())?.geometry.getAttribute("uv"),
      /** How many colours each moved piece's copy is drawn in. */
      colours: Object.fromEntries([...this.placed].map(([k, p]) => [k, new Set(p.ghost.geometry.groups.map((g) => g.materialIndex)).size || 1])),
      carrying: this.carry?.key ?? null,
      selected: [...this.selected],
      knobs: this.gizmo.parent ? this.gizmo.children.filter((k) => k.userData.turn !== undefined).map((k) => ({ turn: k.userData.turn as number, at: new THREE.Vector3().setFromMatrixPosition(k.matrixWorld).toArray() })) : [],
      hidden: [...this.hiddenGroups],
      showList: this.showList(),
      mode: this.inspecting ? "inspect" : "walk",
      page: this.page,
      camera: {
        held: !!this.cam.device.parent,
        focal: Math.round(this.cam.focal * 10) / 10,
        shape: this.cam.shape,
        level: this.cam.level,
        notes: this.cam.notes,
        grid: this.cam.grid,
        photos: this.photosTaken,
        last: this.lastPhoto,
        /** The lens: its vertical field of view (degrees), which way it looks (room axes) and its frame's shift. */
        fov: Math.round(this.cam.lens.fov * 10) / 10,
        looks: new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.lens.quaternion).toArray().map((v) => Math.round(v * 1000) / 1000),
        roll: Math.round(((Math.asin(Math.max(-1, Math.min(1, new THREE.Vector3(1, 0, 0).applyQuaternion(this.cam.lens.quaternion).y))) * 180) / Math.PI) * 10) / 10,
        shift: this.cam.lens.view?.enabled ? Math.round((-this.cam.lens.view.offsetY / (this.cam.lens.view.fullHeight / 2)) * 1000) / 1000 : 0,
      },
      sun: { ...this.light.state(this.zup, this.host.scene), lines: this.page === "sun" && this.menuOpen ? this.menu.lines : [], torch: this.torch.visible && !!this.torchLens.parent },
      held: (() => {
        const p = this.heldPose();
        const c = this.heldCentre();
        return { scale: Math.round(p.scale * 1000) / 1000, centre: c.toArray().map((v) => Math.round(v * 1000)), holding: (["left", "right"] as const).filter((h) => !!this.grabs[h]) };
      })(),
    };
  }
  /** For tests: stand at a point (model mm), facing a heading, full size. */
  standAt(start: VrStart): void {
    this.leaveDollhouse();
    this.lift = 0;
    const { rotY, position } = rigFor(start);
    this.rig.rotation.set(0, rotY, 0);
    this.rig.position.copy(position);
  }
  /** For tests: where a point of the model (mm) is in the room (m), to aim a controller at. */
  worldOf(p: Vec3): number[] {
    this.zup.updateWorldMatrix(true, false);
    return this.zup.localToWorld(new THREE.Vector3(...p)).toArray();
  }
  /** For tests: a menu button pressed, as the right trigger on it would. */
  press(id: string): void {
    if (!this.menuOpen) this.toggleMenu();
    this.menuPick(id);
  }
}
