import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { appearanceKey, finishLight } from "../appearance";
import type { Appearance, Vec2, Vec3 } from "../doc/types";
import { DEFAULT_DATUMS, type Datum } from "../features/datum";
import type { EdgeInfo, FaceInfo } from "../kernel";
import type { RebuildView } from "../worker/protocol";
import { CadControls } from "./cadControls";
import {
  DEFAULT_DISPLAY,
  DISPLAY_STYLES,
  loadView,
  nextViewName,
  pushView,
  removeNamedView,
  renameNamedView,
  saveNamedView,
  saveView,
  type CameraState,
  type DisplayState,
  type DisplayStyle,
  type NamedView,
} from "./evaluate/display";
import type { Dimension3D } from "./evaluate/dimensions3d";
import { allows, boxOf, boxSelect, FILTER_KINDS, NO_FILTER, segmentTouches, type Projected, type SelectFilter } from "./evaluate/filter";
import { beginDrag, moveDrag, type HandleDrag, type HandleSpec, type HandleValue } from "./evaluate/handles";
import { loadSpin } from "./sketcher/modify";
import { pointWins } from "./sketcher/scenePick";
import { activePlanes, cutsBody, offsetArrow, sectionPlane, setPlane, type SectionView } from "./evaluate/section";
import { Icon, type IconName } from "./icons";
import { inputPrefs, keyHint, pointer, useCommands, useInputPrefs } from "./input";
import { datumShapes, datumVisible, DEFAULT_DATUM_VIEW, DEFAULT_PLANES, type DatumShape, type DatumView } from "./model/datumDisplay";
import { describeDatum, describeEdge, describeFace, describeSketchPick, describeVertex, EMPTY_SELECTION, fmt, selectionText, vertexPoint, type PickTarget, type Selection, type VertexPick } from "./model/selection";
import { MenuItem, Popup } from "./tools";
import { DatumLayer, type DatumLabel } from "./viewport/datums";
import { EvalLayer, type EvalOverlay } from "./viewport/evalLayer";
import { XrWalk } from "./vr/xrWalk";
import { PhoneWalk } from "./mobile/phoneWalk";
import { itemOfMove, itemsOf, itemTriangles } from "./vr/items";
import { disposeSprite, textSprite } from "./vr/vrText";
import { niceName, PIN_COLORS, PIN_WORDS } from "../doc/vr";
import { useVrPrefs, vrPrefs, vrSupported } from "./vr/vrPrefs";
import type { VrViewProps } from "./vr/types";
import { threadBands, ThreadLayer } from "./viewport/threadLayer";
import { PreviewLayer, type PreviewLook } from "./viewport/preview";
import { entityPolylines3d, sketchAt, sketchEntityAt, type SketchEntityHit } from "./model/sketchPick";
import { deltaText, nextPlane, niceStep, PLANE_AXES, rayPlane, snapToGrid, type WorkPlane , alongAxis, atLength, AXIS_COLORS, AXIS_NAMES} from "./sketch3d/place";
import { entityPolylines } from "../geom/profile";
import { sketchRefText } from "../features/datum";
import { areaZoom, blendRig, distanceToRay, ease, framePoints, nearestOnSegments, nearestToRay, poseOf, rigOf, rotationCentre, VIEW_GLIDE_MS, type CentreWhy, type Pose } from "./viewport/orbit";
import { SectionCaps, type CapSource } from "./viewport/sectionCaps";
import { clipMaterial, clipPlanesOf, SectionPlanes } from "./viewport/sectionLayer";
import { nextBehind, otherLabel, underPointer, type UnderPointer } from "./viewport/selectOther";
import { adjacency, silhouette, type Adjacency } from "./viewport/silhouette";
import { Triad, ViewCube, type CubeTurn } from "./viewport/viewCube";
import { reducedMotion, setViewPrefs, useViewPrefs, viewPrefs } from "./viewport/viewPrefs";
import { triadView, upFor, VIEW_LABEL, VIEW_ORDER, VIEWS, type ViewName } from "./viewport/views";
// Phase P wave 2A: a sketch open in the view.
import type { Frame as PlaneFrame } from "../geom/frame";
import { to3D } from "../geom/frame";
import type { CameraFeed } from "./sketcher/planeView";
import { boxCorners, facingFit, SketchPlaneLayer } from "./viewport/sketchStage";
import { meshTexture as loadMeshTexture } from "./viewport/meshTexture";
import type { MeshLook } from "../kernel/topology";

export type { ViewName } from "./viewport/views";

/**
 * Phase P wave 2A: a sketch open in the view. The view turns to face its plane
 * as it opens (and back when it closes), draws the plane faintly, keeps an
 * element over itself for the sketch canvas (whose middle and right drags and
 * wheel move the view as on the view itself), and reports its camera to the
 * canvas through `feed` after every frame that moves it. The part is always
 * orthographic while a sketch is open.
 */
export interface SketchStage {
  /** The session: a new one turns the view to face its plane, and keeps the view to go back to. */
  id: string;
  frame: PlaneFrame;
  /** Turn to face the plane as the sketch opens (Settings > Mouse). */
  face: boolean;
  /** Go back to the view before when it closes (Settings > Mouse). */
  back: boolean;
  /** The part drawn see-through: its hidden edges show, and can be picked. */
  seeThrough: boolean;
  /** Where the view reports its camera for the canvas. */
  feed: CameraFeed;
  /** The element over the view that the sketch canvas goes into (null when it goes). */
  onStage(el: HTMLDivElement | null): void;
  /** Set by the view: picking and fitting for the sketch canvas. */
  api: { current: SketchViewApi | null };
  /** The world points the sketch spans (flat xyz): Fit frames them with the part. */
  extent(): number[];
  /** Buttons the view bar shows while sketching (See-through, Section at sketch plane). */
  buttons?: ReactNode;
}

/** What the view does for an open sketch. */
export interface SketchViewApi {
  /** The part under these client pixels (an edge, a vertex, a face; the edges behind faces too while see-through), or null. */
  pick(clientX: number, clientY: number): PickTarget | null;
  /** Frames the part and the sketch from where the camera looks now. */
  fit(): void;
  /** Turns to face the sketch plane (again: from behind it), the part and the sketch fitted. */
  face(): void;
  /** A left drag on the sketch's empty space with the trackpad scheme: turns the view (pan: pans it), as a left drag on the view does. */
  drag(phase: "start" | "move" | "end", dx: number, dy: number, pan: boolean): void;
  /** The sketch's extent changed (something was drawn, moved or deleted): the plane is drawn round it again, as the canvas's grid is. */
  replane(): void;
}

// What a click picks and what is selected: plain data, in a pure module (src/ui/model/selection.ts).
export { EMPTY_SELECTION, type PickTarget, type Selection } from "./model/selection";
export type { EvalOverlay } from "./viewport/evalLayer";

/** A photo pinned under the part on XY (spec 5.3): pixel x along +X, pixel y along -Y. Never geometry. */
export interface Underlay {
  /** The image, as a data URL. */
  url: string;
  width: number;
  height: number;
  /** The photo pixel at the model origin. */
  origin: Vec2;
  mmPerPx: number;
  scale: { from: Vec2; to: Vec2; confirmed: boolean };
  opacity: number;
}

/** A handle being dragged: which, and the value it gives now. */
export type HandlePhase = "start" | "move" | "end" | "cancel";

interface Props {
  /** The VR walkthrough: where it starts, and placing that start point in the view (Settings > VR). */
  vr?: VrViewProps;
  view: RebuildView | null;
  /** Bump to re-frame the camera on the current model. */
  fitToken: number;
  /** Bump to re-frame only if the camera hasn't been moved since the last framing (more of an assembly coming in as it loads). */
  softFitToken?: number;
  selection: Selection;
  /** A click on the part (target) or on empty space (null). `additive` when Ctrl, Shift or Cmd is held: the target goes in or out of the selection. */
  onPick(target: PickTarget | null, additive: boolean): void;
  /** A right-click (press and release without dragging): what is under the cursor, and where; `sketch`: a sketch drawn in the view is under it (its menu goes first). */
  onContext?(target: PickTarget | null, clientX: number, clientY: number, sketch?: string): void;
  underlay?: Underlay | null;
  /** While set, a click on the photo reports the pixel clicked instead of picking the part. */
  onPhotoPoint?: ((px: Vec2) => void) | null;
  /** Bodies not drawn (and not picked). */
  hiddenBodies?: ReadonlySet<string>;
  /** Bodies drawn translucent and picked through (an assembly's transparent components). */
  clearBodies?: ReadonlySet<string>;
  /** How each face of the view looks (src/appearance), by face index; null (or none at all): the default colours. */
  appearances?: readonly (Appearance | null)[] | null;
  /** Sketches not drawn (and not picked): hidden in the tree, or used by a feature and not shown. */
  hiddenSketches?: ReadonlySet<string>;
  /** A frame's nodes (Phase J), drawn as labelled points with the sketches. */
  nodes?: FrameNode[];
  /** A short note for the user (a view command that needs a selection, say). */
  onMessage?(text: string): void;
  /** Set by the view: runs one of its commands ("view.fit", "view.normal", "view.top"…), for the right-click menu; `at` is where it was asked (Select Other lists what is under it). */
  commandsRef?: { current: ((id: string, at?: { x: number; y: number }) => void) | null };
  /** The phone walkthrough (the touch viewer's Walk): handed out here for the viewer's controls to drive. */
  walkRef?: { current: PhoneWalk | null };
  /** What is shown of the reference geometry (planes, axes, points, the origin): view state, kept by the app. */
  datumView?: DatumView;
  /** The "Planes" toggle (and its key): every plane, axis and point shown or hidden. */
  onDatumView?(next: DatumView): void;
  /** How the part is drawn: display style and perspective (view state, kept by the app per document). */
  display?: DisplayState;
  onDisplay?(next: DisplayState): void;
  /** The document's name: the camera is remembered under it in this browser, and comes back when the view does. */
  memoryKey?: string;
  /** The section view (null: none set up; off: set up but not shown). */
  section?: SectionView | null;
  /** The section changed in the view: a plane's arrow dragged (live), its label clicked (that plane to the panel). */
  onSection?(next: SectionView): void;
  /** The view bar's Section toggle: on or off, or set up when there is none. */
  onSectionToggle?(): void;
  /** Show the section's panel (its tag clicked, an arrow's value clicked). */
  onSectionPanel?(): void;
  /** The Evaluate tools' marks: measured lines, points, the centre of mass. */
  overlay?: EvalOverlay | null;
  /** A feature's dimensions shown on the model; a double-click on one asks to edit it. */
  dims?: Dimension3D[];
  onDimension?(d: Dimension3D, clientX: number, clientY: number): void;
  /** Drag handles (direct manipulation), and what dragging one does: start, the value as it moves, end or cancel. */
  handles?: HandleSpec[];
  onHandle?(h: HandleSpec, phase: HandlePhase, value: HandleValue): void;
  /** A press on this (an assembly's part that can move) and a drag moves it: whether it can. */
  canDrag?(t: PickTarget): boolean;
  /**
   * Dragging a part: from the point pressed on it, to where the pointer is on the plane through that point facing
   * the view (world mm). A press and release in place is still a click (it picks).
   */
  onDragObject?(phase: "start" | "move" | "end" | "cancel", from: Vec3, to: Vec3, pressed: PickTarget): void;
  /** A click on a handle's value: type one there. */
  onHandleLabel?(h: HandleSpec, clientX: number, clientY: number): void;
  /** The selection filter: only these kinds are picked (empty: anything). */
  filter?: SelectFilter;
  onFilter?(next: SelectFilter): void;
  /** A box dragged over the view (left drag on empty space): what it selected, and whether Ctrl or Shift was held. */
  onBox?(sel: Selection, additive: boolean): void;
  /** A double-click on the part (or empty space: null). */
  onDoubleClick?(target: PickTarget | null): void;
  /** A feature session's preview over the part: what the feature adds and removes, and where it failed (src/ui/viewport/preview.ts). */
  preview?: PreviewLook | null;
  /** What a click on the thing under the pointer would do (a session's field: "Click to add it to Edges"), for the pointer's tip. */
  pickHint?: ((target: PickTarget) => string | null) | null;
  /** Things to light up as if hovered (a session field's chip under the pointer). */
  peek?: PickTarget[] | null;
  /** What a click on the edge under the pointer would take with it (a session's tangency chain): lit up with it as the preselection. */
  pickReach?: ((target: PickTarget) => PickTarget[] | null) | null;
  /** A session's reference field takes other sketches' entities: a click on one drawn in the view goes to it first (true: taken). */
  sketchPick?: ((hit: SketchEntityHit) => boolean) | null;
  /** Model mode, nothing being edited: a click on a sketch's point or line drawn in the view selects it (Shift adds). */
  selectSketches?: boolean;
  /** What a click on such an entity would do, for the pointer's tip ("Click to use it for Axis"). */
  sketchHint?: ((hit: SketchEntityHit) => string | null) | null;
  /** Sketch picking takes whole lines (the members-from-sketch tool): other entities and lines' end points aren't hit. */
  sketchLines?: boolean;
  /** A box dragged while picking whole lines: the sketch lines in it (all of each inside; a right-to-left box: any part). */
  sketchBox?: ((hits: { sketch: string; entity: string }[], additive: boolean) => void) | null;
  /** Sketch entities lit up as picked (the lines the members-from-sketch tool has). */
  sketchMarks?: readonly { sketch: string; entity: string }[] | null;
  /** A 3D sketch being drawn: clicks land on its work plane (Tab cycles), snapped to a grid or to its points. */
  draw3d?: Draw3d | null;
  /** A frame's corners (where members meet): drawn as markers, coloured by how they are joined, picked before the part. */
  corners?: readonly CornerMark[] | null;
  /** The corner selected (its node). */
  selectedCorner?: string | null;
  /** A corner clicked (null: none). */
  onCorner?(node: string | null): void;
  /** Phase P wave 2A: a sketch open in the view (see SketchStage). */
  sketch?: SketchStage | null;
}

export interface FrameNode {
  name: string;
  at: Vec3;
}

const NO_NODES: FrameNode[] = [];
const NO_DIMS: Dimension3D[] = [];
const NO_HANDLES: HandleSpec[] = [];

/** Body colours, in the order bodies are made, for a part of more than one. */
export const BODY_COLORS = ["#c4cad3", "#8fb8e3", "#e3b98f", "#a9d39f", "#d3a9d6", "#e09c9c", "#94d1cf", "#d6cf96"];

const SKETCH_OPACITY = 0.55;
const PICK_PIXELS = 6;
/**
 * Whether midpoints and circle centres are picked like vertices: when the
 * filter asks for points without also asking for both faces and edges (the
 * Vertices filter on, or a field that takes a point), so ordinary picking of
 * edges and faces is never pulled to a midpoint.
 */
export function snapPoints(f: SelectFilter): boolean {
  return f.has("vertices") && !(f.has("faces") && f.has("edges"));
}

/** How near (pixels) to the end of an edge a click picks the vertex there. */
const VERTEX_PIXELS = 8;
const SELECT_COLOR = 0xf28c28;
const HOVER_COLOR = 0x2f7bff;
const SCALE_COLOR = 0xe8590c;
const SCALE_CONFIRMED_COLOR = 0x2b8a3e;
/** Pixels of pointer travel before a left press becomes a box. */
const BOX_SLOP = 5;

interface Hover {
  x: number;
  y: number;
  target: PickTarget;
}

// The standard views (where each looks from, which way is up) are in src/ui/viewport/views.ts.
const VIEW_ICON: Record<ViewName, IconName> = { front: "viewFront", back: "front", left: "right", right: "viewRight", top: "viewTop", bottom: "top", iso: "viewIso", dimetric: "iso", trimetric: "iso" };
/** The quick buttons under the view. */
const QUICK_VIEWS: ViewName[] = ["iso", "top", "front", "right"];
const FILTER_ICON: Record<string, IconName> = { faces: "filterFaces", edges: "filterEdges", vertices: "filterVertices", planes: "filterPlanes", bodies: "filterBodies" };

/** Reads a CSS custom property so the scene follows the page theme. */
function cssColor(el: Element, name: string, fallback: string): THREE.Color {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  return new THREE.Color(v || fallback);
}

/** A frame's corner in the view. */
export interface CornerMark {
  node: string;
  at: Vec3;
  kind: "mitre" | "butt" | "none";
  /** What the tip says ("butt · post_1 runs through"). */
  text: string;
}

/** Drawing a 3D sketch in the view (src/ui/sketch3d). */
export interface Draw3d {
  plane: WorkPlane;
  /** The point the next line starts from, or null (the next click starts a chain). */
  anchor: Vec3 | null;
  points: { id: string; at: Vec3 }[];
  segments: { a: Vec3; b: Vec3 }[];
  /** The sketch being drawn (its own overlay isn't snapped to as another sketch's). */
  sketch: string;
  /** A click: where (snapped), the existing point it is on, if any, and the other sketch's point or line it is on, if any (it follows that). */
  onPlace(p: { at: Vec3; snap: string | null; link?: { sketch: string; point: string; t?: number }; by?: (number | string)[] }): void;
  /** An "=expression" typed as a length, worked out against the part's parameters (null: it doesn't read). */
  evaluate?(expr: string): number | null;
  /** One of its points dragged to a new place (on the work plane through where it was). */
  onMovePoint(id: string, at: Vec3): void;
  onPlane(plane: WorkPlane): void;
  /** Escape or a double-click: the line ends here. */
  onEnd(): void;
}

interface ViewportApi {
  setModel(view: RebuildView | null): void;
  /** The reference geometry shown (already filtered), and the origin triad's arm length (null: hidden). */
  setDatums(shapes: DatumShape[], originSize: number | null): void;
  setHiddenBodies(hidden: ReadonlySet<string>): void;
  setHiddenSketches(hidden: ReadonlySet<string>): void;
  setSelection(sel: Selection): void;
  setSketchesVisible(visible: boolean): void;
  setNodes(nodes: FrameNode[]): void;
  /** Sketch entities lit up as picked. */
  setSketchMarks(marks: readonly { sketch: string; entity: string }[]): void;
  /** The 3D sketch being drawn changed: draw it again. */
  redrawDraw3d(): void;
  /** A length typed while drawing a 3D sketch: the next point that far along the line under way (false: no line under way). */
  drawLength(len: number, expr?: string): boolean;
  /** The frame's corners, and the one selected. */
  setCorners(list: readonly CornerMark[], selected: string | null): void;
  setUnderlay(u: Underlay | null): void;
  /** See the photo through the part (while picking points on it). */
  setGhost(ghost: boolean): void;
  /** Bodies drawn translucent and picked through (an assembly's transparent components). */
  setClearBodies(names: ReadonlySet<string>): void;
  /** How each face looks, by face index (null: the default): recolours the part, its shape untouched. */
  setFaceAppearances(looks: readonly (Appearance | null)[] | null): void;
  /** Frame the whole photo from above. */
  fitPhoto(): void;
  fit(dir?: Vec3, up?: Vec3): void;
  /** Square to a face: from its outside, or from behind if already looking at it. */
  normalTo(normal: Vec3): void;
  /** Frames the part from a standard view (gliding, unless `instant`); a standard view unpins the rotation centre. */
  orient(name: ViewName, instant?: boolean): void;
  /** Keyboard view moves: degrees (about the rotation centre), pixels, a zoom factor. */
  turn(yawDeg: number, pitchDeg: number): void;
  pan(dx: number, dy: number): void;
  zoom(factor: number): void;
  roll(deg: number): void;
  /** How the part is drawn. */
  setDisplay(d: DisplayState): void;
  setSection(s: SectionView | null): void;
  setOverlay(o: EvalOverlay | null): void;
  setDims(d: Dimension3D[]): void;
  setHandles(h: HandleSpec[]): void;
  setFilter(f: SelectFilter): void;
  /** Frames what is selected, from where the camera is. False when nothing is selected. */
  zoomToSelection(sel: Selection): boolean;
  /** Back to the view before this one. False when there is none. */
  previousView(): boolean;
  /** The camera now, to save under a name. */
  camera(): CameraState;
  /** Glides to a saved camera. */
  goTo(c: CameraState): void;
  /** A view cube click or arrow, or a triad click. */
  look(dir: Vec3, up: Vec3): void;
  cubeTurn(kind: CubeTurn): void;
  /** Zoom to area: the next left-drag draws the area (true), or not. */
  setAreaMode(on: boolean): void;
  /** Every face and edge under these client pixels, nearest first (Select Other). */
  under(clientX: number, clientY: number): UnderPointer[];
  /** Lights one up while the Select Other list is hovered (null: none). */
  preview(t: PickTarget | PickTarget[] | null): void;
  /** A feature session's preview: what the feature adds and removes (null: none). */
  setPreview(look: PreviewLook | null): void;
  /** Clears the pinned rotation centre. */
  unpin(): void;
  setCubeVisible(v: boolean): void;
  /** Phase P wave 2A: a sketch opens on `frame` (turning to face it when `face`), or closes (null; back to the view before when `back`). */
  setSketch(s: { frame: PlaneFrame; face: boolean } | null, back?: boolean): void;
  /** The element over the view the sketch canvas lies in: the view's mouse works on it too. */
  setStage(el: HTMLElement | null): void;
  sketchApi: SketchViewApi;
  dispose(): void;
}

const NO_BODIES: ReadonlySet<string> = new Set();
const NO_PLANES: THREE.Plane[] = [];

export function Viewport({
  vr,
  view,
  fitToken,
  softFitToken = 0,
  selection,
  onPick,
  onContext,
  underlay = null,
  onPhotoPoint = null,
  hiddenBodies = NO_BODIES,
  clearBodies = NO_BODIES,
  appearances = null,
  hiddenSketches = NO_BODIES,
  nodes = NO_NODES,
  onMessage,
  commandsRef,
  walkRef,
  datumView = DEFAULT_DATUM_VIEW,
  onDatumView,
  display = DEFAULT_DISPLAY,
  onDisplay,
  memoryKey = "",
  section = null,
  onSection,
  onSectionToggle,
  onSectionPanel,
  overlay = null,
  dims = NO_DIMS,
  onDimension,
  handles = NO_HANDLES,
  onHandle,
  canDrag,
  onDragObject,
  onHandleLabel,
  filter = NO_FILTER,
  onFilter,
  onBox,
  onDoubleClick,
  preview = null,
  pickHint = null,
  peek: peekList = null,
  pickReach = null,
  sketchPick = null,
  selectSketches = false,
  sketchLines = false,
  sketchBox = null,
  sketchMarks = null,
  draw3d = null,
  corners = null,
  selectedCorner = null,
  onCorner,
  sketchHint = null,
  sketch = null,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<ViewportApi | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const contextRef = useRef(onContext);
  contextRef.current = onContext;
  const photoPointRef = useRef(onPhotoPoint);
  photoPointRef.current = onPhotoPoint;
  // Read by the view's own listeners, which are made once: always the newest.
  const live = useRef({ onHandle, canDrag, onDragObject, onHandleLabel, onDimension, onBox, onDoubleClick, memoryKey, onMessage, onSection, onSectionPanel, section, onArea: (on: boolean) => setAreaMode(on), onPinned: (on: boolean) => setPinned(on), sketch });
  live.current = { onHandle, canDrag, onDragObject, onHandleLabel, onDimension, onBox, onDoubleClick, memoryKey, onMessage, onSection, onSectionPanel, section, onArea: (on: boolean) => setAreaMode(on), onPinned: (on: boolean) => setPinned(on), sketch };
  const vrLive = useRef(vr);
  vrLive.current = vr;
  /** The VR walkthrough and the start marker, from inside the view's set-up. */
  const vrNotesRef = useRef<THREE.Group | null>(null);
  const vrApi = useRef<{ enter(): void; sync(): void; dispose(): void } | null>(null);
  const [vrOk, setVrOk] = useState(false);
  const [vrHint, setVrHint] = useState<string | null>(null);
  const vrPrefsNow = useVrPrefs();
  useEffect(() => {
    let on = true;
    void vrSupported().then((ok) => on && setVrOk(ok));
    return () => {
      on = false;
    };
  }, []);
  // Everything the desk view draws from the VR notes, and a note to glide to (the magnifier in the review panel).
  useEffect(() => vrApi.current?.sync(), [vr?.start, vr?.placing, vr?.showStart, vr?.pins, vr?.moves, vr?.measures, vr?.notesHidden, vr?.focus]);
  const [hover, setHover] = useState<Hover | null>(null);
  /** Another sketch's entity under the pointer, when a session's reference field takes one (its tip, in the view's pixels). */
  const [sketchHover, setSketchHover] = useState<{ x: number; y: number; hit: SketchEntityHit } | null>(null);
  const [drawTip, setDrawTip] = useState<{ x: number; y: number; text: string; snap: string | null } | null>(null);
  const [cornerTip, setCornerTip] = useState<{ x: number; y: number; mark: CornerMark } | null>(null);
  const [showSketches, setShowSketches] = useState(true);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number; crossing: boolean; area?: boolean } | null>(null);
  /** Zoom to area is waiting for its box. */
  const [areaMode, setAreaMode] = useState(false);
  /** Select Other's list, at the pointer. */
  const [others, setOthers] = useState<{ x: number; y: number; list: UnderPointer[] } | null>(null);
  /** A rotation centre is pinned (a middle-click on the part). */
  const [pinned, setPinned] = useState(false);
  const infoRef = useRef<{ faces: FaceInfo[]; edges: EdgeInfo[]; datums: Record<string, Datum> }>({ faces: [], edges: [], datums: {} });
  infoRef.current = { faces: view?.faces ?? [], edges: view?.edges ?? [], datums: view?.datums ?? {} };
  /** The camera as it is when the view mounts: none remembered, or the one this document's view was left at. */
  const restoredAtMount = useRef(false);
  /** Has the user turned, panned, zoomed or picked a view since the camera was last framed for them? */
  const cameraTouched = useRef(false);

  useEffect(() => {
    const el = host.current!;
    // A stencil buffer for the section view's caps.
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, stencil: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.localClippingEnabled = true;
    // Touch: the view takes the fingers (no page scroll or browser zoom on it): src/ui/cadControls.
    renderer.domElement.style.touchAction = "none";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 10000);
    camera.up.set(0, 0, 1);
    // Orthographic view: the same eye, target and up as the perspective camera (which the controls move),
    // its frame the size the perspective one sees at the target. Zoom, pan and rotate work the same either way.
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
    let perspective = DEFAULT_DISPLAY.perspective;
    /** The camera that draws and picks: perspective or orthographic. */
    const eye = (): THREE.PerspectiveCamera | THREE.OrthographicCamera => (perspective ? camera : ortho);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x6f7480, 1.1);
    hemi.position.set(0, 0, 1); // sky is +Z in this Z-up scene
    scene.add(hemi);
    // Key and fill are in camera space (x right, y up, z toward the viewer), so
    // lighting follows the view: faces that point up-screen read brightest.
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(0.35, 1, 0.55);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(-0.8, -0.3, 0.6);
    // Their targets ride with the camera too, so the light comes from the same side of the view however near the
    // eye is to the part (zoomed in, or orthographic, where the eye's place along the line of sight is arbitrary).
    camera.add(key, fill, key.target, fill.target);
    scene.add(camera);

    const model = new THREE.Group();
    const overlays = new THREE.Group();
    const helpers = new THREE.Group();
    const marks = new THREE.Group(); // hover and selection highlights
    const photoGroup = new THREE.Group(); // the pinned photo and its scale line
    const nodeGroup = new THREE.Group(); // a frame's nodes
    // Planes, axes, points and the origin triad.
    const datums = new DatumLayer({ plane: 0x4f7fbf, border: 0x3a6aa6, axis: 0x3a4a63, point: 0x2f4f7f, select: SELECT_COLOR, hover: HOVER_COLOR });
    // The section's caps and drawn planes, and the Evaluate tools' marks, handles and labels.
    const capColor = cssColor(el, "--section-cap", "#e9a23b");
    const capHatch = cssColor(el, "--section-hatch", "#9a5b10");
    const caps = new SectionCaps();
    const sectionPlanes = new SectionPlanes({ fill: cssColor(el, "--section-plane", "#3a8dde"), border: cssColor(el, "--section-plane-border", "#2f74c0"), active: cssColor(el, "--section-plane-active", "#1c64b8") });
    const evalLayer = new EvalLayer(el, {
      onDimension: (d, x, y) => live.current.onDimension?.(d, x, y),
      onHandleLabel: (h, x, y) => (h.kind === "section" ? sectionLabel(h) : live.current.onHandleLabel?.(h, x, y)),
    });
    // A feature session's preview: what it adds in the accent colour, what it removes as a red ghost.
    const previewLayer = new PreviewLayer(el, { add: cssColor(el, "--preview-add", "#1f6feb"), remove: cssColor(el, "--preview-remove", "#e5484d") });
    let previewLook: PreviewLook | null = null;
    scene.add(helpers, photoGroup, model, datums.group, caps.group, sectionPlanes.group, overlays, marks, nodeGroup, evalLayer.group, previewLayer.group);
    /** A 3D sketch being drawn: its lines and points, the work plane's grid, the line under way. */
    const drawGroup = new THREE.Group();
    scene.add(drawGroup);
    /** The frame's corners: a marker each, the selected one ringed, the one under the pointer lit. */
    const cornerGroup = new THREE.Group();
    scene.add(cornerGroup);
    let cornerList: readonly CornerMark[] = [];
    let cornerSel: string | null = null;
    let cornerHot: string | null = null;
    const CORNER_COLOR = { mitre: 0x2e9e5b, butt: 0xf28c28, none: 0x8a94a6 } as const;
    const redrawCorners = () => {
      disposeGroup(cornerGroup);
      for (const kind of ["mitre", "butt", "none"] as const) {
        const list = cornerList.filter((c) => c.kind === kind);
        if (!list.length) continue;
        const g = new THREE.BufferGeometry().setFromPoints(list.map((c) => new THREE.Vector3(...c.at)));
        const dots = new THREE.Points(g, new THREE.PointsMaterial({ color: CORNER_COLOR[kind], size: 9, sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.9 }));
        dots.renderOrder = 9;
        cornerGroup.add(dots);
      }
      for (const [node, size, color] of [
        [cornerSel, 17, SELECT_COLOR],
        [cornerHot, 14, HOVER_COLOR],
      ] as const) {
        const c = node ? cornerList.find((x) => x.node === node) : undefined;
        if (!c) continue;
        const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...c.at)]);
        const ring = new THREE.Points(g, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.45 }));
        ring.renderOrder = 8;
        cornerGroup.add(ring);
      }
      render();
    };
    /** The corner within 9 px of a client point, nearest first. */
    const cornerAt = (x: number, y: number): CornerMark | null => {
      let best: { c: CornerMark; d: number } | null = null;
      for (const c of cornerList) {
        const q = projectPx(c.at);
        const d = q ? Math.hypot(q[0] - x, q[1] - y) : Infinity;
        if (d <= 9 && (!best || d < best.d)) best = { c, d };
      }
      return best?.c ?? null;
    };
    // Phase P wave 3B: cosmetic threads (thread features, tapped holes) drawn as bands on their faces.
    const threads = new ThreadLayer();
    scene.add(threads.group);
    // Temporary axes: every round face's axis, drawn while the view asks for them.
    const axesGroup = new THREE.Group();
    scene.add(axesGroup);
    // Phase P wave 2A: the plane of an open sketch, drawn faintly.
    const sketchPlane = new SketchPlaneLayer({ fill: cssColor(el, "--sketch-plane", "#3a8dde"), border: cssColor(el, "--sketch-plane-border", "#2f74c0") });
    scene.add(sketchPlane.group);
    let photoMesh: THREE.Mesh | null = null;
    let photo: Underlay | null = null;
    let photoTexture: { url: string; texture: THREE.Texture } | null = null;

    let mesh: THREE.Mesh | null = null;
    /** Every edge, body by body (a material each, so a section can leave a body whole). */
    let edgeLines: THREE.LineSegments | null = null;
    /** The edges again, dashed, drawn only where they are hidden (Hidden lines visible). */
    let hiddenLines: THREE.LineSegments | null = null;
    /** Which body each of the edge lines' material groups is. */
    let edgeGroupBodies: (string | undefined)[] = [];
    /** The outlines of curved faces, for the line styles; recomputed as the view turns. Two when a section leaves some bodies whole: the cut bodies', the others'. */
    let outlines: { adj: Adjacency; seen: THREE.LineSegments; hidden: THREE.LineSegments; cut: boolean }[] = [];
    /** The section's bodies when the outlines were made (they split by it). */
    let outlineCutKey = "";
    /** Segment index -> B-rep edge index, for the drawn (non-seam) edges. */
    let segmentEdge: Int32Array = new Int32Array(0);
    let faceRanges: { start: number; count: number }[] = [];
    let edgeRanges: { start: number; count: number }[] = [];
    let edgeSegments: Float32Array = new Float32Array(0);
    let selection: Selection = EMPTY_SELECTION;
    let hovered: PickTarget | null = null;
    /** Another sketch's entity under the pointer (a session's reference field takes it): lit up as the pick a click makes. */
    let sketchHot: SketchEntityHit | null = null;
    /** Sketch entities lit up as picked (the members-from-sketch tool's lines). */
    let sketchPicked: readonly { sketch: string; entity: string }[] = [];
    /** The sketch entity under the pointer that a click would take: a whole line, when picking takes lines. */
    const sketchHitAt = (x: number, y: number): SketchEntityHit | null => {
      const hit = sketchEntityAt(drawnSketches(), projectPx, x, y);
      if (!hit || !sketchLinesRef.current) return hit;
      return hit.type === "line" ? { ...hit, at: undefined } : null;
    };
    /** What is lit up through whatever hides it: Select Other's row under the pointer, a session field's chip under the pointer. */
    let peek: PickTarget[] = [];
    /** One end of an edge per vertex of the part (the lowest edge that ends there stands for it), for picking vertices. */
    let vertices: (VertexPick & { p: Vec3 })[] = [];
    /** Snap points: each edge's midpoint, each circle's and arc's centre; picked like vertices while the filter asks for points (snapPoints). */
    let snaps: (VertexPick & { p: Vec3 })[] = [];
    let shownView: RebuildView | null = null;
    let hidden: ReadonlySet<string> = NO_BODIES;
    /** How each face looks (null: the default colour), and per mesh material the body and the look it draws. */
    let faceLooks: readonly (Appearance | null)[] | null = null;
    let matBody: string[] = [];
    let matLook: (Appearance | null)[] = [];
    /** A soft room reflected in glossy and metallic finishes (made the first time one is shown). */
    let roomEnv: THREE.Texture | null = null;
    const room = () => {
      if (!roomEnv) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        pmrem.dispose();
      }
      return roomEnv;
    };
    let hiddenSketchIds: ReadonlySet<string> = NO_BODIES;
    /** The sketches drawn: the view's, less the hidden ones. */
    const drawnSketches = () => (shownView?.sketches ?? []).filter((k) => !hiddenSketchIds.has(k.id));
    /** Per mesh vertex: the index of its body (as in view.bodies; 0 for a part of one), or −1 in a hidden body. */
    let vertexBody: Int16Array = new Int16Array(0);
    /** The visible bodies' bounding box: what a rotation turns about while it is on screen, and what Fit frames. */
    let visibleBox: THREE.Box3 | null = null;
    let style: DisplayStyle = DEFAULT_DISPLAY.style;
    /** See-through (every surface translucent), and the temporary axes shown. */
    let xray = false;
    let showAxes = false;
    /** The photo's point picking, or a sketch's See-through model: the part drawn translucent. */
    let ghost = false;
    /** Bodies drawn translucent (an assembly's transparent components): looked through when picking. */
    let clear: ReadonlySet<string> = NO_BODIES;
    const isClear = (body: string | undefined) => body !== undefined && clear.has(body);
    let pickFilter: SelectFilter = NO_FILTER;
    let handleList: HandleSpec[] = [];
    /** The section view, and its active planes as three clips with them (keeps where the distance is ≥ 0): the same array while only their numbers change. */
    let sectionState: SectionView | null = null;
    let clipPlanes: THREE.Plane[] = [];
    /** The planes that clip this body: none for a body the section leaves whole. */
    const clipFor = (body: string | undefined): THREE.Plane[] => (cutsBody(sectionState, body) ? clipPlanes : NO_PLANES);
    /** Is this face or edge in a hidden body? */
    const isHidden = (body: string | undefined) => body !== undefined && hidden.has(body);
    /** The active planes' equations (normal into the cut side; normal·p > c is cut), for testing points quickly. */
    let cutTests: { n: Vec3; c: number }[] = [];
    /** Is this point cut away by the section (on the cut side of every active plane, in a body it cuts)? Same rule as cutAwayBy. */
    const cutAway = (p: THREE.Vector3 | Vec3, body?: string) => {
      if (!cutTests.length || !cutsBody(sectionState, body)) return false;
      const [x, y, z] = Array.isArray(p) ? p : [p.x, p.y, p.z];
      return cutTests.every((t) => t.n[0] * x + t.n[1] * y + t.n[2] * z - t.c > 1e-6);
    };
    const bodyName = (i: number): string | undefined => shownView?.bodies?.[i]?.name;

    let radius = 50;
    let center = new THREE.Vector3();

    // Node labels are HTML over the canvas, moved after every render.
    const labels = document.createElement("div");
    labels.className = "node-labels";
    el.appendChild(labels);
    let nodeList: FrameNode[] = [];
    const placeLabels = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      nodeList.forEach((n, i) => {
        const tag = labels.children[i] as HTMLElement | undefined;
        if (!tag) return;
        const v = new THREE.Vector3(...n.at).project(eye());
        const shown = overlays.visible && v.z < 1;
        tag.style.display = shown ? "" : "none";
        tag.style.transform = `translate(${((v.x + 1) / 2) * w + 6}px, ${((1 - v.y) / 2) * h - 18}px)`;
      });
    };
    // The datums' names are HTML over the canvas too.
    const datumTags = document.createElement("div");
    datumTags.className = "datum-labels";
    el.appendChild(datumTags);
    let datumLabels: DatumLabel[] = [];
    const placeDatumLabels = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      datumLabels.forEach((l, i) => {
        const tag = datumTags.children[i] as HTMLElement | undefined;
        if (!tag) return;
        const v = new THREE.Vector3(...l.at).project(eye());
        tag.style.display = v.z < 1 ? "" : "none";
        tag.style.transform = `translate(${((v.x + 1) / 2) * w + 4}px, ${((1 - v.y) / 2) * h - 16}px)`;
      });
    };
    const relabelDatums = () => {
      datumLabels = datums.labels();
      datumTags.replaceChildren(
        ...datumLabels.map((l) => {
          const tag = document.createElement("span");
          tag.className = l.className;
          tag.textContent = l.text;
          tag.dataset.datum = l.key;
          return tag;
        }),
      );
    };

    /** The orthographic camera moved to where the perspective one is, framing what it frames at the target. */
    const syncOrtho = () => {
      const dist = camera.position.distanceTo(controls.target);
      const halfH = dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const halfW = halfH * camera.aspect;
      ortho.left = -halfW;
      ortho.right = halfW;
      ortho.top = halfH;
      ortho.bottom = -halfH;
      ortho.position.copy(camera.position);
      ortho.quaternion.copy(camera.quaternion);
      ortho.up.copy(camera.up);
      // Nothing of the part is cut off in front of the eye, however close it is.
      const reach = Math.max(radius, 1) * 20 + center.distanceTo(controls.target);
      ortho.near = -reach;
      ortho.far = dist + reach;
      ortho.updateProjectionMatrix();
      ortho.updateMatrixWorld();
    };

    /** The outline of the curved faces as seen now (line styles only). */
    const updateOutline = () => {
      const want = style === "hiddenRemoved" || style === "hiddenVisible" || style === "wireframe";
      const look = controls.target.clone().sub(camera.position).normalize();
      for (const outline of outlines) {
        outline.seen.visible = want;
        outline.hidden.visible = want && style === "hiddenVisible";
        if (!want) continue;
        const segs = silhouette(outline.adj, perspective ? (camera.position.toArray() as Vec3) : null, look.toArray() as Vec3);
        for (const obj of [outline.seen, outline.hidden]) {
          obj.geometry.setAttribute("position", new THREE.BufferAttribute(segs, 3));
          obj.geometry.computeBoundingSphere();
        }
        outline.hidden.computeLineDistances();
      }
    };

    /** A phone's walk is drawing the frames itself. */
    let walkOn = false;
    const render = () => {
      // In VR (and on a phone's walk) the walkthrough draws every frame itself.
      if (renderer.xr.isPresenting || walkOn) return;
      if (!perspective) syncOrtho();
      // The VR notes' labels and pin heads stay the same size on screen, however far you zoom.
      if (vrNotesRef.current?.children.length) {
        const wpp = controls.worldPerPixel();
        for (const o of vrNotesRef.current.children) {
          const px = o.userData.px as number | undefined;
          if (!px) continue;
          if ((o as THREE.Sprite).isSprite) {
            const aspect = (o as THREE.Sprite).userData.aspect ?? o.scale.y / o.scale.x;
            o.userData.aspect = aspect;
            o.scale.set(px * wpp, px * wpp * aspect, 1);
          } else o.scale.setScalar(Math.max(1, (px * wpp) / 60));
        }
      }
      updateOutline();
      // The arrows are sized and placed for this camera before the frame is drawn (after it, a frame drawn
      // right after their handles were set showed them unplaced: a speck at the origin, until the next frame).
      evalLayer.update(eye(), controls.worldPerPixel(), el.clientWidth, el.clientHeight);
      renderer.render(scene, eye());
      placeLabels();
      placeDatumLabels();
      previewLayer.place(eye(), el.clientWidth, el.clientHeight);
      cube.update(camera);
      triad.update(camera);
      settleSoon();
      reportSketchCamera();
    };

    // ------------------------------------------------------------ Phase P wave 2A: a sketch open in the view
    /** The open sketch's plane (null: no sketch open), the view to go back to, and the view the opening turned to (while the user hasn't moved it, a model arriving late is fitted again). */
    let stageFrame: PlaneFrame | null = null;
    let stageReturn: Pose | null = null;
    let stageAuto: Pose | null = null;
    let stageListen: (() => void) | null = null;
    /** The camera, for the sketch canvas over the view. */
    const reportSketchCamera = () => {
      const feed = live.current.sketch?.feed;
      if (!stageFrame || !feed) return;
      const { up, right, forward } = controls.axes();
      feed.set({
        right: right.toArray() as Vec3,
        up: up.toArray() as Vec3,
        forward: forward.toArray() as Vec3,
        target: controls.target.toArray() as Vec3,
        wpp: controls.worldPerPixel(),
        width: el.clientWidth,
        height: el.clientHeight,
        sketches: overlays.visible,
      });
    };
    /** The visible part's mesh points and the sketch's (flat xyz): what Fit frames while a sketch is open. */
    const stagePoints = (): number[] => {
      const out: number[] = [];
      const pos = mesh?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
      if (pos) for (let i = 0; i < pos.count; i++) if (vertexBody[i] >= 0) out.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      out.push(...(live.current.sketch?.extent() ?? []));
      return out;
    };
    /** Square onto the sketch plane from its front (the side its normal points to; `behind`: the other), its x to the right, the part and the sketch fitted. */
    const facePose = (frame: PlaneFrame, behind = false): Pose => {
      const dir = new THREE.Vector3(...frame.z).multiplyScalar(behind ? -1 : 1);
      // Framed as the sketch page always was: the sketch, the part seen square on and the origin, with room round them.
      const f = facingFit(frame, stagePoints());
      const dist = (f.wpp * (el.clientHeight || 1)) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      const target = new THREE.Vector3(...f.center);
      return { position: target.clone().addScaledVector(dir, dist), target, up: new THREE.Vector3(...frame.y) };
    };
    /** The plane drawn round the part (its visible box) and the sketch. */
    const drawStagePlane = () => {
      if (!stageFrame) return sketchPlane.set(null);
      const box = visibleBox && !visibleBox.isEmpty() ? boxCorners(visibleBox.min.toArray() as Vec3, visibleBox.max.toArray() as Vec3) : [];
      sketchPlane.set(stageFrame, [...box, ...(live.current.sketch?.extent() ?? [])]);
    };
    const samePose = (a: Pose, b: Pose) => a.position.distanceTo(b.position) < 1e-6 && a.target.distanceTo(b.target) < 1e-6 && a.up.distanceTo(b.up) < 1e-9;
    /** The view is where opening the sketch put it, or still gliding there: the user hasn't moved it since. */
    const atOpening = () => !!stageAuto && (samePose(controls.pose(), stageAuto) || (!!glideAnim && samePose(glideAnim.at(1), stageAuto)));
    /** A sketch opens (turning to face it) or closes (back to the view before). */
    const setSketch = (s: { frame: PlaneFrame; face: boolean } | null, back = true) => {
      if (s) {
        finishGlide();
        stageReturn = controls.pose();
        stageFrame = s.frame;
        controls.pin(null);
        controls.leftTaken = true;
        helpers.visible = false;
        drawStagePlane();
        if (s.face) {
          const to = facePose(s.frame);
          stageAuto = to;
          glideTo(to);
        } else stageAuto = null;
        render();
        return;
      }
      const was = stageReturn;
      stageFrame = null;
      stageReturn = null;
      stageAuto = null;
      controls.leftTaken = areaOn;
      helpers.visible = true;
      drawStagePlane();
      live.current.sketch?.feed.set(null);
      if (back && was) glideTo(was);
      render();
    };
    /** A model that came after the sketch opened (the part before an edited sketch): fitted again, if the view is still where opening put it. */
    const stageModelArrived = () => {
      if (!stageFrame) return;
      drawStagePlane();
      // (While the opening glide still runs, it carries on to the new framing; at rest, it jumps there.)
      if (atOpening()) {
        const gliding = !!glideAnim;
        stageAuto = facePose(stageFrame);
        glideTo(stageAuto, !gliding);
      }
    };
    const sketchApi: SketchViewApi = {
      pick: (x, y) => {
        aim(x, y);
        // See-through, the edges behind the faces are there to pick too.
        return pickPart(x, y, true, !!live.current.sketch?.seeThrough)?.target ?? null;
      },
      fit: () => {
        controls.pin(null);
        fit();
      },
      face: () => {
        if (!stageFrame) return;
        const { forward } = controls.axes();
        // Pressed again while square to it: from behind.
        const facing = forward.dot(new THREE.Vector3(...stageFrame.z)) < -0.9999;
        controls.pin(null);
        glideTo(facePose(stageFrame, facing));
      },
      drag: (phase, dx, dy, pan) => {
        if (pan) {
          if (phase === "move") controls.pan(dx, dy);
          return;
        }
        if (phase === "start") controls.beginDragTurn();
        else if (phase === "move") controls.dragTurn(dx, dy);
        else controls.endDragTurn();
      },
      replane: () => {
        if (!stageFrame) return;
        drawStagePlane();
        render();
      },
    };

    // The camera, once it has stopped moving: remembered for this document, and kept for Previous view.
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let history: CameraState[] = [];
    const cameraState = (): CameraState => ({ position: camera.position.toArray() as Vec3, target: controls.target.toArray() as Vec3, up: camera.up.toArray() as Vec3 });
    const settleSoon = () => {
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        settleTimer = null;
        const cam = cameraState();
        history = pushView(history, cam);
        // Not while a sketch is open: the view it faces is the sketch's, and the view before comes back when it closes.
        if (live.current.memoryKey && mesh && !stageFrame) saveView(live.current.memoryKey, { camera: cam });
      }, 400);
    };
    const poseOfCamera = (c: CameraState): Pose | null => {
      const target = new THREE.Vector3(...c.target);
      if (new THREE.Vector3(...c.position).distanceTo(target) < 1e-9) return null;
      return { position: new THREE.Vector3(...c.position), target, up: new THREE.Vector3(...c.up) };
    };
    const restoreCamera = (c: CameraState, instant = false) => {
      const p = poseOfCamera(c);
      if (p) glideTo(p, instant);
    };

    // View changes glide (Settings > Mouse, on by default; never with the system's reduce motion): the orientation
    // turns the short way round, the target and distance ease. In the automated tests they jump, unless a test
    // turns gliding on through the hook (and it can finish one at once).
    const automated = new URLSearchParams(location.search).has("e2e");
    let testGlides = false;
    /** How long a glide takes (a test may slow it down, to see it partway on a slow machine). */
    let glideMs = VIEW_GLIDE_MS;
    let glideAnim: { at: (t: number) => Pose; frame: number } | null = null;
    const glides = () => viewPrefs().animate && !reducedMotion() && (!automated || testGlides);
    /** Ends a glide now, at the view it was going to. */
    const finishGlide = () => {
      if (!glideAnim) return;
      const a = glideAnim;
      glideAnim = null;
      cancelAnimationFrame(a.frame);
      controls.setPose(a.at(1));
    };
    /** Moves the camera through at(t) for t from 0 to 1 (eased), or straight to at(1). */
    const glide = (at: (t: number) => Pose, instant = false) => {
      finishGlide();
      if (instant || !glides()) return controls.setPose(at(1));
      const start = performance.now();
      const step = () => {
        if (!glideAnim) return;
        const t = Math.min(1, (performance.now() - start) / glideMs);
        if (t >= 1) {
          glideAnim = null;
          controls.setPose(at(1));
          return;
        }
        controls.setPose(at(ease(t)));
        glideAnim.frame = requestAnimationFrame(step);
      };
      glideAnim = { at, frame: requestAnimationFrame(step) };
    };
    /** Glides from the camera now to `to`, ending exactly there. */
    const glideTo = (to: Pose, instant = false) => {
      const a = rigOf(controls.pose());
      const b = rigOf(to);
      glide((t) => (t >= 1 ? to : poseOf(blendRig(a, b, t))), instant);
    };

    // The pinned rotation centre: a ring round a dot, the same size at any zoom, drawn over the part.
    const pivotGroup = new THREE.Group();
    scene.add(pivotGroup);
    const pivotTexture = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      if (!g) return null;
      g.lineWidth = 7;
      g.strokeStyle = "rgba(255,255,255,0.95)";
      g.beginPath();
      g.arc(32, 32, 20, 0, Math.PI * 2);
      g.stroke();
      g.lineWidth = 4;
      g.strokeStyle = "#1c64b8";
      g.beginPath();
      g.arc(32, 32, 20, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = "#1c64b8";
      g.beginPath();
      g.arc(32, 32, 6.5, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 2.5;
      g.strokeStyle = "#fff";
      g.stroke();
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();

    // What the last rotation turned about, and why (for the tests).
    let lastCentre: { point: THREE.Vector3; why: CentreWhy } | null = null;
    /** The centre a rotation starting now turns about: the pinned point, the visible part's middle while it is mostly on screen, else the part under the middle of the view (or the nearest point of it). */
    const centreNow = (): THREE.Vector3 => {
      if (!perspective) syncOrtho();
      const cam = eye();
      cam.updateMatrixWorld();
      const rect = renderer.domElement.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const r = rotationCentre({
        camera: cam,
        box: visibleBox,
        pinned: controls.pinned,
        underCentre: () => {
          aim(cx, cy);
          const hit = pickPart(cx, cy, true);
          return hit ? new THREE.Vector3(...hit.target.point) : null;
        },
        nearestToCentre: () => {
          const pos = mesh?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
          if (!pos) return null;
          aim(cx, cy);
          const { origin, direction } = raycaster.ray;
          const arr = pos.array as ArrayLike<number>;
          const vertex = nearestToRay(arr, origin, direction, {
            ahead: perspective,
            keep: (i) => vertexBody[i] >= 0 && !cutAway([arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]], bodyName(vertexBody[i])),
          });
          // The drawn edges too (visible bodies only): along a long straight edge the mesh has vertices only at its ends.
          const segs = edgeLines?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
          const onEdge = segs ? nearestOnSegments(segs.array as ArrayLike<number>, origin, direction, { ahead: perspective, keep: (k, at) => !cutAway(at, edgeBody(segmentEdge[k])) }) : null;
          if (!vertex || !onEdge) return vertex ?? onEdge;
          return distanceToRay(onEdge, origin, direction) < distanceToRay(vertex, origin, direction) ? onEdge : vertex;
        },
        fallback: controls.target,
      });
      lastCentre = r;
      return r.point;
    };

    // The view cube (top right) and the orientation triad (bottom left), turning with the camera.
    const cube = new ViewCube(el, {
      pick: (t) => { cameraTouched.current = true; look(t.dir, t.up); },
      turn: (kind) => { cameraTouched.current = true; cubeTurn(kind); },
      home: () => { cameraTouched.current = true; orient("iso"); },
      // Dragging the cube turns the view about the same centre a middle-drag would.
      drag: (phase, dx, dy) => (phase === "start" ? controls.beginDragTurn() : phase === "move" ? controls.dragTurn(dx, dy) : controls.endDragTurn()),
    });
    cube.setVisible(viewPrefs().viewCube);
    const triad = new Triad(el, (axis) => {
      cameraTouched.current = true;
      const v = triadView(axis, camera.position.clone().sub(controls.target).toArray() as Vec3);
      look(v.dir, v.up);
    });

    const controls = new CadControls(camera, renderer.domElement, {
      pick: (x, y) => {
        const t = pickAt(x, y, true);
        return t && t.kind !== "datum" ? new THREE.Vector3(...t.point) : null;
      },
      fit: () => fit(),
      showPivot: (p) => {
        disposeGroup(pivotGroup);
        if (p) {
          const g = new THREE.BufferGeometry().setFromPoints([p]);
          const dot = new THREE.Points(g, new THREE.PointsMaterial({ map: pivotTexture ?? undefined, color: pivotTexture ? 0xffffff : 0x1c64b8, size: 22, sizeAttenuation: false, depthTest: false, transparent: true }));
          dot.renderOrder = 11;
          pivotGroup.add(dot);
        }
        live.current.onPinned(!!p);
        render();
      },
      centre: centreNow,
      interrupt: () => {
        cameraTouched.current = true;
        finishGlide();
      },
      changed: render,
    });
    controls.orthographic = !perspective;

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      for (const m of fatMaterials) m.resolution.set(w, h);
      datums.resize(w, h);
      evalLayer.resize(w, h);
      sectionPlanes.resize(w, h);
      sketchPlane.resize(w, h);
      // A sketch opening makes room for its toolbar above the view: it still faces its plane at the page's zoom, unless moved since.
      if (stageFrame && atOpening()) {
        const gliding = !!glideAnim;
        stageAuto = facePose(stageFrame);
        if (gliding) glideTo(stageAuto);
        else controls.setPose(stageAuto);
      }
      render();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const disposeGroup = (g: THREE.Group) => {
      for (const child of [...g.children]) {
        g.remove(child);
        child.traverse((o) => {
          const obj = o as THREE.Mesh;
          obj.geometry?.dispose();
          const mat = obj.material as THREE.Material | THREE.Material[] | undefined;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else if (mat && !fatMaterials.includes(mat as LineMaterial)) mat.dispose();
        });
      }
    };

    // Fat lines for the selection and the hover, and the photo's scale line. The selection's and hover's come twice:
    // clipped by the section, and whole (for an edge of a body the section leaves whole).
    const fatMaterials = [SELECT_COLOR, HOVER_COLOR, SCALE_COLOR, SCALE_CONFIRMED_COLOR, SELECT_COLOR, HOVER_COLOR].map(
      (color) => new LineMaterial({ color, linewidth: 3.5, depthTest: false, transparent: true }),
    );
    const [selectEdgeMat, hoverEdgeMat, scaleMat, scaleConfirmedMat, selectEdgeWhole, hoverEdgeWhole] = fatMaterials;

    const rebuildHelpers = () => {
      disposeGroup(helpers);
      const size = Math.max(10, 10 ** Math.ceil(Math.log10(radius * 2.5)));
      const grid = new THREE.GridHelper(size, 20, cssColor(el, "--grid-major", "#b7bcc6"), cssColor(el, "--grid-minor", "#d9dce2"));
      grid.rotation.x = Math.PI / 2; // into the XY plane
      grid.visible = !photo; // the photo is the backdrop instead
      (grid.material as THREE.Material).transparent = true;
      (grid.material as THREE.Material).opacity = 0.7;
      helpers.add(grid);
      // The origin's triad is drawn with the reference geometry (the datum layer).
    };

    type Frame = { center: THREE.Vector3; radius: number } | { points: ArrayLike<number> };
    /**
     * The camera that frames the part (or `on`: a sphere, or points) from `dir`, or from where the camera looks
     * now: tight on what you see from there (the visible bodies' own outline, not a sphere round them).
     */
    const framed = (dir?: Vec3, on?: Frame, up?: Vec3): Pose => {
      const d = new THREE.Vector3(...(dir ?? (camera.position.clone().sub(controls.target).toArray() as Vec3)));
      if (d.lengthSq() === 0) d.set(...VIEWS.iso.dir);
      d.normalize();
      // Looking straight down or up, +Y is up the screen (-Y from below); otherwise +Z.
      const u = new THREE.Vector3(...(up ?? (dir ? upFor(d.toArray() as Vec3) : (camera.up.toArray() as Vec3))));
      const sphere = (c: THREE.Vector3, r: number): Pose => {
        const dist = (r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.15;
        return { position: c.clone().addScaledVector(d, dist), target: c.clone(), up: u };
      };
      if (on && "center" in on) return sphere(on.center, on.radius);
      // Nothing solid shown (a layout sketch, say): the sketches drawn are what is framed.
      if (!on && !visibleBox) {
        const pts: number[] = [];
        for (const sk of drawnSketches()) for (const e of sk.entities) for (const line of entityPolylines(e)) for (const q of line) pts.push(...to3D(sk.frame, q));
        for (const sk of drawnSketches()) for (const l of sk.lines3d ?? []) pts.push(...l.a, ...l.b);
        for (const sk of drawnSketches()) for (const p of sk.points3d ?? []) pts.push(...p.at);
        if (pts.length >= 6) on = { points: pts };
      }
      const pos = mesh?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
      const pts = on ? on.points : (pos?.array as ArrayLike<number> | undefined);
      const f = pts ? framePoints(pts, d, u, camera.aspect, camera.fov, { perspective, keep: on ? undefined : (i) => vertexBody[i] >= 0 }) : null;
      if (!f) return sphere(center, radius);
      return { position: f.target.clone().addScaledVector(d, f.dist), target: f.target, up: u };
    };
    /** Frames the part (or `on`) from `dir`, or from where the camera is now: gliding there unless `instant`. */
    // While a sketch is open, Fit frames the sketch with the part.
    const fit = (dir?: Vec3, on?: Frame, up?: Vec3, instant = false) => glideTo(framed(dir, on ?? (stageFrame ? { points: stagePoints() } : undefined), up), instant);
    /** A standard view: from its direction, the part fitted; it unpins the rotation centre. */
    const orient = (name: ViewName, instant = false) => {
      controls.pin(null);
      fit(VIEWS[name].dir, undefined, VIEWS[name].up, instant);
    };
    /** A view cube or triad click: look from `dir` with this up, the part fitted (a standard view: unpins). */
    const look = (dir: Vec3, up: Vec3) => {
      controls.pin(null);
      fit(dir, undefined, up);
    };
    /** Turns about the rotation centre (degrees), gliding: the arrow keys, the cube's arrows. */
    const turnBy = (yawDeg: number, pitchDeg: number) => {
      finishGlide();
      const c = centreNow();
      const start = controls.pose();
      const yaw = THREE.MathUtils.degToRad(yawDeg);
      const pitch = THREE.MathUtils.degToRad(pitchDeg);
      glide((t) => controls.turned(yaw * t, pitch * t, c, start));
    };
    const rollBy = (deg: number) => {
      finishGlide();
      const start = controls.pose();
      const a = THREE.MathUtils.degToRad(deg);
      glide((t) => controls.rolled(a * t, start));
    };
    const cubeTurn = (kind: CubeTurn) => {
      if (kind === "left") turnBy(90, 0);
      else if (kind === "right") turnBy(-90, 0);
      else if (kind === "up") turnBy(0, 90);
      else if (kind === "down") turnBy(0, -90);
      else rollBy(kind === "ccw" ? 90 : -90);
    };

    /** Triangles of some faces, sharing the part's vertex buffer. */
    const faceGeometry = (indices: number[]) => {
      if (!mesh || indices.length === 0) return null;
      const src = mesh.geometry;
      const all = src.getIndex()!.array as Uint32Array;
      const parts = indices.filter((i) => faceRanges[i]).map((i) => all.subarray(faceRanges[i].start, faceRanges[i].start + faceRanges[i].count));
      const merged = new Uint32Array(parts.reduce((t, p) => t + p.length, 0));
      let at = 0;
      for (const p of parts) {
        merged.set(p, at);
        at += p.length;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", src.getAttribute("position"));
      g.setAttribute("normal", src.getAttribute("normal"));
      g.setIndex(new THREE.BufferAttribute(merged, 1));
      return g;
    };
    /** Splits faces or edges by whether the section cuts their body. */
    const byCut = (indices: number[], bodyOf: (i: number) => string | undefined): [number[], number[]] => {
      const cut: number[] = [];
      const whole: number[] = [];
      for (const i of indices) (cutsBody(sectionState, bodyOf(i)) ? cut : whole).push(i);
      return [cut, whole];
    };
    const faceBody = (i: number) => shownView?.faces[i]?.body;
    const edgeBody = (i: number) => shownView?.edges[i]?.body;
    /** Faces lit up (selected, hovered), clipped with their bodies; `xray`: seen through whatever is in front (Select Other's list). */
    const faceMesh = (indices: number[], color: number, opacity: number, xray = false) => {
      const group = new THREE.Group();
      byCut(indices, faceBody).forEach((list, k) => {
        const g = faceGeometry(list);
        if (!g) return;
        const m = new THREE.Mesh(
          g,
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthTest: !xray, side: xray ? THREE.DoubleSide : THREE.FrontSide, clippingPlanes: k === 0 ? clipPlanes : NO_PLANES, clipIntersection: clipPlanes.length > 1 }),
        );
        m.renderOrder = xray ? 8 : 4;
        group.add(m);
      });
      return group.children.length ? group : null;
    };

    /** Fat lines along some B-rep edges (`whole`: the material for edges of bodies the section leaves whole). */
    const edgeMarks = (indices: number[], material: LineMaterial, whole: LineMaterial) => {
      const group = new THREE.Group();
      byCut(indices, edgeBody).forEach((list, k) => {
        const pts: number[] = [];
        for (const i of list) {
          const r = edgeRanges[i];
          if (!r) continue;
          for (let n = r.start * 6; n < (r.start + r.count) * 6; n++) pts.push(edgeSegments[n]);
        }
        if (pts.length === 0) return;
        const g = new LineSegmentsGeometry();
        g.setPositions(pts);
        const line = new LineSegments2(g, k === 0 ? material : whole);
        line.renderOrder = 5;
        group.add(line);
      });
      return group.children.length ? group : null;
    };

    /** Dots on vertices (selected, or the one under the pointer). */
    const vertexDots = (points: Vec3[], color: number, size: number) => {
      if (!points.length) return null;
      const g = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
      // A section that leaves some bodies whole doesn't clip the dots (picking already skips what is cut away).
      const planes = sectionState?.bodies ? NO_PLANES : clipPlanes;
      const dots = new THREE.Points(g, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, depthTest: false, clippingPlanes: planes, clipIntersection: planes.length > 1 }));
      dots.renderOrder = 6;
      return dots;
    };

    /** The edges a click on this one would take (its chain, in a session with propagation on), it first. */
    const reachOf = (t: PickTarget & { index: number }): number[] => {
      const r = pickReachRef.current?.(t);
      return r?.length ? r.flatMap((x) => (x.kind === "edge" ? [x.index] : [])) : [t.index];
    };
    /** The sketch entity under the pointer, lit up: its curve as a hovered edge is, and the point of it a click takes. */
    const sketchMark = (): THREE.Object3D | null => {
      const hot = sketchHot;
      if (!hot) return null;
      const sk = shownView?.sketches.find((x) => x.id === hot.sketch);
      const outline = sk ? entityPolylines3d(sk, hot.entity) : [];
      const isPoint = hot.type === "point";
      if (!sk || (!outline.length && !isPoint)) return null;
      const group = new THREE.Group();
      const pts: number[] = [];
      for (const line of outline) for (let i = 0; i + 1 < line.length; i++) pts.push(...line[i], ...line[i + 1]);
      if (pts.length && !hot.at) {
        const g = new LineSegmentsGeometry();
        g.setPositions(pts);
        const l = new LineSegments2(g, hoverEdgeWhole);
        l.renderOrder = 5;
        group.add(l);
      }
      const dot = hot.at || isPoint ? vertexDots([hot.point], HOVER_COLOR, 11) : null;
      if (dot) group.add(dot);
      return group.children.length ? group : null;
    };
    /** The picked sketch entities, drawn as selected edges are. */
    const sketchPickedMark = (): THREE.Object3D | null => {
      if (!sketchPicked.length) return null;
      const pts: number[] = [];
      for (const m of sketchPicked) {
        const sk = drawnSketches().find((x) => x.id === m.sketch);
        if (!sk) continue;
        for (const line of entityPolylines3d(sk, m.entity)) for (let i = 0; i + 1 < line.length; i++) pts.push(...line[i], ...line[i + 1]);
      }
      if (!pts.length) return null;
      const g = new LineSegmentsGeometry();
      g.setPositions(pts);
      const l = new LineSegments2(g, selectEdgeWhole);
      l.renderOrder = 5;
      return l;
    };
    const redrawMarks = () => {
      disposeGroup(marks);
      const edges = shownView?.edges ?? [];
      const pickedVertices = (selection.vertices ?? []).map((v) => vertexPoint(v, edges)).filter((p): p is Vec3 => !!p);
      const sel = [faceMesh(selection.faces, SELECT_COLOR, 0.45), edgeMarks(selection.edges, selectEdgeMat, selectEdgeWhole), vertexDots(pickedVertices, SELECT_COLOR, 10)];
      const hov =
        hovered?.kind === "face" && !selection.faces.includes(hovered.index)
          ? faceMesh([hovered.index], HOVER_COLOR, 0.3)
          : hovered?.kind === "edge" && !selection.edges.includes(hovered.index)
            ? edgeMarks(reachOf(hovered), hoverEdgeMat, hoverEdgeWhole)
            : hovered?.kind === "vertex"
              ? vertexDots([hovered.point], HOVER_COLOR, 10)
              : null;
      // Select Other's row under the pointer: lit up through whatever hides it.
      const peekFaces = peek.flatMap((t) => (t.kind === "face" ? [t.index] : []));
      const peekEdges = peek.flatMap((t) => (t.kind === "edge" ? [t.index] : []));
      const look = [peekFaces.length ? faceMesh(peekFaces, HOVER_COLOR, 0.42, true) : null, peekEdges.length ? edgeMarks(peekEdges, hoverEdgeMat, hoverEdgeWhole) : null];
      for (const o of [...sel, hov, ...look, sketchPickedMark(), sketchMark()]) if (o) marks.add(o);
      datums.mark(selection.datums ?? [], hovered?.kind === "datum" ? hovered.id : null);
      relabelDatums();
      render();
    };

    const edgeMaterials = (obj: THREE.LineSegments | null) => (obj ? ([obj.material].flat() as THREE.LineBasicMaterial[]) : []);
    /** Draws the part the way the display style says: surfaces, edges, hidden edges dashed, outlines. */
    /** The temporary axes: one dashed line per round face's axis (faces on one axis share it), a little past the faces' ends. */
    const drawAxes = () => {
      disposeGroup(axesGroup);
      if (!showAxes || !shownView) return;
      const lines = new Map<string, { o: THREE.Vector3; d: THREE.Vector3; lo: number; hi: number }>();
      for (const f of shownView.faces) {
        const c = f.cylinder;
        if (!c || isHidden(f.body)) continue;
        // The axis as a line: its direction one way round, and its point nearest the world's origin.
        const d = new THREE.Vector3(...c.axis).normalize();
        if (d.x < -1e-9 || (Math.abs(d.x) <= 1e-9 && (d.y < -1e-9 || (Math.abs(d.y) <= 1e-9 && d.z < 0)))) d.negate();
        const p = new THREE.Vector3(...c.origin);
        const o = p.clone().addScaledVector(d, -p.dot(d));
        const key = `${d.toArray().map((x) => Math.round(x * 1e4)).join(",")}|${o.toArray().map((x) => Math.round(x * 100)).join(",")}`;
        const s0 = p.dot(d) + c.axial[0] * new THREE.Vector3(...c.axis).normalize().dot(d);
        const s1 = p.dot(d) + c.axial[1] * new THREE.Vector3(...c.axis).normalize().dot(d);
        const lo = Math.min(s0, s1);
        const hi = Math.max(s0, s1);
        const had = lines.get(key);
        if (had) {
          had.lo = Math.min(had.lo, lo);
          had.hi = Math.max(had.hi, hi);
        } else lines.set(key, { o, d, lo, hi });
      }
      if (!lines.size) return;
      const pts: number[] = [];
      for (const l of lines.values()) {
        const pad = Math.max(2, 0.12 * (l.hi - l.lo));
        const a = l.o.clone().addScaledVector(l.d, l.lo - pad);
        const b = l.o.clone().addScaledVector(l.d, l.hi + pad);
        pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      const size = shownView.mesh ? Math.max(1, (visibleBox && !visibleBox.isEmpty() ? visibleBox.getSize(new THREE.Vector3()).length() : 100) / 120) : 1;
      const segs = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color: 0x1c64b8, dashSize: size * 3, gapSize: size, depthTest: false, transparent: true, opacity: 0.85 }));
      segs.computeLineDistances();
      segs.renderOrder = 9;
      axesGroup.add(segs);
    };
    const applyDisplay = () => {
      if (mesh) {
        const lines = style === "hiddenRemoved" || style === "hiddenVisible" || style === "wireframe";
        mesh.visible = style !== "wireframe";
        // Lines only: the surfaces still hide what is behind them, but draw nothing themselves (and go first).
        mesh.renderOrder = lines ? -1 : 0;
        ([mesh.material].flat() as THREE.MeshStandardMaterial[]).forEach((m, i) => {
          m.colorWrite = !lines;
          // Translucent: everything (see-through, the photo's picking), or this body (a transparent component); else
          // as clear as its appearance says (glass).
          const see = ghost || xray || isClear(matBody[i]);
          const own = matLook[i]?.opacity ?? 1;
          m.transparent = see || own < 1;
          m.opacity = see ? (ghost ? 0.25 : 0.3) * Math.min(1, own + 0.4) : own;
          m.depthWrite = !m.transparent;
          m.needsUpdate = true;
        });
      }
      if (edgeLines) {
        edgeLines.visible = style !== "shaded";
        for (const mat of edgeMaterials(edgeLines)) {
          mat.depthTest = style !== "wireframe";
          mat.needsUpdate = true;
        }
      }
      if (hiddenLines) hiddenLines.visible = style === "hiddenVisible";
      drawAxes();
      for (const outline of outlines) {
        (outline.seen.material as THREE.LineBasicMaterial).depthTest = style !== "wireframe";
        (outline.seen.material as THREE.Material).needsUpdate = true;
      }
      render();
    };

    // ------------------------------------------------------------ the section view

    /** What the caps are made from, kept while the part, the hidden bodies, the bodies cut and the cap colour stay the same (so a drag never rebuilds them). */
    let capCache: { key: string; sources: CapSource[] } | null = null;
    const dropCapCache = () => {
      for (const src of capCache?.sources ?? []) if (src.geometry !== mesh?.geometry) src.geometry.dispose();
      capCache = null;
    };
    let modelVersion = 0;
    const capSources = (): CapSource[] => {
      if (!mesh || !sectionState || !clipPlanes.length) return [];
      const perBody = sectionState.capColour === "bodies" && (shownView?.bodies.length ?? 0) > 1;
      const key = JSON.stringify([modelVersion, [...hidden].sort(), sectionState.bodies, perBody]);
      if (capCache?.key === key) return capCache.sources;
      dropCapCache();
      const faces = shownView?.faces ?? [];
      const capped = (f: FaceInfo) => !isHidden(f.body) && cutsBody(sectionState, f.body);
      const sources: CapSource[] = [];
      if (perBody) {
        (shownView?.bodies ?? []).forEach((b, i) => {
          if (hidden.has(b.name) || !cutsBody(sectionState, b.name)) return;
          const g = faceGeometry(Array.from({ length: b.faces[1] - b.faces[0] }, (_, k) => b.faces[0] + k));
          // Its own look where it has one (the colour of its first face), else its default colour.
          const look = faceLooks?.[b.faces[0]] ?? null;
          const color = new THREE.Color(look ? look.color : BODY_COLORS[i % BODY_COLORS.length]);
          if (g) sources.push({ geometry: g, color, hatch: color.clone().multiplyScalar(0.62) });
        });
      } else {
        const all = faces.every(capped);
        const g = all ? mesh.geometry : faceGeometry(faces.map((f, i) => (capped(f) ? i : -1)).filter((i) => i >= 0));
        if (g) sources.push({ geometry: g, color: capColor, hatch: capHatch });
      }
      capCache = { key, sources };
      return sources;
    };

    /** The visible box as plain numbers (where the section's planes are drawn and their slider runs). */
    const boxNow = (): { min: Vec3; max: Vec3 } | null => (visibleBox && !visibleBox.isEmpty() ? { min: visibleBox.min.toArray() as Vec3, max: visibleBox.max.toArray() as Vec3 } : null);
    /** The section's drag arrows: one per active plane, while the planes are drawn. */
    let sectionHandles: HandleSpec[] = [];
    const makeSectionHandles = (): HandleSpec[] => {
      const v = sectionState;
      if (!v?.on || !v.showPlane) return [];
      return v.planes.flatMap((s, i): HandleSpec[] => {
        if (s.enabled === false) return [];
        const a = offsetArrow(s, boxNow());
        if (!a) return [];
        return [{ id: `section:${i}`, feature: "", key: "offset", origin: a.origin, dir: a.dir, value: s.offset, scale: a.scale, min: null, label: v.planes.length > 1 ? `Section ${i + 1}` : "Section", kind: "section", plane: i }];
      });
    };
    /** Every handle drawn: the feature's, then the section's. */
    const allHandles = () => [...handleList, ...sectionHandles];
    const refreshHandles = () => {
      const all = allHandles();
      // While one is dragged, it keeps its drag (the new numbers are the drag's own).
      const still = drag ? all.find((x) => x.id === drag!.h.id) : undefined;
      if (drag && !still) drag = null;
      evalLayer.setHandles(all, drag ? { h: drag.h, value: drag.value } : null);
    };

    /** Clips each body's materials: by the active planes, or not at all for a body the section leaves whole. */
    const clipModel = () => {
      if (mesh) {
        const mats = [mesh.material].flat() as THREE.Material[];
        mats.forEach((m, i) => clipMaterial(m, clipFor(matBody[i] || (shownView?.bodies ?? [])[0]?.name)));
      }
      for (const obj of [edgeLines, hiddenLines]) edgeMaterials(obj).forEach((m, k) => clipMaterial(m, clipFor(edgeGroupBodies[k])));
      for (const o of outlines) for (const m of [o.seen.material, o.hidden.material] as THREE.Material[]) clipMaterial(m, o.cut ? clipPlanes : NO_PLANES);
      for (const m of [selectEdgeMat, hoverEdgeMat]) clipMaterial(m, clipPlanes);
    };

    /** The section on the part: each cut body's materials clipped, the cuts capped, the planes and their arrows drawn. */
    const applySection = () => {
      const planes = clipPlanesOf(sectionState);
      cutTests = activePlanes(sectionState).map((s) => {
        const p = sectionPlane(s);
        return { n: p.normal, c: p.constant };
      });
      // The same planes moved: their numbers change in place (every material reading them sees it, nothing recompiles).
      const moved = planes.length === clipPlanes.length && planes.length > 0;
      if (moved) planes.forEach((p, i) => clipPlanes[i].copy(p));
      else clipPlanes = planes;
      const cutKey = JSON.stringify(sectionState?.bodies ?? null);
      if (cutKey !== outlineCutKey) buildOutlines();
      clipModel();
      if (!moved) {
        redrawMarks();
        previewLayer.set(previewLook, clipPlanes);
      }
      caps.set(capSources(), clipPlanes, visibleBox && !visibleBox.isEmpty() ? visibleBox.getCenter(new THREE.Vector3()) : center, radius * 2 + 1);
      sectionPlanes.set(sectionState, boxNow());
      sectionHandles = makeSectionHandles();
      refreshHandles();
      render();
    };

    /** The curved faces' outlines (seen, and hidden dashed), for the line styles: split by whether the section cuts their body. */
    const buildOutlines = () => {
      for (const o of outlines) {
        model.remove(o.seen, o.hidden);
        o.seen.geometry.dispose();
        o.hidden.geometry.dispose();
        (o.seen.material as THREE.Material).dispose();
        (o.hidden.material as THREE.Material).dispose();
      }
      outlines = [];
      outlineCutKey = JSON.stringify(sectionState?.bodies ?? null);
      const v = shownView;
      if (!v?.mesh || !mesh) return;
      const edgeColor = cssColor(el, "--edge", "#1f2937");
      for (const cut of sectionState?.bodies ? [true, false] : [true]) {
        const curved = v.faces.map((f) => f.type !== "plane" && !isHidden(f.body) && cutsBody(sectionState, f.body) === cut);
        if (!curved.some(Boolean)) continue;
        const adj = adjacency(v.mesh.positions, v.mesh.indices, faceRanges, curved);
        const seen = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: edgeColor }));
        const hiddenOutline = new THREE.LineSegments(new THREE.BufferGeometry(), dashedMaterial(edgeColor));
        hiddenOutline.renderOrder = 1;
        model.add(seen, hiddenOutline);
        outlines.push({ adj, seen, hidden: hiddenOutline, cut });
      }
      for (const o of outlines) (o.seen.material as THREE.LineBasicMaterial).depthTest = style !== "wireframe";
    };
    /** Hidden lines: dashed and fainter, drawn only where something is in front of them. */
    const dashedMaterial = (color: THREE.Color) =>
      new THREE.LineDashedMaterial({ color, dashSize: radius / 45, gapSize: radius / 70, transparent: true, opacity: 0.45, depthFunc: THREE.GreaterDepth, depthWrite: false });

    /**
     * The part's materials for the view's mesh, each face as it looks (its appearance, else the default colour for its
     * body), as triangle groups on `g`; sets which body and look each material draws.
     */
    const paintMesh = (v: RebuildView, g: THREE.BufferGeometry): THREE.Material | THREE.Material[] => {
    // A face's look, or the default: a colour per body for a part of several, else the part grey.
    const partGrey = cssColor(el, "--part", "#c4cad3");
    const surface = (look: Appearance | null, fallback: THREE.ColorRepresentation, visible = true, meshLook?: MeshLook) => {
      const light = finishLight(look?.finish);
      // A mesh part's face, nothing over it: its own colour and texture, as the .glb has it.
      const own = !look && meshLook;
      const map = own && meshLook.texture ? loadMeshTexture(v, meshLook.texture, () => render()) : null;
      return new THREE.MeshStandardMaterial({
        color: look ? new THREE.Color(look.color) : own ? new THREE.Color(meshLook.color) : fallback,
        ...(map ? { map } : {}),
        ...(meshLook?.doubleSided ? { side: THREE.DoubleSide } : {}),
        metalness: light.metalness,
        roughness: light.roughness,
        ...(light.env > 0 ? { envMap: room(), envMapIntensity: light.env } : {}),
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
        visible,
      });
    };
    const bodies = v.bodies ?? [];
    const looks = faceLooks && faceLooks.length === v.faces.length && faceLooks.some(Boolean) ? faceLooks : null;
    matBody = [];
    matLook = [];
    const meshFaces = v.faces.some((f) => f.mesh);
    if (bodies.length > 1 || looks || meshFaces) {
      // Triangle groups: runs of faces of one body and one look (each body's faces are contiguous), one material each.
      const bodyIndex = new Map(bodies.map((b, i) => [b.name, i]));
      const mats: THREE.Material[] = [];
      const byKey = new Map<string, number>();
      let run: { start: number; end: number; mat: number } | null = null;
      const flush = () => run && g.addGroup(run.start, run.end - run.start, run.mat);
      faceRanges.forEach((r, i) => {
        const bi = bodies.length > 1 ? (bodyIndex.get(v.faces[i]?.body ?? "") ?? 0) : 0;
        const look = looks?.[i] ?? null;
        const ml = v.faces[i]?.mesh;
        const key = `${bi}|${appearanceKey(look)}|${ml && !look ? `${ml.color}|${ml.texture ?? ""}|${ml.doubleSided ? 2 : 1}` : ""}`;
        let mat = byKey.get(key);
        if (mat === undefined) {
          mat = mats.length;
          byKey.set(key, mat);
          const name = bodies[bi]?.name ?? "";
          mats.push(surface(look, bodies.length > 1 ? BODY_COLORS[bi % BODY_COLORS.length] : partGrey, !hidden.has(name), ml));
          matBody.push(name);
          matLook.push(look);
        }
        if (run && run.mat === mat && run.end === r.start) run.end = r.start + r.count;
        else {
          flush();
          run = { start: r.start, end: r.start + r.count, mat };
        }
      });
      flush();
      return mats;
    } else {
      matBody = [bodies[0]?.name ?? ""];
      matLook = [null];
      return surface(null, partGrey);
    }
    };
    /** Each face as it looks now, on the mesh as it is (its shape untouched): a picker's try shows at once. */
    const repaint = () => {
      const v = shownView;
      if (!mesh || !v?.mesh) return setModel(v);
      for (const m of [mesh.material].flat()) m.dispose();
      mesh.geometry.clearGroups();
      mesh.material = paintMesh(v, mesh.geometry);
      dropCapCache();
      applyDisplay();
      clipPlanes = [];
      applySection();
      render();
    };

    const setModel = (v: RebuildView | null) => {
      shownView = v;
      modelVersion++;
      dropCapCache();
      disposeGroup(model);
      disposeGroup(overlays);
      mesh = null;
      edgeLines = null;
      hiddenLines = null;
      edgeGroupBodies = [];
      outlines = [];
      hovered = null;
      vertices = [];
      vertexBody = new Int16Array(0);
      visibleBox = null;
      threads.set(v ? threadBands(v.holes ?? [], v.faces) : []);
      faceRanges = v?.mesh?.faceRanges ?? [];
      edgeRanges = v?.mesh?.edgeRanges ?? [];
      edgeSegments = v?.mesh?.edges ?? new Float32Array(0);
      if (v?.mesh) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(v.mesh.positions, 3));
        g.setAttribute("normal", new THREE.BufferAttribute(v.mesh.normals, 3));
        // A mesh part's texture coordinates (src/mesh/meshPart.ts).
        if (v.mesh.uvs) g.setAttribute("uv", new THREE.BufferAttribute(v.mesh.uvs, 2));
        g.setIndex(new THREE.BufferAttribute(v.mesh.indices, 1));
        g.computeBoundingSphere();
        mesh = new THREE.Mesh(g, paintMesh(v, g));
        const bodies = v.bodies ?? [];
        model.add(mesh);
        // Which body each vertex is in (−1: hidden), and the visible bodies' box: the rotation centre and Fit use them.
        const bodyIndex = new Map(bodies.map((b, i) => [b.name, i]));
        vertexBody = new Int16Array(v.mesh.positions.length / 3).fill(-1);
        const box = new THREE.Box3();
        const p = new THREE.Vector3();
        const idx = v.mesh.indices;
        const pos = v.mesh.positions;
        v.faces.forEach((f, i) => {
          if (isHidden(f.body) || !faceRanges[i]) return;
          const b = f.body !== undefined ? (bodyIndex.get(f.body) ?? 0) : 0;
          const r = faceRanges[i];
          for (let t = r.start; t < r.start + r.count; t++) {
            const vi = idx[t];
            if (vertexBody[vi] >= 0) continue;
            vertexBody[vi] = b;
            box.expandByPoint(p.set(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]));
          }
        });
        visibleBox = box.isEmpty() ? null : box;
        // Draw every edge except seams, body by body (a material each); remember which edge each segment belongs to.
        const names = bodies.length > 1 ? bodies.map((b) => b.name) : [undefined];
        const known = new Set(names);
        const groupOf = (body: string | undefined) => (names.length > 1 && body !== undefined && known.has(body) ? body : names.length > 1 ? undefined : names[0]);
        const pts: number[] = [];
        const owners: number[] = [];
        const groups: { start: number; count: number; body: string | undefined }[] = [];
        for (const name of names.length > 1 ? [...names, undefined] : names) {
          const first = owners.length;
          edgeRanges.forEach((r, i) => {
            const e = v.edges[i];
            if (e?.seam || isHidden(e?.body) || groupOf(e?.body) !== name) return;
            for (let k = r.start; k < r.start + r.count; k++) {
              for (let c = 0; c < 6; c++) pts.push(edgeSegments[k * 6 + c]);
              owners.push(i);
            }
          });
          if (owners.length > first) groups.push({ start: first * 2, count: (owners.length - first) * 2, body: name });
        }
        segmentEdge = Int32Array.from(owners);
        edgeGroupBodies = groups.map((gr) => gr.body);
        // The part's vertices: the ends of its drawn edges (not a whole circle's seam point), one edge standing for each.
        const seen = new Map<string, VertexPick & { p: Vec3 }>();
        v.edges.forEach((e, i) => {
          if (e.seam || isHidden(e.body) || Math.hypot(e.end[0] - e.start[0], e.end[1] - e.start[1], e.end[2] - e.start[2]) < 1e-6) return;
          for (const at of ["start", "end"] as const) {
            const q = at === "start" ? e.start : e.end;
            const key = q.map((x) => Math.round(x * 1e4)).join(",");
            if (!seen.has(key)) seen.set(key, { edge: i, at, p: q });
          }
        });
        vertices = [...seen.values()];
        const centres = new Set<string>();
        snaps = [];
        v.edges.forEach((e, i) => {
          if (e.seam || isHidden(e.body)) return;
          if (e.kind !== "circle" && e.mid) snaps.push({ edge: i, at: "mid", p: e.mid });
          if (e.kind === "circle" && e.center) {
            const key = e.center.map((x) => Math.round(x * 1e4)).join(",");
            if (!centres.has(key)) {
              centres.add(key);
              snaps.push({ edge: i, at: "center", p: e.center });
            }
          }
        });
        const edgeColor = cssColor(el, "--edge", "#1f2937");
        const eg = new THREE.BufferGeometry();
        eg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
        groups.forEach((gr, k) => eg.addGroup(gr.start, gr.count, k));
        edgeLines = new THREE.LineSegments(eg, groups.length ? groups.map(() => new THREE.LineBasicMaterial({ color: edgeColor })) : new THREE.LineBasicMaterial({ color: edgeColor }));
        model.add(edgeLines);
        center = g.boundingSphere!.center.clone();
        radius = Math.max(1, g.boundingSphere!.radius);
        hiddenLines = new THREE.LineSegments(eg, groups.length ? groups.map(() => dashedMaterial(edgeColor)) : dashedMaterial(edgeColor));
        hiddenLines.computeLineDistances();
        hiddenLines.renderOrder = 1;
        model.add(hiddenLines);
        buildOutlines();
      }
      for (const sk of (v?.sketches ?? []).filter((k) => !hiddenSketchIds.has(k.id))) {
        for (const pl of sk.polylines) {
          const g = new THREE.BufferGeometry().setFromPoints(pl.points.map((p) => new THREE.Vector3(...p)));
          // A reference to the model is purple, as in the sketcher.
          const color = !sk.ok ? 0xe5484d : pl.reference ? 0x8e44c9 : pl.construction ? 0x8b93a1 : 0xf28c28;
          const mat = pl.construction
            ? new THREE.LineDashedMaterial({ color, dashSize: radius / 40, gapSize: radius / 60, depthTest: false, transparent: true, opacity: SKETCH_OPACITY })
            : new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: sk.ok ? SKETCH_OPACITY : 1 });
          const line = new THREE.Line(g, mat);
          if (pl.construction) line.computeLineDistances();
          line.renderOrder = 3;
          overlays.add(line);
        }
        // The sketch's points (hole centres, pattern positions): small markers, the same size at any zoom.
        // A point that references the model is purple, as its lines are.
        for (const reference of [false, true]) {
          const pts = (sk.points ?? []).filter((p) => !!p.reference === reference);
          if (!pts.length) continue;
          const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p.at)));
          const color = !sk.ok ? 0xe5484d : reference ? 0x8e44c9 : 0xf28c28;
          const dots = new THREE.Points(g, new THREE.PointsMaterial({ color, size: 6, sizeAttenuation: false, depthTest: false, transparent: true, opacity: sk.ok ? SKETCH_OPACITY : 1 }));
          dots.renderOrder = 3;
          overlays.add(dots);
        }
      }
      // A rotation centre pinned on a part that has since changed may now be in empty space: it stays until you clear it.
      rebuildHelpers();
      applyDisplay();
      // The materials are new: clip them afresh (applySection would see unchanged planes and only move them).
      clipPlanes = [];
      applySection();
      redrawMarks();
      stageModelArrived();
    };

    /** A photo pixel, in the model's XY plane. */
    const photoToWorld = (u: Underlay, px: Vec2, z = 0) => new THREE.Vector3((px[0] - u.origin[0]) * u.mmPerPx, -(px[1] - u.origin[1]) * u.mmPerPx, z);

    const setUnderlay = (u: Underlay | null) => {
      disposeGroup(photoGroup);
      photoMesh = null;
      photo = u;
      if (!u) {
        photoTexture?.texture.dispose();
        photoTexture = null;
        rebuildHelpers();
        render();
        return;
      }
      if (photoTexture?.url !== u.url) {
        photoTexture?.texture.dispose();
        const texture = new THREE.TextureLoader().load(u.url, render);
        texture.colorSpace = THREE.SRGBColorSpace;
        photoTexture = { url: u.url, texture };
      }
      const w = u.width * u.mmPerPx;
      const h = u.height * u.mmPerPx;
      const z = -Math.max(0.05, radius * 0.002); // just under the part's bottom face
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: photoTexture.texture, transparent: true, opacity: u.opacity, depthWrite: false, side: THREE.DoubleSide }),
      );
      plane.position.copy(photoToWorld(u, [u.width / 2, u.height / 2], z));
      plane.renderOrder = -1;
      photoMesh = plane;
      photoGroup.add(plane);
      // The scale line, with a tick across each end.
      const a = photoToWorld(u, u.scale.from);
      const b = photoToWorld(u, u.scale.to);
      const along = b.clone().sub(a).normalize();
      const tick = new THREE.Vector3(-along.y, along.x, 0).multiplyScalar(14 * u.mmPerPx);
      const pts = [a, b, a.clone().add(tick), a.clone().sub(tick), b.clone().add(tick), b.clone().sub(tick)].flatMap((p) => p.toArray());
      const g = new LineSegmentsGeometry();
      g.setPositions(pts);
      const line = new LineSegments2(g, u.scale.confirmed ? scaleConfirmedMat : scaleMat);
      line.renderOrder = 6;
      photoGroup.add(line);
      if (!mesh) {
        center = photoToWorld(u, [u.width / 2, u.height / 2]);
        radius = Math.max(w, h) / 2;
      }
      rebuildHelpers();
      render();
    };

    /** The photo pixel under the cursor, if the cursor is over the photo. */
    const photoPixelAt = (clientX: number, clientY: number): Vec2 | null => {
      if (!photoMesh || !photo) return null;
      aim(clientX, clientY);
      const hit = raycaster.intersectObject(photoMesh, false)[0];
      if (!hit?.uv) return null;
      return [hit.uv.x * photo.width, (1 - hit.uv.y) * photo.height];
    };

    // Picking: the nearest edge within a few pixels wins over the face under the cursor, and a vertex
    // (an edge's end) within a few more over both. Reference geometry never hides the part: its border,
    // an axis or a point wins only in front of the part; a plane's inside only where the part isn't.
    // What a section cuts away is not there to pick; the selection filter leaves out the kinds it doesn't allow.
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    /** Points the pick ray from the eye through a client pixel. */
    const aim = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      if (!perspective) syncOrtho();
      raycaster.setFromCamera(pointer, eye());
    };
    /** A world point in client pixels, or null behind the camera. */
    const project = (p: Vec3): { x: number; y: number } | null => {
      const v = new THREE.Vector3(...p).project(eye());
      if (v.z > 1) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
    };
    /** The same, as a pair (what the sketch entity picking reads). */
    const projectPx = (p: Vec3): [number, number] | null => {
      const q = project(p);
      return q ? [q.x, q.y] : null;
    };
    /** The face a ray hit's triangle belongs to (−1: none). */
    const faceAt = (h: THREE.Intersection) => {
      if (h.faceIndex === undefined || h.faceIndex === null) return -1;
      const tri = h.faceIndex * 3;
      return faceRanges.findIndex((r) => tri >= r.start && tri < r.start + r.count);
    };
    /** `xray` (a sketch's see-through view): an edge or vertex behind a face is picked too. */
    const pickPart = (clientX: number, clientY: number, everything = false, xray = false): { target: PickTarget; distance: number } | null => {
      if (!mesh) return null;
      const may = (kind: PickTarget["kind"]) => everything || allows(pickFilter, kind);
      // Hidden bodies are still in the mesh: look through them, and through what a section cuts away.
      // Through a transparent body to what is behind it (as other CAD picks through a transparent component); it is
      // picked only when nothing is behind it.
      const hits = raycaster.intersectObject(mesh, false).filter((h) => {
        const body = faceBody(faceAt(h));
        return !isHidden(body) && !cutAway(h.point, body);
      });
      const faceHit = hits.find((h) => !isClear(faceBody(faceAt(h)))) ?? hits[0];
      const worldPerPixel = controls.worldPerPixel();
      const slack = 2 * PICK_PIXELS * worldPerPixel;
      raycaster.params.Line = { threshold: PICK_PIXELS * worldPerPixel };
      const edgeHit = edgeLines && may("edge") ? raycaster.intersectObject(edgeLines, false).find((h) => h.index !== undefined && !cutAway(h.point, edgeBody(segmentEdge[Math.floor(h.index / 2)]))) : undefined;
      const frontEdge = edgeHit && (xray || !faceHit || edgeHit.distance <= faceHit.distance + slack);
      let hit: { target: PickTarget; distance: number } | null = null;
      if (frontEdge && edgeHit.index !== undefined) {
        // The face under the pointer beside the edge goes with it (which loop "Select loop" means).
        const beside = faceHit ? faceAt(faceHit) : -1;
        hit = { target: { kind: "edge", index: segmentEdge[Math.floor(edgeHit.index / 2)], point: edgeHit.point.toArray() as Vec3, ...(beside >= 0 ? { face: beside } : {}) }, distance: edgeHit.distance };
      } else if (faceHit && may("face")) {
        const index = faceAt(faceHit);
        if (index >= 0) hit = { target: { kind: "face", index, point: faceHit.point.toArray() as Vec3, pixel: worldPerPixel }, distance: faceHit.distance };
      }
      // A vertex near the pointer, not hidden behind what the pointer is on.
      const along = (p: Vec3) => new THREE.Vector3(...p).sub(raycaster.ray.origin).dot(raycaster.ray.direction);
      const front = hit?.distance ?? (faceHit ? faceHit.distance : null);
      let best: { v: VertexPick & { p: Vec3 }; d: number } | null = null;
      if (may("vertex")) {
        for (const v of snapPoints(pickFilter) && !everything ? [...vertices, ...snaps] : vertices) {
          if (cutAway(v.p, edgeBody(v.edge))) continue;
          const s = project(v.p);
          if (!s) continue;
          const d = Math.hypot(s.x - clientX, s.y - clientY);
          if (d > VERTEX_PIXELS || (best && d >= best.d)) continue;
          if (!xray && front !== null && along(v.p) > front + slack) continue;
          best = { v, d };
        }
      }
      // On an edge ending at that vertex, the vertex wins only right by it: the middle of a short edge, zoomed out, is still the edge.
      if (best && hit?.target.kind === "edge") {
        const info = shownView?.edges[hit.target.index];
        const s = project(hit.target.point);
        if (info && s && [info.start, info.end].some((q) => Math.hypot(q[0] - best!.v.p[0], q[1] - best!.v.p[1], q[2] - best!.v.p[2]) < 1e-6)) {
          if (!pointWins(best.d, { d: Math.hypot(s.x - clientX, s.y - clientY), lengthPx: info.length / Math.max(worldPerPixel, 1e-12) }, VERTEX_PIXELS)) best = null;
        }
      }
      if (best) return { target: { kind: "vertex", edge: best.v.edge, at: best.v.at, point: best.v.p }, distance: along(best.v.p) };
      return hit;
    };
    /** What a click here picks; `everything` ignores the selection filter (the pivot of a rotation is anywhere on the part). */
    const pickAt = (clientX: number, clientY: number, everything = false): PickTarget | null => {
      aim(clientX, clientY);
      const part = pickPart(clientX, clientY, everything);
      const datum = everything || allows(pickFilter, "datum") ? datums.pick(clientX, clientY, project, raycaster.ray, PICK_PIXELS) : null;
      const slack = 2 * PICK_PIXELS * controls.worldPerPixel();
      if (datum?.firm && (!part || datum.distance <= part.distance + slack)) return { kind: "datum", id: datum.id, point: datum.point };
      if (part) return part.target;
      return datum ? { kind: "datum", id: datum.id, point: datum.point } : null;
    };
    /** Every face and edge under these client pixels (not hidden, not cut away), nearest first, each once: Select Other's list, and Alt+click's. */
    const underAt = (clientX: number, clientY: number): UnderPointer[] => {
      if (!mesh) return [];
      aim(clientX, clientY);
      const hits: UnderPointer[] = [];
      // Faces turned away count too (the bottom of a plate, seen from above): the ray meets both sides for this.
      const mats = [mesh.material].flat() as THREE.Material[];
      const sides = mats.map((m) => m.side);
      for (const m of mats) m.side = THREE.DoubleSide;
      const faceHits = raycaster.intersectObject(mesh, false);
      mats.forEach((m, i) => (m.side = sides[i]));
      for (const h of faceHits) {
        const index = faceAt(h);
        const body = faceBody(index);
        if (index < 0 || isHidden(body) || cutAway(h.point, body)) continue;
        hits.push({ target: { kind: "face", index, point: h.point.toArray() as Vec3 }, distance: h.distance });
      }
      if (edgeLines) {
        raycaster.params.Line = { threshold: PICK_PIXELS * controls.worldPerPixel() };
        for (const h of raycaster.intersectObject(edgeLines, false)) {
          if (h.index === undefined) continue;
          const index = segmentEdge[Math.floor(h.index / 2)];
          if (cutAway(h.point, edgeBody(index))) continue;
          hits.push({ target: { kind: "edge", index, point: h.point.toArray() as Vec3 }, distance: h.distance });
        }
      }
      return underPointer(hits);
    };

    /** The part on screen, for a box: each face's triangles, each edge's segments, each vertex (null: off screen or cut away). */
    const projected = (): Projected => {
      const out: Projected = { faces: [], edges: [], vertices: [] };
      if (!mesh || !shownView) return out;
      const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      const idx = mesh.geometry.getIndex()!.array as Uint32Array;
      const cache = new Map<number, Vec2 | null>();
      const at = (p: Vec3, body: string | undefined): Vec2 | null => {
        if (cutAway(p, body)) return null;
        const s = project(p);
        return s ? [s.x, s.y] : null;
      };
      const vertexAt = (i: number, body: string | undefined) => {
        if (!cache.has(i)) cache.set(i, at([pos.getX(i), pos.getY(i), pos.getZ(i)], body));
        return cache.get(i)!;
      };
      out.faces = faceRanges.map((r, f) => {
        const body = shownView!.faces[f]?.body;
        if (isHidden(body)) return [];
        const tris: (Vec2 | null)[][] = [];
        for (let t = r.start; t < r.start + r.count; t += 3) tris.push([vertexAt(idx[t], body), vertexAt(idx[t + 1], body), vertexAt(idx[t + 2], body)]);
        return tris;
      });
      out.edges = edgeRanges.map((r, e) => {
        const info = shownView!.edges[e];
        if (!info || info.seam || isHidden(info.body)) return [];
        const segs: [Vec2 | null, Vec2 | null][] = [];
        for (let k = r.start; k < r.start + r.count; k++) {
          const a: Vec3 = [edgeSegments[k * 6], edgeSegments[k * 6 + 1], edgeSegments[k * 6 + 2]];
          const b: Vec3 = [edgeSegments[k * 6 + 3], edgeSegments[k * 6 + 4], edgeSegments[k * 6 + 5]];
          segs.push([at(a, info.body), at(b, info.body)]);
        }
        return segs;
      });
      out.vertices = vertices.map((v) => ({ edge: v.edge, at: v.at, p: at(v.p, edgeBody(v.edge)) }));
      return out;
    };

    /** The same thing (a face, an edge, a vertex or a datum), wherever on it. */
    const targetKey = (t: PickTarget | null) => (!t ? "" : t.kind === "datum" ? `d:${t.id}` : t.kind === "vertex" ? `v:${t.edge}:${t.at}` : t.kind === "sketch" ? `s:${t.pick.sketch}:${t.pick.entity}:${t.pick.at ?? ""}` : `${t.kind}:${t.index}`);
    const sameTarget = (a: PickTarget | null, b: PickTarget | null) => targetKey(a) === targetKey(b);
    // A handle being dragged: which one, how far along its arrow the drag started, and the value now.
    let drag: { g: HandleDrag; h: HandleSpec; value: HandleValue; id: number } | null = null;
    /** A flip button pressed: it turns the direction round when it is let go there (a click), not on a press that moves on. */
    let flipPress: { h: HandleSpec; x: number; y: number; id: number } | null = null;
    // Zoom to area: the next left-drag draws the area to zoom to (Esc or the button again cancels).
    let areaOn = false;
    const setArea = (on: boolean) => {
      areaOn = on;
      controls.leftTaken = on;
      renderer.domElement.style.cursor = on ? "zoom-in" : "";
      live.current.onArea(on);
    };
    // ------------------------------------------------------------ drawing a 3D sketch
    type Link = { sketch: string; point: string; t?: number };
    let drawHover: { at: Vec3; snap: string | null; on?: string; link?: Link; axis?: number } | null = null;
    /** A point of the sketch being dragged: from where, and where it is now. */
    let pointDrag: { id: string; from: Vec3; at: Vec3; x: number; y: number; pointer: number } | null = null;
    /** Points elsewhere a click snaps onto: the part's corners, and other sketches' ends, centres and points. */
    // Another sketch's point a click lands on is followed (the new point moves with it); a corner of the part is copied.
    const outsideSnaps = (d: Draw3d): { at: Vec3; on: string; link?: Link }[] => {
      const out: { at: Vec3; on: string; link?: Link }[] = vertices.filter((v) => !isHidden(shownView?.edges[v.edge]?.body)).map((v) => ({ at: v.p, on: "a corner of the part" }));
      for (const sk of drawnSketches()) {
        if (sk.id === d.sketch) continue;
        const add = (at: Vec3, point: string) => out.push({ at, on: `${sk.id}'s ${point}`, link: { sketch: sk.id, point } });
        for (const p of sk.points3d ?? []) add(p.at, `${p.id}.at`);
        for (const e of sk.entities) {
          if (e.construction || e.ref) continue;
          if (e.type === "line") {
            add(to3D(sk.frame, e.start), `${e.id}.start`);
            add(to3D(sk.frame, e.end), `${e.id}.end`);
            add(to3D(sk.frame, [(e.start[0] + e.end[0]) / 2, (e.start[1] + e.end[1]) / 2]), `${e.id}.mid`);
          } else if (e.type === "arc" || e.type === "circle") add(to3D(sk.frame, e.center), `${e.id}.center`);
          else if (e.type === "point") add(to3D(sk.frame, e.at), `${e.id}.at`);
        }
      }
      return out;
    };
    /** Straight lines a click can land on partway: other sketches' (followed, at that far along) and this one's own. */
    const snapLines = (d: Draw3d): { a: Vec3; b: Vec3; on: string; sketch?: string; id?: string }[] => {
      const out: { a: Vec3; b: Vec3; on: string; sketch?: string; id?: string }[] = d.segments.map((sg) => ({ a: sg.a, b: sg.b, on: "a line of this sketch" }));
      for (const sk of drawnSketches()) {
        if (sk.id === d.sketch) continue;
        for (const l of sk.lines3d ?? []) if (!l.construction) out.push({ a: l.a, b: l.b, on: `${sk.id}'s ${l.id}`, sketch: sk.id, id: l.id });
        for (const e of sk.entities) if (e.type === "line" && !e.construction && !e.ref) out.push({ a: to3D(sk.frame, e.start), b: to3D(sk.frame, e.end), on: `${sk.id}'s ${e.id}`, sketch: sk.id, id: e.id });
      }
      return out;
    };
    /**
     * Where a press at (x, y) puts a point: on one of the sketch's points
     * (within 10 px; not `skip`, the one being dragged), else on a corner of
     * the part or another sketch's point, else on the work plane through
     * `base`, snapped to the grid from it.
     */
    const drawAt = (x: number, y: number, base?: Vec3, skip?: string): { at: Vec3; snap: string | null; on?: string; link?: Link; axis?: number } | null => {
      const d = draw3dRef.current;
      if (!d) return null;
      const near = (at: Vec3) => {
        const q = projectPx(at);
        return q ? Math.hypot(q[0] - x, q[1] - y) : Infinity;
      };
      let best: { id: string; at: Vec3; px: number } | null = null;
      for (const p of d.points) {
        if (p.id === skip) continue;
        const px = near(p.at);
        if (px <= 10 && (!best || px < best.px)) best = { ...p, px };
      }
      if (best) return { at: best.at, snap: best.id };
      let outside: { at: Vec3; on: string; link?: Link; px: number } | null = null;
      for (const p of outsideSnaps(d)) {
        const px = near(p.at);
        if (px <= 9 && (!outside || px < outside.px)) outside = { ...p, px };
      }
      if (outside) return { at: outside.at.map((v) => Math.round(v * 1e6) / 1e6 + 0) as Vec3, snap: null, on: outside.on, ...(outside.link ? { link: outside.link } : {}) };
      aim(x, y);
      const o = raycaster.ray.origin;
      const dir = raycaster.ray.direction;
      const from = base ?? d.anchor ?? [0, 0, 0];
      const step = niceStep(controls.worldPerPixel());
      // Along an axis: from the point drawn from, the pointer within 10 px of where the X, Y or Z line through it
      // runs on screen locks the line to that axis. On the ground plane (XY, where drawing starts) that's any of the
      // three, so a post goes straight up from a corner without Tab; on a plane turned to with Tab, its own two axes.
      if (base ?? d.anchor) {
        const f2 = projectPx(from);
        let ax: { k: number; px: number; t: number } | null = null;
        if (f2) {
          for (const k of d.plane === "XY" ? [0, 1, 2] : PLANE_AXES[d.plane]) {
            const tip: Vec3 = [...from];
            tip[k] += step * 10;
            const t2 = projectPx(tip);
            if (!t2) continue;
            const [ux, uy] = [t2[0] - f2[0], t2[1] - f2[1]];
            const len = Math.hypot(ux, uy);
            if (len < 6) continue; // the axis points at the eye: no line to follow on screen
            const px = Math.abs((x - f2[0]) * uy - (y - f2[1]) * ux) / len;
            if (px > 10) continue;
            // The point on the axis nearest the pointer must show under it (an axis seen end on, short on screen, can't
            // reach a pointer far out along its line: that pointer means the plane, not the axis).
            const t = alongAxis([o.x, o.y, o.z], [dir.x, dir.y, dir.z], from, k);
            if (t === null) continue;
            const exact: Vec3 = [...from];
            exact[k] += t;
            const q = projectPx(exact);
            if (!q || Math.hypot(q[0] - x, q[1] - y) > 12) continue;
            if (!ax || px < ax.px) ax = { k, px, t };
          }
        }
        if (ax) {
          const at: Vec3 = [...from];
          at[ax.k] = Math.round((from[ax.k] + Math.round(ax.t / step) * step) * 1e6) / 1e6 + 0;
          if (at[ax.k] !== from[ax.k]) return { at, snap: null, axis: ax.k };
        }
      }
      // Partway along a line (after an axis lock: a post drawn up past a line behind it stays a post): the point on it
      // nearest the pointer's ray.
      let online: { at: Vec3; on: string; link?: Link; px: number } | null = null;
      for (const l of snapLines(d)) {
        const u = [l.b[0] - l.a[0], l.b[1] - l.a[1], l.b[2] - l.a[2]];
        const w = [o.x - l.a[0], o.y - l.a[1], o.z - l.a[2]];
        const dv = [dir.x, dir.y, dir.z];
        const B = dv[0] * u[0] + dv[1] * u[1] + dv[2] * u[2];
        const C = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
        const D = dv[0] * w[0] + dv[1] * w[1] + dv[2] * w[2];
        const E = u[0] * w[0] + u[1] * w[1] + u[2] * w[2];
        const den = C - B * B;
        if (C < 1e-12 || Math.abs(den) < 1e-12) continue;
        const t = Math.round(Math.max(0, Math.min(1, (E - B * D) / den)) * 1e4) / 1e4;
        if (t <= 0 || t >= 1) continue; // its ends are points, snapped above
        const at = l.a.map((v, k) => Math.round((v + t * u[k]) * 1e6) / 1e6 + 0) as Vec3;
        const px = near(at);
        if (px <= 8 && (!online || px < online.px)) online = { at, on: `${l.on} (${Math.round(t * 1000) / 10}% along)`, ...(l.sketch && l.id ? { link: { sketch: l.sketch, point: l.id, t } } : {}), px };
      }
      if (online) return { at: online.at, snap: null, on: online.on, ...(online.link ? { link: online.link } : {}) };
      const hit = rayPlane([o.x, o.y, o.z], [dir.x, dir.y, dir.z], from, d.plane);
      return hit ? { at: snapToGrid(hit, from, d.plane, step), snap: null } : null;
    };
    const redrawDraw3d = () => {
      disposeGroup(drawGroup);
      const d = draw3dRef.current;
      if (!d) return render();
      const line = (pts: Vec3[], mat: THREE.LineBasicMaterial, order = 7) => {
        if (pts.length < 2) return;
        const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p)));
        const l = new THREE.LineSegments(g, mat);
        if (mat instanceof THREE.LineDashedMaterial) l.computeLineDistances();
        l.renderOrder = order;
        drawGroup.add(l);
      };
      // The work plane's grid, around the point drawn from (or the origin).
      const base = d.anchor ?? [0, 0, 0];
      const step = niceStep(controls.worldPerPixel());
      const [i, j] = PLANE_AXES[d.plane];
      const n = 10;
      const grid: Vec3[] = [];
      for (let k = -n; k <= n; k++) {
        const a: Vec3 = [...base];
        const b: Vec3 = [...base];
        a[i] += k * step; a[j] -= n * step; b[i] += k * step; b[j] += n * step;
        const c: Vec3 = [...base];
        const e2: Vec3 = [...base];
        c[j] += k * step; c[i] -= n * step; e2[j] += k * step; e2[i] += n * step;
        grid.push(a, b, c, e2);
      }
      line(grid, new THREE.LineBasicMaterial({ color: 0x8a9bb0, transparent: true, opacity: 0.28, depthTest: false }), 6);
      // The sketch so far.
      line(d.segments.flatMap((sg) => [sg.a, sg.b]), new THREE.LineBasicMaterial({ color: SELECT_COLOR, depthTest: false }));
      const dots = vertexDots(d.points.map((p) => p.at), SELECT_COLOR, 8);
      if (dots) drawGroup.add(dots);
      if (d.anchor) {
        const a = vertexDots([d.anchor], HOVER_COLOR, 12);
        if (a) drawGroup.add(a);
      }
      // A point being dragged: where it goes, and a dashed line from where it was.
      if (pointDrag) {
        line([pointDrag.from, pointDrag.at], new THREE.LineDashedMaterial({ color: HOVER_COLOR, dashSize: step / 2, gapSize: step / 3, depthTest: false }), 8);
        const h = vertexDots([pointDrag.at], HOVER_COLOR, 13);
        if (h) drawGroup.add(h);
      }
      // Locked to an axis: that axis through the point drawn from, in its colour.
      if (drawHover?.axis !== undefined && d.anchor && !pointDrag) {
        const k = drawHover.axis;
        const a: Vec3 = [...d.anchor];
        const b: Vec3 = [...d.anchor];
        a[k] -= step * 40;
        b[k] += step * 40;
        line([a, b], new THREE.LineDashedMaterial({ color: AXIS_COLORS[k], dashSize: step / 2, gapSize: step / 4, depthTest: false }), 7);
      }
      // The line under way, and where it would end.
      if (drawHover && !pointDrag) {
        if (d.anchor) line([d.anchor, drawHover.at], new THREE.LineDashedMaterial({ color: HOVER_COLOR, dashSize: step / 2, gapSize: step / 3, depthTest: false }), 8);
        const h = vertexDots([drawHover.at], HOVER_COLOR, drawHover.snap ? 13 : 9);
        if (h) drawGroup.add(h);
      }
      render();
    };
    const drawMove = (e: PointerEvent) => {
      drawHover = drawAt(e.clientX, e.clientY);
      redrawDraw3d();
      renderer.domElement.style.cursor = "crosshair";
      const rect = renderer.domElement.getBoundingClientRect();
      const d = draw3dRef.current!;
      const along = drawHover?.axis !== undefined ? `Along ${AXIS_NAMES[drawHover.axis]} · ` : "";
      setDrawTip(drawHover ? { x: e.clientX - rect.left, y: e.clientY - rect.top, text: drawHover.on ? `On ${drawHover.on} · ${deltaText(d.anchor, drawHover.at)}` : `${along}${deltaText(d.anchor, drawHover.at)}`, snap: drawHover.snap } : null);
    };
    // A press on one of the sketch's points drags it (before the controls see it); a press and release in place is a click on it.
    const drawPointDown = (e: PointerEvent) => {
      const d = draw3dRef.current;
      if (!d || e.button !== 0) return;
      const h = drawAt(e.clientX, e.clientY);
      if (!h?.snap) return;
      e.stopPropagation();
      e.preventDefault();
      pointDrag = { id: h.snap, from: h.at, at: h.at, x: e.clientX, y: e.clientY, pointer: e.pointerId };
      el.setPointerCapture?.(e.pointerId);
    };
    const drawPointMove = (e: PointerEvent) => {
      if (!pointDrag || e.pointerId !== pointDrag.pointer) return;
      e.stopPropagation();
      if (Math.hypot(e.clientX - pointDrag.x, e.clientY - pointDrag.y) < 4) return;
      const h = drawAt(e.clientX, e.clientY, pointDrag.from, pointDrag.id);
      if (h) pointDrag.at = h.at;
      redrawDraw3d();
      const rect = renderer.domElement.getBoundingClientRect();
      setDrawTip({ x: e.clientX - rect.left, y: e.clientY - rect.top, text: `${pointDrag.id}: ${h?.on ? `on ${h.on} · ` : ""}${deltaText(pointDrag.from, pointDrag.at)}`, snap: null });
    };
    const drawPointUp = (e: PointerEvent) => {
      if (!pointDrag || e.pointerId !== pointDrag.pointer) return;
      e.stopPropagation();
      const g = pointDrag;
      pointDrag = null;
      if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
      const d = draw3dRef.current;
      const moved = Math.hypot(e.clientX - g.x, e.clientY - g.y) >= 4;
      if (d && !moved) d.onPlace({ at: g.from, snap: g.id });
      else if (d && (g.at[0] !== g.from[0] || g.at[1] !== g.from[1] || g.at[2] !== g.from[2])) d.onMovePoint(g.id, g.at);
      redrawDraw3d();
    };

    const onMove = (e: PointerEvent) => {
      if (drag) return;
      if (boxing) return moveBox(e);
      if (e.buttons !== 0 || photoPointRef.current || areaOn) return;
      if (draw3dRef.current) return drawMove(e);
      // A frame's corner under the pointer: lit, with what it is.
      if (cornerList.length && cornerPickRef.current) {
        const c = cornerAt(e.clientX, e.clientY);
        if ((c?.node ?? null) !== cornerHot) {
          cornerHot = c?.node ?? null;
          redrawCorners();
        }
        if (c) {
          const rect = renderer.domElement.getBoundingClientRect();
          setCornerTip({ x: e.clientX - rect.left, y: e.clientY - rect.top, mark: c });
          renderer.domElement.style.cursor = "pointer";
          if (hovered) {
            hovered = null;
            setHover(null);
            redrawMarks();
          }
          return;
        }
        setCornerTip(null);
      }
      // A handle under the pointer lights up, and the pointer says it can be dragged.
      const hot = evalLayer.hit(e.clientX, e.clientY, project, controls.worldPerPixel());
      if (evalLayer.setHot(hot?.id ?? null)) render();
      renderer.domElement.style.cursor = hot ? (hot.locked ? "not-allowed" : "grab") : "";
      const rect = renderer.domElement.getBoundingClientRect();
      // A session's reference field takes other sketches' entities: one under the pointer wins, as a click on it does.
      const sketchHit = !hot && (sketchPickRef.current || selectSketchesRef.current) && overlays.visible && shownView?.sketches?.length ? sketchHitAt(e.clientX, e.clientY) : null;
      const sketchKey = (h: SketchEntityHit | null) => (h ? `${h.sketch}:${h.entity}:${h.at ?? ""}` : "");
      if (sketchKey(sketchHit) !== sketchKey(sketchHot)) {
        sketchHot = sketchHit;
        redrawMarks();
      }
      setSketchHover(sketchHit ? { x: e.clientX - rect.left, y: e.clientY - rect.top, hit: sketchHit } : null);
      const target = hot || sketchHit ? null : pickAt(e.clientX, e.clientY);
      if (!sameTarget(target, hovered)) {
        hovered = target;
        redrawMarks();
      }
      setHover(target ? { x: e.clientX - rect.left, y: e.clientY - rect.top, target } : null);
    };
    const onLeave = () => {
      hovered = null;
      sketchHot = null;
      setCornerTip(null);
      if (cornerHot) {
        cornerHot = null;
        redrawCorners();
      }
      setHover(null);
      setSketchHover(null);
      // A handle lit up under the pointer goes back to its own colour when the pointer leaves.
      evalLayer.setHot(null);
      redrawMarks();
    };
    // A click is a press and release without dragging; drags orbit the view.
    // Right-drag pans; a right press and release in place is a right-click.
    // A left drag on the view (the standard mouse) draws a selection box, or with Zoom to area on, the area.
    // Alt+click picks the face behind the one picked (again: the one behind that).
    let down: { x: number; y: number; button: number; shift: boolean } | null = null;
    let boxing = false;
    const onDown = (e: PointerEvent) => {
      if (e.button === 0 || e.button === 2) down = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey || e.ctrlKey || e.metaKey };
      boxing = false;
      // The view is about to move: the hover tip would be left pointing at nothing.
      if (e.button !== 0 && hovered) onLeave();
    };
    /** The box on screen, in the view's own pixels. */
    const moveBox = (e: PointerEvent) => {
      if (!down) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const b = boxOf([down.x - rect.left, down.y - rect.top], [e.clientX - rect.left, e.clientY - rect.top]);
      setBox({ ...b.rect, crossing: !areaOn && b.crossing, area: areaOn });
    };
    /** Zooms to a box dragged on the view (client pixels): its middle to the middle of the view, filling it. */
    const zoomToArea = (x0: number, y0: number, x1: number, y1: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const z = areaZoom({ x0: x0 - rect.left, y0: y0 - rect.top, x1: x1 - rect.left, y1: y1 - rect.top }, rect.width, rect.height);
      if (!z) return false;
      const pose = controls.pose();
      const { up, right, forward } = controls.axes();
      const dist = pose.position.distanceTo(pose.target);
      const halfH = controls.worldPerPixel() * (rect.height / 2);
      const halfW = halfH * (rect.width / rect.height);
      // Where the box's middle is, at the look-at depth (orthographic and perspective alike, at that depth).
      const at = pose.target.clone().addScaledVector(right, z.ndc[0] * halfW).addScaledVector(up, z.ndc[1] * halfH);
      const nextDist = Math.max(dist * z.factor, 1e-3);
      glideTo({ position: at.clone().addScaledVector(forward, -nextDist), target: at, up: pose.up.clone() });
      return true;
    };
    const onUp = (e: PointerEvent) => {
      if (!down || e.button !== down.button) return;
      // Fingers lifted after a pinch: not a tap.
      if (e.pointerType === "touch" && controls.multiTouch) {
        down = null;
        return;
      }
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const wasBox = boxing;
      const start = down;
      down = null;
      boxing = false;
      if (wasBox) {
        setBox(null);
        if (renderer.domElement.hasPointerCapture(e.pointerId)) renderer.domElement.releasePointerCapture(e.pointerId);
        if (areaOn) {
          setArea(false);
          zoomToArea(start.x, start.y, e.clientX, e.clientY);
          return;
        }
        const b = boxOf([start.x, start.y], [e.clientX, e.clientY]);
        // Picking sketch lines: the box takes the lines in it, not the part's faces and edges.
        if (sketchBoxRef.current && sketchLinesRef.current) {
          const r = b.rect; // client pixels, as the projection gives
          const inside = (q: [number, number] | null) => !!q && q[0] >= r.x0 && q[0] <= r.x1 && q[1] >= r.y0 && q[1] <= r.y1;
          const hits: { sketch: string; entity: string }[] = [];
          for (const sk of drawnSketches()) {
            const segs = [
              ...(sk.lines3d ?? []).filter((l) => !l.construction).map((l) => ({ id: l.id, a: l.a, b: l.b })),
              ...sk.entities.filter((en) => en.type === "line" && !en.construction && !en.ref).map((en) => ({ id: en.id, a: to3D(sk.frame, (en as { start: [number, number] }).start), b: to3D(sk.frame, (en as { end: [number, number] }).end) })),
            ];
            for (const sg of segs) {
              const pa = projectPx(sg.a);
              const pb = projectPx(sg.b);
              const inA = inside(pa);
              const inB = inside(pb);
              // A window takes lines wholly inside; a crossing box (dragged right to left) any line it touches.
              const crossing = b.crossing && !!pa && !!pb && segmentTouches(r, pa, pb);
              if ((inA && inB) || crossing) hits.push({ sketch: sk.id, entity: sg.id });
            }
          }
          sketchBoxRef.current(hits, start.shift);
          return;
        }
        live.current.onBox?.(boxSelect(b.rect, b.crossing, projected(), pickFilter), start.shift);
        return;
      }
      if (moved > 4) return;
      // A frame's corner: selected (its panel opens), before the part under it.
      if (e.button === 0 && !draw3dRef.current && cornerList.length && cornerPickRef.current) {
        const c = cornerAt(e.clientX, e.clientY);
        if (c) {
          cornerPickRef.current(c.node);
          return;
        }
      }
      // Drawing a 3D sketch: a click places the next point.
      if (e.button === 0 && draw3dRef.current) {
        const h = drawAt(e.clientX, e.clientY);
        if (h) draw3dRef.current.onPlace(h);
        return;
      }
      // Waiting for an area: a click is not a pick.
      if (areaOn && e.button === 0) return;
      if (e.button === 0 && photoPointRef.current) {
        const px = photoPixelAt(e.clientX, e.clientY);
        if (px) photoPointRef.current(px);
        return;
      }
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      // A session's reference field: another sketch's line, arc, circle or point drawn in the view, before the model under it.
      if (e.button === 0 && sketchPickRef.current && overlays.visible && shownView?.sketches?.length) {
        const hit = sketchHitAt(e.clientX, e.clientY);
        if (hit && sketchPickRef.current(hit)) return;
      }
      // Selecting: a sketch's point or line drawn in the view, before the part under it (it is drawn over it).
      if (e.button === 0 && !sketchPickRef.current && selectSketchesRef.current && overlays.visible && shownView?.sketches?.length) {
        const hit = sketchHitAt(e.clientX, e.clientY);
        if (hit) {
          let dir: Vec3 | undefined;
          if (!hit.at && hit.type === "line") {
            const k = drawnSketches().find((x) => x.id === hit.sketch);
            const line = k ? entityPolylines3d(k, hit.entity)[0] : undefined;
            if (line && line.length >= 2) {
              const [a, b] = [line[0], line[line.length - 1]];
              const n = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
              if (n > 1e-9) dir = [(b[0] - a[0]) / n, (b[1] - a[1]) / n, (b[2] - a[2]) / n];
            }
          }
          pickRef.current({ kind: "sketch", pick: { sketch: hit.sketch, entity: hit.entity, type: hit.type, ...(hit.at ? { at: hit.at } : {}), point: hit.point, ...(dir ? { dir } : {}) }, point: hit.point }, additive);
          return;
        }
      }
      if (e.button === 2) {
        // A sketch drawn over the part is right-clicked before what is under it (as it is drawn on top).
        const onSketch = !stageFrame && overlays.visible && shownView?.sketches?.length ? sketchAt(drawnSketches(), projectPx, e.clientX, e.clientY) : null;
        contextRef.current?.(pickAt(e.clientX, e.clientY), e.clientX, e.clientY, onSketch ?? undefined);
      }
      else if (e.altKey && allows(pickFilter, "face")) {
        // Alt+click: the next face behind the one picked (not while the filter leaves faces out).
        const next = nextBehind(underAt(e.clientX, e.clientY), selection);
        pickRef.current(next ? next.target : pickAt(e.clientX, e.clientY), additive);
      } else pickRef.current(pickAt(e.clientX, e.clientY), additive);
    };
    // A left press that travels starts a box (the standard mouse: the trackpad scheme's left drag turns the view, unless an area is wanted).
    const onBoxMove = (e: PointerEvent) => {
      if (!down || down.button !== 0 || boxing || drag || photoPointRef.current || draw3dRef.current) return;
      if (!areaOn && (inputPrefs().mouse !== "standard" || e.pointerType === "touch" || !live.current.onBox)) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < BOX_SLOP) return;
      boxing = true;
      if (hovered) onLeave();
      renderer.domElement.setPointerCapture?.(e.pointerId);
      moveBox(e);
    };
    const onDblClick = (e: MouseEvent) => {
      if (draw3dRef.current) return draw3dRef.current.onEnd();
      if (photoPointRef.current || areaOn) return;
      live.current.onDoubleClick?.(pickAt(e.clientX, e.clientY));
    };
    const canvas = renderer.domElement;
    canvas.addEventListener("pointermove", onBoxMove);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("dblclick", onDblClick);

    /** A section arrow's value clicked: that plane in the panel, its offset ready to type. */
    const sectionLabel = (h: HandleSpec) => {
      const v = live.current.section;
      if (!v) return;
      live.current.onSection?.({ ...v, active: h.plane ?? 0, collapsed: false });
      live.current.onSectionPanel?.();
      setTimeout(() => {
        const input = document.querySelector<HTMLInputElement>('input[data-testid="section-offset"]');
        input?.focus();
        input?.select();
      }, 50);
    };
    /** A section arrow dragged: its plane's offset, live; cancelled, back to where it was. */
    const dragSection = (h: HandleSpec, phase: HandlePhase, value: HandleValue) => {
      const v = live.current.section;
      const i = h.plane ?? 0;
      if (!v?.planes[i] || typeof value !== "number") return;
      live.current.onSection?.(setPlane(v, i, { ...v.planes[i], offset: phase === "cancel" ? h.value : value }));
    };
    const handleEvent = (h: HandleSpec, phase: HandlePhase, value: HandleValue) => (h.kind === "section" ? dragSection(h, phase, value) : live.current.onHandle?.(h, phase, value));

    // Dragging a part (an assembly's, not fixed): pressed on it, it waits to see a drag (a click still picks); then it
    // follows the pointer across the plane through the point pressed, facing the view.
    let objDrag: { t: PickTarget; x: number; y: number; id: number; from: THREE.Vector3; normal: THREE.Vector3; moving: boolean } | null = null;
    const objPoint = (d: NonNullable<typeof objDrag>, clientX: number, clientY: number): Vec3 => {
      aim(clientX, clientY);
      const hit = raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(d.normal, d.from), new THREE.Vector3());
      return (hit ?? d.from).toArray() as Vec3;
    };
    const objDown = (e: PointerEvent): boolean => {
      const can = live.current.canDrag;
      if (!can || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || areaOn || draw3dRef.current || photoPointRef.current) return false;
      const t = pickAt(e.clientX, e.clientY);
      if (!t || t.kind !== "face" || !can(t)) return false;
      e.stopPropagation();
      e.preventDefault();
      const forward = new THREE.Vector3();
      eye().getWorldDirection(forward);
      objDrag = { t, x: e.clientX, y: e.clientY, id: e.pointerId, from: new THREE.Vector3(...t.point), normal: forward, moving: false };
      el.setPointerCapture?.(e.pointerId);
      return true;
    };
    const objMove = (e: PointerEvent): boolean => {
      const d = objDrag;
      if (!d || e.pointerId !== d.id) return false;
      e.stopPropagation();
      if (!d.moving) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return true;
        d.moving = true;
        finishGlide();
        renderer.domElement.style.cursor = "grabbing";
        hovered = null;
        setHover(null);
        live.current.onDragObject?.("start", d.t.point, d.t.point, d.t);
      }
      live.current.onDragObject?.("move", d.t.point, objPoint(d, e.clientX, e.clientY), d.t);
      return true;
    };
    const objUp = (e: PointerEvent | KeyboardEvent, cancel = false): boolean => {
      const d = objDrag;
      if (!d || ("pointerId" in e && e.pointerId !== d.id)) return false;
      objDrag = null;
      if ("pointerId" in e && el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
      renderer.domElement.style.cursor = "";
      e.stopPropagation();
      if (d.moving) live.current.onDragObject?.(cancel ? "cancel" : "end", d.t.point, "clientX" in e && !cancel ? objPoint(d, e.clientX, e.clientY) : d.t.point, d.t);
      // Pressed and let go in place: a click, as ever.
      else if (!cancel) pickRef.current(d.t, false);
      return true;
    };

    // Handles are grabbed before anything else sees the press (the controls would turn the view, a click would pick).
    const handleDown = (e: PointerEvent) => {
      // Ctrl or Cmd: a pick (adding to the selection), never a handle's drag.
      if (e.button !== 0 || !allHandles().length || areaOn || e.ctrlKey || e.metaKey) return void objDown(e);
      const h = evalLayer.hit(e.clientX, e.clientY, project, controls.worldPerPixel());
      if (!h) return void objDown(e);
      e.stopPropagation();
      e.preventDefault();
      if (h.locked) {
        live.current.onMessage?.(`${h.label}: ${h.locked}.`);
        return;
      }
      // A flip button: a click turns the direction round (no drag).
      if (h.kind === "flip") {
        flipPress = { h, x: e.clientX, y: e.clientY, id: e.pointerId };
        return;
      }
      aim(e.clientX, e.clientY);
      const g = beginDrag(h, raycaster.ray.origin.toArray() as Vec3, raycaster.ray.direction.toArray() as Vec3);
      if (!g) {
        live.current.onMessage?.(h.kind === "angle" || h.kind === "point" ? "You are looking along that handle's plane: turn the view a little to drag it." : "That arrow points straight at you: turn the view a little to drag it.");
        return;
      }
      finishGlide();
      drag = { g, h, value: g.start, id: e.pointerId };
      el.setPointerCapture?.(e.pointerId);
      renderer.domElement.style.cursor = "grabbing";
      hovered = null;
      setHover(null);
      evalLayer.setHandles(allHandles(), { h, value: g.start });
      handleEvent(h, "start", g.start);
      render();
    };
    const handleMove = (e: PointerEvent) => {
      if (objMove(e)) return;
      if (!drag || e.pointerId !== drag.id) return;
      e.stopPropagation();
      aim(e.clientX, e.clientY);
      // Snapped to the steps in Settings (Units: the spin steps), Shift for a tenth of them.
      const value = moveDrag(drag.g, raycaster.ray.origin.toArray() as Vec3, raycaster.ray.direction.toArray() as Vec3, e.shiftKey, loadSpin());
      if (value === null || JSON.stringify(value) === JSON.stringify(drag.value)) return;
      drag.value = value;
      evalLayer.setHandles(allHandles(), { h: drag.h, value });
      handleEvent(drag.h, "move", value);
      render();
    };
    const endDrag = (e: PointerEvent | KeyboardEvent, phase: "end" | "cancel") => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if ("pointerId" in e && el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
      renderer.domElement.style.cursor = "";
      evalLayer.setHandles(allHandles(), null);
      handleEvent(d.h, phase, phase === "end" ? d.value : d.g.start);
      render();
    };
    const handleUp = (e: PointerEvent) => {
      if (flipPress && e.pointerId === flipPress.id) {
        const f = flipPress;
        flipPress = null;
        e.stopPropagation();
        if (Math.hypot(e.clientX - f.x, e.clientY - f.y) < 5) handleEvent(f.h, "end", f.h.value);
        return;
      }
      if (objUp(e)) return;
      if (!drag || e.pointerId !== drag.id) return;
      e.stopPropagation();
      endDrag(e, "end");
    };
    const handleKey = (e: KeyboardEvent) => {
      if (objDrag && e.key === "Escape") {
        e.preventDefault();
        objUp(e, true);
        return;
      }
      if (drag && e.key === "Escape") {
        e.preventDefault();
        endDrag(e, "cancel");
      }
    };
    // Esc (not while typing): stops waiting for an area, else unpins the rotation centre.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (areaOn) return setArea(false);
      controls.pin(null);
    };
    el.addEventListener("pointerdown", handleDown, true);
    el.addEventListener("pointermove", handleMove, true);
    el.addEventListener("pointerup", handleUp, true);
    el.addEventListener("pointerdown", drawPointDown, true);
    el.addEventListener("pointermove", drawPointMove, true);
    el.addEventListener("pointerup", drawPointUp, true);
    window.addEventListener("keydown", handleKey, true);
    window.addEventListener("keydown", escape);

    // ------------------------------------------------------------ VR: the walkthrough, its start point
    /** The model's index and edge points as built, while VR hides what is being carried. */
    let hiddenBackup: { index: THREE.BufferAttribute; edges: Float32Array | null } | null = null;
    const hideFaces = (faces: number[] | null) => {
      if (!mesh) return;
      const g = mesh.geometry;
      const edgeAttr = edgeLines?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
      if (faces === null) {
        if (!hiddenBackup) return;
        g.setIndex(hiddenBackup.index);
        if (edgeAttr && hiddenBackup.edges) {
          (edgeAttr.array as Float32Array).set(hiddenBackup.edges);
          edgeAttr.needsUpdate = true;
        }
        hiddenBackup = null;
        return;
      }
      if (!hiddenBackup) hiddenBackup = { index: g.index!, edges: edgeAttr ? (edgeAttr.array as Float32Array).slice() : null };
      const idx = new Uint32Array(hiddenBackup.index.array as ArrayLike<number>);
      const set = new Set(faces);
      for (const f of set) {
        const r = faceRanges[f];
        if (r) for (let t = r.start; t < r.start + r.count; t++) idx[t] = idx[r.start];
      }
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      if (edgeAttr && hiddenBackup.edges) {
        const pos = edgeAttr.array as Float32Array;
        pos.set(hiddenBackup.edges);
        const edges = shownView?.edges ?? [];
        for (let k = 0; k < segmentEdge.length; k++) {
          const e = edges[segmentEdge[k]];
          if (e && e.faces.length && e.faces.every((f) => set.has(f))) for (let c = 0; c < 3; c++) pos[k * 6 + 3 + c] = pos[k * 6 + c];
        }
        edgeAttr.needsUpdate = true;
      }
    };
    const walk = new PhoneWalk({
      renderer,
      scene,
      model,
      mesh: () => mesh,
      edges: () => edgeLines,
      start: () => vrLive.current?.start ?? null,
      sun: () => ({ site: vrLive.current?.site ?? null, sun: vrLive.current?.sun ?? null }),
      onActive: (on) => (walkOn = on),
      render: () => render(),
    });
    if (walkRef) walkRef.current = walk;
    const xr = new XrWalk({
      renderer,
      scene,
      model,
      render: () => render(),
      prefs: vrPrefs,
      start: () => vrLive.current?.start ?? null,
      view: () => shownView,
      mesh: () => mesh,
      hideFaces,
      notes: () => ({ pins: vrLive.current?.pins ?? [], moves: vrLive.current?.moves ?? [], measures: vrLive.current?.measures ?? [], views: vrLive.current?.views ?? [], finishes: vrLive.current?.finishes ?? [] }),
      onChange: (on) => vrLive.current?.onVr?.(on),
      onDone: (notes) => vrLive.current?.onNotes?.(notes),
      canInspect: () => !!vrLive.current?.inspect,
      startInspecting: () => !!vrLive.current?.inspect && !vrLive.current?.start,
      sun: () => ({ site: vrLive.current?.site ?? null, sun: vrLive.current?.sun ?? null }),
      project: () => vrLive.current?.project ?? "Cocaide",
    });
    // The VR notes on the desktop: each moved piece as a ghost where it was put (onion skin), each pin with its note.
    const vrNotes = new THREE.Group();
    vrNotes.name = "vr-notes";
    vrNotesRef.current = vrNotes;
    scene.add(vrNotes);
    const drawNotes = () => {
      for (const o of [...vrNotes.children]) {
        o.removeFromParent();
        if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
        if ((o as THREE.Sprite).isSprite) disposeSprite(o as THREE.Sprite);
      }
      const v = vrLive.current;
      if (!v || (!v.pins?.length && !v.moves?.length && !v.measures?.length) || v.notesHidden) return;
      const items = itemsOf(shownView);
      for (const m of v.moves ?? []) {
        const it = itemOfMove(items, m);
        if (!it || !shownView) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(itemTriangles(shownView, it), 3));
        g.computeVertexNormals();
        const ghost = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.5, depthWrite: false }));
        const c = new THREE.Vector3(...m.centre);
        ghost.matrixAutoUpdate = false;
        ghost.matrix
          .makeTranslation(c.x + m.move[0], c.y + m.move[1], c.z + m.move[2])
          .multiply(new THREE.Matrix4().makeRotationZ(((m.turn ?? 0) * Math.PI) / 180))
          .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
        ghost.renderOrder = 5;
        ghost.userData.vrMove = m.id;
        const to = c.clone().add(new THREE.Vector3(...m.move));
        const link = new THREE.Line(new THREE.BufferGeometry().setFromPoints([c, to]), new THREE.LineDashedMaterial({ color: 0xd97706, dashSize: 60, gapSize: 40, depthTest: false }));
        link.computeLineDistances();
        link.renderOrder = 6;
        const label = textSprite(`moved in VR: ${niceName(it.partBody ?? it.body)}`, 1, { bg: "rgba(217,119,6,0.92)", size: 40 });
        label.userData.px = 170;
        label.position.set(to.x, to.y, it.max[2] + 150);
        vrNotes.add(ghost, link, label);
      }
      for (const p of v.pins ?? []) {
        // A pin dealt with: grey and see-through, its writing ticked.
        const col = p.done ? 0x8b95a3 : PIN_COLORS[p.tag];
        const head = new THREE.Mesh(new THREE.SphereGeometry(60, 16, 12), new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.3, transparent: !!p.done, opacity: p.done ? 0.5 : 1 }));
        head.position.set(p.at[0], p.at[1], p.at[2] + 400);
        head.userData.vrPin = p.id;
        const stick = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...p.at), head.position.clone()]), new THREE.LineBasicMaterial({ color: col }));
        const words = p.text ? `${PIN_WORDS[p.tag]}: ${p.text}` : PIN_WORDS[p.tag];
        const label = textSprite(p.done ? `✓ ${words}` : words, 1, { bg: p.done ? "rgba(139,149,163,0.75)" : `#${col.toString(16).padStart(6, "0")}ee`, size: 40 });
        label.userData.px = 190;
        head.userData.px = 12;
        label.position.set(p.at[0], p.at[1], p.at[2] + 600);
        vrNotes.add(head, stick, label);
      }
      // Measures kept from VR: the line, its ends, and what it said.
      for (const m of v.measures ?? []) {
        const a = new THREE.Vector3(...m.a);
        const b = new THREE.Vector3(...m.b);
        const amber = 0xd99a00;
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: amber, depthTest: false }));
        line.renderOrder = 6;
        const words = m.text ?? `${Math.round(a.distanceTo(b)).toLocaleString("en-AU")} mm`;
        const label = textSprite(words, 1, { bg: "rgba(20,22,26,0.88)", fg: "#ffc53d", size: 40 });
        label.userData.px = 150;
        label.position.copy(a).add(b).multiplyScalar(0.5);
        label.position.z += 120;
        vrNotes.add(line, label);
        for (const p of a.distanceTo(b) < 1 ? [a] : [a, b]) {
          const dot = new THREE.Mesh(new THREE.SphereGeometry(60, 12, 8), new THREE.MeshBasicMaterial({ color: amber, depthTest: false }));
          dot.position.copy(p);
          dot.userData.px = 5;
          dot.renderOrder = 7;
          vrNotes.add(dot);
        }
      }
    };
    // The start marker: a figure where you will stand, facing the way you will look (model mm, Z up).
    const marker = new THREE.Group();
    marker.name = "vr-start";
    {
      const m = new THREE.MeshLambertMaterial({ color: 0x1f6feb, transparent: true, opacity: 0.55, depthWrite: false });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(170, 200, 1300, 24).rotateX(Math.PI / 2), m);
      body.position.z = 650;
      const head = new THREE.Mesh(new THREE.SphereGeometry(130, 20, 14), m);
      head.position.z = 1520;
      const nose = new THREE.Mesh(new THREE.ConeGeometry(60, 180, 16).rotateZ(-Math.PI / 2), m);
      nose.position.set(150, 0, 1520);
      const arrow = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, -260), new THREE.Vector2(700, 0), new THREE.Vector2(0, 260)])), new THREE.MeshBasicMaterial({ color: 0x1f6feb, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
      arrow.position.z = 8;
      marker.add(body, head, nose, arrow);
    }
    marker.visible = false;
    scene.add(marker);
    const showMarker = (at: Vec3 | null, heading: number) => {
      marker.visible = !!at;
      if (at) {
        marker.position.set(...at);
        marker.rotation.set(0, 0, (heading * Math.PI) / 180);
      }
    };
    /** The review panel's last "look at this" seen (see syncVr). */
    let focusSeen = 0;
    /** Placing the start: the point on the floor first, then the way to face. */
    let placing: { stage: "point" | "heading"; at: Vec3 | null; heading: number } | null = null;
    const syncVr = () => {
      const v = vrLive.current;
      if (v?.placing && !placing) {
        placing = { stage: "point", at: null, heading: v.start?.heading ?? 90 };
        setVrHint("Click the floor where you want to stand when you put the headset on (Esc to cancel)");
        renderer.domElement.style.cursor = "crosshair";
      } else if (!v?.placing && placing) {
        placing = null;
        setVrHint(null);
        renderer.domElement.style.cursor = "";
      }
      if (!placing) showMarker(v?.start && v.showStart ? v.start.at : null, v?.start?.heading ?? 90);
      drawNotes();
      // A note picked in the review panel: the view glides to look at it.
      if (v?.focus && v.focus.token !== focusSeen) {
        focusSeen = v.focus.token;
        fit(undefined, { center: new THREE.Vector3(...v.focus.at), radius: v.focus.radius });
      }
      render();
    };
    vrApi.current = {
      enter: () => void xr.enter().catch((e: Error) => live.current.onMessage?.(`Could not start VR: ${e.message}`)),
      sync: syncVr,
      dispose: () => {
        el.removeEventListener("pointermove", vrMove, true);
        el.removeEventListener("pointerdown", vrDown, true);
        el.removeEventListener("pointerup", vrSwallow, true);
        el.removeEventListener("click", vrSwallow, true);
        window.removeEventListener("keydown", vrKey, true);
        if (xr.active) xr.exit();
        walk.exit();
        if (walkRef?.current === walk) walkRef.current = null;
      },
    };
    syncVr();
    const floorAt = (x: number, y: number): Vec3 | null => {
      if (!mesh) return null;
      aim(x, y);
      const h = raycaster.intersectObject(mesh, false)[0];
      return h ? (h.point.toArray().map((v) => Math.round(v)) as Vec3) : null;
    };
    const headingTo = (x: number, y: number, at: Vec3): number | null => {
      aim(x, y);
      const p = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -at[2]), new THREE.Vector3());
      if (!p || Math.hypot(p.x - at[0], p.y - at[1]) < 50) return null;
      return Math.round((Math.atan2(p.y - at[1], p.x - at[0]) * 180) / Math.PI);
    };
    const vrMove = (e: PointerEvent) => {
      if (!placing) return;
      if (placing.stage === "point") {
        const at = floorAt(e.clientX, e.clientY);
        if (at) showMarker(at, placing.heading);
        placing.at = at;
      } else if (placing.at) {
        const h = headingTo(e.clientX, e.clientY, placing.at);
        if (h !== null) placing.heading = h;
        showMarker(placing.at, placing.heading);
      }
      render();
    };
    /** A click while placing is the placing's, not a pick. */
    let swallow = false;
    const vrSwallow = (e: Event) => {
      if (!swallow) return;
      e.stopPropagation();
      e.preventDefault();
      if (e.type === "click" || e.type === "pointerup") swallow = e.type === "pointerup";
    };
    const vrDown = (e: PointerEvent) => {
      if (!placing || e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      swallow = true;
      if (placing.stage === "point") {
        const at = floorAt(e.clientX, e.clientY);
        if (!at) return live.current.onMessage?.("Click on the model: a floor, the ground, a deck.");
        placing.at = at;
        placing.stage = "heading";
        setVrHint("Now click the way you want to face (Esc to cancel)");
        showMarker(at, placing.heading);
        render();
      } else if (placing.at) {
        const h = headingTo(e.clientX, e.clientY, placing.at) ?? placing.heading;
        const done = { at: placing.at, heading: ((h % 360) + 360) % 360 };
        placing = null;
        setVrHint(null);
        renderer.domElement.style.cursor = "";
        vrLive.current?.onPlaced?.(done);
      }
    };
    const vrKey = (e: KeyboardEvent) => {
      if (placing && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        placing = null;
        setVrHint(null);
        renderer.domElement.style.cursor = "";
        vrLive.current?.onCancel?.();
        syncVr();
      }
    };
    el.addEventListener("pointermove", vrMove, true);
    el.addEventListener("pointerdown", vrDown, true);
    el.addEventListener("pointerup", vrSwallow, true);
    el.addEventListener("click", vrSwallow, true);
    window.addEventListener("keydown", vrKey, true);

    // Automation hook for end-to-end tests (only with ?e2e in the URL): world point -> client pixels.
    if (automated) {
      const toScreen = (p: Vec3): [number, number] => {
        if (!perspective) syncOrtho();
        eye().updateMatrixWorld();
        const v = new THREE.Vector3(...p).project(eye());
        const rect = canvas.getBoundingClientRect();
        return [rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height];
      };
      const r4 = (v: THREE.Vector3 | Vec3) => (Array.isArray(v) ? v : v.toArray()).map((x) => Math.round(x * 1e4) / 1e4 + 0) as Vec3;
      (window as unknown as { __cocaideViewport?: unknown }).__cocaideViewport = {
        project: toScreen,
        /** The VR walkthrough: in it, where you stand (model mm) and face, the roof cut; the start marker. */
        vr() {
          return { active: xr.active, ...(xr.active ? { standing: xr.standing(), roofOff: xr.roof(), drawn: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles } } : {}), marker: marker.visible ? { at: marker.position.toArray().map(Math.round), heading: Math.round((marker.rotation.z * 180) / Math.PI) } : null };
        },
        /** At the desk: whether the model's surfaces draw (shown, writing colour), as the display style says they should. */
        surfaces: () => ({ shown: !!mesh?.visible, colour: !!mesh && ([mesh.material].flat() as THREE.Material[]).every((m) => m.colorWrite), style }),
        enterVr: () => xr.enter(),
        vrState: () => xr.state(),
        vrPress: (id: string) => xr.press(id),
        vrShoot: () => xr.takePhoto(),
        vrMapWorldOf: (u: number, v: number) => xr.mapWorldOf(u, v),
        walkState: () => walk.state(),
        vrStandAt: (at: [number, number, number], heading: number) => xr.standAt({ at, heading }),
        vrWorldOf: (p: [number, number, number]) => xr.worldOf(p),
        vrNotes: () => vrNotes.children.length,
        /** What is lit up for a moment (a row hovered in a tree): how many faces and edges. */
        peeked: () => ({ faces: peek.filter((t) => t.kind === "face").length, edges: peek.filter((t) => t.kind === "edge").length }),
        vrItems: () => itemsOf(shownView).map((i) => `${i.key}:${i.movable}`),
        /** For tests: each material drawing a mesh part's faces (a .glb model): its colour and whether it has a texture. */
        meshLooks: () =>
          mesh && shownView?.faces.some((f) => f.mesh)
            ? ([mesh.material].flat() as THREE.MeshStandardMaterial[]).filter((m) => m.map || m.side === THREE.DoubleSide).map((m) => ({ color: `#${m.color.getHexString()}`, texture: !!m.map, loaded: !!(m.map?.image as { width?: number } | undefined)?.width, uv: !!mesh!.geometry.getAttribute("uv") }))
            : [],
        exitVr: () => xr.exit(),
        /** Where the camera is, what it looks at, and which way is up. */
        camera() {
          return { position: r4(camera.position), target: r4(controls.target), up: r4(camera.up) };
        },
        /** The reference geometry drawn now, by id ("Top", "plane_1", "Origin"). */
        datums(): string[] {
          return datums.ids();
        },
        /** A point on a drawn datum to click: a plane's far border (above the part, for a default plane), an axis, a point, the origin (client pixels). */
        datumPoint(id: string): [number, number] | null {
          if (id === "Origin") return toScreen([0, 0, 0]);
          const s = datumList.find((d) => d.id === id);
          if (!s) return null;
          const part = (a: Vec3, b: Vec3) => a.map((c, i) => c + (b[i] - c) * 0.3) as Vec3;
          return toScreen(s.kind === "plane" ? part(s.corners[2], s.corners[3]) : s.kind === "axis" ? part(s.ends[0], s.ends[1]) : s.at);
        },
        /** The sketches drawn now, by id (none while the Sketches toggle is off). */
        sketches(): string[] {
          return overlays.visible ? drawnSketches().map((k) => k.id) : [];
        },
        /** The middle of a sketch's first segment (client pixels), to click or right-click it. */
        sketchPoint(id: string): [number, number] | null {
          const pl = shownView?.sketches.find((k) => k.id === id)?.polylines[0];
          if (!pl || pl.points.length < 2) return null;
          const [a, b] = pl.points;
          return toScreen([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
        },
        /** A pixel of the pinned photo -> client pixels. */
        photoPoint(px: Vec2): [number, number] | null {
          if (!photo) return null;
          return toScreen(photoToWorld(photo, px, -Math.max(0.05, radius * 0.002)).toArray() as Vec3);
        },
        /** How the part is drawn now. */
        display() {
          return { style, perspective, edgesShown: edgeLines?.visible ?? false, surfacesShown: !!mesh?.visible && ([mesh.material].flat() as THREE.Material[])[0]?.colorWrite !== false };
        },
        /** The section's first active plane: its normal (into the part kept) and constant, and whether the caps are drawn. */
        section() {
          const p = clipPlanes[0];
          return p ? { normal: p.normal.toArray().map((x) => Math.round(x * 1e9) / 1e9 + 0), constant: Math.round(p.constant * 1e9) / 1e9 + 0, capped: caps.group.visible } : null;
        },
        /** Every active plane (as section() gives one), the bodies cut (null: all), and whether the caps are drawn. */
        sections() {
          return {
            planes: clipPlanes.map((p) => ({ normal: p.normal.toArray().map((x) => Math.round(x * 1e9) / 1e9 + 0), constant: Math.round(p.constant * 1e9) / 1e9 + 0 })),
            bodies: sectionState?.bodies ?? null,
            capped: caps.group.visible,
            planesDrawn: sectionPlanes.group.children.length / 2,
          };
        },
        /** Where a drag handle's arrow is (client pixels), to grab it; `at` of the way along it (default on its shaft; 0.85 is in its head). */
        handlePoint(id: string, at?: number): [number, number] | null {
          const p = evalLayer.tipOnScreen(id, project, controls.worldPerPixel(), at);
          return p ? [p.x, p.y] : null;
        },
        /** What a click at these client pixels would pick. */
        pick(x: number, y: number) {
          return pickAt(x, y);
        },
        /** The visible bodies' box. */
        visibleBox() {
          return visibleBox ? { min: r4(visibleBox.min), max: r4(visibleBox.max) } : null;
        },
        /** The centre a rotation starting now would turn about, and why (pinned, box, under, nearest, target). */
        rotationCentre() {
          const p = centreNow();
          return { point: r4(p), why: lastCentre?.why ?? "target" };
        },
        /** The pinned rotation centre, if any. */
        pinned() {
          return controls.pinned ? r4(controls.pinned) : null;
        },
        /** Is the pinned centre's marker drawn? */
        pivotMarker() {
          return pivotGroup.children.length > 0;
        },
        /** View changes glide in the tests only when turned on here. */
        glides(on: boolean, ms = VIEW_GLIDE_MS) {
          testGlides = on;
          glideMs = ms;
        },
        /** Is a view change gliding now? */
        gliding() {
          return !!glideAnim;
        },
        /** Ends a glide now, at the view it was going to. */
        finishGlide,
        /** What is under these client pixels, nearest first (Select Other's list). */
        /** What a feature session's preview draws now: what it adds, what it removes, the failure marker. */
        sessionPreview() {
          return previewLayer.shown();
        },
        under(x: number, y: number) {
          return underAt(x, y).map((h) => ({ ...h.target, label: otherLabel(h.target, shownView?.faces ?? [], shownView?.edges ?? []) }));
        },
        /** Phase P wave 2A: the open sketch's plane as drawn, its corners (world), or null. */
        /** Phase P wave 3B: how many cosmetic thread bands are drawn. */
        threads() {
          return threads.count();
        },
        sketchPlane() {
          return sketchPlane.corners()?.map(r4) ?? null;
        },
      };
    }

    let datumList: DatumShape[] = [];
    api.current = {
      setModel,
      setDatums(shapes: DatumShape[], originSize: number | null) {
        datumList = shapes;
        datums.set(shapes, originSize);
        const h = hovered;
        if (h?.kind === "datum" && !shapes.some((s) => s.id === h.id) && !(h.id === "Origin" && originSize !== null)) hovered = null;
        datums.mark(selection.datums ?? [], hovered?.kind === "datum" ? hovered.id : null);
        relabelDatums();
        render();
      },
      setSelection(sel: Selection) {
        selection = sel;
        redrawMarks();
      },
      setSketchesVisible(visible: boolean) {
        overlays.visible = visible;
        nodeGroup.visible = visible;
        render();
      },
      setNodes(list: FrameNode[]) {
        nodeList = list;
        disposeGroup(nodeGroup);
        labels.replaceChildren(
          ...list.map((n) => {
            const tag = document.createElement("span");
            tag.className = "node-label";
            tag.textContent = n.name;
            tag.dataset.node = n.name;
            return tag;
          }),
        );
        if (list.length) {
          const g = new THREE.BufferGeometry().setFromPoints(list.map((n) => new THREE.Vector3(...n.at)));
          const dots = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xe8590c, size: 7, sizeAttenuation: false, depthTest: false }));
          dots.renderOrder = 4;
          nodeGroup.add(dots);
        }
        render();
      },
      setUnderlay,
      fitPhoto() {
        if (!photo) return fit(VIEWS.top.dir, undefined, VIEWS.top.up);
        // Half the view's height that shows the whole photo across and down.
        const half = (Math.max(photo.height, photo.width / camera.aspect) * photo.mmPerPx) / 2;
        fit(VIEWS.top.dir, { center: photoToWorld(photo, [photo.width / 2, photo.height / 2]), radius: half }, VIEWS.top.up);
      },
      setGhost(next: boolean) {
        ghost = next;
        applyDisplay();
      },
      setClearBodies(next: ReadonlySet<string>) {
        clear = next;
        applyDisplay();
      },
      setFaceAppearances(next: readonly (Appearance | null)[] | null) {
        const key = (l: readonly (Appearance | null)[] | null) => (l ? l.map(appearanceKey).join(",") : "");
        if (key(next) === key(faceLooks)) return;
        faceLooks = next;
        repaint();
      },
      setHiddenBodies(next: ReadonlySet<string>) {
        hidden = next;
        setModel(shownView);
      },
      setCorners(list, selected) {
        cornerList = list;
        cornerSel = selected;
        if (cornerHot && !list.some((c) => c.node === cornerHot)) cornerHot = null;
        redrawCorners();
      },
      redrawDraw3d() {
        if (!draw3dRef.current) {
          drawHover = null;
          setDrawTip(null);
        }
        redrawDraw3d();
      },
      drawLength(len, expr) {
        const d = draw3dRef.current;
        if (!d?.anchor || !drawHover || drawHover.snap) return false;
        const at = atLength(d.anchor, drawHover.at, len);
        if (!at) return false;
        // An expression typed, along X, Y or Z: kept as the offset, so the line follows the parameters it reads.
        const step = at.map((x, k) => x - d.anchor![k]);
        const axis = step.findIndex((v) => Math.abs(v) > 1e-9);
        const square = axis >= 0 && step.every((v, k) => k === axis || Math.abs(v) < 1e-9);
        const by = expr && square ? step.map((v, k) => (k === axis ? (v > 0 ? expr : `=-(${expr.slice(1)})`) : 0)) : undefined;
        d.onPlace({ at, snap: null, ...(by ? { by } : {}) });
        return true;
      },
      setSketchMarks(next) {
        sketchPicked = next;
        redrawMarks();
      },
      setHiddenSketches(next: ReadonlySet<string>) {
        if (next.size === hiddenSketchIds.size && [...next].every((id) => hiddenSketchIds.has(id))) return;
        hiddenSketchIds = next;
        setModel(shownView);
      },
      fit: (dir?: Vec3, up?: Vec3) => {
        controls.pin(null);
        fit(dir, undefined, up);
      },
      orient,
      normalTo(n: Vec3) {
        const normal = new THREE.Vector3(...n).normalize();
        const { forward, up } = controls.axes();
        // Pressed again while square to the face: look at it from behind.
        const from = forward.dot(normal) < -0.999 ? normal.clone().negate() : normal;
        // Keep the screen's up as near as it was.
        const u = up.clone().addScaledVector(from, -up.dot(from));
        if (u.lengthSq() < 1e-6) u.set(...(Math.abs(from.z) > 0.999 ? ([0, 1, 0] as Vec3) : ([0, 0, 1] as Vec3)));
        fit(from.toArray() as Vec3, undefined, u.normalize().toArray() as Vec3);
      },
      turn: turnBy,
      pan: (dx: number, dy: number) => {
        finishGlide();
        controls.pan(dx, dy);
      },
      zoom: (f: number) => {
        finishGlide();
        controls.zoom(f);
      },
      roll: rollBy,
      setDisplay(d: DisplayState) {
        style = d.style;
        xray = !!d.xray;
        showAxes = !!d.axes;
        perspective = d.perspective;
        controls.orthographic = !perspective;
        applyDisplay();
      },
      setSection(s: SectionView | null) {
        sectionState = s;
        applySection();
        // What is cut away can't stay under the pointer.
        if (hovered && "point" in hovered && cutAway(hovered.point, hovered.kind === "face" ? faceBody(hovered.index) : hovered.kind === "edge" ? edgeBody(hovered.index) : undefined)) onLeave();
      },
      setOverlay(o: EvalOverlay | null) {
        evalLayer.setOverlay(o);
        render();
      },
      setDims(d: Dimension3D[]) {
        evalLayer.setDims(d);
        render();
      },
      setHandles(h: HandleSpec[]) {
        handleList = h;
        refreshHandles();
        render();
      },
      setFilter(f: SelectFilter) {
        pickFilter = f;
        if (hovered && !allows(f, hovered.kind)) onLeave();
      },
      zoomToSelection(sel: Selection) {
        const pts: number[] = [];
        const pos = mesh?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
        const idx = mesh?.geometry.getIndex()?.array as Uint32Array | undefined;
        if (pos && idx) {
          for (const f of sel.faces) {
            const r = faceRanges[f];
            if (!r) continue;
            for (let t = r.start; t < r.start + r.count; t++) pts.push(pos.getX(idx[t]), pos.getY(idx[t]), pos.getZ(idx[t]));
          }
        }
        for (const e of sel.edges) {
          const r = edgeRanges[e];
          if (!r) continue;
          for (let k = r.start * 6; k < (r.start + r.count) * 6; k++) pts.push(edgeSegments[k]);
        }
        for (const v of sel.vertices ?? []) {
          const p = vertexPoint(v, shownView?.edges ?? []);
          if (p) pts.push(...p);
        }
        for (const id of sel.datums ?? []) {
          const d = Object.hasOwn(DEFAULT_DATUMS, id) ? DEFAULT_DATUMS[id] : shownView?.datums?.[id];
          if (d) pts.push(...(d.kind === "point" ? d.at : d.origin));
        }
        if (!pts.length) return false;
        const sphere = new THREE.Sphere().setFromPoints(Array.from({ length: pts.length / 3 }, (_, i) => new THREE.Vector3(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2])));
        // A vertex or a point alone (or a tiny thing): close in on it, but not to nothing. Else tight on what is selected.
        const least = Math.max(radius * 0.05, 0.5);
        fit(undefined, sphere.radius < least ? { center: sphere.center, radius: least } : { points: pts });
        return true;
      },
      previousView() {
        if (history.length < 2) return false;
        history = history.slice(0, -1);
        restoreCamera(history[history.length - 1]);
        return true;
      },
      camera: cameraState,
      goTo: (c: CameraState) => restoreCamera(c),
      look,
      cubeTurn,
      setAreaMode: (on: boolean) => {
        if (on !== areaOn) setArea(on);
      },
      under: underAt,
      unpin: () => controls.pin(null),
      preview(t: PickTarget | PickTarget[] | null) {
        const next = t === null ? [] : Array.isArray(t) ? t : [t];
        if (next.length === peek.length && next.every((x, i) => sameTarget(x, peek[i]))) return;
        peek = next;
        hovered = null;
        redrawMarks();
      },
      setPreview(look: PreviewLook | null) {
        previewLook = look;
        previewLayer.set(look, clipPlanes);
        render();
      },
      setCubeVisible(v: boolean) {
        cube.setVisible(v);
        render();
      },
      setSketch,
      setStage(stage: HTMLElement | null) {
        stageListen?.();
        stageListen = stage ? controls.listen(stage) : null;
        if (stage) reportSketchCamera();
      },
      sketchApi,
      dispose() {
        ro.disconnect();
        if (settleTimer) clearTimeout(settleTimer);
        if (glideAnim) cancelAnimationFrame(glideAnim.frame);
        canvas.removeEventListener("pointermove", onBoxMove);
        canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("pointerleave", onLeave);
        canvas.removeEventListener("pointerdown", onDown);
        canvas.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("dblclick", onDblClick);
        el.removeEventListener("pointerdown", handleDown, true);
        el.removeEventListener("pointermove", handleMove, true);
        el.removeEventListener("pointerup", handleUp, true);
        el.removeEventListener("pointerdown", drawPointDown, true);
        el.removeEventListener("pointermove", drawPointMove, true);
        el.removeEventListener("pointerup", drawPointUp, true);
        window.removeEventListener("keydown", handleKey, true);
        window.removeEventListener("keydown", escape);
        controls.dispose();
        disposeGroup(model);
        disposeGroup(overlays);
        disposeGroup(helpers);
        disposeGroup(marks);
        disposeGroup(photoGroup);
        disposeGroup(nodeGroup);
        disposeGroup(pivotGroup);
        pivotTexture?.dispose();
        datums.dispose();
        dropCapCache();
        caps.dispose();
        sectionPlanes.dispose();
        sketchPlane.dispose();
        stageListen?.();
        evalLayer.dispose();
        previewLayer.dispose();
        cube.dispose();
        triad.dispose();
        labels.remove();
        datumTags.remove();
        photoTexture?.texture.dispose();
        fatMaterials.forEach((m) => m.dispose());
        roomEnv?.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      },
    };
    resize();
    rebuildHelpers();
    fit(VIEWS.iso.dir, undefined, undefined, true);
    // The view this document was left at in this browser, if it was (after a sketch, or a reload).
    const remembered = live.current.memoryKey ? loadView(live.current.memoryKey).camera : undefined;
    if (remembered) {
      restoreCamera(remembered, true);
      restoredAtMount.current = true;
    }
    return () => {
      vrApi.current?.dispose();
      vrApi.current = null;
      api.current?.dispose();
      api.current = null;
    };
  }, []);

  useEffect(() => {
    api.current?.setModel(view);
    // The VR notes are drawn on the view as it now is (a moved piece's ghost is made from its faces).
    vrApi.current?.sync();
  }, [view]);

  // ---- Phase P wave 2A: a sketch opens in the view (it turns to face it) and closes (back to the view before).
  const sketchId = sketch?.id ?? null;
  const sketchLatest = useRef(sketch);
  if (sketch) sketchLatest.current = sketch;
  /** A sketch is open now (read by effects that must not move the view meanwhile). */
  const sketchLatestOpen = useRef(false);
  sketchLatestOpen.current = !!sketch;
  useEffect(() => {
    const s = sketchLatest.current;
    if (!sketchId || !s) return;
    api.current?.setSketch({ frame: s.frame, face: s.face });
    s.api.current = api.current?.sketchApi ?? null;
    return () => {
      s.api.current = null;
      api.current?.setSketch(null, sketchLatest.current?.back ?? true);
    };
  }, [sketchId]);
  /** The element over the view the sketch canvas goes into. */
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    api.current?.setStage(stageEl);
    sketchLatest.current?.onStage(stageEl);
  }, [stageEl]);
  // ---- end Phase P wave 2A

  useEffect(() => {
    api.current?.setHiddenBodies(hiddenBodies);
  }, [hiddenBodies]);
  useEffect(() => {
    api.current?.setClearBodies(clearBodies);
  }, [clearBodies]);
  useEffect(() => {
    api.current?.setFaceAppearances(appearances);
  }, [appearances]);
  useEffect(() => {
    api.current?.setHiddenSketches(hiddenSketches);
  }, [hiddenSketches]);

  useEffect(() => {
    api.current?.setNodes(nodes);
  }, [nodes]);

  useEffect(() => {
    api.current?.setSelection(selection);
  }, [selection, view]);

  // Re-frame when the app asks (a part opened); not when the view comes back with the camera it remembered.
  const fitSeen = useRef(fitToken);
  useEffect(() => {
    // Not while a sketch is open (Phase P wave 2A): the sketch faces its plane, and the view goes back when it closes.
    if (fitToken > 0 && !(restoredAtMount.current && fitToken === fitSeen.current) && !sketchLatestOpen.current) {
      api.current?.orient("iso", true);
      cameraTouched.current = false;
    }
    fitSeen.current = fitToken;
  }, [fitToken]);
  // More of the model came in (an assembly loading component by component): framed again only if the camera is still as
  // it was framed, so a view picked while it loads isn't taken back.
  useEffect(() => {
    if (softFitToken > 0 && !cameraTouched.current && !sketchLatestOpen.current) api.current?.orient("iso", true);
  }, [softFitToken]);

  useEffect(() => {
    api.current?.setSketchesVisible(showSketches);
  }, [showSketches]);

  useEffect(() => {
    api.current?.setUnderlay(underlay);
  }, [underlay, view]);

  useEffect(() => {
    api.current?.setDisplay(display);
  }, [display]);

  useEffect(() => {
    api.current?.setSection(section);
  }, [section]);

  useEffect(() => {
    api.current?.setOverlay(overlay);
  }, [overlay]);

  useEffect(() => {
    api.current?.setDims(dims);
  }, [dims]);

  useEffect(() => {
    api.current?.setHandles(handles);
  }, [handles]);

  useEffect(() => {
    api.current?.setFilter(filter);
  }, [filter]);

  // A feature session (Phase P wave 2): its preview over the part, and a field's chip lit up.
  useEffect(() => {
    api.current?.setPreview(preview);
  }, [preview]);
  useEffect(() => {
    api.current?.preview(peekList ?? null);
  }, [peekList]);
  const pickHintRef = useRef(pickHint);
  pickHintRef.current = pickHint;
  const pickReachRef = useRef(pickReach);
  pickReachRef.current = pickReach;
  const sketchPickRef = useRef(sketchPick);
  sketchPickRef.current = sketchPick;
  const selectSketchesRef = useRef(selectSketches);
  selectSketchesRef.current = selectSketches;
  const sketchHintRef = useRef(sketchHint);
  sketchHintRef.current = sketchHint;
  const sketchLinesRef = useRef(sketchLines);
  sketchLinesRef.current = sketchLines;
  const sketchBoxRef = useRef(sketchBox);
  sketchBoxRef.current = sketchBox;
  useEffect(() => {
    api.current?.setSketchMarks(sketchMarks ?? []);
  }, [sketchMarks]);
  const cornerPickRef = useRef(onCorner);
  cornerPickRef.current = onCorner;
  useEffect(() => {
    api.current?.setCorners(corners ?? [], selectedCorner);
    if (!corners?.length) setCornerTip(null);
  }, [corners, selectedCorner]);
  const draw3dRef = useRef(draw3d);
  draw3dRef.current = draw3d;
  // A length being typed while drawing a 3D sketch (Enter places the point that far along the line).
  const [drawTyped, setDrawTyped] = useState("");
  const drawTypedRef = useRef(drawTyped);
  drawTypedRef.current = drawTyped;
  useEffect(() => {
    if (!draw3d?.anchor) setDrawTyped("");
  }, [draw3d?.anchor]);
  useEffect(() => {
    api.current?.redrawDraw3d();
  }, [draw3d]);
  // Drawing a 3D sketch: Tab turns the work plane, Escape ends the line (not while typing in a field).
  const drawing = !!draw3d;
  useEffect(() => {
    if (!drawing) return;
    const onKey = (e: KeyboardEvent) => {
      const d = draw3dRef.current;
      const t = e.target as HTMLElement | null;
      if (!d || (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable))) return;
      if (e.key === "Tab") d.onPlane(nextPlane(d.plane));
      // A length typed while a line is under way: Enter puts the point that far along it.
      else if (d.anchor && !e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9.]$/.test(e.key)) setDrawTyped((v) => (v + e.key).slice(0, 40));
      // "=" starts an expression (=bays*bay): letters, operators and brackets too, until Enter.
      else if (d.anchor && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && (e.key === "=" ? !drawTypedRef.current : drawTypedRef.current.startsWith("=") && /^[\w+\-*/().^ ]$/.test(e.key))) setDrawTyped((v) => (v + e.key).slice(0, 40));
      else if (e.key === "Backspace" && drawTypedRef.current) setDrawTyped((v) => v.slice(0, -1));
      else if (e.key === "Enter" && drawTypedRef.current) {
        const typed = drawTypedRef.current;
        const len = typed.startsWith("=") ? (d.evaluate?.(typed) ?? NaN) : Number(typed);
        if (len > 0) api.current?.drawLength(len, typed.startsWith("=") ? typed : undefined);
        setDrawTyped("");
      } else if (e.key === "Escape" && drawTypedRef.current) setDrawTyped("");
      else if (e.key === "Escape") d.onEnd();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drawing]);
  // No field takes sketch entities any more: no tip for one.
  useEffect(() => {
    if (!sketchPick) setSketchHover(null);
  }, [sketchPick]);

  // The reference geometry shown: the default planes and every plane, axis and point that built, each by its
  // eye (a selected one always), sized to the part; the origin's triad by its own eye.
  const picked = selection.datums;
  const bbox = view?.measurements?.boundingBox ?? null;
  const shapes = useMemo(() => {
    const all: Record<string, Datum> = { ...Object.fromEntries(DEFAULT_PLANES.map((id) => [id, DEFAULT_DATUMS[id]])), ...(view?.datums ?? {}) };
    const shown = Object.fromEntries(Object.entries(all).filter(([id]) => datumVisible(id, datumView, picked ?? [])));
    return datumShapes(shown, bbox);
  }, [view, datumView, picked, bbox]);
  const originSize = datumVisible("Origin", datumView, picked ?? [])
    ? bbox
      ? Math.max(4, 0.12 * Math.max(bbox.max[0] - bbox.min[0], bbox.max[1] - bbox.min[1], bbox.max[2] - bbox.min[2]))
      : 10
    : null;
  useEffect(() => {
    api.current?.setDatums(shapes, originSize);
  }, [shapes, originSize]);

  const prefs = useInputPrefs();
  const vp = useViewPrefs();
  useEffect(() => {
    api.current?.setCubeVisible(vp.viewCube);
  }, [vp.viewCube]);
  const [viewMenu, setViewMenu] = useState<{ x: number; y: number; above?: boolean } | null>(null);
  const [styleMenu, setStyleMenu] = useState<{ x: number; y: number } | null>(null);
  const orient = (name: ViewName) => {
    cameraTouched.current = true;
    api.current?.orient(name);
  };
  /** The one flat face or plane selected, for Normal to. */
  const normalFace = (): Vec3 | null => {
    const only = selection.faces.length + selection.edges.length + (selection.vertices?.length ?? 0) + (selection.datums?.length ?? 0) === 1;
    if (!only) return null;
    if (selection.datums?.length) {
      const id = selection.datums[0];
      const d = Object.hasOwn(DEFAULT_DATUMS, id) ? DEFAULT_DATUMS[id] : view?.datums?.[id];
      return d?.kind === "plane" ? d.normal : null;
    }
    const f = selection.faces.length === 1 ? view?.faces[selection.faces[0]] : undefined;
    return f?.type === "plane" && f.normal ? f.normal : null;
  };
  const normalTo = () => {
    const n = normalFace();
    if (n) api.current?.normalTo(n);
    // Phase P wave 2A: in a sketch, with nothing selected, it faces the sketch plane again.
    else if (sketch) api.current?.sketchApi.face();
    else onMessage?.("Normal to needs one flat face or plane: click one first.");
  };
  const togglePlanes = () => onDatumView?.({ ...datumView, planes: !datumView.planes });
  const setStyle = (s: DisplayStyle) => onDisplay?.({ ...display, style: s });
  const togglePerspective = () => onDisplay?.({ ...display, perspective: !display.perspective });
  const toggleXray = () => onDisplay?.({ ...display, xray: !display.xray });
  const toggleAxes = () => onDisplay?.({ ...display, axes: !display.axes });
  const zoomSelection = () => {
    if (!api.current?.zoomToSelection(selection)) onMessage?.("Zoom to selection needs something selected: click a face, an edge, a vertex or a plane first.");
  };
  const previousView = () => {
    if (!api.current?.previousView()) onMessage?.("There is no previous view yet.");
  };
  const toggleArea = () => api.current?.setAreaMode(!areaMode);
  const toggleCube = () => setViewPrefs({ ...vp, viewCube: !vp.viewCube });

  // Named views: saved per document in this browser, in the Views menu (and the Space menu, the same one).
  const [named, setNamed] = useState<NamedView[]>(() => (memoryKey ? (loadView(memoryKey).views ?? []) : []));
  useEffect(() => setNamed(memoryKey ? (loadView(memoryKey).views ?? []) : []), [memoryKey]);
  const storeNamed = (next: NamedView[]) => {
    setNamed(next);
    saveView(memoryKey, { views: next });
  };
  /** Saving a view: the name being typed (null: not saving); renaming one: its name and the new one. */
  const [saving, setSaving] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ from: string; to: string; error?: string } | null>(null);
  const saveCurrentView = (name: string) => {
    const cam = api.current?.camera();
    if (!cam || !name.trim()) return;
    storeNamed(saveNamedView(named, name, cam));
    setSaving(null);
    onMessage?.(`View saved as ${name.trim()}: it is in the Views menu (and the Space menu).`);
  };
  const openViewMenu = (at: { x: number; y: number; above?: boolean }) => {
    setSaving(null);
    setRenaming(null);
    setViewMenu(at);
  };

  /** Select Other at these client pixels (the pointer's, from a key or the palette): every face and edge there, nearest first. */
  const selectOther = (at?: { x: number; y: number }) => {
    const p = at ?? { x: pointer.x, y: pointer.y };
    const list = api.current?.under(p.x, p.y) ?? [];
    if (!list.length) return onMessage?.("Select other lists the faces and edges under the pointer: there are none there.");
    setOthers({ x: p.x, y: p.y, list });
  };

  // The standard view keys: Ctrl+1 to Ctrl+8, F, Z and Shift+Z, the arrows, and Space for the view menu.
  const viewCommands: Record<string, () => void> = {
    "view.front": () => orient("front"),
    "view.back": () => orient("back"),
    "view.left": () => orient("left"),
    "view.right": () => orient("right"),
    "view.top": () => orient("top"),
    "view.bottom": () => orient("bottom"),
    "view.iso": () => orient("iso"),
    "view.dimetric": () => orient("dimetric"),
    "view.trimetric": () => orient("trimetric"),
    "view.normal": normalTo,
    "view.orientation": () => openViewMenu({ x: pointer.x, y: pointer.y }),
    "view.fit": () => api.current?.fit(),
    "view.zoomIn": () => api.current?.zoom(1.25),
    "view.zoomOut": () => api.current?.zoom(0.8),
    "view.rotateLeft": () => api.current?.turn(15, 0),
    "view.rotateRight": () => api.current?.turn(-15, 0),
    "view.rotateUp": () => api.current?.turn(0, 15),
    "view.rotateDown": () => api.current?.turn(0, -15),
    "view.rotateLeft90": () => api.current?.turn(90, 0),
    "view.rotateRight90": () => api.current?.turn(-90, 0),
    "view.rotateUp90": () => api.current?.turn(0, 90),
    "view.rotateDown90": () => api.current?.turn(0, -90),
    "view.panLeft": () => api.current?.pan(-60, 0),
    "view.panRight": () => api.current?.pan(60, 0),
    "view.panUp": () => api.current?.pan(0, -60),
    "view.panDown": () => api.current?.pan(0, 60),
    "view.rollLeft": () => api.current?.roll(15),
    "view.rollRight": () => api.current?.roll(-15),
    "view.planes": togglePlanes,
    "view.zoomSelection": zoomSelection,
    "view.previous": previousView,
    "view.perspective": togglePerspective,
    "view.xray": toggleXray,
    "view.axes": toggleAxes,
    "view.zoomArea": toggleArea,
    "view.selectOther": () => selectOther(),
    "view.saveView": () => {
      openViewMenu({ x: pointer.x, y: pointer.y });
      setSaving(nextViewName(named));
    },
    "view.cube": toggleCube,
    "view.section": () => onSectionToggle?.(),
    ...Object.fromEntries(DISPLAY_STYLES.map((s) => [s.command, () => setStyle(s.style)])),
  };
  useCommands(viewCommands);
  if (commandsRef) commandsRef.current = (id, at) => (id === "view.selectOther" ? selectOther(at) : viewCommands[id]?.());

  const picking = !!onPhotoPoint;
  // A sketch's See-through model (Phase P wave 2A) draws the part as the photo picking does: translucent.
  const seeThrough = !!sketch?.seeThrough;
  useEffect(() => {
    api.current?.setGhost(picking || seeThrough);
    if (picking) api.current?.fitPhoto(); // points on the photo are placed from straight above
  }, [picking, view, seeThrough]);

  const current = DISPLAY_STYLES.find((s) => s.style === display.style) ?? DISPLAY_STYLES[0];
  const sectionPlanesOn = activePlanes(section).length;
  const faces = view?.faces ?? [];
  const edges = view?.edges ?? [];

  return (
    <div className={`viewport${picking ? " picking-photo" : ""}${vp.viewCube ? " with-cube" : ""}${sketch ? " sketching" : ""}`}>
      <div ref={host} className="viewport-canvas" data-testid="viewport" />
      {/* Phase P wave 2A: the sketch canvas lies here, over the view and under its buttons. */}
      {sketch && <div className="sketch-stage" ref={setStageEl} data-testid="sketch-stage" />}
      {box && (
        <div
          className={`box-select ${box.area ? "area" : box.crossing ? "crossing" : "window"}`}
          style={{ left: box.x0, top: box.y0, width: box.x1 - box.x0, height: box.y1 - box.y0 }}
          data-testid={box.area ? "zoom-area-box" : "box-select"}
        />
      )}
      {areaMode && (
        <div className="view-hint" role="status" data-testid="zoom-area-hint">
          <Icon name="zoomArea" />
          Drag a box round the area to zoom to. Esc cancels.
        </div>
      )}
      {pinned && !areaMode && (
        <div className="view-hint pinned-hint" role="status" data-testid="pinned-hint">
          <span className="pin-dot" aria-hidden="true" />
          Turning about the pinned point
          <span className="muted">· middle-click empty space or Esc to clear</span>
          <button onClick={() => api.current?.unpin()} onMouseDown={(e) => e.preventDefault()} aria-label="Clear the pinned rotation centre" title="Clear the pinned rotation centre (Esc)" data-testid="pinned-clear">
            <Icon name="x" size={12} />
          </button>
        </div>
      )}
      {sectionPlanesOn > 0 && (
        <button
          className="section-tag"
          onClick={() => {
            if (section) onSection?.({ ...section, collapsed: false });
            onSectionPanel?.();
          }}
          onMouseDown={(e) => e.preventDefault()}
          title="The section view is on: click for its settings. The view bar's Section button turns it off (its planes are kept)."
          data-testid="section-tag"
        >
          <Icon name="section" size={13} />
          Section{sectionPlanesOn > 1 ? ` · ${sectionPlanesOn} planes` : ""}
        </button>
      )}
      {onFilter && (
        <div className="filter-buttons" role="toolbar" aria-label="Selection filter" onMouseDown={(e) => e.preventDefault()}>
          {FILTER_KINDS.map((f) => {
            const on = filter.has(f.kind);
            return (
              <button
                key={f.kind}
                aria-pressed={on}
                aria-label={`Pick ${f.label.toLowerCase()} only`}
                title={`${on ? "Picking" : "Pick"} ${f.label.toLowerCase()}${filter.size ? "" : " only"}${keyHint(f.command, prefs)}; all off: pick anything`}
                onClick={() => {
                  const next = new Set(filter);
                  if (on) next.delete(f.kind);
                  else next.add(f.kind);
                  onFilter(next);
                }}
                data-testid={`filter-${f.kind}`}
              >
                <Icon name={FILTER_ICON[f.kind]} />
              </button>
            );
          })}
        </div>
      )}
      {vrHint && (
        <div className="view-hint vr-hint" role="status" data-testid="vr-hint">
          {vrHint}
        </div>
      )}
      <div className="view-buttons" role="toolbar" aria-label="Views" onMouseDown={(e) => e.preventDefault()}>
        {QUICK_VIEWS.map((name) => (
          <button
            key={name}
            className="icon-only"
            onClick={() => orient(name)}
            aria-label={name === "iso" ? "Iso" : VIEW_LABEL[name]}
            title={`${name === "iso" ? "Isometric: from the front, right and above" : `${VIEW_LABEL[name]}: look from the ${name}`}${keyHint(`view.${name}`, prefs)}`}
            data-testid={`quick-view-${name}`}
          >
            <Icon name={VIEW_ICON[name]} />
          </button>
        ))}
        <button
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            openViewMenu({ x: r.left, y: r.top, above: true });
          }}
          title={`Every view, Normal to, your saved views, the view cube${keyHint("view.orientation", prefs)}`}
          aria-haspopup="menu"
          data-testid="view-menu-open"
        >
          <Icon name="model" />
          <span className="label">Views</span>
          <Icon name="up" size={10} className="caret" />
        </button>
        {vrOk && vrPrefsNow.button && vr && (
          <button onClick={() => vrApi.current?.enter()} title="Enter VR: walk around the design at full size (left trigger teleports, X the menu, Y back to the start, B roof off, grip picks up furniture)" data-testid="view-vr">
            <Icon name="perspective" />
            <span className="label">VR</span>
          </button>
        )}
        {vr?.onPhotos && (vr.photoCount ?? 0) > 0 && (
          <button onClick={() => vr.onPhotos?.()} title="The photos taken in VR and on a phone's walk: look through them, download or share them" data-testid="view-photos">
            <Icon name="photos" />
            <span className="label">Photos ({vr.photoCount})</span>
          </button>
        )}
        <span className="sep" />
        <button className="icon-only" onClick={() => api.current?.fit()} aria-label="Fit" title={`Zoom to fit: frame the whole part from the current direction${keyHint("view.fit", prefs)}; a middle double-click does it too`} data-testid="view-fit">
          <Icon name="fit" />
        </button>
        <button className="icon-only" onClick={zoomSelection} title={`Zoom to selection: frame what is selected${keyHint("view.zoomSelection", prefs)}`} aria-label="Zoom to selection" data-testid="view-zoom-selection">
          <Icon name="zoomSelection" />
        </button>
        <button
          className="icon-only"
          onClick={toggleArea}
          aria-pressed={areaMode}
          title={`Zoom to area: drag a box round what you want to see${keyHint("view.zoomArea", prefs)}`}
          aria-label="Zoom to area"
          data-testid="view-zoom-area"
        >
          <Icon name="zoomArea" />
        </button>
        <button className="icon-only" onClick={previousView} title={`Previous view: back to the view before${keyHint("view.previous", prefs)}`} aria-label="Previous view" data-testid="view-previous">
          <Icon name="previousView" />
        </button>
        <span className="sep" />
        <button
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setStyleMenu({ x: r.left, y: r.top });
          }}
          title={`Display style: ${current.label} (shaded, with edges, hidden lines, wireframe)`}
          aria-label={`Display style: ${current.label}`}
          aria-haspopup="menu"
          data-testid="display-style"
        >
          <Icon name={current.icon} />
          <Icon name="up" size={10} className="caret" />
        </button>
        <button
          className="icon-only"
          aria-pressed={!display.perspective}
          onClick={togglePerspective}
          title={
            sketch
              ? "Orthographic while sketching: a sketch is drawn on its plane in a parallel view; perspective comes back when you finish"
              : `${display.perspective ? "Perspective: click for orthographic (parallel lines stay parallel, as on a drawing)" : "Orthographic: click for perspective"}${keyHint("view.perspective", prefs)}`
          }
          aria-label={display.perspective ? "Perspective" : "Orthographic"}
          data-testid="view-perspective"
        >
          <Icon name={display.perspective ? "perspective" : "orthographic"} />
        </button>
        <button
          className="icon-only"
          aria-pressed={!!display.xray}
          onClick={toggleXray}
          aria-label="See-through"
          title={`See-through: ${display.xray ? "on — click to make the surfaces solid again" : "make every surface translucent to see inside and behind (edges stay drawn; clicks still pick the faces)"}${keyHint("view.xray", prefs)}`}
          data-testid="view-xray"
        >
          <Icon name="seeThrough" />
        </button>
        <button
          className="icon-only"
          aria-pressed={!!display.axes}
          onClick={toggleAxes}
          aria-label="Temporary axes"
          title={`Temporary axes: ${display.axes ? "on — click to hide them" : "show the axis of every hole, boss and round face, dashed"}${keyHint("view.axes", prefs)}`}
          data-testid="view-axes"
        >
          <Icon name="axis" />
        </button>
        <span className="sep" />
        <button
          className="icon-only"
          aria-pressed={sectionPlanesOn > 0}
          onClick={() => onSectionToggle?.()}
          title={`Section view ${sectionPlanesOn > 0 ? "on: click to see the whole part (its planes are kept)" : section ? "off: click to cut the part again" : ": cut the part to see inside"}${keyHint("view.section", prefs)}`}
          aria-label="Section view"
          data-testid="view-section"
        >
          <Icon name="section" />
        </button>
        <button className="icon-only" aria-pressed={showSketches} onClick={() => setShowSketches((v) => !v)} aria-label="Sketches" title="Sketches: show or hide all sketches (each keeps its own eye in the tree) and the frame's nodes" data-testid="view-sketches">
          <Icon name="sketch" />
        </button>
        <button
          className="icon-only"
          aria-pressed={datumView.planes}
          onClick={togglePlanes}
          aria-label="Planes"
          title={`Planes: show or hide the planes, axes and points (a selected one always shows; each has its own eye in the tree)${keyHint("view.planes", prefs)}`}
          data-testid="view-planes"
        >
          <Icon name="plane" />
        </button>
        {/* Phase P wave 2A: the sketch's own view buttons. */}
        {sketch?.buttons && (
          <>
            <span className="sep" />
            {sketch.buttons}
          </>
        )}
      </div>
      {viewMenu && (
        <Popup
          x={viewMenu.x}
          y={viewMenu.y}
          above={viewMenu.above}
          onClose={() => {
            setViewMenu(null);
            setSaving(null);
            setRenaming(null);
          }}
          label="View orientation"
          testId="view-menu"
        >
          {(close) => (
            <>
              {VIEW_ORDER.map((name) => (
                <MenuItem
                  key={name}
                  icon={VIEW_ICON[name]}
                  label={VIEW_LABEL[name]}
                  hint={name === "iso" ? "Equal angles to X, Y and Z" : name === "dimetric" ? "X and Z full size, Y at half" : name === "trimetric" ? "Each axis shortened differently" : undefined}
                  shortcut={keyHint(`view.${name}`, prefs).slice(2, -1) || undefined}
                  onClick={() => {
                    close();
                    orient(name);
                  }}
                  testId={`view-${name}`}
                />
              ))}
              <MenuItem
                icon="select"
                label="Normal to"
                hint="Square to the selected flat face or plane; again to look from behind it"
                shortcut={keyHint("view.normal", prefs).slice(2, -1)}
                disabled={!normalFace()}
                onClick={() => {
                  close();
                  normalTo();
                }}
                testId="view-normal"
              />
              <div className="menu-sep" />
              <div className="context-heading">Saved views</div>
              {saving === null ? (
                <MenuItem icon="plus" label="Save view…" hint="Keep this view under a name, for this part in this browser" onClick={() => setSaving(nextViewName(named))} testId="view-save" />
              ) : (
                <form
                  className="menu-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveCurrentView(saving);
                    close();
                  }}
                >
                  <input autoFocus value={saving} onChange={(e) => setSaving(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setSaving(null))} aria-label="Name of the view" data-testid="view-save-name" />
                  <button type="submit" className="primary" disabled={!saving.trim()} data-testid="view-save-ok">
                    Save
                  </button>
                </form>
              )}
              {named.length === 0 && saving === null && <div className="menu-note">None yet: Save view… keeps the one you are looking at.</div>}
              {named.map((v) =>
                renaming?.from === v.name ? (
                  <form
                    key={v.name}
                    className="menu-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const next = renameNamedView(named, v.name, renaming.to);
                      if (typeof next === "string") return setRenaming({ ...renaming, error: next });
                      storeNamed(next);
                      setRenaming(null);
                    }}
                  >
                    <input
                      autoFocus
                      value={renaming.to}
                      onChange={(e) => setRenaming({ from: v.name, to: e.target.value })}
                      onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setRenaming(null))}
                      aria-label={`New name for ${v.name}`}
                      aria-invalid={!!renaming.error || undefined}
                      title={renaming.error}
                      data-testid={`named-view-name-${v.name}`}
                    />
                    <button type="submit" className="primary" data-testid={`named-view-rename-ok-${v.name}`}>
                      Rename
                    </button>
                    {renaming.error && <div className="menu-error">{renaming.error}</div>}
                  </form>
                ) : (
                  <div key={v.name} className="named-view" data-testid={`named-view-${v.name}`}>
                    <button
                      className="named-view-go"
                      onClick={() => {
                        close();
                        api.current?.goTo(v.camera);
                      }}
                      title={`Go to ${v.name}`}
                    >
                      <Icon name="view" />
                      <span>{v.name}</span>
                    </button>
                    <button className="named-view-act" aria-label={`Rename ${v.name}`} title="Rename" onClick={() => setRenaming({ from: v.name, to: v.name })} data-testid={`named-view-rename-${v.name}`}>
                      <Icon name="note" size={13} />
                    </button>
                    <button className="named-view-act" aria-label={`Delete ${v.name}`} title="Delete" onClick={() => storeNamed(removeNamedView(named, v.name))} data-testid={`named-view-delete-${v.name}`}>
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                ),
              )}
              <div className="menu-sep" />
              <MenuItem icon="viewCube" label={`${vp.viewCube ? "✓ " : ""}View cube`} hint="The cube in the top right corner: click a face, an edge or a corner" onClick={toggleCube} testId="view-cube-toggle" />
            </>
          )}
        </Popup>
      )}
      {styleMenu && (
        <Popup x={styleMenu.x} y={styleMenu.y} above onClose={() => setStyleMenu(null)} label="Display style" testId="display-menu">
          {(close) => (
            <>
              {DISPLAY_STYLES.map((s) => (
                <MenuItem
                  key={s.style}
                  icon={s.icon}
                  label={`${s.style === display.style ? "✓ " : ""}${s.label}`}
                  hint={s.hint}
                  shortcut={keyHint(s.command, prefs).slice(2, -1) || undefined}
                  onClick={() => {
                    close();
                    setStyle(s.style);
                  }}
                  testId={`display-${s.style}`}
                />
              ))}
              <MenuItem
                icon={display.perspective ? "orthographic" : "perspective"}
                label={display.perspective ? "Orthographic" : "Perspective"}
                hint="Orthographic keeps parallel lines parallel, as on a drawing"
                onClick={() => {
                  close();
                  togglePerspective();
                }}
                testId="display-perspective"
              />
            </>
          )}
        </Popup>
      )}
      {others && (
        <Popup
          x={others.x}
          y={others.y}
          onClose={() => {
            api.current?.preview(null);
            setOthers(null);
          }}
          label="Select other"
          testId="select-other"
        >
          {(close) => (
            <>
              <div className="context-heading">Under the pointer, nearest first</div>
              {others.list.map((h, i) => (
                <button
                  key={`${h.target.kind}:${h.target.index}`}
                  role="menuitem"
                  title={`${i === 0 ? "The one a plain click picks. " : ""}Click to select it; Ctrl-click to add it to the selection`}
                  onPointerEnter={() => api.current?.preview(h.target)}
                  onPointerLeave={() => api.current?.preview(null)}
                  onFocus={() => api.current?.preview(h.target)}
                  onClick={(e) => {
                    api.current?.preview(null);
                    close();
                    onPick(h.target, e.ctrlKey || e.shiftKey || e.metaKey);
                  }}
                  data-testid={`select-other-${i}`}
                >
                  <Icon name={h.target.kind === "face" ? "filterFaces" : "filterEdges"} />
                  <span>{otherLabel(h.target, faces, edges)}</span>
                  {i === 0 && <span className="menu-note-inline">front</span>}
                </button>
              ))}
            </>
          )}
        </Popup>
      )}
      <SelectionChip selection={selection} faces={faces} edges={edges} datums={view?.datums ?? {}} />
      {hover && !box && !areaMode && <PickTip hover={hover} info={infoRef.current} hint={pickHintRef.current?.(hover.target) ?? null} />}
      {cornerTip && !hover && (
        <TipBox x={cornerTip.x} y={cornerTip.y} testId="corner-tip">
          <div>
            Corner {cornerTip.mark.node} · {cornerTip.mark.text}
          </div>
          <div className="pick-hint">Click to change how it is joined</div>
        </TipBox>
      )}
      {drawTip && draw3d && (
        <TipBox x={drawTip.x} y={drawTip.y} testId="draw3d-tip">
          <div>{drawTip.snap ? `On ${drawTip.snap}` : drawTip.text}</div>
          {drawTyped && <div data-testid="draw3d-typed">Length {drawTyped} mm · Enter</div>}
          <div className="pick-hint">
            {draw3d.plane} plane · Tab turns it · {draw3d.anchor ? "type a length · Esc or double-click ends the line" : "click to start a line"}
          </div>
        </TipBox>
      )}
      {sketchHover && !hover && !box && !areaMode && (
        <TipBox x={sketchHover.x} y={sketchHover.y} testId="sketch-pick-tip">
          <div>
            {sketchRefText(sketchHover.hit)}
            {!sketchHover.hit.at && ` (${sketchHover.hit.type === "arc" ? "an arc" : `a ${sketchHover.hit.type}`})`}
          </div>
          {sketchHintRef.current?.(sketchHover.hit) && <div className="pick-hint">{sketchHintRef.current(sketchHover.hit)}</div>}
        </TipBox>
      )}
    </div>
  );
}

function PickTip({ hover, info, hint }: { hover: Hover; info: { faces: FaceInfo[]; edges: EdgeInfo[]; datums: Record<string, Datum> }; hint: string | null }) {
  const t = hover.target;
  const face = t.kind === "face" ? info.faces[t.index] : undefined;
  const text =
    t.kind === "datum"
      ? describeDatum(t.id, info.datums)
      : t.kind === "vertex"
        ? describeVertex({ edge: t.edge, at: t.at }, info.edges)
        : t.kind === "sketch"
          ? describeSketchPick(t.pick)
        : t.kind === "face"
          ? describeFace(face)
          : describeEdge(info.edges[t.index]);
  return (
    <TipBox x={hover.x} y={hover.y} testId="pick-tip">
      <div>{text}</div>
      {hint && <div className="pick-hint">{hint}</div>}
      {face && <div className="muted">area {fmt(face.area)} mm²</div>}
    </TipBox>
  );
}

/** A tip by the pointer, kept inside the view: near its right or bottom edge it goes to the pointer's other side (never over the panels beside it). */
function TipBox({ x, y, testId, children }: { x: number; y: number; testId: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const fitsRight = x + 14 + el.offsetWidth <= host.clientWidth - 6;
    const fitsBelow = y + 14 + el.offsetHeight <= host.clientHeight - 6;
    el.style.left = `${fitsRight ? x + 14 : Math.max(4, x - 14 - el.offsetWidth)}px`;
    el.style.top = `${fitsBelow ? y + 14 : Math.max(4, y - 14 - el.offsetHeight)}px`;
  });
  return (
    <div ref={ref} className="face-tip" style={{ left: x + 14, top: y + 14 }} data-testid={testId}>
      {children}
    </div>
  );
}

function SelectionChip({ selection, faces, edges, datums }: { selection: Selection; faces: FaceInfo[]; edges: EdgeInfo[]; datums: Record<string, Datum> }) {
  const text = selectionText(selection, faces, edges, datums);
  if (!text) return null;
  return (
    <div className="selection-chip" data-testid="selection" title="Ctrl- or Shift-click adds a face, an edge, a vertex or a plane, or takes it out again; drag a box to select several">
      Selected: {text}
    </div>
  );
}
