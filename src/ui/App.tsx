import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isMeshPart } from "../mesh/meshPart";
import { assemblyBom } from "../assembly/bom";
import { isSubAssembly } from "../assembly/subassembly";
import { autoExplode } from "../assembly/explode";
import { partDocuments } from "../assembly/model";
import { heroCommands, planAssemblySheet, sheetCommands } from "../drafting/assemblyPlan";
import { fitViews } from "../drafting/fit";
import { AssemblyBar, AssemblyMain } from "./assembly/Assembly";
import { useAssembly } from "./assembly/useAssembly";
import bracketText from "../../examples/bracket.cocaide.json?raw";
import flangeText from "../../examples/flange.cocaide.json?raw";
import plateText from "../../examples/mounting-plate.cocaide.json?raw";
import standText from "../../examples/stand.cocaide.json?raw";
import framingText from "../../examples/frame-members.cocaide.json?raw";
import tableText from "../../examples/table-frame.cocaide.json?raw";
import engineText from "../../examples/engine.cocaide.json?raw";
import timberShedText from "../../examples/timber-shed.cocaide.json?raw";
import type { DrawingGeometry } from "../ask/kernel";
import type { ProjectedView } from "../kernel/drawingViews";
import { featureKind, isDrawingTarget, targetLabel, type AskTarget, type PacketKind } from "../ask/packet";
import { allAnnotations, allViews, geometryKey } from "../doc/drawing";
import { drawingChecks } from "../drafting/checks";
import { composeDrawing } from "../drafting/compose";
import { DEFAULT_VIEWS, planDrawing, visibleLength } from "../drafting/plan";
import { viewSpecs } from "../drafting/specs";
import { bodyPart, bodyPartFile } from "../doc/bodyPart";
import { apply, nextId, sketchEntityUsers, type Command, type RawDocument } from "../doc/commands";
import { FILE_EXTENSION, formatDocument, parseDocumentText } from "../doc/format";
import { evaluateWith, recordLookup } from "../doc/expr";
import { documentParameters, resolvedDocument, restoreExpressions } from "../doc/parameters";
import { rollbackAt, rollbackIndex, rollbackNext, rollbackPrevious, rolledBack } from "../doc/rollback";
import { exportRefusal, mmPerPixel, photoOf } from "../doc/photo";
import type { Assembly, Constraint, Material, PlaneSpec, ProfileDef, SketchEntity, SketchFeature, Vec2, Vec3 } from "../doc/types";
import type { PartTopology } from "../assembly/resolve";
import { validateDocument } from "../doc/validate";
import { DATUM_OPS, DEFAULT_DATUMS, frameAsDatumPlane } from "../features/datum";
import { planeFrame } from "../geom/frame";
import { STEEL_DENSITY } from "../geom/section";
import { KernelClient } from "../worker/client";
import type { RebuildView } from "../worker/protocol";
import { AskPopover } from "./ask/AskPopover";
import { AskSettingsDialog, type SettingsTab } from "./ask/AskSettingsDialog";
import { useVrPrefs } from "./vr/vrPrefs";
import type { VrViewProps } from "./vr/types";
import { acceptFinishes, acceptMove, acceptMoves, replaceNotes, vrNotesOf, vrStartOf, vrSunOf, withNotes, type VrNotes, type VrSettings } from "../doc/vr";
import { VrReview } from "./vr/VrReview";
import { PhotoGallery } from "./photos/PhotoGallery";
import { usePhotos } from "./photos/usePhotos";
import { canAsk, modelFor } from "./ask/settings";
import type { ProfileFacts } from "../ask/profile";
import { BodiesPanel } from "./BodiesPanel";
import { setExportBodyHandler } from "./exportBodyAction";
import { exportBodyFeature } from "./model/tools/exportBody";
import { isIdentity } from "../geom/exportFrame";
import { CutListPanel } from "./CutListPanel";
import type { FrameActions } from "./FrameProps";
import { NodesPanel, type SizeChoice } from "./NodesPanel";
import { useAsk } from "./ask/useAsk";
import { useFollow } from "./ask/useFollow";
import type { Drawing, Photo } from "../ask/part";
import { loadPhoto, savePhoto } from "../photo/store";
import { addFramePath } from "../weldment/frame";
import { addSketchMembers, memberKind, sketchLines } from "../weldment/sketchFrame";
import { to3D as to3DFrame } from "../geom/frame";
import { framesOf, isNodeLink, resolveNodeLink } from "../weldment/sketchNodes";
import { withRefHints } from "../drafting/refHints";
import type { SketchEntityHit } from "./model/sketchPick";
import { MemberCommand, type MemberCommandState, type MemberSummary } from "./weldment/MemberCommand";
import { StairDialog } from "./weldment/StairDialog";
import { WallFrameDialog } from "./weldment/WallFrameDialog";
import { planWallFrame, type WallFrameSpec } from "../weldment/wallFrame";
import { planStair, type StairSpec } from "../weldment/stairs";
import { FrameLayoutDialog } from "./weldment/FrameLayoutDialog";
import { CornerPanel, cornerCommands, cycleCorner, framesCorners } from "./weldment/CornerPanel";
import { frameTemplate, type TemplateSpec } from "../weldment/frameTemplates";
import { ensureCopy, placeMember, exportLibrary, mergeLibrary, toEntry, updatePartCopy, type LibraryEntry } from "../weldment/library";
import { deleteProfile, listProfiles, saveProfile, saveProfiles } from "../weldment/store";
import { DocumentEditor, type EditorHandle } from "./DocumentEditor";
import { exportBase } from "../doc/properties";
import { PartProperties } from "./files/PartProperties";
import { OPEN_ACCEPT, useFiles } from "./files/useFiles";
import { FeatureTree, OP_ICON } from "./FeatureTree";
import { askEntry, ContextMenu, type ContextMenuState, type MenuEntry } from "./ContextMenu";
import { ParametersContext, TextInput } from "./fields";
import { MeasurementsPanel } from "./MeasurementsPanel";
import { ParametersPanel } from "./ParametersPanel";
import { PhotoBar } from "./PhotoBar";
import { ProfileCard } from "./ProfileCard";
import { PropertyPanel } from "./PropertyPanel";
import { SectionsPanel } from "./SectionsPanel";
import { SketchMode, type SketchSession, type SketchView3D } from "./sketcher/SketchMode";
import { CameraFeed, sketchPlaneSection, sketchWorldPoints } from "./sketcher/planeView";
import { useViewPrefs } from "./viewport/viewPrefs";
import { EMPTY_MODEL, modelView } from "./sketcher/model";
import { commandLabel, useDocument } from "./useDocument";
import { nextDrawingId } from "./drawing/DrawingPanels";
import { exportSheets, type ExportOptions } from "./drawing/Dialogs";
import { DrawingCommandBar, DrawingMain, useDrawingWorkspace } from "./drawing/Workspace";
import { Icon, type IconName } from "./icons";
import { COMMANDS, keyFor, keyHint, pointer, useCommands, useInputPrefs } from "./input";
import type { Closest, MassProperties } from "../kernel/evaluate";
import { CommandPalette } from "./evaluate/CommandPalette";
import { DEFAULT_DISPLAY, loadView, saveView, type DisplayState } from "./evaluate/display";
import { dimensionPatch, featureDimensions, type Dimension3D } from "./evaluate/dimensions3d";
import { MassPanel, MeasurePanel, SectionPanel, ValueBox } from "./evaluate/EvaluatePanels";
import { FILTER_KINDS, mergeBox, NO_FILTER, toggleFilter, type SelectFilter } from "./evaluate/filter";
import { featureHandles, handlePatch, handleText, handleTip, ownerOfFace, type HandleSpec, type HandleValue } from "./evaluate/handles";
import { kernelRef, measure, measureItems, measurePick } from "./evaluate/measure";
import type { PaletteEntry } from "./evaluate/palette";
import { addPlane, sectionChoices } from "./evaluate/section";
import { useSectionView } from "./evaluate/useSection";
import { TABS } from "./model/tabs";
import { Popup, ToolButton } from "./tools";
import { EMPTY_SELECTION, Viewport, type EvalOverlay, type FrameNode, type HandlePhase, type PickTarget, type Selection, type SketchViewApi, type Underlay } from "./Viewport";
import { UI_OPS } from "../features/uiDefs";
import { CommandManager } from "./model/CommandManager";
import { makeToolCtx } from "./model/context";
import { eyeOpen, setShown, toggleEye, useDatumView } from "./model/datumDisplay";
import { hiddenSketches, showSketchPatch, sketchesOf, sketchShown, usedSketches } from "./model/sketchDisplay";
import { contextEntries, contextTools, MODEL_TOOLS, toolById } from "./model/registry";
import { dockClass, SidePanel, useDock } from "./SidePanel";
import { describeDatum, facesOfBody, isSelected, only, pickBody, pickInto, type VertexPick } from "./model/selection";
import { carrySelection, sameSolid } from "./model/carrySelection";
import { planeSpecFrameIn, sketchFrameIn } from "./model/sketchPlane";
import type { ContextTarget, EvaluatePanel, ToolCtx, ToolDef, ToolItem } from "./model/ToolContext";
import { deleteBody } from "./model/tools/bodies";
import { onPlane, PLANES } from "./model/tools/sketch";
import { SupersededError } from "../worker/client";
import type { SessionPreview } from "../worker/protocol";
import type { MeshData } from "../kernel/mesh";
import { useFeatureSession } from "./model/useSession";
import { convexity, faceEdgesOf, faceLoopNear, faceLoops, loopOf, passes, tangencyChain, tangentFaces } from "./model/smartSelect";
import { promptLine, type ActiveFieldSummary } from "./props/picking";
import { mergePatch, neededText, sessionLabel } from "./model/session";
import { DEFAULT_EDGE_OPTIONS, type EdgeOptions } from "./props/pickFields";
import type { PickRouter, SessionLink } from "./props/pickHost";
import type { PreviewLook } from "./viewport/preview";
// Phase P wave 3A: a forgiving history.
import { diagnose, type FixKind, type Problem } from "./diagnose/diagnose";
import { ProblemBadge, WhatsWrong } from "./diagnose/WhatsWrong";
import { HistoryList } from "./diagnose/HistoryList";
import { NameParameter, ParametersManager } from "./params/ParametersManager";
import { suggestName } from "./params/usage";
import { ValueMenuContext, type ValueField } from "./fields";
import type { TreeRequest } from "./FeatureTree";
import { copyFeatures, pasteFeatures, type Clip } from "../doc/clipboard";
import { foldersOf, nextFolderId } from "../doc/tree";
import { replaceSelectorPatch, writeSelectorPatch } from "../doc/heal";
import { selectEdges, selectFaces } from "../kernel/selectors";
import { edgeSelectorFor, faceSelectorFor } from "../kernel/synthesize";
import type { EdgeSelector, FaceSelector } from "../doc/types";
import { rawParameters } from "../doc/parameters";
import { clickedCentre } from "../features/hole/wizard";
import { faceAppearances } from "../appearance";
import { AppearancePicker } from "./appearance/AppearancePicker";
import { AppearancePanel } from "./appearance/AppearancePanel";
import { colourable, lookCommand, lookInfo, lookInfoAll, withLook, type LookTarget } from "./appearance/targets";
import type { Appearance } from "../doc/types";
import { resolveExpressions } from "../doc/parameters";
import { nextSketch3dId, sketch3dPositions, sketch3dSegments } from "../geom/sketch3d";
import { setDraw, useDraw } from "./sketch3d/drawState";
import type { CornerMark, Draw3d } from "./Viewport";
import { ShareDialog } from "./ShareDialog";
import { MobileViewer } from "./mobile/MobileViewer";
import { LoadBar } from "./LoadBar";
import { loadProgress } from "./loadProgress";
import { phoneBrowser, setLayout, useLayout } from "./mobile/layout";

const EXAMPLES: Record<string, string> = {
  bracket: bracketText,
  "mounting plate": plateText,
  flange: flangeText,
  "stand (two bodies)": standText,
  "members (weldment)": framingText,
  "table frame (weldment)": tableText,
  "engine (assembly)": engineText,
  "timber shed (assembly)": timberShedText,
};
/** The examples that are parts (an assembly can't go into another as a part). */
const PART_EXAMPLES = Object.fromEntries(Object.entries(EXAMPLES).filter(([, t]) => !t.includes('"assembly"')));
const STORAGE_KEY = "cocaide.document.v1";
/** The most text kept in the browser's storage across reloads (it holds about 5 MB). */
const STORE_MAX_CHARS = 4_500_000;
const REBUILD_DELAY_MS = 250;
/** In the drawing, how long the model is still before the sheets not on screen are projected. */
const REST_OF_SHEETS_DELAY_MS = 600;
const BLANK = formatDocument({ version: 1, units: "mm", name: "part", features: [] });

type KernelState = { phase: "loading" } | { phase: "ready"; loadMs: number } | { phase: "failed"; message: string };
type Notice = { kind: "info" | "error"; text: string };

/**
 * A sketch being edited: the sketcher draws on `plane` (the frame written
 * out, as the last rebuild has it), and finishing writes back `spec`, the
 * document's own plane: a reference ({ "datum": "Top" }, a plane feature, a
 * face) stays a reference, never numbers.
 */
type OpenSketch = SketchSession & { spec: PlaneSpec };

/** What a right-click menu can be about: what the ask knows, a vertex, or reference geometry (a default plane, the origin, a plane, axis or point feature). */
type MenuTarget = AskTarget | ({ kind: "vertex" } & VertexPick) | { kind: "datum"; id: string };

function readStored(): { text: string; savedText: string } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function download(filename: string, text: string | Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([text as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileBase(name: string): string {
  return name.replace(/[^\w.-]+/g, "_") || "part";
}

/** What a tree edit answers while a feature session is open (the session's question says the rest; no notice). */
const FINISH_FIRST = "Finish the feature that is open first: OK or Cancel it.";

/** Files that open the part-level ask as a drawing rather than as a document. */
const DRAWING_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function App() {
  const kernel = useMemo(() => new KernelClient(), []);
  const [kernelState, setKernelState] = useState<KernelState>({ phase: "loading" });
  const stored = useMemo(readStored, []);
  const d = useDocument({ text: stored?.text ?? bracketText, savedText: stored?.savedText ?? bracketText });
  const [view, setView] = useState<RebuildView | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [rebuildMs, setRebuildMs] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  /** A file coming in from an ?open= link (the load bar shows it). */
  const [fetching, setFetching] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  /** The Member command, while it is open: its size, picks and settings (null: closed). */
  const [memberCmd, setMemberCmd] = useState<MemberCommandState | null>(null);
  const [memberPin, setMemberPin] = useState(false);
  const [memberSummary, setMemberSummary] = useState<MemberSummary | null>(null);
  const [memberBusy, setMemberBusy] = useState(false);
  /** The part when the command opened (every preview is built on it), and the last preview put in. */
  const memberBase = useRef<RawDocument | null>(null);
  const memberLast = useRef<RawDocument | null>(null);
  /** Sketch → Frame layout… open. */
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [stairOpen, setStairOpen] = useState(false);
  const [wallOpen, setWallOpen] = useState(false);
  /** A frame's corner selected in the view (its node): its panel shows. */
  const [selectedCorner, setSelectedCorner] = useState<string | null>(null);
  const [fitToken, setFitToken] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const [selectedFeature, setSelectedFeature] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<"properties" | "sections" | "cutlist" | "document">("properties");
  const [sketch, setSketch] = useState<OpenSketch | null>(null);
  /** What is shown of the planes, axes, points and the origin: view state, remembered in this browser. */
  const [datumView, setDatumView] = useDatumView();
  const [hiddenBodies, setHiddenBodies] = useState<ReadonlySet<string>>(new Set());
  /** The section library in this browser (Phase I). */
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  /** The sketch whose profile card is open. */
  const [profileCard, setProfileCard] = useState<string | null>(null);
  const [savedProfile, setSavedProfile] = useState<string | null>(null);
  /** The 3D model, or the part's drawing (Phase L). */
  const [mode, setMode] = useState<"model" | "drawing" | "assembly">("model");
  /** The touch viewer (a phone) or the full app (src/ui/mobile/layout). */
  const layout = useLayout();
  const viewer = layout === "viewer";
  const docHasAssembly = !!((d.doc as { assembly?: { components?: unknown[] } } | null)?.assembly?.components?.length);
  // The viewer shows the assembly when the project has one, else the part.
  useEffect(() => {
    if (!viewer) return;
    const want = docHasAssembly ? "assembly" : "model";
    if (mode !== want) setMode(want);
  }, [viewer, docHasAssembly, mode]);
  // The Assembly tab: components of this part and others, placed and mated (src/ui/assembly).
  const assemblyWs = useAssembly({
    doc: d.doc,
    dispatch: d.dispatch,
    kernel,
    notice: (text, kind) => setNotice({ kind: kind ?? "info", text }),
    examples: PART_EXAMPLES,
    active: mode === "assembly",
  });
  /** The views projected for the drawing, for the geometry and view directions in `key`. */
  const [geometry, setGeometry] = useState<{ key: string; g: DrawingGeometry | null } | null>(null);
  /** The sheet shown in the drawing (its id); the first when unset or gone. */
  const [activeSheet, setActiveSheet] = useState<string | null>(null);
  // Evaluate and view (Phase O wave 5): the panels over the view, the section, the selection filter.
  const [measuring, setMeasuring] = useState(false);
  const [weighing, setWeighing] = useState(false);
  const [filter, setFilter] = useState<SelectFilter>(NO_FILTER);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  /** A handle being dragged: its feature and the patch it makes, rebuilt live before it is written (one undo step on release). */
  const [preview, setPreview] = useState<{ id: string; patch: Record<string, unknown> } | null>(null);
  /** The feature whose dimensions are shown on the model (double-click it). */
  const [dimsOf, setDimsOf] = useState<string | null>(null);
  /** A value being typed where it is shown: a dimension on the model, or a handle's. */
  const [valueBox, setValueBox] = useState<{ x: number; y: number; dim?: Dimension3D; handle?: HandleSpec } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // ------------------------------------------------------------ feature sessions (Phase P wave 2)
  // A tool's new feature, or Edit feature, opens a session: OK and Cancel in the panel, a live preview over the part
  // as it stands before the feature (what it adds tinted, what it removes as a red ghost), selection fields the view's
  // clicks go into, and handles. The rules are in src/ui/model/session.ts and useSession.ts.
  const sessionRunTool = useRef<(id: string) => void>(() => undefined);
  /** What a new feature still waiting for its picks waits on, in the panel's words ("Pick edges to fillet"). */
  const [sessionNeeds, setSessionNeeds] = useState<string | null>(null);
  /** The whole part as the view showed it when the session opened: Cancel shows it again at once (not the cancelled feature until the rebuild comes). */
  const sessionStartView = useRef<RebuildView | null>(null);
  const sessionApi = useFeatureSession({
    d,
    view,
    selectedFeature,
    select: (id) => {
      setSelectedFeature(id);
      if (id) setRightTab("properties");
    },
    notice: (kind, text) => setNotice({ kind, text }),
    clearSelection: () => setSelection(EMPTY_SELECTION),
    runTool: (id) => sessionRunTool.current(id),
    needs: sessionNeeds,
    restored: () => {
      const start = sessionStartView.current;
      if (!start) return;
      shownView.current = start;
      setView(start);
    },
  });
  const session = sessionApi.session;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  /** The part before the session's feature (what the view shows and picks on), by the worker's key for it. */
  const [sessionBefore, setSessionBefore] = useState<{ feature: string; key: string; view: RebuildView } | null>(null);
  const sessionKey = useRef<string | undefined>(undefined);
  /** What the view shows and picks on in a session (null until the part before an edited feature has come). */
  const beforeView = session && sessionBefore?.feature === session.id ? sessionBefore.view : null;
  // A plane, axis or point has no solid to preview: the feature's own datum, from the newest rebuild, is shown (and read out in its panel) with the part before it.
  const ownDatum = session ? view?.datums?.[session.id] : undefined;
  // A 3D sketch has none either: its own lines, from the newest rebuild, are shown while it is open.
  const ownSketch = session ? view?.sketches?.find((k) => k.id === session.id && (k.lines3d?.length || k.points3d?.length)) : undefined;
  const pickView = useMemo(() => {
    if (!beforeView || !session) return beforeView;
    let v = beforeView;
    if (ownDatum) v = { ...v, datums: { ...v.datums, [session.id]: ownDatum } };
    if (ownSketch) v = { ...v, sketches: [...(v.sketches ?? []).filter((k) => k.id !== session.id), ownSketch] };
    return v;
  }, [beforeView, ownDatum, ownSketch, session]);
  /** What the feature adds and removes, as last built; with its error when the newest preview failed. */
  const [effect, setEffect] = useState<{ feature: string; added: MeshData | null; removed: MeshData | null; error?: string } | null>(null);
  const lastGoodEffect = useRef<{ feature: string; added: MeshData | null; removed: MeshData | null } | null>(null);
  /** The panel's active selection field, as it reports it; a chip lit up; how edge fields take picks. */
  const [activeField, setActiveField] = useState<ActiveFieldSummary | null>(null);
  const [peek, setPeek] = useState<PickTarget[] | null>(null);
  const [edgeOptions, setEdgeOptions] = useState<EdgeOptions>(DEFAULT_EDGE_OPTIONS);
  /**
   * What was last clicked in the view in this session (on the part before the feature): the panel's selection, for
   * what reads one (a type that needs a face, Use selected). Its own state, so a rebuild's re-mapping of the selection never touches it.
   */
  const [sessionClick, setSessionClick] = useState<Selection>(EMPTY_SELECTION);
  const pickRouter = useRef<PickRouter | null>(null);
  // A session gone (OK, Cancel, undo past its start): its preview goes with it.
  useEffect(() => {
    if (session) return;
    setSessionBefore(null);
    sessionKey.current = undefined;
    setEffect(null);
    lastGoodEffect.current = null;
    setActiveField(null);
    setPeek(null);
    setSessionClick(EMPTY_SELECTION);
    setSessionNeeds(null);
  }, [session]);
  /** A session's preview from the worker: the part before the feature (kept by its key), and what the feature does. */
  const takePreview = (sp: SessionPreview) => {
    if (sp.before) {
      sessionKey.current = sp.beforeKey;
      setSessionBefore({ feature: sp.feature, key: sp.beforeKey, view: sp.before });
    }
    if (sp.ok) {
      lastGoodEffect.current = { feature: sp.feature, added: sp.added, removed: sp.removed };
      setEffect(lastGoodEffect.current);
    } else if (sessionRef.current?.pending) {
      // A new feature still waiting for its picks is not in the document: nothing to preview yet, and nothing failed.
      setEffect(null);
    } else {
      // A failed preview keeps the last one that built on screen, with the reason.
      const last = lastGoodEffect.current;
      setEffect({ feature: sp.feature, added: last?.added ?? null, removed: last?.removed ?? null, error: sp.error });
    }
  };
  /** In a session the view lights up the active field's items (instead of the selection) and picks only what it takes. */
  const sessionSelection = useMemo<Selection | null>(() => {
    if (!session) return null;
    const items = activeField?.items ?? [];
    const vertices = items.flatMap((t) => (t.kind === "vertex" ? [{ edge: t.edge, at: t.at }] : []));
    const datums = items.flatMap((t) => (t.kind === "datum" ? [t.id] : []));
    return {
      faces: items.flatMap((t) => (t.kind === "face" ? [t.index] : [])),
      edges: items.flatMap((t) => (t.kind === "edge" ? [t.index] : [])),
      ...(vertices.length ? { vertices } : {}),
      ...(datums.length ? { datums } : {}),
    };
  }, [session, activeField]);
  // Undo's tooltip: in a session, the last change within it (or, with none, the session itself: undo then cancels it).
  const undoTip = session ? (d.transaction?.canUndoWithin ? `the last change to ${session.id}` : `${sessionLabel(session)} (cancels it)`) : d.undoLabel;
  const sessionFilter = useMemo<SelectFilter | null>(() => (session && activeField?.takes.length ? new Set(activeField.takes) : null), [session, activeField]);
  /** The session link the property panel's selection fields work through. */
  const sessionLink: SessionLink = {
    router: pickRouter,
    report: setActiveField,
    view: pickView,
    peek: setPeek,
    edge: edgeOptions,
    setEdge: setEdgeOptions,
    initialActive: session?.active,
    needs: setSessionNeeds,
    chainOf: (edge) => (pickView ? tangencyChain(pickView, edge) : [edge]),
    passes: (edge) => (pickView ? passes(pickView, edge, edgeOptions.kinds) : true),
  };
  const measuringRef = useRef(measuring);
  measuringRef.current = measuring;
  const editor = useRef<EditorHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  /** The rebuild shown now: what the selection's face indices refer to. */
  const shownView = useRef<RebuildView | null>(null);
  /** Counted up when a document is opened: it rebuilds even when the text is what was open (its view was cleared). */
  const [reopened, setReopened] = useState(0);
  /** The document the shown view was rebuilt from (rolled back, a drag shown live): what measuring asks the worker about. */
  const builtDoc = useRef<unknown>(null);
  // A part this browser remembers a view of opens at that view, not fitted.
  const [remembered] = useState(() => typeof d.doc?.name === "string" && !!loadView(d.doc.name).camera);
  const needsFit = useRef(!remembered);
  /** A frame was just added (members from a path or a sketch): once its rebuild is shown, the view frames it from where it looks. */
  const fitAfter = useRef(false);

  const { parsed, doc } = d;
  const params = useMemo(() => documentParameters(doc), [doc]);
  // An accepted proposal waits for an open feature session to be finished (OK or Cancel, asked first): it never lands inside one.
  const ask = useAsk({ kernel: kernel.port, doc, replaceDoc: (next) => void sessionApi.finishFirst("put the proposal in", () => d.replaceDoc(next)), library });
  /** Live link: a part file on this computer followed through the bridge, shown read-only. */
  const follow = useFollow();
  /** What the view shows instead of the document: a followed file, Claude Code's work in progress, or an open proposal. */
  const previewDoc = follow.doc ?? ask.previewDoc;
  /** The user's edits wait: Claude Code is working on the part, or a file is followed. */
  const locked = ask.busy || follow.active;
  /** In the sketcher: replaces the draft with an accepted ask's sketch. */
  const sketchApply = useRef<((f: SketchFeature) => void) | null>(null);
  /** What the viewport shows: the document, or an open proposal while it is previewed. */
  const shown = useMemo(() => previewDoc ?? (parsed.ok ? parsed.value : null), [previewDoc, parsed]);
  // How each face of the part in the view looks (null: the default colours), from the document's appearances, with a
  // look being tried in the picker (a swatch under the pointer, a drag) shown over them.
  const viewShown = (!previewDoc && pickView) || view;
  const [lookTry, setLookTry] = useState<{ targets: LookTarget[]; look: Appearance | null } | null>(null);
  // The VR notes shown in the view or not (moves' ghosts, pins, measures, finishes tried in VR).
  const [vrNotesHidden, setVrNotesHidden] = useState(false);
  const appearances = useMemo(() => {
    if (!viewShown) return null;
    const shownDoc = shown ?? d.doc;
    // Finishes tried in VR, while the VR notes are shown: drawn as accepting them would make them.
    const proposed = shownDoc && !vrNotesHidden ? vrNotesOf(shownDoc).finishes : [];
    const base = proposed.length && shownDoc ? acceptFinishes(shownDoc as Record<string, unknown>, proposed.map((f) => f.id)).doc : shownDoc;
    const tried = lookTry && base ? (withLook(base as RawDocument, lookTry.targets, lookTry.look) ?? base) : base;
    const looks = faceAppearances(tried, viewShown.faces);
    return looks.some(Boolean) ? looks : null;
  }, [shown, d.doc, viewShown, lookTry, vrNotesHidden]);
  /** Gives the targets this look: one edit, one undo step, however many there are. */
  const runLook = (targets: readonly LookTarget[], a: Appearance | null) => {
    if (targets.length === 1) return run(lookCommand(targets[0], a));
    if (!d.doc) return null;
    const next = withLook(d.doc, targets, a);
    if (!next) return run(lookCommand(targets[0], a));
    d.replaceDoc(next);
    return null;
  };
  /**
   * What the 3D view rebuilds: in the model, the part as far as the rollback bar; with a handle's drag shown
   * live. The drawing, export and the assistant work on the whole part.
   */
  const rolled = useMemo(() => (shown && mode === "model" ? rolledBack(shown) : shown), [shown, mode]);
  const viewDoc = useMemo(() => {
    if (!rolled || !preview) return rolled;
    const r = rolled as RawDocument;
    return { ...r, features: r.features.map((f) => (f.id === preview.id ? mergePatch(f, preview.patch) : f)) };
  }, [rolled, preview]);
  /** The document's name: its view (camera, display style) is remembered under it in this browser. */
  const docName = typeof doc?.name === "string" ? doc.name : "";
  const [display, setDisplay] = useState<DisplayState>(() => (typeof d.doc?.name === "string" ? loadView(d.doc.name).display : undefined) ?? DEFAULT_DISPLAY);
  useEffect(() => {
    if (docName) setDisplay(loadView(docName).display ?? DEFAULT_DISPLAY);
  }, [docName]);
  const changeDisplay = (next: DisplayState) => {
    setDisplay(next);
    saveView(docName, { display: next });
  };
  /** The section view (Phase P): up to three planes, kept on while you work and remembered for the document. */
  const sectionCtl = useSectionView(docName, view, selection, (kind, text) => setNotice({ kind, text }));
  /** The assembly's own section: its box from the assembled mesh (the assembly has no measurements), its caps per component. */
  const asmSectionView = useMemo(() => withMeshBox(assemblyWs.scene.view), [assemblyWs.scene.view]);
  const asmSectionCtl = useSectionView(docName ? `${docName}#assembly` : "", asmSectionView, assemblyWs.selection, (kind, text) => setNotice({ kind, text }), { capColour: "bodies" });
  // The view bar's Section menu and the Section tag open the docked Section panel: unfolded (a fresh one) and scrolled into sight.
  const [sectionReveal, setSectionReveal] = useState(0);
  const revealSection = useCallback(() => {
    sectionCtl.openPanel();
    setSectionReveal((n) => n + 1);
  }, [sectionCtl]);
  useEffect(() => {
    if (sectionReveal) requestAnimationFrame(() => document.querySelector('[data-testid="section-panel"]')?.scrollIntoView({ block: "nearest" }));
  }, [sectionReveal]);
  const section = sectionCtl.section;
  /** The frame's nodes, where the viewport draws them. */
  /** Where the last rebuild put each sketch: nodes that follow a sketch on a face are placed from these. */
  const sketchFrames = useMemo(() => framesOf(view?.sketches), [view]);
  d.setSketchFrames(sketchFrames);
  // A frame's nodes in the view: the ones placed by hand. Those that follow a sketch are its points, which the sketch shows.
  const shownNodes = useMemo<FrameNode[]>(() => {
    if (!shown) return [];
    const raw = ((shown as { nodes?: unknown }).nodes ?? {}) as Record<string, unknown>;
    return Object.entries(validateDocument(shown, { sketchFrames }).nodes)
      .filter(([name]) => !isNodeLink(raw[name]))
      .map(([name, at]) => ({ name, at }));
  }, [shown, sketchFrames]);
  /** The drawing as shown (an open proposal's, while it is previewed), and as it is in the document. */
  const shownDrawing = useMemo(() => (shown ? validateDocument(shown).drawing : null), [shown]);
  const docDrawing = useMemo(() => (doc ? validateDocument(doc).drawing : null), [doc]);

  // The photo pinned under the part (the document's, or an open proposal's): its pixels live in this browser.
  const shownPhoto = photoOf(shown);
  const photos = useRef(new Map<string, Photo>());
  const [photoImage, setPhotoImage] = useState<{ sha256: string; photo: Photo | null } | null>(null);
  const [photoOpacity, setPhotoOpacity] = useState(0.7);
  const [photoPick, setPhotoPick] = useState<{ from?: Vec2 } | null>(null);
  const photoSha = shownPhoto?.sha256 ?? null;
  useEffect(() => {
    if (!photoSha) return;
    let live = true;
    const cached = photos.current.get(photoSha);
    if (cached) setPhotoImage({ sha256: photoSha, photo: cached });
    else void loadPhoto(photoSha).then((p) => live && setPhotoImage({ sha256: photoSha, photo: p }));
    return () => {
      live = false;
    };
  }, [photoSha]);
  const photoShown = photoImage && photoImage.sha256 === photoSha ? photoImage.photo : null;
  const underlay = useMemo<Underlay | null>(() => {
    if (!shownPhoto || !photoShown) return null;
    const { scale } = shownPhoto;
    return {
      url: `data:${photoShown.mediaType};base64,${photoShown.data}`,
      width: shownPhoto.width,
      height: shownPhoto.height,
      origin: shownPhoto.origin,
      mmPerPx: mmPerPixel(scale),
      scale: { from: scale.from, to: scale.to, confirmed: scale.confirmed },
      opacity: photoOpacity,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(shownPhoto), photoShown, photoOpacity]);
  /** Picking the scale's two points on the photo. */
  const onPhotoPoint = useCallback(
    (px: Vec2) => {
      const at: Vec2 = [Math.round(px[0] * 10) / 10, Math.round(px[1] * 10) / 10];
      if (!photoPick?.from) return setPhotoPick({ from: at });
      setPhotoPick(null);
      const problem = d.dispatch({ type: "setPhotoScale", from: photoPick.from, to: at });
      if (problem) setNotice({ kind: "error", text: problem });
    },
    [photoPick, d],
  );
  useEffect(() => {
    if (!photoPick) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPhotoPick(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [photoPick]);
  /** Keep a dropped photo for the underlay: this session, and this browser. */
  const keepPhoto = (p: Photo) => {
    photos.current.set(p.sha256, p);
    void savePhoto(p);
  };

  const reloadLibrary = useCallback(
    () =>
      listProfiles().then(
        (entries) => {
          setLibrary(entries);
          setLibraryError(null);
        },
        (e: Error) => setLibraryError(`The section library is not available in this browser: ${e.message}`),
      ),
    [],
  );
  useEffect(() => {
    void reloadLibrary();
  }, [reloadLibrary]);

  useEffect(() => {
    kernel.ready.then(
      (loadMs) => setKernelState({ phase: "ready", loadMs }),
      (e: Error) => setKernelState({ phase: "failed", message: e.message }),
    );
    return () => kernel.dispose();
  }, [kernel]);

  // Rebuild whenever the document text parses; the newest request wins. A handle's drag rebuilds at once.
  // In a feature session the preview comes with it: the part before the feature, and what the feature adds and removes.
  // (An assistant's proposal shown instead of the document has no session in it: the view shows the proposal alone meanwhile.)
  const sessionFeature = previewDoc ? null : (session?.id ?? null);
  /** The session the last rebuild was asked for: one opening or closing rebuilds at once (its preview, or the part as it was), not after the typing pause. */
  const rebuiltFor = useRef<string | null>(null);
  useEffect(() => {
    if (viewDoc === null) return;
    const ticket = ++latest.current;
    const sessionMoved = rebuiltFor.current !== sessionFeature;
    rebuiltFor.current = sessionFeature;
    const timer = setTimeout(async () => {
      setBusy(true);
      try {
        const { view: v, ms, session: sp } = await kernel.rebuild(viewDoc, sessionFeature ? { feature: sessionFeature, have: sessionKey.current } : undefined);
        if (ticket !== latest.current) return;
        if (sp && sessionRef.current?.id === sp.feature) takePreview(sp);
        const before = shownView.current;
        shownView.current = v;
        builtDoc.current = viewDoc;
        setView(v);
        setRebuildMs(ms);
        // Face, edge and vertex indices belong to the previous solid; a whole body picked (Bodies panel) stays picked by name;
        // planes, axes and points are ids, and stay picked while they exist.
        // The same solid again (a session closed, an OK that changed nothing): the selection stays as it is.
        if (!sameSolid(before, v)) setSelection((sel) => carrySelection(sel, before, v, (id) => Object.hasOwn(DEFAULT_DATUMS, id) || Object.hasOwn(v.datums ?? {}, id)));
        if (fitAfter.current && (v.mesh || v.sketches?.length)) {
          fitAfter.current = false;
          requestAnimationFrame(() => requestAnimationFrame(() => viewCommands.current?.("view.fit")));
        }
        if (needsFit.current && (v.mesh || v.sketches?.some((k) => k.entities.length || k.lines3d?.length))) {
          needsFit.current = false;
          setFitToken((t) => t + 1);
        }
      } catch (e) {
        // A rebuild a newer one overtook is not an error: the newer one is on its way.
        if (ticket === latest.current && !(e instanceof SupersededError)) {
          builtDoc.current = viewDoc;
          setNotice({ kind: "error", text: `Rebuild crashed: ${(e as Error).message}` });
        }
      } finally {
        if (ticket === latest.current) setBusy(false);
      }
    }, preview || sessionMoved ? 20 : REBUILD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [viewDoc, kernel, sessionFeature, reopened]); // eslint-disable-line react-hooks/exhaustive-deps

  // In the drawing: project the rebuilt part for its views. The worker reuses its rebuild, and keeps each view's projection, so this is only what changed.
  const specs = useMemo(() => (shownDrawing ? viewSpecs(shownDrawing) : []), [shownDrawing]);
  const viewsKey = JSON.stringify(specs);
  const projectionKey = shown && shownDrawing && view ? `${geometryKey(shown)}|${viewsKey}` : null;
  // Only the sheet on screen is projected straight away (its views and the views they come from): on a big pack, an edit
  // costs one sheet, not every sheet. The others follow a sheet at a time once the model has been still for a moment,
  // so a new edit or a change of sheet goes first. The worker keeps each view, so nothing is projected twice, and the
  // views of one geometry gather in `geometry` (its key gets "#partial" until every view is in).
  const [projecting, setProjecting] = useState<{ done: number; total: number } | null>(null);
  const closureOf = useCallback(
    (ids: Iterable<string>) => {
      const byId = new Map(specs.map((x) => [x.id, x]));
      const out = new Set<string>();
      const add = (id: string) => {
        const sp = byId.get(id);
        if (!sp || out.has(id)) return;
        out.add(id);
        if (sp.frame && "parent" in sp.frame) add(sp.frame.parent);
      };
      for (const id of ids) add(id);
      return out;
    },
    [specs],
  );
  useEffect(() => {
    if (mode !== "drawing" || !projectionKey || !shown || !shownDrawing || geometry?.key === projectionKey) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const partialKey = `${projectionKey}#partial`;
    // What this geometry has already (nothing when the model or the views changed since).
    const have = new Map<string, ProjectedView>(geometry?.key === partialKey ? (geometry.g?.views ?? []).map((v) => [v.id, v]) : []);
    let holes = geometry?.key === partialKey ? geometry.g?.holes ?? [] : [];
    let parts = geometry?.key === partialKey ? geometry.g?.assemblyParts : undefined;
    const onScreen = shownDrawing.sheets.find((x) => x.id === activeSheet) ?? shownDrawing.sheets[0];
    const sheetsFirst = [onScreen, ...shownDrawing.sheets.filter((x) => x !== onScreen)].filter(Boolean);
    const fail = (e: Error) => {
      if (!live) return;
      setProjecting(null);
      setNotice({ kind: "error", text: `Could not project the views: ${e.message}` });
    };
    const step = (k: number) => {
      if (!live) return;
      // The next sheet with views still to project (the one on screen first).
      let need = new Set<string>();
      for (; k < sheetsFirst.length && ![...need].some((id) => !have.has(id)); k++) need = closureOf(sheetsFirst[k].views.map((v) => v.id));
      if (![...need].some((id) => !have.has(id))) {
        setGeometry({ key: projectionKey, g: { views: specs.map((x) => have.get(x.id)).filter((v): v is ProjectedView => !!v), holes, ...(parts ? { assemblyParts: parts } : {}) } });
        setProjecting(null);
        return;
      }
      setProjecting({ done: have.size, total: specs.length });
      // The views it comes from go too (the worker kept them, so they cost nothing).
      const ask = specs.filter((x) => need.has(x.id));
      kernel.port.project(shown, ask).then((g) => {
        if (!live) return;
        if (!g) {
          setGeometry({ key: projectionKey, g: null });
          setProjecting(null);
          return;
        }
        for (const v of g.views) have.set(v.id, v);
        holes = g.holes;
        parts = g.assemblyParts ?? parts;
        const views = specs.map((x) => have.get(x.id)).filter((v): v is ProjectedView => !!v);
        const done = views.length >= specs.length;
        setGeometry({ key: done ? projectionKey : partialKey, g: { views, holes, ...(parts ? { assemblyParts: parts } : {}) } });
        if (done) return setProjecting(null);
        setProjecting({ done: views.length, total: specs.length });
        timer = setTimeout(() => step(k), REST_OF_SHEETS_DELAY_MS);
      }, fail);
    };
    step(0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, projectionKey, activeSheet]);
  /** Every view projected (for an export of every sheet): what the drawing has, and the rest asked for now. */
  const allProjected = useCallback(async (): Promise<DrawingGeometry | null> => {
    if (!shown || !shownDrawing) return null;
    if (geometry?.key === projectionKey) return geometry.g;
    return kernel.port.project(shown, specs);
  }, [shown, shownDrawing, geometry, projectionKey, kernel, specs]);
  /** The views not projected yet: drawn as "Projecting…", with no problems, until they come. */
  const pendingViews = useMemo(() => {
    if (!projecting) return undefined;
    const have = new Set((geometry?.g?.views ?? []).map((v) => v.id));
    return new Set(specs.filter((x) => !have.has(x.id)).map((x) => x.id));
  }, [projecting, geometry, specs]);
  /** Whether the sheet on screen still waits on a view (the progress shows only then). */
  const sheetPending = useMemo(() => {
    if (!pendingViews?.size || !shownDrawing) return false;
    const on = shownDrawing.sheets.find((x) => x.id === activeSheet) ?? shownDrawing.sheets[0];
    return [...closureOf(on?.views.map((v) => v.id) ?? [])].some((id) => pendingViews.has(id));
  }, [pendingViews, shownDrawing, activeSheet, closureOf]);
  const composed = useMemo(
    () => (shown && shownDrawing ? composeDrawing(shown, { measurements: view?.measurements ?? null, geometry: geometry?.g ?? null, ...(pendingViews ? { pending: pendingViews } : {}) }) : null),
    [shown, shownDrawing, view, geometry, pendingViews],
  );
  const sheet = useMemo(() => composed?.sheets.find((x) => x.id === activeSheet) ?? composed?.sheets[0] ?? null, [composed, activeSheet]);
  // Where the annotations' GeoRefs are, kept in the document once every view is projected for the document as it is
  // (not a preview, a feature being edited or a half-projected drawing): a model edit that renumbers edges can't detach them.
  useEffect(() => {
    if (!composed || !doc || shown !== doc || session || d.transaction || pendingViews?.size || !geometry || geometry.key !== projectionKey) return;
    const raw = doc.drawing;
    if (!raw || typeof raw !== "object") return;
    const next = withRefHints(raw as Record<string, unknown>, composed.drawing, composed.sheets);
    if (next) d.amend({ ...doc, drawing: next });
  }, [composed]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawingChecksNow = useMemo(() => (composed && shown ? drawingChecks(composed.sheets, shown, view?.measurements ?? null, geometry?.g ?? null) : []), [composed, shown, view, geometry]);

  // Keep the working document across reloads. One too big for the browser's storage (a .glb model carried in it) is
  // not kept, and the copy kept before is dropped, so a reload doesn't bring back something older; said once.
  const tooBigWarned = useRef(false);
  useEffect(() => {
    const big = d.text.length + (d.savedText === d.text ? 0 : d.savedText.length) > STORE_MAX_CHARS;
    try {
      if (big) throw new Error("too big");
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ text: d.text, savedText: d.savedText }));
      tooBigWarned.current = false;
    } catch {
      // Storage full or disabled: not fatal, but don't leave an older copy to come back.
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* private window */
      }
      if (big && !tooBigWarned.current) {
        tooBigWarned.current = true;
        setNotice({ kind: "info", text: "This project is too big for the browser to keep across a reload (it carries a .glb model): Save it as a file to keep your changes." });
      }
    }
  }, [d.text, d.savedText]);

  // A selected feature that no longer exists (undo, delete) is deselected; a new feature still waiting for its picks is the session's own.
  useEffect(() => {
    if (selectedFeature && !doc?.features.some((f) => f.id === selectedFeature) && !(session?.pending && session.id === selectedFeature)) setSelectedFeature(null);
  }, [doc, selectedFeature, session]);

  const run = useCallback(
    (cmd: Command): string | null => {
      const problem = d.dispatch(cmd);
      if (problem) setNotice({ kind: "error", text: problem });
      return problem;
    },
    [d],
  );

  /** The tree's edits (suppress, reorder, delete, rename): in a session they wait for it to be finished (asked). */
  const treeDispatch = (cmd: Command): string | null => {
    if (!sessionRef.current) return d.dispatch(cmd);
    sessionApi.finishFirst(commandLabel(cmd).toLowerCase(), () => run(cmd));
    return FINISH_FIRST;
  };

  /**
   * Adds a feature in a session: selected, its properties open with OK and
   * Cancel, previewed as it changes (a session open already is kept first,
   * when it can be; else asked about).
   */
  const create = (feature: Record<string, unknown>) => {
    const tool = lastTool.current ?? undefined;
    sessionApi.finishFirst(
      `add ${String(feature.id)}`,
      () => {
        // The part as it is now is the part before the new feature: shown and picked on until the worker sends its own.
        // (The newest rebuild's: a session cancelled just now to make way for this one has put the part back already.)
        const now = shownView.current ?? view;
        if (now) setSessionBefore({ feature: String(feature.id), key: "", view: now });
        sessionStartView.current = now;
        if (sessionApi.openCreate(feature, tool)) setNotice(null);
      },
      true,
    );
  };
  /** A new feature still waiting for its picks (command-first): its session opens with the field to pick into active. */
  const draftFeature = (feature: Record<string, unknown>, opts: { active?: string; complete?: (f: Record<string, unknown>) => Record<string, unknown> } = {}) => {
    const tool = lastTool.current ?? undefined;
    sessionApi.finishFirst(
      `add ${String(feature.id)}`,
      () => {
        const now = shownView.current ?? view;
        if (now) setSessionBefore({ feature: String(feature.id), key: "", view: now });
        sessionStartView.current = now;
        if (sessionApi.openDraft(feature, { tool, active: opts.active, complete: opts.complete })) setNotice(null);
      },
      true,
    );
  };
  /** Edit feature: a session on it (another open session is asked about first); `active`: the selection field to start in. */
  const editFeature = (id: string, active?: string) => {
    if (sessionRef.current?.id === id) return;
    sessionApi.finishFirst(`edit ${id}`, () => {
      // Below the rollback bar a feature isn't built, so there is nothing to preview: its Properties change it, a step at a time, as before.
      if (features.findIndex((f) => f.id === id) >= bar) {
        setSelectedFeature(id);
        setRightTab("properties");
        setNotice({ kind: "info", text: `${id} is below the rollback bar, so it isn't built: change it in Properties, or drag the bar below it (right-click it: Roll to end) to see it as you edit it.` });
        return;
      }
      sessionStartView.current = shownView.current ?? view;
      if (sessionApi.openEdit(id, active ? { active } : {})) setNotice(null);
    });
  };

  /** Loads a whole document (new, example, file). Starts a fresh undo history. */
  const replaceDocument = (text: string, origin: string) => {
    const p = parseDocumentText(text);
    if (!p.ok) {
      setNotice({ kind: "error", text: `${origin}: ${p.error}` });
      return;
    }
    needsFit.current = true;
    // The part that was open is not shown while the opened one rebuilds (it looked as if the wrong file had opened).
    shownView.current = null;
    setView(null);
    setReopened((n) => n + 1);
    d.load(text);
    setSelectedFeature(null);
    setSketch(null);
    setNotice({ kind: "info", text: origin });
  };

  /** STEP and DXF files in, DXF out: Open and drop route them here first (src/ui/files). */
  const files = useFiles({
    doc,
    viewDoc: () => builtDoc.current ?? doc,
    view,
    kernel: kernel.port,
    notice: (text, kind = "error") => setNotice({ kind, text }),
    openDocument: (text, origin) => replaceDocument(text, origin),
    create: (feature) => create(feature),
    sketching: !!sketch,
    fit: () => {
      needsFit.current = true;
    },
  });
  const filesRef = useRef(files);
  filesRef.current = files;

  const openFile = useCallback(
    async (file: File) => {
      if (await filesRef.current.open(file)) return;
      // A drawing (a PDF or a picture) is not a part file: say where a part's drawings are, and how to read a part off one.
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name) || String.fromCharCode(...head.slice(0, 5)) === "%PDF-";
      const picture = !pdf && (DRAWING_TYPES.includes(file.type) || /\.(png|jpe?g|webp|gif)$/i.test(file.name));
      if (pdf || picture) {
        setNotice({
          kind: "info",
          text: `${file.name} is a ${pdf ? "PDF" : "picture"}, not a part. Open opens .cocaide.json parts (a part's drawings are on its Drawing tab, where Export PDF prints them again), STEP and DXF files. To start a part from a drawing, drop the ${pdf ? "PDF" : "picture"} on the window instead.`,
        });
        return;
      }
      replaceDocument(await file.text(), `Opened ${file.name}`);
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // ------------------------------------------------------------ VR walkthrough (Settings > VR)

  /** Placing the VR start point in the view (Settings > VR > Set the start point). */
  const [vrPlacing, setVrPlacing] = useState(false);
  const vrPrefsNow = useVrPrefs();
  const vrStart = useMemo(() => vrStartOf(doc), [doc]);
  const vrNotes = useMemo(() => vrNotesOf(doc), [doc]);
  const vrSun = useMemo(() => vrSunOf(doc), [doc]);
  /** The VR settings with some fields changed (null or undefined removes one), the rest (pins, moves) kept. */
  const patchVr = (patch: { [K in keyof VrSettings]?: VrSettings[K] | null }) => {
    const next = { ...(vrSettings() ?? {}) } as Record<string, unknown>;
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === null) delete next[k];
      else next[k] = v;
    }
    return d.dispatch({ type: "setVr", vr: Object.keys(next).length ? (next as VrSettings) : null });
  };
  // Photos taken in VR and on a phone's walk (kept in this browser), and their gallery.
  const walkPhotos = usePhotos();
  const [photosOpen, setPhotosOpen] = useState(false);
  const vrSettings = () => ((doc as Record<string, unknown> | null)?.vr ?? undefined) as VrSettings | undefined;
  /** Some of the VR notes put in place of what the file had (the review panel's changes). */
  const setVrNotes = (notes: Partial<VrNotes>) => {
    const problem = d.dispatch({ type: "setVr", vr: replaceNotes(vrSettings(), notes) });
    if (problem) setNotice({ kind: "error", text: problem });
  };
  /** Finishes tried in VR made real (each its body's appearance): one change, one undo step. */
  const acceptVrFinishes = (ids: string[]) => {
    if (!doc) return;
    const r = acceptFinishes(doc as Record<string, unknown>, ids);
    if (r.doc !== doc) d.replaceDoc(r.doc as RawDocument);
    const n = ids.length - r.errors.length;
    const bad = r.errors.length ? ` ${r.errors.length} could not be accepted: ${r.errors.join("; ")}.` : "";
    const note = r.notes.length ? ` Note: ${r.notes.join("; ")}.` : "";
    setNotice({ kind: bad || note ? "error" : "info", text: `Accepted ${n} finish${n === 1 ? "" : "es"}: now the bodies' appearance in the model (undo takes ${n === 1 ? "it" : "them"} back).${bad}${note}` });
  };
  /** The view gliding to a note picked in the review panel (the token makes the same one go again). */
  const [vrFocus, setVrFocus] = useState<{ at: [number, number, number]; radius: number; token: number } | null>(null);
  const vrReviewOf = (startOpen?: boolean) => (
    <VrReview
      startOpen={startOpen}
      pins={vrNotes.pins}
      moves={vrNotes.moves}
      hidden={vrNotesHidden}
      onHidden={setVrNotesHidden}
      onAccept={(id) => {
        if (!doc) return;
        const r = acceptMove(doc as Record<string, unknown>, id);
        if ("error" in r) return setNotice({ kind: "error", text: `Could not accept the move: ${r.error}` });
        d.replaceDoc(r.doc as RawDocument);
        setNotice({ kind: r.note ? "error" : "info", text: `Accepted: a Move feature now moves it in the model (undo takes it back).${r.note ? ` Note: ${r.note}.` : ""}` });
      }}
      onAcceptAll={() => {
        if (!doc) return;
        const r = acceptMoves(doc as Record<string, unknown>, vrNotes.moves.map((m) => m.id));
        if (r.doc !== doc) d.replaceDoc(r.doc as RawDocument);
        const bad = r.errors.length ? ` ${r.errors.length} could not be accepted: ${r.errors.join("; ")}.` : "";
        const note = r.notes.length ? ` Note: ${r.notes.join("; ")}.` : "";
        setNotice({ kind: bad || note ? "error" : "info", text: `Accepted ${vrNotes.moves.length - r.errors.length} move${vrNotes.moves.length - r.errors.length === 1 ? "" : "s"}: Move features now move them in the model (one undo takes them all back).${bad}${note}` });
      }}
      onReject={(id) => setVrNotes({ moves: vrNotes.moves.filter((m) => m.id !== id) })}
      onRejectAll={() => setVrNotes({ moves: [] })}
      onPinText={(id, text) => setVrNotes({ pins: vrNotes.pins.map((p) => (p.id !== id ? p : text ? { ...p, text } : (({ text: _t, ...rest }) => rest)(p))) })}
      onPinDone={(id, done) => setVrNotes({ pins: vrNotes.pins.map((p) => (p.id !== id ? p : done ? { ...p, done } : (({ done: _d, ...rest }) => rest)(p))) })}
      onPinDelete={(id) => setVrNotes({ pins: vrNotes.pins.filter((p) => p.id !== id) })}
      finishes={vrNotes.finishes}
      onFinishAccept={(id) => acceptVrFinishes([id])}
      onFinishesAccept={() => acceptVrFinishes(vrNotes.finishes.map((f) => f.id))}
      onFinishReject={(id) => setVrNotes({ finishes: vrNotes.finishes.filter((f) => f.id !== id) })}
      onFinishesReject={() => setVrNotes({ finishes: [] })}
      measures={vrNotes.measures}
      onMeasureDelete={(id) => setVrNotes({ measures: vrNotes.measures.filter((m) => m.id !== id) })}
      onMeasuresClear={() => setVrNotes({ measures: [] })}
      onFocus={(at, radius) => {
        setVrNotesHidden(false);
        setVrFocus((f) => ({ at, radius, token: (f?.token ?? 0) + 1 }));
      }}
    />
  );
  const vrReview = vrReviewOf();
  const vrProps = (placingHere: boolean, inspect = false): VrViewProps => ({
    inspect,
    project: docName || "Cocaide",
    start: vrStart,
    site: vrSun.site,
    sun: vrSun.sun,
    showStart: vrPrefsNow.showStart,
    placing: vrPlacing && placingHere,
    pins: vrNotes.pins,
    moves: vrNotes.moves,
    measures: vrNotes.measures,
    views: vrNotes.views,
    finishes: vrNotes.finishes,
    notesHidden: vrNotesHidden,
    focus: vrFocus,
    photoCount: walkPhotos.length,
    onPhotos: () => setPhotosOpen(true),
    onNotes: (notes) => {
      const problem = d.dispatch({ type: "setVr", vr: withNotes(vrSettings(), notes) });
      const count = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? "" : "s"}` : "");
      const what = [count(notes.pins?.length ?? 0, "pin"), count(notes.moves?.length ?? 0, "move"), count(notes.measures?.length ?? 0, "measure"), count(notes.views?.length ?? 0, "place"), (notes.finishes?.length ? `${notes.finishes.length} finish${notes.finishes.length === 1 ? "" : "es"}` : "")].filter(Boolean).join(", ");
      setNotice(problem ? { kind: "error", text: problem } : { kind: "info", text: `From VR: ${what}, kept as notes (VR notes, at the top of the view). Save the file to keep them.` });
    },
    onPlaced: (start) => {
      setVrPlacing(false);
      const problem = patchVr({ start });
      setNotice(problem ? { kind: "error", text: problem } : { kind: "info", text: `VR start set: you will stand here facing ${Math.round(start.heading)}° when you put the headset on (it is saved in the file).` });
    },
    onCancel: () => setVrPlacing(false),
  });
  // Opened from a link: ?open=<url of a .cocaide.json> (what a headset can't drop a file on).
  useEffect(() => {
    const url = new URLSearchParams(window.location.search).get("open");
    if (!url) return;
    setNotice({ kind: "info", text: `Opening ${url}…` });
    setFetching(true);
    fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status} ${r.statusText}`))))
      .then((text) => replaceDocument(text, `Opened ${decodeURIComponent(url.split("/").pop() ?? "the link")}`))
      .catch((e: Error) => setNotice({ kind: "error", text: `Could not open ${url}: ${e.message} (the file's host must allow it to be read from another site, as GitHub's raw files and many file hosts do).` }))
      .finally(() => setFetching(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    if (!parsed.ok) {
      setNotice({ kind: "error", text: `Not saved: ${parsed.error}` });
      return;
    }
    const formatted = formatDocument(parsed.value);
    const name = view?.name ?? "part";
    download(`${fileBase(name)}${FILE_EXTENSION}`, formatted, "application/json");
    d.markSaved(formatted);
    setNotice({ kind: "info", text: `Saved ${fileBase(name)}${FILE_EXTENSION}` });
  };

  // ------------------------------------------------------------ export bodies

  /** Export body (the Bodies tab's tool, the Bodies panel's Export…, a body's menu): a new Export body feature, these bodies in it (else the selected, else all). */
  const openExportBodies = (names?: string[]) => {
    const f = exportBodyFeature(toolCtxRef.current, names);
    if (typeof f === "string") return setNotice({ kind: "info", text: f });
    toolCtxRef.current.create(f);
  };
  /** Export STEP in an Export body feature's properties: its bodies, placed on the frame the rebuild worked out. */
  const exportBodyNow = async (id: string) => {
    if (!parsed.ok) return setNotice({ kind: "error", text: `Not exported: ${parsed.error}` });
    const refused = exportRefusal(parsed.value);
    if (refused) return setNotice({ kind: "error", text: refused });
    const v = viewRef.current;
    const f = ((parsed.value as RawDocument).features ?? []).find((x) => (x as { id?: unknown }).id === id) as Record<string, unknown> | undefined;
    const d = v?.datums?.[id];
    if (!f || !d || d.kind !== "frame") return setNotice({ kind: "error", text: `${id} is not built yet (see its error), so there is nothing to export.` });
    const frame = { origin: d.origin, x: d.x, y: d.y, z: d.z };
    const bodies = Array.isArray(f.bodies) ? (f.bodies as string[]) : (v?.bodies ?? []).map((b) => b.name);
    const base = exportBase(parsed.value, v?.name ?? "part");
    const fileName = typeof f.fileName === "string" && f.fileName.trim() ? f.fileName.trim() : bodies.length === 1 && (v?.bodies.length ?? 0) > 1 ? `${base}-${bodies[0]}` : base;
    const moved = !isIdentity(frame);
    const out = await kernel.exportStep(parsed.value, { bodies, ...(moved ? { frame } : {}), name: fileName });
    if (!out.ok) return setNotice({ kind: "error", text: `STEP not exported: ${out.errors[0]}` });
    download(`${fileName}.step`, out.text, "model/step");
    setNotice({ kind: "info", text: `Exported ${fileName}.step: ${bodies.length === 1 ? bodies[0] : `${bodies.length} bodies`}${moved ? ", placed on the origin and axes you set" : ", as modelled"}.` });
  };
  const exportBodyRef = useRef(exportBodyNow);
  exportBodyRef.current = exportBodyNow;
  useEffect(() => {
    setExportBodyHandler((id) => void exportBodyRef.current(id));
    return () => setExportBodyHandler(null);
  }, []);

  const exportStep = async () => {
    if (!parsed.ok) {
      setNotice({ kind: "error", text: `Not exported: ${parsed.error}` });
      return;
    }
    // A part estimated from a photo waits for its scale (spec 5.3). The worker checks this too.
    const refused = exportRefusal(parsed.value);
    if (refused) return setNotice({ kind: "error", text: refused });
    const r = await kernel.exportStep(parsed.value);
    if (!r.ok) {
      const n = r.errors.length;
      setNotice({ kind: "error", text: `STEP not exported: ${n} rebuild error${n === 1 ? "" : "s"}. ${r.errors[0]}` });
      return;
    }
    const stepName = `${exportBase(parsed.value, r.name)}.step`;
    download(stepName, r.text, "model/step");
    setNotice({
      kind: "info",
      text: `Exported ${stepName}${photoOf(parsed.value) ? ". It was estimated from a photo: check every size against the part before making it." : ""}${
        rollbackIndex(parsed.value) < ((parsed.value as RawDocument).features?.length ?? 0) ? ". It is the whole part: only the view is rolled back." : ""
      }`,
    });
  };

  // ------------------------------------------------------------ tools

  const features = (doc?.features ?? []) as Record<string, unknown>[];
  /** The features with expressions evaluated, for anything that computes with their numbers. */
  const resolved = useMemo(() => (doc ? (resolvedDocument(doc).features as Record<string, unknown>[]) : []), [doc]);
  const selected = resolved.find((f) => f.id === selectedFeature);
  /** Where the rollback bar is: the first feature below it (the feature count: at the end). */
  const bar = rollbackIndex(doc);
  const rolledCount = features.length - bar;

  // ------------------------------------------------------------ rollback

  /** The bar to just above the feature at `index` (the feature count: the end), as one undo step; with a feature open, once it is finished. */
  const rollTo = (index: number) => void sessionApi.finishFirst("move the rollback bar", () => rollToNow(index));
  const rollToNow = (index: number) => {
    if (!doc) return;
    const before = rollbackAt(doc, index);
    if (before === (typeof doc.rollback === "string" ? doc.rollback : null)) return;
    if (run({ type: "setRollback", before }) === null) setSelection(EMPTY_SELECTION);
  };
  const rollPrevious = () => {
    const p = rollbackPrevious(doc);
    if (p === undefined) return setNotice({ kind: "info", text: "The rollback bar is already at the top: nothing is built above it." });
    rollTo(bar - 1);
  };
  const rollNext = () => {
    if (rollbackNext(doc) === undefined) return setNotice({ kind: "info", text: "The rollback bar is already at the end." });
    rollTo(bar + 1);
  };
  const rollEnd = () => rollTo(features.length);

  // ------------------------------------------------------------ evaluate: measure, mass properties, section

  const box = view?.measurements?.boundingBox ?? null;
  /** Opens or closes an Evaluate panel. */
  const openEvaluate = (panel: EvaluatePanel) => {
    if (panel === "measure") {
      setMeasuring((m) => !m);
      if (!measuring) setNotice(null);
    } else if (panel === "mass") setWeighing((w) => !w);
    else sectionCtl.toggleTool();
  };
  // Measure: what is picked, with the kernel's closest points for a pair.
  const measureList = useMemo(() => (measuring && view ? measureItems(selection, view.faces, view.edges, view.datums ?? {}) : []), [measuring, view, selection]);
  const pairKey = measureList.length === 2 ? JSON.stringify([kernelRef(measureList[0]), kernelRef(measureList[1])]) : null;
  const [closest, setClosest] = useState<{ key: string; view: RebuildView; value: Closest | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!pairKey || !view || !builtDoc.current) return;
    let live = true;
    const [a, b] = measureList;
    kernel.distance(builtDoc.current, kernelRef(a), kernelRef(b)).then(
      (c) => live && setClosest({ key: pairKey, view, value: c, error: null }),
      (e: Error) => live && setClosest({ key: pairKey, view, value: null, error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [pairKey, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const closestNow = closest && closest.key === pairKey && closest.view === view ? closest : null;
  const measured = useMemo(() => (measuring ? measure(measureList, closestNow?.value ?? null) : null), [measuring, measureList, closestNow]);

  // Mass Properties: asked again whenever the part rebuilds while the panel is open.
  const [mass, setMass] = useState<{ view: RebuildView; value: MassProperties | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!weighing || !view || !builtDoc.current) return;
    let live = true;
    kernel.massProperties(builtDoc.current).then(
      (m) => live && setMass({ view, value: m, error: null }),
      (e: Error) => live && setMass({ view, value: null, error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [weighing, view, kernel]);

  /** What the Evaluate tools draw: the measured line, the picked points, the centre of mass. */
  const overlay = useMemo<EvalOverlay | null>(() => {
    const lines = measured?.line ? [measured.line] : [];
    const points = measured?.points ?? [];
    const total = weighing ? mass?.value?.total : null;
    const centreOfMass = total && total.mass > 0 ? { at: total.centre, label: "Centre of mass" } : null;
    return lines.length || points.length || centreOfMass ? { lines, points, centreOfMass } : null;
  }, [measured, weighing, mass]);

  // ------------------------------------------------------------ direct manipulation

  /** The features with a handle's drag applied, for placing the handles while it moves. */
  const resolvedLive = useMemo(() => (preview ? resolved.map((f) => (f.id === preview.id ? mergePatch(f, preview.patch) : f)) : resolved), [resolved, preview]);
  /** The handles shown: the selected feature's (an extrude's depth, an offset plane's distance), else those of the extrude whose end face is selected. */
  const handles = useMemo<HandleSpec[]>(() => {
    if (!view || mode !== "model" || previewDoc) return [];
    // In a session: the open feature's handles, on the part before it (its own datums, as the newest rebuild has them).
    if (session) {
      const f = resolvedLive.find((g) => g.id === session.id);
      const raw = features.find((g) => g.id === session.id);
      if (!f || !raw || f.suppressed === true || !pickView) return [];
      return featureHandles(f, raw, { ...pickView, datums: { ...pickView.datums, ...view.datums } }, resolvedLive);
    }
    const at = (id: string) => features.findIndex((f) => f.id === id);
    const of = (id: string) => {
      const f = resolvedLive.find((g) => g.id === id);
      const raw = features.find((g) => g.id === id);
      if (!f || !raw || f.suppressed === true || at(id) >= bar) return [];
      return featureHandles(f, raw, view, resolvedLive);
    };
    if (selectedFeature) {
      const h = of(selectedFeature);
      if (h.length) return h;
    }
    if (selection.faces.length === 1 && selection.edges.length === 0 && !measuring) {
      const owner = ownerOfFace(view.faces[selection.faces[0]], resolvedLive.slice(0, bar), features, view);
      if (owner) return of(owner.feature);
    }
    return [];
  }, [view, mode, previewDoc, resolvedLive, features, bar, selectedFeature, selection, measuring, session, pickView]);
  /** A session's preview as the view draws it; a failure is marked at the feature (its handle, else what it acts on, else the part's middle). */
  const previewLook = useMemo<PreviewLook | null>(() => {
    if (!session || !effect || effect.feature !== session.id) return null;
    let failed: PreviewLook["failed"] = null;
    if (effect.error) {
      const box = (pickView ?? view)?.measurements?.boundingBox;
      const at = handles[0] ? handleTip(handles[0]) : (activeField?.items[0]?.point ?? (box ? (box.min.map((v, i) => (v + box.max[i]) / 2) as Vec3) : ([0, 0, 0] as Vec3)));
      failed = { at, text: effect.error.replace(`${session.id}: `, "") };
    }
    return { added: effect.added, removed: effect.removed, failed };
  }, [session, effect, handles, activeField, pickView, view]);
  const onHandle = (h: HandleSpec, phase: HandlePhase, value: HandleValue) => {
    const raw = features.find((f) => f.id === h.feature);
    if (!raw) return;
    // A flip button: the direction turned round, at once.
    if (h.kind === "flip") return void (phase === "end" && run({ type: "updateFeature", id: h.feature, patch: handlePatch(h, raw, value) }));
    if (phase === "start") {
      // The feature stays picked through the live rebuilds (the face picked first won't survive them).
      setSelectedFeature(h.feature);
      setPreview({ id: h.feature, patch: handlePatch(h, raw, value) });
    } else if (phase === "move") setPreview({ id: h.feature, patch: handlePatch(h, raw, value) });
    else {
      setPreview(null);
      const moved = JSON.stringify(value) !== JSON.stringify(h.kind === "point" ? h.at : h.value);
      if (phase === "end" && moved && run({ type: "updateFeature", id: h.feature, patch: handlePatch(h, raw, value) }) === null && !sessionRef.current) {
        setNotice({ kind: "info", text: `${h.feature}: ${h.label.toLowerCase()} ${handleText(h, value)}. Ctrl+Z puts it back.` });
      }
    }
  };

  /** Shows a feature's dimensions on the model, or says it has none to show. */
  const showDimensions = (id: string | null) => {
    if (!id) return setDimsOf(null);
    const list = featureDimensions(id, resolved, features, view, 0.2, (f) => UI_OPS[String(f.op)]?.sketchOf?.(f) ?? null);
    if (!list.length) return setNotice({ kind: "info", text: `${id} has no dimensions to show on the model: change its numbers in Properties.` });
    setDimsOf(id);
    setNotice(null);
  };
  const mmPerPx = box ? Math.max(...box.size) / 700 || 0.1 : 0.1;
  const dims = useMemo(
    () => (dimsOf && view ? featureDimensions(dimsOf, resolvedLive, features, view, mmPerPx, (f) => UI_OPS[String(f.op)]?.sketchOf?.(f) ?? null) : []),
    [dimsOf, view, resolvedLive, features, mmPerPx],
  );
  // A feature gone (undo, delete) takes its dimensions and drag with it.
  useEffect(() => {
    if (dimsOf && !features.some((f) => f.id === dimsOf)) setDimsOf(null);
    if (preview && !features.some((f) => f.id === preview.id)) setPreview(null);
  }, [features, dimsOf, preview]);
  /** A value typed where it is shown: a sketch dimension re-solves its sketch; a feature's number is its field. */
  const commitValue = (v: number | string) => {
    const box = valueBox;
    if (!box) return;
    if (box.handle) {
      const raw = features.find((f) => f.id === box.handle!.feature);
      if (raw) run({ type: "updateFeature", id: box.handle.feature, patch: handlePatch(box.handle, raw, v as number) });
      return;
    }
    const edit = box.dim?.edit;
    if (!edit) return;
    if (edit.kind === "sketch") {
      if (edit.driven) return setNotice({ kind: "info", text: `${edit.sketch}.${edit.name} is driven: the geometry sets it. Make it driving in the sketch to change it.` });
      run({ type: "setDimension", sketch: edit.sketch, index: edit.index, value: v });
    } else {
      const raw = features.find((f) => f.id === edit.feature);
      if (raw) run({ type: "updateFeature", id: edit.feature, patch: dimensionPatch(edit, raw, v) });
    }
  };
  /** A double-click on the model shows the dimensions of the feature that made what was clicked. */
  const onDoubleClick = async (target: PickTarget | null) => {
    // In a feature session the view shows the part before the feature, and its clicks are the session's picks: no dimensions of another feature.
    if (sessionRef.current) return;
    if (!target) return setDimsOf(null);
    if (target.kind === "datum") return features.some((f) => f.id === target.id) ? showDimensions(target.id) : undefined;
    // A sketch's entity: its sketch's dimensions.
    if (target.kind === "sketch") return features.some((f) => f.id === target.pick.sketch) ? showDimensions(target.pick.sketch) : undefined;
    const v = view;
    const faceIndex = target.kind === "face" ? target.index : (v?.edges[target.kind === "vertex" ? target.edge : target.index]?.faces[0] ?? -1);
    if (!v || faceIndex < 0) return;
    // An extrude's end face is known at once; anything else from the rebuild's record of which feature made each face.
    const quick = ownerOfFace(v.faces[faceIndex], resolved.slice(0, bar), features, v);
    if (quick) return showDimensions(quick.feature);
    try {
      const topo = await kernel.port.topology(builtDoc.current);
      const id = topo?.faceOrigins[faceIndex];
      if (id) showDimensions(id);
    } catch (e) {
      setNotice({ kind: "error", text: `Could not tell which feature made that: ${(e as Error).message}` });
    }
  };

  /** A new sketch on a plane: written out, or by reference (a default plane, a plane feature, a face), which it keeps. */
  const startSketch = (spec: PlaneSpec) => {
    if (!doc) return setNotice({ kind: "error", text: "Fix the document JSON first." });
    const frame = planeSpecFrameIn(spec, view);
    if (typeof frame === "string") return setNotice({ kind: "error", text: `Can't sketch there: ${frame}.` });
    setSketch({ id: nextId(doc, "sketch"), isNew: true, plane: frameAsDatumPlane(frame), spec, entities: [], constraints: [] });
    setSelection(EMPTY_SELECTION);
  };

  const editSketch = (id: string) => {
    // The sketcher works on numbers; finishSketch puts back the expressions it did not change.
    const f = resolved.find((g) => g.id === id) as Partial<SketchFeature> | undefined;
    if (!f || f.op !== "sketch" || !f.plane) return;
    // Drawn where the rebuild placed it (a sketch on a face or a plane feature is where that is now); its plane stays as written.
    const frame = sketchFrameIn(f as Record<string, unknown>, view);
    if (typeof frame === "string") return setNotice({ kind: "error", text: `${id} can't be opened: ${frame}. Fix its plane in Properties first.` });
    // A dimension written as "=b" goes in with its value, and the expression beside it, so the sketcher shows and keeps it.
    const raw = (features.find((g) => g.id === id)?.constraints ?? []) as { value?: unknown }[];
    const constraints = (f.constraints ?? []).map((c, i) => (typeof raw[i]?.value === "string" ? ({ ...c, expr: raw[i].value } as unknown as Constraint) : c));
    // A sketch that references the model opens as the rebuild solved it: its references where the model is now, and what is tied to them.
    const rebuilt = view?.sketches.find((s) => s.id === id);
    const entities = rebuilt?.ok && rebuilt.entities?.some((e) => e.ref) ? rebuilt.entities : ((f.entities ?? []) as SketchEntity[]);
    setSketch({
      id,
      isNew: false,
      plane: frameAsDatumPlane(frame),
      spec: (features.find((g) => g.id === id)?.plane ?? f.plane) as PlaneSpec,
      entities,
      constraints,
      suppressed: f.suppressed,
      ...(f.profile ? { profile: f.profile } : {}),
    });
    setSelection(EMPTY_SELECTION);
  };

  /** `weldment`: the sketch's "Weldment profile" box is ticked; the profile card opens. */
  const finishSketch = (drawn: SketchFeature, weldment = false, renames?: Record<string, string>) => {
    if (!sketch) return;
    // A new sketch with nothing drawn in it makes no feature: it just closes, and says so.
    if (sketch.isNew && drawn.entities.length === 0) {
      setSketch(null);
      setNotice({ kind: "info", text: "The sketch was empty, so nothing was added: draw something before Finish to keep a sketch." });
      return;
    }
    // An entity another feature references ({ sketch, entity }: another sketch, an axis, a plane) can't go: say which, and what to do.
    const gone = sketch.isNew ? [] : sketchEntityUsers(features, sketch.id).filter((u) => !drawn.entities.some((e) => e.id === u.entity));
    if (gone.length) {
      const ids = [...new Set(gone.map((u) => u.entity))];
      const users = [...new Set(gone.map((u) => u.feature))];
      const one = ids.length === 1;
      setNotice({
        kind: "error",
        text: `${ids.join(", ")} ${one ? "is" : "are"} referenced by ${users.join(", ")}: undo the delete (Undo${keyFor("undo") ? `, ${keyFor("undo")}` : ""}) to keep ${one ? "it" : "them"}, or remove the reference${users.length === 1 && gone.length === 1 ? "" : "s"} in ${users.join(", ")} first.`,
      });
      return;
    }
    // The plane as the document had it (a reference stays one), not the frame the sketcher drew on.
    const feature: SketchFeature = { ...drawn, plane: sketch.spec };
    const original = features.find((g) => g.id === sketch.id);
    const problem = sketch.isNew
      ? run({ type: "addFeature", feature })
      : run({ type: "replaceFeature", id: sketch.id, feature: restoreExpressions(original, feature, params) as Record<string, unknown>, ...(renames ? { renames } : {}) });
    if (problem) return; // stay in the sketch; the notice says why
    setSketch(null);
    setSelectedFeature(feature.id);
    setRightTab("properties");
    setNotice(null);
    if (weldment) setProfileCard(feature.id);
  };

  // ------------------------------------------------------------ weldment profiles

  const density = (doc?.material as { densityKgPerM3?: number } | undefined)?.densityKgPerM3 ?? STEEL_DENSITY;

  /** The profile card's Save: into the library, and the sketch marked as that profile (one undo step). */
  const saveProfileCard = async (def: ProfileDef, favourite: boolean, previous: LibraryEntry | undefined) => {
    const sketchId = profileCard;
    if (!sketchId) return;
    const entry = { ...toEntry(def, previous, crypto.randomUUID()), favourite };
    try {
      await saveProfile(entry);
    } catch (e) {
      return setNotice({ kind: "error", text: `Not saved to the section library: ${(e as Error).message}` });
    }
    setProfileCard(null);
    run({ type: "updateFeature", id: sketchId, patch: { profile: { name: entry.name, library: { id: entry.id, version: entry.version } } } });
    await reloadLibrary();
    setSavedProfile(entry.id);
    setRightTab("sections");
    const sizes = entry.sizes.length;
    setNotice({
      kind: "info",
      text: `${entry.name} ${previous ? `is now v${entry.version}` : "is in the section library"}, with ${sizes} size${sizes === 1 ? "" : "s"}. Use + Member to put it in a part.`,
    });
  };

  /** The profile card's Suggest: the model names the section from its measurements (Phase K). */
  const suggestNames = async (facts: ProfileFacts) => {
    if (!canAsk(ask.settings)) {
      ask.setSettingsOpen(true);
      throw new Error("set up a model in Settings first");
    }
    const [model, { suggestProfile }] = await Promise.all([modelFor(ask.settings), import("../ask/profile")]);
    return suggestProfile(model, facts);
  };

  /** A member of a library size: the part's copy of the profile and the member, as one undo step. */
  /** Sections' "+ Member": the Member command with that size (the part's copy of it, if it has one). */
  const addMember = (entry: LibraryEntry, designation: string) => {
    if (!doc) return setNotice({ kind: "error", text: "Fix the document JSON first." });
    const copy = Object.entries((doc.profiles ?? {}) as Record<string, ProfileDef>).find(([, p]) => p.library?.id === entry.id && p.sizes.some((x) => x.designation === designation));
    openMembers({ size: copy ? `part|${copy[0]}|${designation}` : `lib|${entry.id}|${designation}`, ...(sketchLines(doc).length ? {} : { source: "points" as const }) });
  };

  const updateCopy = (entry: LibraryEntry) => {
    if (!doc) return;
    const r = updatePartCopy(doc, entry);
    if (!r.ok) return setNotice({ kind: "error", text: `${entry.name} not updated: ${r.error}` });
    d.replaceDoc(r.doc);
    setNotice({ kind: "info", text: `This part's copy of ${r.name} is now v${entry.version}. Ctrl+Z puts the old one back.` });
  };

  /** Several commands as one undo step (switching every member of a size, adding a weld). */
  const batch = (cmds: Command[]): string | null => {
    if (!doc) return "fix the document JSON first";
    let next: RawDocument = doc;
    for (const cmd of cmds) {
      const r = apply(next, cmd, { user: true });
      if (!r.ok) return r.error;
      next = r.doc;
    }
    d.replaceDoc(next);
    return null;
  };
  const frameActions: FrameActions = { onCreate: create, onBatch: batch, onError: (text) => setNotice({ kind: "error", text }), onHoverMember: (id) => setHoverFeature(id) };

  /** Sizes for a path of members: the part's own profiles first, then the library's. */
  const sizeChoices = useMemo<SizeChoice[]>(() => {
    const out: SizeChoice[] = [];
    const copies = (doc?.profiles ?? {}) as Record<string, ProfileDef>;
    for (const [name, p] of Object.entries(copies)) for (const sz of p.sizes) out.push({ value: `part|${name}|${sz.designation}`, label: `${sz.designation} (in this part)` });
    for (const e of library) {
      const copy = Object.values(copies).find((p) => p.library?.id === e.id);
      for (const sz of e.sizes) if (!copy?.sizes.some((x) => x.designation === sz.designation)) out.push({ value: `lib|${e.id}|${sz.designation}`, label: `${sz.designation} (library)` });
    }
    return out;
  }, [doc, library]);

  /** A library section used for `n` more members: counted, for the library's order. */
  const countUses = (entry: LibraryEntry | undefined, n: number) => {
    if (!entry) return;
    const used = { ...entry, uses: entry.uses + n };
    setLibrary((l) => l.map((e) => (e.id === entry.id ? used : e)));
    void saveProfile(used).catch(() => undefined);
  };

  /** A size picked from sizeChoices, quietly: the part's profile and size (and its copy of a library profile), or why not. */
  const sizeFor = (base: RawDocument, choice: string): { ok: true; next: RawDocument; profile: string; size: string; note?: string; entry?: LibraryEntry } | { ok: false; error: string } => {
    const [where, key, size] = choice.split("|");
    if (!size) return { ok: false, error: "Pick a size first." };
    if (where !== "lib") return { ok: true, next: base, profile: key, size };
    const entry = library.find((e) => e.id === key);
    if (!entry) return { ok: false, error: "That section is no longer in the library." };
    const copy = ensureCopy(base, entry, size);
    return copy.ok ? { ok: true, next: copy.doc, profile: copy.name, size, note: copy.note, entry } : { ok: false, error: copy.error };
  };

  // ------------------------------------------------------------ the Member command
  const MEMBER_PREFS = "cocaide.memberCommand.v1";
  type MemberPrefs = Partial<Pick<MemberCommandState, "size" | "source" | "placement" | "align" | "rotation" | "corners" | "runThrough">> & { recent?: string[] };
  const memberPrefs = (): MemberPrefs => {
    try {
      return JSON.parse(localStorage.getItem(MEMBER_PREFS) ?? "{}") as MemberPrefs;
    } catch {
      return {};
    }
  };
  const framesRef = useRef(sketchFrames);
  framesRef.current = sketchFrames;
  /** The members the command's picks and settings make, built on `base`, and what to say about them. */
  const buildMembers = (base: RawDocument, st: MemberCommandState): { doc: RawDocument; summary: MemberSummary | null } => {
    if (st.source === "lines" ? !st.lines.length : st.source === "nodes" ? !st.path.trim() : false) return { doc: base, summary: null };
    const fail = (error: string) => ({ doc: base, summary: { members: 0, joints: 0, length: 0, warnings: [], skipped: [], error } });
    const sz = sizeFor(base, st.size);
    if (!sz.ok) return fail(sz.error);
    const align = st.placement === "custom" ? st.align : undefined;
    const rotation = st.placement === "custom" ? st.rotation : 0;
    const line = st.placement === "outside" ? "outside" : "centre";
    let next: RawDocument;
    let made: { members: string[]; joints: string[]; warnings: string[]; skipped: string[] };
    if (st.source === "points") {
      // One member between two points: beside the members already there unless its ends are given.
      const placed = placeMember(sz.next, sz.profile, sz.size);
      if (!placed.ok) return fail(placed.error);
      next = placed.doc;
      const patch = { ...(st.from && st.to ? { from: st.from, to: st.to } : {}), ...(align ? { align } : {}), ...(rotation ? { rotation } : {}) };
      if (Object.keys(patch).length) {
        const x = apply(next, { type: "updateFeature", id: placed.id, patch });
        if (!x.ok) return fail(x.error);
        next = x.doc;
      }
      made = { members: [placed.id], joints: [], warnings: [], skipped: [] };
    } else if (st.source === "lines") {
      const r = addSketchMembers(sz.next, { profile: sz.profile, size: sz.size, lines: st.lines, line, ...(align ? { align } : {}), rotation, corners: st.corners, runThrough: st.runThrough, frames: framesRef.current });
      if (!r.ok) return fail(r.error);
      next = r.doc;
      made = r;
    } else {
      const r = addFramePath(sz.next, { profile: sz.profile, size: sz.size, path: st.path, line, mitre: st.corners === "mitre" });
      if (!r.ok) return fail(r.error);
      next = r.doc;
      for (const id of r.members) {
        if (!align && !rotation) break;
        const x = apply(next, { type: "updateFeature", id, patch: { ...(align ? { align } : {}), ...(rotation ? { rotation } : {}) } });
        if (x.ok) next = x.doc;
      }
      made = { members: r.members, joints: r.joints, warnings: [], skipped: [] };
    }
    const v = validateDocument(next, { sketchFrames: framesRef.current });
    let length = 0;
    for (const f of v.features) if (f.feature?.op === "member" && made.members.includes(f.id)) length += Math.hypot(...[0, 1, 2].map((k) => (f.feature as { to: Vec3 }).to[k] - (f.feature as { from: Vec3 }).from[k]));
    return { doc: next, summary: { members: made.members.length, joints: made.joints.length, length, warnings: made.warnings, skipped: made.skipped } };
  };
  /** The anchor of the profile a size is of (the grid's "anchor" button names it). */
  const memberAnchor = (choice: string): string => {
    const [where, key] = choice.split("|");
    if (where === "lib") return library.find((e) => e.id === key)?.anchor ?? "centroid";
    return ((doc?.profiles ?? {}) as Record<string, ProfileDef>)[key]?.anchor ?? "centroid";
  };
  /** Opens the Member command (or, open, changes it): on `base`, the part as it is unless a step just made a new one. */
  const openMembers = (init: Partial<MemberCommandState> = {}, base: RawDocument | null = doc) =>
    void sessionApi.finishFirst(
      "add members",
      () => {
        if (memberCmd) return setMemberCmd((st) => (st ? { ...st, ...init } : st));
        if (!base) return setNotice({ kind: "error", text: "Fix the document JSON first." });
        const problem = d.begin("Add members");
        if (problem) return setNotice({ kind: "error", text: problem });
        memberBase.current = base;
        memberLast.current = base;
        const p = memberPrefs();
        const size = init.size ?? (p.size && sizeChoices.some((x) => x.value === p.size) ? p.size : (sizeChoices[0]?.value ?? ""));
        // Nothing to run along yet (no sketch lines, no nodes): one member between two points.
        const hasLines = sketchLines(base).length > 0;
        const hasNodes = Object.keys(isRecord(base.nodes) ? base.nodes : {}).length >= 2;
        const source = !hasLines && !hasNodes ? "points" : p.source === "points" || !p.source ? (hasLines ? "lines" : "nodes") : p.source;
        setMemberCmd({ source, lines: [], path: "", placement: p.placement ?? "outside", ...(p.align ? { align: p.align } : {}), rotation: p.rotation ?? 0, corners: p.corners ?? "mitre", runThrough: p.runThrough ?? "posts", ...init, size });
        setMemberSummary(null);
        setNotice(null);
        setRightTab("properties");
      },
      true,
    );
  // Every change of the picks or settings: the members built on the part as it was, in place of the last ones.
  useEffect(() => {
    if (!memberCmd || !memberBase.current) return;
    setMemberBusy(true);
    const t = setTimeout(() => {
      const r = buildMembers(memberBase.current!, memberCmd);
      if (r.doc !== memberLast.current) {
        d.replaceDoc(r.doc);
        memberLast.current = r.doc;
      }
      setMemberSummary(r.summary);
      setMemberBusy(false);
    }, 120);
    return () => clearTimeout(t);
  }, [memberCmd]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeMembers = () => {
    setMemberCmd(null);
    setMemberSummary(null);
    memberBase.current = null;
    memberLast.current = null;
  };
  const cancelMembers = () => {
    if (!memberCmd) return;
    d.rollback();
    closeMembers();
  };
  const okMembers = () => {
    const st = memberCmd;
    const s = memberSummary;
    if (!st || !s || !s.members || s.error || memberBusy) return;
    const sz = memberBase.current ? sizeFor(memberBase.current, st.size) : null;
    const size = sz?.ok ? sz.size : st.size;
    const label = `Add ${s.members} member${s.members === 1 ? "" : "s"} of ${size}`;
    d.commit(label);
    // Remembered for next time: the size (as the part now names it) first among the recent ones, and the settings.
    const kept = sz?.ok ? `part|${sz.profile}|${sz.size}` : st.size;
    try {
      const p = memberPrefs();
      localStorage.setItem(MEMBER_PREFS, JSON.stringify({ size: kept, source: st.source, placement: st.placement, align: st.align, rotation: st.rotation, corners: st.corners, runThrough: st.runThrough, recent: [kept, ...(p.recent ?? []).filter((x) => x !== kept)].slice(0, 6) }));
    } catch {
      // Not remembered: fine.
    }
    if (sz?.ok) countUses(sz.entry, s.members);
    fitAfter.current = true;
    const warned = s.warnings.length ? ` Check: ${s.warnings.join("; ")}.` : "";
    setNotice({ kind: s.warnings.length ? "error" : "info", text: `${label}, ${s.joints} joint${s.joints === 1 ? "" : "s"}.${warned}${sz?.ok && sz.note ? ` ${sz.note}` : ""}` });
    if (memberPin && memberLast.current) {
      // Open again for the next group, on the part as it is now.
      const problem = d.begin("Add members");
      if (problem) return closeMembers();
      memberBase.current = memberLast.current;
      setMemberCmd({ ...st, size: kept, lines: [], path: "" });
      setMemberSummary(null);
    } else {
      // One member: selected, its properties open (to set its ends, length or caps).
      if (st.source === "points" && memberLast.current) {
        const ids = new Set(memberBase.current?.features.map((f) => f.id));
        const made = memberLast.current.features.find((f) => f.op === "member" && !ids.has(f.id));
        if (made) setSelectedFeature(String(made.id));
      }
      closeMembers();
    }
  };
  // Esc cancels the command, Enter keeps it (not while typing in a field).
  useEffect(() => {
    if (!memberCmd) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      if (e.key === "Escape") cancelMembers();
      else if (e.key === "Enter") okMembers();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  /** A stair (Weldments → Stair…): its features in the part as one undo step, its numbers and warnings said. */
  const addStair = (spec: StairSpec): boolean => {
    if (!doc) return false;
    const taken = new Set(doc.features.map((f) => String(f.id)));
    let id = "stair";
    for (let k = 2; [...taken].some((x) => x.startsWith(`${id}_`)); k++) id = `stair${k}`;
    const r = planStair(doc, { ...spec, id });
    if (!r.ok) return setNotice({ kind: "error", text: r.error }), false;
    d.replaceDoc(r.doc);
    fitAfter.current = true;
    const n = r.report;
    setNotice({ kind: r.report.warnings.length ? "error" : "info", text: `Stair: ${n.risers} risers of ${n.riser.toFixed(1)}, ${n.treads} treads of ${n.going}, 2R + G ${n.stride.toFixed(0)}${n.headroom !== null ? `, headroom ${n.headroom}` : ""}.${n.warnings.length ? ` Check: ${n.warnings.join("; ")}.` : ""}` });
    return true;
  };

  /** A wall frame (Weldments → Wall frame…): its sketch, members, joints and linings as one undo step. */
  const addWall = (spec: WallFrameSpec): boolean => {
    if (!doc) return false;
    let id = "wall";
    for (let k = 2; doc.features.some((f) => String(f.id) === id || String(f.id).startsWith(`${id}_`)); k++) id = `wall${k}`;
    const r = planWallFrame(doc, { ...spec, id });
    if (!r.ok) return setNotice({ kind: "error", text: r.error }), false;
    d.replaceDoc(r.doc);
    fitAfter.current = true;
    const n = r.report;
    setNotice({ kind: n.warnings.length ? "error" : "info", text: `Wall frame ${id}: ${n.members} members (${n.studs} studs, ${n.noggings} noggings${n.lintels ? `, ${n.lintels} lintels` : ""}).${n.warnings.length ? ` Check: ${n.warnings.join("; ")}.` : ""}` });
    return true;
  };

  /** A starter frame layout: its parameters and its sketch, one undo step; then the Member command on its lines. */
  const addLayout = (spec: TemplateSpec): boolean => {
    if (!doc) return false;
    const t = frameTemplate(doc, spec);
    if ("error" in t) return setNotice({ kind: "error", text: t.error }), false;
    let next: RawDocument = doc;
    for (const c of t.commands) {
      const r = apply(next, c, { user: true });
      if (!r.ok) return setNotice({ kind: "error", text: r.error }), false;
      next = r.doc;
    }
    d.replaceDoc(next);
    fitAfter.current = true;
    const lines = sketchLines(next).find((x) => x.sketch === t.sketch)?.lines ?? [];
    openMembers({ source: "lines", lines: lines.map((entity) => ({ sketch: t.sketch, entity })), ...(spec.kind === "box" ? { corners: "butt" as const, runThrough: "posts" as const } : {}) }, next);
    return true;
  };

  const favourite = (entry: LibraryEntry) => {
    const next = { ...entry, favourite: !entry.favourite };
    setLibrary((l) => l.map((e) => (e.id === entry.id ? next : e)));
    void saveProfile(next).catch((e: Error) => setNotice({ kind: "error", text: e.message }));
  };

  const removeSection = async (entry: LibraryEntry) => {
    try {
      await deleteProfile(entry.id);
    } catch (e) {
      return setNotice({ kind: "error", text: `${entry.name} not deleted: ${(e as Error).message}` });
    }
    await reloadLibrary();
    setNotice({ kind: "info", text: `${entry.name} is out of the section library. Parts that use it keep their copies.` });
  };

  const exportSections = () => {
    download("sections.cocaide-sections.json", JSON.stringify(exportLibrary(library), null, 2), "application/json");
  };

  const importSections = async (file: File) => {
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch (e) {
      return setNotice({ kind: "error", text: `${file.name} is not JSON: ${(e as Error).message}` });
    }
    const merged = mergeLibrary(library, data);
    if ("error" in merged) return setNotice({ kind: "error", text: `${file.name}: ${merged.error}` });
    try {
      await saveProfiles(merged.entries);
    } catch (e) {
      return setNotice({ kind: "error", text: `Not imported: ${(e as Error).message}` });
    }
    await reloadLibrary();
    const skipped = merged.skipped.length ? ` Skipped ${merged.skipped.length}: ${merged.skipped.join("; ")}.` : "";
    setNotice({ kind: merged.skipped.length ? "error" : "info", text: `Imported ${file.name}: ${merged.added} new, ${merged.updated} updated.${skipped}` });
  };

  // ------------------------------------------------------------ bodies

  const saveBody = (name: string) => {
    if (!doc) return;
    const r = bodyPart(doc, name);
    if (!r.ok) return setNotice({ kind: "error", text: `${name} not saved: ${r.error}` });
    const file = bodyPartFile(doc, name);
    download(file, formatDocument(r.doc), "application/json");
    setNotice({ kind: "info", text: `Saved ${file}: this part keeping only ${name}, as a part of its own. Open it to work on it alone.` });
  };

  // ------------------------------------------------------------ drawing

  /** New drawing: code plans the sheet from the part as rebuilt (Phase L). Ctrl+Z puts the old one back. */
  const newDrawing = async () => {
    if (!doc || !view?.measurements) return setNotice({ kind: "error", text: "The part needs to rebuild before it can be drawn." });
    try {
      const g = await kernel.port.project(doc, DEFAULT_VIEWS);
      const drawing = planDrawing(doc, view.measurements, g, { date: new Date().toISOString().slice(0, 10) });
      if (run({ type: "setDrawing", drawing }) === null) {
        setActiveSheet(null);
        setNotice({ kind: "info", text: `New drawing: ${drawing.sheets[0].format.size}, ${allViews(drawing).length} views, ${allAnnotations(drawing).length} annotations.${docDrawing ? " Ctrl+Z puts the old one back." : ""}` });
      }
    } catch (e) {
      setNotice({ kind: "error", text: `No drawing: ${(e as Error).message}` });
    }
  };

  /**
   * New assembly drawing: a sheet of the assembly (front, top, an exploded iso, the BOM, a balloon per item), added to
   * the drawing (or the drawing, when there is none), laid out and scaled to fit. The assembly is exploded first when it
   * has no explode steps yet. One undo step.
   */
  const newAssemblyDrawing = async () => {
    const asm = doc?.assembly as Assembly | undefined;
    if (!doc || !asm?.components?.length) return setNotice({ kind: "error", text: "There is no assembly to draw: put parts together on the Assembly tab first." });
    try {
      const cmds: Command[] = [];
      let withAsm: RawDocument = doc;
      // Exploded from its mates when it has no steps yet (each part's faces and edges, from the kernel).
      if (!asm.explode?.length && asm.components.length > 1) {
        const tops = new Map<string, PartTopology>();
        for (const [key, part] of Object.entries(partDocuments(doc as Record<string, unknown>, asm))) {
          if (isMeshPart(part)) continue;
          const t = await kernel.port.topology(part);
          if (t) tops.set(key, t);
        }
        const steps = autoExplode(asm, (id) => tops.get(asm.components.find((k) => k.id === id)?.part ?? ""));
        if (steps.length) {
          const next = { ...asm, explode: steps };
          cmds.push({ type: "setAssembly", assembly: next as unknown as Record<string, unknown>, label: "Explode" });
          withAsm = { ...doc, assembly: next } as RawDocument;
        }
      }
      const exploded = !!(withAsm.assembly as Assembly).explode?.length;
      const planned = planDrawing(doc, view?.measurements ?? null, null, { date: new Date().toISOString().slice(0, 10) });
      const base = docDrawing?.sheets[0] ?? planned.sheets[0];
      // The BOM's items first without masses (the balloons only need the items); the table reads them as drawn.
      const plan = planAssemblySheet(docDrawing ?? undefined, base.format, base.projection, assemblyBom(withAsm as Record<string, unknown>), exploded, typeof doc.name === "string" ? `${doc.name} assembly` : undefined, asm.components.filter((k) => k.hidden).map((k) => k.id));
      const drawing = docDrawing ? { ...docDrawing, sheets: [...docDrawing.sheets, ...plan.sheets] } : { ...planned, sheets: plan.sheets };
      if (docDrawing) for (const sh of plan.sheets) cmds.push(...sheetCommands(sh));
      else cmds.push({ type: "setDrawing", drawing });
      // Each sheet laid out at the largest scale that fits.
      const trial = { ...withAsm, drawing } as RawDocument;
      const g = await kernel.port.project(trial, viewSpecs(drawing));
      // The orthographic sheet laid out as any; the iso drawn large and centred beside the parts list.
      const [orthoSheet, isoSheet] = plan.sheets;
      const fit = fitViews(trial, { measurements: view?.measurements ?? null, geometry: g }, orthoSheet);
      if ("commands" in fit) cmds.push(...fit.commands);
      cmds.push(...heroCommands(isoSheet, g?.views.find((x) => x.id === plan.iso), (doc.assembly as Assembly).components.length ? new Set((doc.assembly as Assembly).components.map((k) => k.part)).size : 0));
      const problem = batch(cmds);
      if (problem) return setNotice({ kind: "error", text: `No assembly drawing: ${problem}` });
      const last = plan.sheets[plan.sheets.length - 1];
      setActiveSheet(last.id);
      setMode("drawing");
      setNotice({ kind: "info", text: `Assembly drawing: "${plan.sheets[0].name}" (front, top, right) and "${last.name}" (${exploded ? "exploded " : ""}iso, the BOM, ${last.annotations.length} balloon${last.annotations.length === 1 ? "" : "s"}). Ctrl+Z takes it back.` });
    } catch (e) {
      setNotice({ kind: "error", text: `No assembly drawing: ${(e as Error).message}` });
    }
  };

  /** A blank sheet in manual mode: the format and title block New drawing would choose, no views, nothing laid out for the user. */
  const blankDrawing = async () => {
    if (!doc || !view?.measurements) return setNotice({ kind: "error", text: "The part needs to rebuild before it can be drawn." });
    try {
      const g = await kernel.port.project(doc, DEFAULT_VIEWS);
      const planned = planDrawing(doc, view.measurements, g, { date: new Date().toISOString().slice(0, 10) });
      const first = planned.sheets[0];
      const drawing = { ...planned, sheets: [{ id: first.id, ...(first.name ? { name: first.name } : {}), format: first.format, projection: first.projection, ...(first.scale ? { scale: first.scale } : {}), views: [], annotations: [], manual: true }] };
      if (run({ type: "setDrawing", drawing }) === null) {
        setActiveSheet(null);
        setNotice({ kind: "info", text: `Blank sheet, ${first.format.size}, in manual mode: add views from the View Layout tab (Model View, Projected View) and they go where you click.${docDrawing ? " Ctrl+Z puts the old drawing back." : ""}` });
      }
    } catch (e) {
      setNotice({ kind: "error", text: `No drawing: ${(e as Error).message}` });
    }
  };

  /** A balloon for every cut list item without one, on the member of it its view shows most of. */
  const balloonAll = () => {
    if (!docDrawing || !sheet) return;
    const ballooned = new Set(sheet.annotations.filter((a) => a.type === "balloon" && !a.problem).map((a) => a.item));
    // An assembly view on the sheet (an exploded one first): a balloon per BOM item, on the component of it seen most.
    const sheetDoc = docDrawing.sheets.find((x) => x.id === sheet.id) ?? docDrawing.sheets[0];
    const asmViews = sheetDoc.views.filter((v) => v.source === "assembly");
    if (asmViews.length && doc) {
      const bom = assemblyBom(doc as Record<string, unknown>, geometry?.g?.assemblyParts);
      const target = asmViews.find((v) => v.exploded && v.look === "iso") ?? asmViews.find((v) => v.exploded) ?? asmViews.find((v) => v.look === "iso") ?? asmViews[0];
      const items = (bom?.items ?? []).filter((i) => !ballooned.has(i.item));
      if (!items.length) return setNotice({ kind: "info", text: "Every BOM item has a balloon." });
      const taken = new Set<string>();
      const cmds: Command[] = [];
      for (const item of items) {
        const body = [...item.bodies].sort((x, y) => visibleLength(geometry?.g ?? null, target.id, y) - visibleLength(geometry?.g ?? null, target.id, x))[0];
        const id = nextDrawingId(docDrawing, "b", taken);
        taken.add(id);
        cmds.push({ type: "setAnnotation", id, annotation: { type: "balloon" as const, view: target.id, body } });
      }
      const problem = batch(cmds);
      if (problem) setNotice({ kind: "error", text: problem });
      else setNotice({ kind: "info", text: `Ballooned ${items.length} BOM item${items.length === 1 ? "" : "s"} in ${target.id}.` });
      return;
    }
    const missing = sheet.cutList.filter((i) => !ballooned.has(i.item));
    if (!missing.length) return setNotice({ kind: "info", text: "Every cut list item has a balloon." });
    const here = docDrawing.sheets.find((x) => x.id === sheet.id) ?? docDrawing.sheets[0];
    const viewId = (here.views.find((v) => v.look === "iso") ?? here.views[0])?.id;
    if (!viewId) return setNotice({ kind: "error", text: "Add a view first." });
    const members = view?.measurements?.members ?? [];
    const taken = new Set<string>();
    const cmds: Command[] = [];
    for (const item of missing) {
      const member = [...item.members].sort((a, b) => visibleLength(geometry?.g ?? null, viewId, members.find((m) => m.id === b)?.body ?? b) - visibleLength(geometry?.g ?? null, viewId, members.find((m) => m.id === a)?.body ?? a))[0];
      const id = nextDrawingId(docDrawing, "b", taken);
      taken.add(id);
      const annotation = { type: "balloon" as const, view: viewId, member };
      cmds.push({ type: "setAnnotation", id, annotation });
    }
    const problem = batch(cmds);
    if (problem) setNotice({ kind: "error", text: problem });
    else setNotice({ kind: "info", text: `Ballooned ${missing.length} item${missing.length === 1 ? "" : "s"} in ${viewId}.` });
  };

  /** PDF: every sheet (or the one shown), a page each, the font embedded. SVG, DXF, PNG: the sheet shown. */
  const exportDrawing = async (kind: "pdf" | "svg" | "dxf" | "png", opts: ExportOptions = {}) => {
    if (!sheet || !composed) return setNotice({ kind: "error", text: "There is no drawing to export." });
    let name: string;
    let sheets = composed.sheets;
    try {
      if (kind === "pdf" && opts.sheets !== "current" && pendingViews?.size && shown) {
        setNotice({ kind: "info", text: "Projecting the other sheets for the PDF…" });
        const g = await allProjected();
        sheets = composeDrawing(shown, { measurements: view?.measurements ?? null, geometry: g })?.sheets ?? sheets;
      }
      name = await exportSheets(kind, sheets, sheets.find((x) => x.id === sheet.id) ?? sheet, opts, { base: exportBase(doc, view?.name ?? "part"), title: docDrawing?.sheets[0]?.format.title ?? view?.name ?? "drawing" }, download);
    } catch (e) {
      return setNotice({ kind: "error", text: `Could not export: ${(e as Error).message}` });
    }
    const pages = kind === "pdf" && opts.sheets !== "current" ? sheets.length : 1;
    const failing = drawingChecksNow.filter((c) => !c.ok).length;
    setNotice({ kind: "info", text: `Exported ${name}${pages > 1 ? ` (${pages} pages)` : ""}.${failing ? ` ${failing} drawing check${failing === 1 ? "" : "s"} fail${failing === 1 ? "s" : ""}: see Checks.` : ""}` });
  };

  // The drawing workspace (Phase Q wave Q2B): its toolbar, tree, sheet and panel share one state.
  const drawingWs = useDrawingWorkspace({
    projecting,
    sheetPending,
    doc,
    drawing: docDrawing,
    sheets: composed?.sheets ?? [],
    sheet,
    activeSheet,
    setActiveSheet,
    checks: drawingChecksNow,
    measurements: view?.measurements ?? null,
    d,
    batch,
    notice: (text, kind = "info") => setNotice({ kind, text }),
    ready: kernelState.phase === "ready",
    previewing: !!previewDoc,
    project: (specs) => kernel.port.project(doc ?? {}, specs),
    newDrawing: () => void newDrawing(),
    newAssemblyDrawing: (doc?.assembly as Assembly | undefined)?.components?.length ? () => void newAssemblyDrawing() : undefined,
    balloonAll,
    openAsk: (target, x, y, prompt) => openAskRef.current(target, x, y, undefined, undefined, prompt),
    kernel: kernel.port,
    geometry: geometry?.g ?? null,
    exportDrawing: (kind, opts) => void exportDrawing(kind, opts),
    docName: typeof doc?.name === "string" ? doc.name : null,
    bodies: view?.bodies.map((b) => b.name) ?? [],
    active: mode === "drawing" && !sketch,
  });

  // ------------------------------------------------------------ right-click ask

  const openAsk = (target: AskTarget, x: number, y: number, draftSketch?: SketchFeature, dropped?: { drawing: Drawing; photo?: Photo; readAs: "drawing" | "photo" }, prompt?: { text: string; submit: boolean }) => {
    if (!doc) return setNotice({ kind: "error", text: "Fix the document JSON first." });
    // The assistant works on the part as it is: an open feature session is finished first (asked).
    if (sessionRef.current) return void sessionApi.finishFirst("ask the assistant", () => setTimeout(() => openAskRef.current(target, x, y, draftSketch, dropped), 0));
    if (follow.active) return setNotice({ kind: "error", text: "Stop following the file first (the view shows the followed part, read-only)." });
    if (ask.busy) return setNotice({ kind: "error", text: "Claude Code is still working: wait for it, or Stop it in the AI window." });
    if (previewDoc && (target.kind === "face" || target.kind === "edge" || target.kind === "part")) {
      return setNotice({ kind: "error", text: "Accept or discard the open proposal first: the viewport is showing it." });
    }
    // In the sketcher the ask sees the draft, and accepting updates the draft.
    let askDoc: RawDocument = doc;
    let sketchCtx: { id: string; apply(f: SketchFeature): void } | undefined;
    if (draftSketch) {
      const f = draftSketch as unknown as Record<string, unknown>;
      const i = doc.features.findIndex((g) => g.id === draftSketch.id);
      askDoc = { ...doc, features: i >= 0 ? doc.features.map((g, k) => (k === i ? f : g)) : [...doc.features, f] };
      sketchCtx = { id: draftSketch.id, apply: (g) => sketchApply.current?.(g) };
    }
    const topo = view ? { faces: view.faces, edges: view.edges, faceOrigins: [] } : null;
    if (isDrawingTarget(target) && !validateDocument(askDoc).drawing) return setNotice({ kind: "error", text: "Make a drawing first: New drawing." });
    const op = target.kind === "feature" ? askDoc.features.find((g) => g.id === target.id)?.op : undefined;
    const kind: PacketKind = target.kind === "feature" ? featureKind(op) : target.kind;
    // From a drawing tool (Detail with AI…, a right-click entry): beside the sheet, with its prompt sent or left to finish.
    const place = x === 0 && y === 0 ? { x: Math.round(window.innerWidth * 0.62), y: 96 } : { x, y };
    const askCtx = { target, label: targetLabel(askDoc, target, topo), kind, doc: askDoc, sketch: sketchCtx, ...dropped, ...place };
    ask.open(askCtx, prompt?.text ?? "");
    if (prompt?.submit) void ask.submit(askCtx, prompt.text, false);
  };

  /**
   * A dropped drawing (PDF or image) opens the part-level ask with it attached.
   * An image may be a photo instead: it is prepared as both, with a guess the
   * user can switch. The photo already pinned under the part, dropped again,
   * just pins it again.
   */
  const openDrawing = async (file: File, x: number, y: number) => {
    if (file.size > 20 * 2 ** 20) return setNotice({ kind: "error", text: `${file.name} is over 20 MB; send a smaller drawing.` });
    setNotice({ kind: "info", text: `Reading ${file.name}…` });
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let photo: Photo | undefined;
      let readAs: "drawing" | "photo" = "drawing";
      if (file.type !== "application/pdf") {
        const { preparePhoto } = await import("../photo/prepare");
        const prepared = await preparePhoto({ name: file.name, type: file.type, bytes });
        photo = prepared.photo;
        readAs = prepared.guess;
        if (photo.sha256 === photoOf(doc)?.sha256) {
          keepPhoto(photo);
          setPhotoImage({ sha256: photo.sha256, photo });
          return setNotice({ kind: "info", text: `Pinned ${file.name} under the part again.` });
        }
        keepPhoto(photo);
      }
      // Rasterise at 200 dpi (pdf.js loads on first use), keep the text layer, measure legibility.
      const { prepareDrawing } = await import("../drawing/rasterize");
      const drawing = await prepareDrawing({ name: file.name, type: file.type, bytes });
      setNotice(null);
      openAskRef.current({ kind: "part" }, x, y, undefined, { drawing, photo, readAs });
    } catch (e) {
      setNotice({ kind: "error", text: `Could not open ${file.name}: ${(e as Error).message}` });
    }
  };
  const openAskRef = useRef(openAsk);
  openAskRef.current = openAsk;
  /** The last thing right-clicked in the view, with where (and the face beside an edge): the smart selections start from it. */
  const rightClicked = useRef<PickTarget | null>(null);
  const onContext = useCallback((target: PickTarget | null, x: number, y: number, sketchHit?: string) => {
    // A sketch drawn in the view, right-clicked: its menu (Edit, Show or Hide...), as in the tree.
    if (sketchHit) {
      rightClicked.current = null;
      return contextMenuRef.current({ kind: "feature", id: sketchHit }, x, y);
    }
    rightClicked.current = target;
    // Empty space: the menu for the whole part.
    if (!target) return contextMenuRef.current({ kind: "part" }, x, y);
    // Select what was right-clicked, the usual CAD way: its menu acts on it, and it stays outlined while an ask is open.
    // An edge, vertex or plane keeps a selection it is already part of (Fillet the selected edges); a face's entries act
    // on that one face at the point clicked (Sketch on this face, Hole here), so a face is always selected alone, here.
    setSelection((sel) => (target.kind !== "face" && isSelected(sel, target) ? sel : only(target)));
    // A sketch's entity: its sketch's menu.
    if (target.kind === "sketch") return contextMenuRef.current({ kind: "feature", id: target.pick.sketch }, x, y);
    contextMenuRef.current(
      target.kind === "datum" ? { kind: "datum", id: target.id } : target.kind === "vertex" ? { kind: "vertex", edge: target.edge, at: target.at } : { kind: target.kind, index: target.index },
      x,
      y,
    );
  }, []);

  // A plain click selects one face or edge; Ctrl- or Shift-click adds one, or takes it out again.
  // While measuring, a click adds to what is measured without Ctrl, and a third starts again.
  // In a feature session a click goes into the panel's active selection field instead (no Ctrl needed: again takes it out).
  const onPick = useCallback((target: PickTarget | null, additive: boolean) => {
    if (sessionRef.current && !measuringRef.current) {
      if (!target) return;
      setSessionClick((sel) => pickInto(sel, target, additive));
      const r = pickRouter.current ? pickRouter.current.pick(target) : "none";
      if (r === "none") setNotice({ kind: "info", text: `${sessionRef.current.id} has no field to pick into now: change it in the panel, then OK (Enter) or Cancel (Esc).` });
      return;
    }
    // The Bodies filter: a click picks the whole body of the face clicked.
    const v = viewRef.current;
    const bodyFaces = filterRef.current.has("bodies") && target?.kind === "face" && v ? facesOfBody(v, target.index) : [];
    setSelection((sel) => (measuringRef.current ? measurePick(sel, target) : bodyFaces.length ? pickBody(sel, target, additive, bodyFaces) : pickInto(sel, target, additive)));
  }, []);
  /** A box over the view: in a session, what it took goes into the active field; else the selection. */
  const onBox = (sel: Selection, additive: boolean) => {
    if (sessionRef.current) {
      const targets: PickTarget[] = [
        ...sel.faces.map((index): PickTarget => ({ kind: "face", index, point: [0, 0, 0] })),
        ...sel.edges.map((index): PickTarget => ({ kind: "edge", index, point: [0, 0, 0] })),
        ...(sel.vertices ?? []).map((v): PickTarget => ({ kind: "vertex", edge: v.edge, at: v.at, point: [0, 0, 0] })),
      ];
      if (targets.length) pickRouter.current?.box(targets);
      return;
    }
    setSelection((prev) => mergeBox(prev, sel, additive));
  };

  /** The smart selections (on an edge: its tangency chain, its loop, its face's edges; on a face: its tangent faces, a loop's edges), into the session's field or the selection. */
  const smartSelect = (kind: "tangency" | "loop" | "faceEdges" | "tangentFaces" | "faceLoop", target: PickTarget) => {
    const v = sessionRef.current ? pickView : view;
    if (!v || (target.kind !== "edge" && target.kind !== "face")) return;
    const edges = (list: number[]): PickTarget[] => list.map((index) => ({ kind: "edge", index, point: v.edges[index]?.mid ?? [0, 0, 0] }));
    const t = target.kind === "edge" && kind !== "tangentFaces" && kind !== "faceLoop" ? target : null;
    const f = target.kind === "face" ? target : null;
    const picked: PickTarget[] =
      t && kind === "tangency"
        ? edges(tangencyChain(v, t.index))
        : t && kind === "loop"
          ? edges(loopOf(v, t.index, t.face))
          : t && kind === "faceEdges"
            ? edges(faceEdgesOf(v, t.index, t.face))
            : f && kind === "tangentFaces"
              ? tangentFaces(v, f.index).map((index): PickTarget => ({ kind: "face", index, point: v.faces[index]?.centroid ?? [0, 0, 0] }))
              : f && kind === "faceLoop"
                ? edges(faceLoopNear(v, f.index, f.point))
                : [];
    takeSmart(picked);
  };
  /** What a smart selection found: into the session's active field, or as the selection. */
  const takeSmart = (picked: PickTarget[]) => {
    if (!picked.length) return;
    if (sessionRef.current) {
      const r = pickRouter.current ? pickRouter.current.box(picked) : "none";
      if (r === "none") setNotice({ kind: "info", text: "Make a field active in the panel first: the edges or faces go into it." });
      return;
    }
    setSelection({ faces: picked.flatMap((p) => (p.kind === "face" ? [p.index] : [])), edges: picked.flatMap((p) => (p.kind === "edge" ? [p.index] : [])) });
    setNotice({ kind: "info", text: `Selected ${picked.length} ${picked[0].kind === "face" ? "face" : "edge"}${picked.length === 1 ? "" : "s"}.` });
  };
  /**
   * The smart selections as commands (the palette, or a key bound in
   * Settings): grown from what is selected, or, in a session, from what the
   * active field holds.
   */
  const smartCommand = (kind: "tangency" | "loop" | "faceEdges" | "tangentFaces") => {
    const v = sessionRef.current ? pickView : view;
    if (!v) return;
    const held = sessionRef.current ? (activeField?.items ?? []) : null;
    const edges = held ? held.flatMap((t) => (t.kind === "edge" ? [t.index] : [])) : selection.edges;
    const faces = held ? held.flatMap((t) => (t.kind === "face" ? [t.index] : [])) : selection.faces;
    const asEdges = (list: number[]): PickTarget[] => [...new Set(list)].map((index) => ({ kind: "edge", index, point: v.edges[index]?.mid ?? [0, 0, 0] }));
    if (kind === "tangency" || kind === "loop") {
      if (!edges.length) return setNotice({ kind: "info", text: kind === "tangency" ? "Select an edge first: its tangency chain is selected." : "Select an edge first: the loop it is in is selected." });
      return takeSmart(asEdges(kind === "tangency" ? edges.flatMap((e) => tangencyChain(v, e)) : loopOf(v, edges[0])));
    }
    if (!faces.length) return setNotice({ kind: "info", text: kind === "faceEdges" ? "Select a face first: its edges are selected." : "Select a face first: the faces tangent to it are selected." });
    if (kind === "faceEdges") return takeSmart(asEdges(faces.flatMap((f) => faceLoops(v, f).flat())));
    takeSmart([...new Set(faces.flatMap((f) => tangentFaces(v, f)))].map((index): PickTarget => ({ kind: "face", index, point: v.faces[index]?.centroid ?? [0, 0, 0] })));
  };
  const SMART_COMMANDS = { "select.tangency": "tangency", "select.loop": "loop", "select.faceEdges": "faceEdges", "select.tangentFaces": "tangentFaces" } as const;
  /** The smart selection entries of a right-click on an edge or a face. */
  const smartEntries = (target: PickTarget): MenuEntry[] => {
    if (target.kind === "edge") {
      const v = sessionRef.current ? pickView : view;
      const c = v ? convexity(v, target.index) : "smooth";
      return [
        { label: "Select tangency chain", icon: "tangentChain", hint: "This edge and the edges that run on smoothly from it", onClick: () => smartSelect("tangency", target), testId: "ctx-select-tangency" },
        { label: "Select loop", icon: "edgeLoop", hint: "The boundary loop it is in, on the face beside it under the pointer", onClick: () => smartSelect("loop", target), testId: "ctx-select-loop" },
        { label: "Select the face's edges", icon: "faceEdges", hint: `Every edge of the face beside it (this edge is ${c === "smooth" ? "smooth" : c === "convex" ? "an outside corner" : "an inside corner"})`, onClick: () => smartSelect("faceEdges", target), testId: "ctx-select-face-edges" },
      ];
    }
    if (target.kind === "face") {
      return [
        { label: "Select tangent faces", icon: "tangentFaces", hint: "This face and the faces that run on smoothly from it", onClick: () => smartSelect("tangentFaces", target), testId: "ctx-select-tangent-faces" },
        { label: "Select the loop's edges", icon: "edgeLoop", hint: "The edges of the face's loop nearest the pointer (its outline, or a hole's edge)", onClick: () => smartSelect("faceLoop", target), testId: "ctx-select-face-loop" },
      ];
    }
    return [];
  };

  // Escape clears the selection; Ctrl+Shift+Z redoes too (Ctrl+Y is the usual one). Every other key is a command below.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sketch || e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      // A feature session: Ctrl+Enter is OK anywhere; out of the fields, Esc is Cancel and Tab goes to the next selection field.
      if (sessionRef.current && e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        sessionApi.ok();
        return;
      }
      // The question asked before finishing the session: Esc is "Back to it" (nothing is lost).
      if (sessionRef.current && e.key === "Escape" && sessionApi.guard) {
        e.preventDefault();
        sessionApi.answer("back");
        return;
      }
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return;
      // Esc in a menu, a box or a dialog (the palette, a file's dialog) closes that, not the session.
      if (sessionRef.current && e.key === "Escape" && !document.querySelector(".context-menu, .value-box, .session-guard, .modal-backdrop, [role='dialog']")) {
        e.preventDefault();
        sessionApi.cancel();
        return;
      }
      if (sessionRef.current && e.key === "Tab" && !t.closest(".properties")) {
        e.preventDefault();
        pickRouter.current?.next(e.shiftKey);
        return;
      }
      if (e.key === "Escape") {
        setSelection(EMPTY_SELECTION);
        setDimsOf(null);
      }
      else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        d.redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [d, sketch]);

  // ------------------------------------------------------------ commands

  /** The features picked in the tree (Ctrl- and Shift-clicks): a new folder takes them, a pattern repeats them all. */
  const [treePicked, setTreePicked] = useState<string[]>([]);
  /**
   * What the model tools (src/ui/model/tools) read and do: the document, the
   * last rebuild, the selection, and the app's actions. Built on every render,
   * so a tool always sees the current state.
   */
  const toolCtx: ToolCtx = makeToolCtx(
    // Rolled back, the tools see the part as it is shown: the features above the bar (the latest sketch there, its bodies).
    { doc, view, selection, selected, picked: treePicked, resolved: bar < features.length ? resolved.slice(0, bar) : resolved, features: bar < features.length ? features.slice(0, bar) : features, library, memory: sessionApi.memory },
    {
      run,
      create,
      draft: draftFeature,
      replace: (next, select) =>
        void sessionApi.finishFirst(
          "go on",
          () => {
            d.replaceDoc(next);
            if (select) {
              setSelectedFeature(select);
              setRightTab("properties");
            }
            setNotice(null);
          },
          true,
        ),
      notice: (text, kind = "error") => setNotice({ kind, text }),
      clearNotice: () => setNotice(null),
      startSketch: (plane) => void sessionApi.finishFirst("start the sketch", () => startSketch(plane), true),
      setSelection,
      selectFeature: setSelectedFeature,
      setRightTab,
      evaluate: (panel: EvaluatePanel) => openEvaluate(panel),
      files: files.tool,
      members: (init) => openMembers(init ?? {}),
      frameLayout: () => setLayoutOpen(true),
      stair: () => setStairOpen(true),
      wallFrame: () => setWallOpen(true),
    },
  );
  /** The newest ToolCtx, for menu entries run at the click (after the right-click's selection has landed). */
  const toolCtxRef = useRef(toolCtx);
  toolCtxRef.current = toolCtx;
  /** The last tool run, for Enter. */
  const lastTool = useRef<string | null>(null);
  /** Runs a model tool by command id: the toolbar, the shortcut bar, its key, Enter and right-click menus all come here. */
  const runTool = (id: string) => {
    const t = toolById(id);
    if (!t) return;
    // Another tool: the Member command's group is dropped first (the Member tool itself just brings it up).
    if (memberCmd && id !== "tool.member") cancelMembers();
    const why = t.disabled?.(toolCtx);
    if (why) return setNotice({ kind: "info", text: why });
    lastTool.current = id;
    t.run(toolCtx);
  };
  sessionRunTool.current = (id) => runToolRef.current(id);
  /** One choice in a tool's own dropdown (Sketch ▾ → Top): Enter repeats that tool. */
  const runToolItem = (t: ToolDef, item: ToolItem) => {
    lastTool.current = t.id;
    item.run(toolCtx);
  };
  // ------------------------------------------------------------ right-click menus

  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  /** The appearance picker, open on the part, bodies or features, where it was asked for. */
  const [look, setLook] = useState<{ targets: LookTarget[]; x: number; y: number } | null>(null);
  const openLook = (target: LookTarget | LookTarget[], x: number, y: number) => setLook({ targets: Array.isArray(target) ? target : [target], x, y });
  // Read at the click, not when the menu opened: the right-click's own selection has landed by then.
  const runToolRef = useRef(runTool);
  runToolRef.current = runTool;
  const viewCommands = useRef<((id: string, at?: { x: number; y: number }) => void) | null>(null);
  const toggleBody = (name: string) =>
    setHiddenBodies((h) => {
      const next = new Set(h);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const renameFeature = (id: string) => {
    setSelectedFeature(id);
    setRightTab("properties");
    setTimeout(() => (document.querySelector('[data-testid="prop-id"]') as HTMLInputElement | null)?.select(), 0);
  };

  /**
   * The right-click menu, as CAD users expect one on everything: what can be
   * done to the thing under the pointer, then "Ask AI…", which opens the ask
   * panel about it.
   */
  const contextMenu = (target: MenuTarget, x: number, y: number) => {
    if (!doc) return setNotice({ kind: "error", text: "Fix the document JSON first." });
    /** The right-click in the view this menu is for, when it is (smart selections start from it). */
    const clicked = rightClicked.current && (target.kind === "face" || target.kind === "edge") && rightClicked.current.kind === target.kind && "index" in rightClicked.current && rightClicked.current.index === target.index ? rightClicked.current : null;
    // In a session, a right-click in the view is about the session: OK, Cancel, and the smart selections into its field.
    const s = sessionRef.current;
    if (s && (target.kind === "face" || target.kind === "edge" || target.kind === "vertex" || target.kind === "part")) {
      const fit: MenuEntry = { label: "Zoom to fit", icon: "fit", shortcut: keyFor("view.fit", prefs) ?? undefined, onClick: () => viewCommands.current?.("view.fit"), testId: "ctx-view.fit" };
      setMenu({
        x,
        y,
        title: sessionLabel(s),
        items: [
          { label: "OK", icon: "check", shortcut: "Enter", onClick: () => sessionApi.ok(), testId: "ctx-session-ok" },
          { label: "Cancel", icon: "x", shortcut: "Esc", onClick: () => sessionApi.cancel(), testId: "ctx-session-cancel" },
          "sep",
          ...(clicked ? smartEntries(clicked) : []),
          ...(target.kind !== "part" ? (["sep", { label: "Select other…", icon: "select", onClick: () => viewCommands.current?.("view.selectOther", { x, y }), testId: "ctx-select-other" }] as MenuEntry[]) : []),
          fit,
        ],
      });
      return;
    }
    // Ask AI… about it: a reference feature as the feature it is, a default plane or the origin as part of the whole part, a vertex as its edge.
    const askTarget: AskTarget =
      target.kind === "datum"
        ? doc.features.some((g) => g.id === target.id)
          ? { kind: "feature", id: target.id }
          : { kind: "part" }
        : target.kind === "vertex"
          ? { kind: "edge", index: target.edge }
          : target;
    const ask = askEntry(() => openAskRef.current(askTarget, x, y));
    /** The registry's tools for what was right-clicked (contextOn, and each tool's own entries), each run at the click. */
    const toolsFor = (on: ContextTarget): MenuEntry[] => [
      ...(on.kind === "face" || on.kind === "edge" || on.kind === "part" ? contextTools(on.kind) : [])
        .filter((t) => !t.contextWhen || t.contextWhen(toolCtx, on))
        .map((t): MenuEntry => {
          const why = t.disabled?.(toolCtx);
          return {
            label: t.contextLabel ?? t.label,
            icon: t.icon,
            hint: why,
            disabled: !!why,
            shortcut: keyFor(t.id, prefs) ?? undefined,
            onClick: () => runToolRef.current(t.id),
            testId: t.contextTestId ?? `ctx-${t.id}`,
          };
        }),
      ...contextEntries(toolCtx, on).map(
        ({ tool, item }): MenuEntry => ({
          label: item.label,
          icon: item.icon ?? tool.icon,
          hint: item.hint,
          disabled: item.disabled,
          onClick: () => {
            lastTool.current = tool.id;
            item.run(toolCtxRef.current);
          },
          testId: item.testId,
        }),
      ),
    ];
    /** Show or hide a reference (its eye), and the planes' own entries. */
    const datumItems = (id: string): MenuEntry[] => {
      const open = eyeOpen(id, datumView);
      const kind = Object.hasOwn(DEFAULT_DATUMS, id) ? DEFAULT_DATUMS[id].kind : DATUM_OPS[String(features.find((g) => g.id === id)?.op)];
      return [
        ...toolsFor({ kind: "datum", id }),
        { label: open ? "Hide" : "Show", icon: open ? "eyeOff" : "eye", onClick: () => setDatumView(setShown(datumView, id, !open)), testId: "ctx-datum-toggle" },
        ...(kind === "plane" ? [viewCmd("view.normal", "Normal to", "front")] : []),
      ];
    };
    const viewCmd = (id: string, label: string, icon: IconName): MenuEntry => ({ label, icon, shortcut: keyFor(id, prefs) ?? undefined, onClick: () => viewCommands.current?.(id), testId: `ctx-${id}` });
    /** Every face and edge under the right-click, nearest first: pick one hidden behind another (Alt+click steps to the next too). */
    const selectOther: MenuEntry = { label: "Select other…", icon: "select", hint: "Every face and edge under the pointer, nearest first; Alt+click picks the face behind", onClick: () => viewCommands.current?.("view.selectOther", { x, y }), testId: "ctx-select-other" };
    const featureItems = (id: string): MenuEntry[] => {
      const f = features.find((g) => g.id === id);
      if (!f) return [];
      const op = String(f.op);
      const suppressed = f.suppressed === true;
      const sketchId = op === "sketch" ? id : (op === "extrude" || op === "cut") && typeof f.sketch === "string" ? f.sketch : (UI_OPS[op]?.sketchOf?.(f) ?? null);
      return [
        {
          label: "Edit feature",
          icon: OP_ICON[op] ?? "sketch",
          hint: "Open it with OK and Cancel: changes preview live, OK keeps them as one undo step",
          onClick: () => editFeature(id),
          testId: "ctx-edit-feature",
        },
        ...(sketchId ? [{ label: "Edit sketch", icon: "sketch", onClick: () => editSketch(sketchId), testId: "ctx-edit-sketch" } as MenuEntry] : []),
        // Show or hide the sketch (its own, or the one this feature is made from).
        ...(sketchId
          ? [
              (sketchEye(sketchId)
                ? { label: op === "sketch" ? "Hide" : `Hide ${sketchId}`, icon: "eyeOff", onClick: () => showSketch(sketchId, false), testId: "ctx-hide-sketch" }
                : { label: op === "sketch" ? "Show" : `Show ${sketchId}`, icon: "eye", onClick: () => showSketch(sketchId, true), testId: "ctx-show-sketch" }) as MenuEntry,
            ]
          : []),
        ...(op === "sketch" ? [{ label: "Export DXF", icon: "dxfExport", hint: "The sketch in its own plane, mm: profile, construction and points on their layers", onClick: () => files.exportSketchById(id), testId: "ctx-export-dxf" } as MenuEntry] : []),
        { label: suppressed ? "Unsuppress" : "Suppress", icon: suppressed ? "eye" : "suppress", onClick: () => run({ type: "suppressFeature", id, suppressed: !suppressed }), testId: "ctx-suppress" },
        { label: "Rename…", icon: "note", onClick: () => renameFeature(id), testId: "ctx-rename" },
        { label: f.note ? "Edit note…" : "Add note…", icon: "note", hint: "A short comment, kept in the document and shown in the tree's tooltip", onClick: () => requestTree("note", id), testId: "ctx-note" },
        ...(colourable(op) ? [{ label: "Appearance…", icon: "appearance", hint: "The colour, finish and opacity of the faces it makes", onClick: () => openLook({ kind: "feature", feature: id }, x, y), testId: "ctx-appearance" } as MenuEntry] : []),
        "sep",
        ...treeItems(id),
        ...(op !== "sketch" ? [{ label: "Show dimensions", icon: "dimension", onClick: () => showDimensions(id), testId: "ctx-show-dimensions" } as MenuEntry] : []),
        "sep",
        { label: "Roll back to here", icon: "rollback", hint: "The rollback bar goes just above this feature: it and those after it are not built; new features go in there", onClick: () => rollTo(features.findIndex((g) => g.id === id)), testId: "ctx-rollback-here" },
        ...(rolledCount > 0
          ? [
              { label: "Roll to previous", icon: "up", onClick: rollPrevious, testId: "ctx-rollback-previous" } as MenuEntry,
              { label: "Roll to end", icon: "down", onClick: rollEnd, testId: "ctx-rollback-end" } as MenuEntry,
            ]
          : []),
        "sep",
        {
          label: "Delete",
          icon: "trash",
          shortcut: keyFor("delete", prefs) ?? undefined,
          onClick: () => {
            if (!run({ type: "deleteFeature", id }) && selectedFeature === id) setSelectedFeature(null);
          },
          testId: "ctx-delete",
        },
      ];
    };
    const topo = view ? { faces: view.faces, edges: view.edges, faceOrigins: [] } : null;
    let title = targetLabel(doc, askTarget, topo);
    let items: MenuEntry[] = [];
    switch (target.kind) {
      case "datum":
        title = describeDatum(target.id, view?.datums ?? {});
        items = [...datumItems(target.id), ...(doc.features.some((g) => g.id === target.id) ? ["sep" as const, ...featureItems(target.id)] : [])];
        break;
      case "vertex":
        title = "Vertex";
        items = [...toolsFor(target), "sep", selectOther, viewCmd("view.fit", "Zoom to fit", "fit")];
        break;
      case "feature":
      case "failed": {
        items = featureItems(target.id);
        if (target.kind === "failed") title = `${target.id} failed`;
        // A plane, axis or point feature: as on the view, with its eye; picked, so its entries act on it.
        const op = String(features.find((g) => g.id === target.id)?.op);
        if (target.kind === "feature" && Object.hasOwn(DATUM_OPS, op)) {
          setSelection({ faces: [], edges: [], datums: [target.id] });
          items = [...datumItems(target.id), "sep", ...items];
        }
        break;
      }
      case "face": {
        const f = view?.faces[target.index];
        const flat = f?.type === "plane";
        items = [
          ...toolsFor({ kind: "face", index: target.index }),
          "sep",
          ...madeByItems(f?.createdBy, f?.modifiedBy),
          "sep",
          ...(clicked ? smartEntries(clicked) : []),
          "sep",
          selectOther,
          ...(flat ? [viewCmd("view.normal", "Normal to", "front")] : []),
          viewCmd("view.fit", "Zoom to fit", "fit"),
          ...(f?.body && (view?.bodies.length ?? 0) > 1 ? [{ label: `Hide ${f.body}`, icon: "eyeOff", onClick: () => toggleBody(f.body!), testId: "ctx-hide-body" } as MenuEntry] : []),
          "sep",
          { heading: "Appearance" },
          ...(f?.createdBy && colourable(features.find((g) => g.id === f.createdBy)?.op) ? [{ label: `Faces of ${f.createdBy}…`, icon: "appearance", hint: "The faces this feature makes", onClick: () => openLook({ kind: "feature", feature: f.createdBy! }, x, y), testId: "ctx-look-feature" } as MenuEntry] : []),
          ...(f?.body && (view?.bodies.length ?? 0) > 1 ? [{ label: `Body ${f.body}…`, icon: "appearance", onClick: () => openLook({ kind: "body", body: f.body! }, x, y), testId: "ctx-look-body" } as MenuEntry] : []),
          { label: "Whole part…", icon: "appearance", onClick: () => openLook({ kind: "part" }, x, y), testId: "ctx-look-part" },
        ];
        break;
      }
      case "edge": {
        const e = view?.edges[target.index];
        items = [...toolsFor({ kind: "edge", index: target.index }), "sep", ...madeByItems(e?.createdBy, e?.modifiedBy), "sep", ...(clicked ? smartEntries(clicked) : []), "sep", selectOther, viewCmd("view.fit", "Zoom to fit", "fit")];
        break;
      }
      case "part":
        title = "Part";
        items = [
          { heading: "Sketch on" },
          ...PLANES.map(([name, plane]): MenuEntry => ({ label: name, icon: "sketch", onClick: () => startSketch(plane), testId: `ctx-sketch-${name.split(" ")[0].toLowerCase()}` })),
          ...features
            .filter((g) => g.op === "plane")
            .map((g): MenuEntry => ({ label: String(g.id), icon: "plane", onClick: () => startSketch(onPlane(String(g.id))), testId: `ctx-sketch-${String(g.id)}` })),
          "sep",
          ...toolsFor({ kind: "part" }),
          "sep",
          viewCmd("view.fit", "Zoom to fit", "fit"),
          viewCmd("view.iso", "Isometric", "iso"),
          viewCmd("view.top", "Top", "top"),
          viewCmd("view.front", "Front", "front"),
          viewCmd("view.right", "Right", "right"),
          ...(hiddenBodies.size ? [{ label: "Show all bodies", icon: "eye", onClick: () => setHiddenBodies(new Set()), testId: "ctx-show-bodies" } as MenuEntry] : []),
          { label: "Part appearance…", icon: "appearance", hint: "The part's colour, finish and opacity", onClick: () => openLook({ kind: "part" }, x, y), testId: "ctx-look-part" },
          ...(rolledCount > 0 ? ["sep" as const, { label: "Roll to end", icon: "rollback", onClick: rollEnd, testId: "ctx-rollback-end" } as MenuEntry] : []),
          "sep",
          { label: "Undo", icon: "undo", shortcut: keyFor("undo", prefs) ?? undefined, disabled: !d.canUndo, onClick: d.undo },
        ];
        break;
      case "parameter":
        items = [{ label: "Delete parameter", icon: "trash", onClick: () => run({ type: "deleteParameter", name: target.name }), testId: "ctx-delete-parameter" }];
        break;
      case "body": {
        const b = view?.bodies.find((x) => x.name === target.name);
        const hidden = hiddenBodies.has(target.name);
        items = [
          { label: hidden ? "Show" : "Hide", icon: hidden ? "eye" : "eyeOff", onClick: () => toggleBody(target.name), testId: "ctx-toggle-body" },
          ...(b ? [{ label: "Select its faces", icon: "select", onClick: () => setSelection({ faces: Array.from({ length: b.faces[1] - b.faces[0] }, (_, i) => b.faces[0] + i), edges: [] }) } as MenuEntry] : []),
          { label: "Appearance…", icon: "appearance", hint: "Its colour, finish and opacity", onClick: () => openLook({ kind: "body", body: target.name }, x, y), testId: "ctx-look-body" },
          { label: "Export as STEP…", icon: "export", onClick: () => openExportBodies([target.name]), testId: "ctx-export-body" },
          { label: "Save as a part…", icon: "save", onClick: () => saveBody(target.name), testId: "ctx-save-body" },
          { label: "Delete body", icon: "deleteBody", disabled: (view?.bodies.length ?? 0) < 2, onClick: () => deleteBody(toolCtx, target.name), testId: "ctx-delete-body" },
        ];
        break;
      }
      case "view":
        items = [{ label: "Delete view", icon: "trash", onClick: () => run({ type: "setView", id: target.id, view: null }), testId: "ctx-delete-view" }];
        break;
      case "annotation":
        items = [{ label: "Delete", icon: "trash", onClick: () => run({ type: "setAnnotation", id: target.id, annotation: null }), testId: "ctx-delete-annotation" }];
        break;
      case "drawing":
        title = "Drawing";
        items = [
          { label: "Balloon every item", icon: "balloon", disabled: !sheet, onClick: balloonAll },
          { label: "Export PDF", icon: "export", disabled: !sheet, onClick: () => void exportDrawing("pdf") },
        ];
        break;
    }
    // In a session, what a menu does waits for the session to be finished (OK or Cancel, asked first).
    const held = (list: MenuEntry[]): MenuEntry[] => (s ? list.map((e) => (typeof e === "object" && "onClick" in e ? { ...e, onClick: () => void sessionApi.finishFirst(e.label.toLowerCase().replace(/…$/, ""), e.onClick) } : e)) : list);
    setMenu({ x, y, title, items: held([...items, "sep", ask]) });
  };
  /** A default plane or the origin right-clicked in the tree: picked (so its entries act on it), then its menu. */
  const datumMenu = (id: string, x: number, y: number) => {
    setSelection((sel) => ((sel.datums ?? []).includes(id) ? sel : { faces: [], edges: [], datums: [id] }));
    contextMenuRef.current({ kind: "datum", id }, x, y);
  };
  const contextMenuRef = useRef(contextMenu);
  contextMenuRef.current = contextMenu;
  /** Right-click on the rollback bar. */
  const rollbackMenu = (x: number, y: number) =>
    setMenu({
      x,
      y,
      title: "Rollback bar",
      items: [
        { label: "Roll to previous", icon: "up", disabled: bar === 0, onClick: rollPrevious, testId: "ctx-rollback-previous" },
        { label: "Roll forward", icon: "down", disabled: rolledCount === 0, onClick: rollNext, testId: "ctx-rollback-next" },
        { label: "Roll to end", icon: "rollback", disabled: rolledCount === 0, onClick: rollEnd, testId: "ctx-rollback-end" },
      ],
    });

  // ------------------------------------------------------------ Phase P wave 3A: a forgiving history
  // What's wrong (every error and warning with one-click fixes), the smarter tree (folders, copy and paste, notes,
  // inline rename, a feature's faces lit up on hover, Show in tree), the parameters manager, the undo history list.
  const [whatsWrongOpen, setWhatsWrongOpen] = useState(false);
  /** The What's wrong row shown (its feature lit in the tree, its ghost in the view). */
  const [shownProblem, setShownProblem] = useState<string | null>(null);
  const [treeRequest, setTreeRequest] = useState<TreeRequest | null>(null);
  /** The sketches a feature uses (hidden once used, unless shown). */
  const usedSketchIds = useMemo(() => usedSketches(features), [features]);
  /** Drawn whatever their eye says: a sketch selected in the tree, and the sketches of the feature open in a session. */
  const keepSketches = [selectedFeature ?? "", ...treePicked, ...sketchesOf(features.find((g) => g.id === session?.id) ?? (session?.pending as Record<string, unknown> | undefined), features)].filter(Boolean);
  const keepKey = keepSketches.join("|");
  /** The sketches the view does not draw (nor picks, nor offers the sketcher to reference). */
  const hiddenSketchIds = useMemo(() => hiddenSketches(features, keepSketches), [features, keepKey]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Is the sketch's eye open? */
  const sketchEye = (id: string) => sketchShown(features.find((g) => g.id === id) ?? {}, usedSketchIds);
  /** Shows or hides a sketch: kept in the document (one undo step). */
  const showSketch = (id: string, show: boolean) => run({ type: "updateFeature", id, patch: showSketchPatch(features, id, show) });
  /** What Ctrl+C copied in the tree: it stays until the next copy. */
  const clip = useRef<Clip | null>(null);
  const [hoverFeature, setHoverFeature] = useState<string | null>(null);
  const [pmOpen, setPmOpen] = useState(false);
  const [nameParam, setNameParam] = useState<{ x: number; y: number; field: ValueField; suggested: string } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** A re-pick in progress: the feature and where its reference was (the ring stays while its session is open). */
  const [repick, setRepick] = useState<{ feature: string; at: Vec3; label: string } | null>(null);
  /** A request to the tree (rename in place, a note, show a feature). */
  const requestTree = (kind: TreeRequest["kind"], id: string) => setTreeRequest((r) => ({ kind, id, n: (r?.n ?? 0) + 1 }));
  const treeItems = (id: string): MenuEntry[] => {
    const i = features.findIndex((g) => g.id === id);
    const many = treePicked.length > 1 && treePicked.includes(id) ? treePicked : [id];
    return [
      { label: "Move up", icon: "up", disabled: i <= 0, onClick: () => run({ type: "reorderFeature", id, index: i - 1 }), testId: "ctx-move-up" },
      { label: "Move down", icon: "down", disabled: i >= features.length - 1, onClick: () => run({ type: "reorderFeature", id, index: i + 1 }), testId: "ctx-move-down" },
      { label: "Move to end", icon: "moveEnd", disabled: i >= features.length - 1, hint: "To the end of the history, if nothing after it uses it", onClick: () => run({ type: "reorderFeature", id, index: features.length - 1, folder: null }), testId: "ctx-move-end" },
      "sep",
      { label: many.length > 1 ? `Copy ${many.length} features` : "Copy", icon: "copy", shortcut: "Ctrl+C", onClick: () => copyTree(many), testId: "ctx-copy" },
      { label: "Paste", icon: "paste", shortcut: "Ctrl+V", disabled: !clip.current, hint: "Onto the face selected in the view (a hole, cut or boss goes on it), else where it was copied from", onClick: () => pasteTree(), testId: "ctx-paste" },
      { label: "Duplicate", icon: "duplicate", onClick: () => duplicateFeature(id), testId: "ctx-duplicate" },
      { label: many.length > 1 ? `New folder from ${many.length} features` : "New folder", icon: "folderPlus", hint: "Group the picked features (Ctrl- or Shift-click them in the tree; they must be next to each other)", onClick: () => newFolder(many), testId: "ctx-new-folder" },
      ...(op_(id) !== "sketch" ? [{ label: "Select its faces", icon: "select", disabled: !view?.faces.some((x) => x.createdBy === id), onClick: () => selectFacesOf(id), testId: "ctx-select-faces-of" } as MenuEntry] : []),
    ];
  };
  const op_ = (id: string) => String(features.find((g) => g.id === id)?.op);
  /** The faces a feature made, selected in the view. */
  const selectFacesOf = (id: string) => {
    if (!view) return;
    const faces = view.faces.filter((x) => x.createdBy === id).map((x) => x.index);
    if (!faces.length) return setNotice({ kind: "info", text: `${id} made no faces of the part as it is now (later features may have removed them).` });
    setSelection({ faces, edges: [] });
    setNotice({ kind: "info", text: `${faces.length} face${faces.length === 1 ? "" : "s"} made by ${id} selected.` });
  };
  /** The face's or edge's maker, its entries: Show in tree, Select the faces it made. */
  const madeByItems = (made: string | undefined, changed: string[] | undefined): MenuEntry[] =>
    made && features.some((g) => g.id === made)
      ? [
          { heading: `Made by ${made}${changed?.length ? `, changed by ${changed.join(", ")}` : ""}` },
          {
            label: `Show ${made} in tree`,
            icon: OP_ICON[op_(made)] ?? "sketch",
            onClick: () => {
              setSelectedFeature(made);
              requestTree("reveal", made);
            },
            testId: "ctx-show-in-tree",
          },
          { label: `Select the faces ${made} made`, icon: "select", onClick: () => selectFacesOf(made), testId: "ctx-select-faces-of" },
        ]
      : [];
  const copyTree = (ids: string[]) => {
    if (!doc) return;
    const c = copyFeatures(doc, ids);
    if (typeof c === "string") return setNotice({ kind: "error", text: c });
    clip.current = c;
    const more = c.features.length - c.picked.length;
    setNotice({ kind: "info", text: `Copied ${c.picked.join(", ")}${more ? ` (with ${c.features.filter((f) => !c.picked.includes(String(f.id))).map((f) => f.id).join(", ")})` : ""}. Select a face and press Ctrl+V to put it there, or Ctrl+V to put a copy where it was.` });
  };
  const pasteTree = (opts: { index?: number; here?: boolean } = {}) => {
    if (!doc) return;
    const c = clip.current;
    if (!c) return setNotice({ kind: "info", text: "Nothing copied yet: select features in the tree and press Ctrl+C." });
    let onto: { face: FaceSelector } | undefined;
    if (!opts.here && selection.faces.length === 1 && view) {
      const s = faceSelectorFor(view.faces, selection.faces[0]);
      if (!s.ok) return setNotice({ kind: "error", text: `Can't paste onto that face: ${s.error}` });
      if (s.selector.type !== "planar") return setNotice({ kind: "error", text: "Paste onto a flat face: a hole or a sketch stands on a plane." });
      onto = { face: s.selector };
    }
    const p = pasteFeatures(doc, c, onto);
    // A hole pasted onto a face goes where the face was clicked (its other centres keep their spacing to the first).
    const clickedAt = selection.point;
    const face = onto && view ? view.faces[selection.faces[0]] : undefined;
    if (onto && clickedAt && face) {
      const raw = clickedCentre(face, clickedAt, undefined);
      // A click is as precise as a pixel: the centre is rounded to a step a little coarser (1 mm when a pixel is ~0.4 mm).
      const step = selection.pixel ? Math.pow(10, Math.ceil(Math.log10(2 * selection.pixel))) : 0;
      const at = typeof raw === "string" || !step ? raw : ([Math.round(raw[0] / step) * step, Math.round(raw[1] / step) * step].map((v) => Math.round(v * 1e6) / 1e6 + 0) as typeof raw);
      if (typeof at !== "string")
        for (const f of p.features) {
          if (f.op !== "hole") continue;
          if (Array.isArray(f.center)) f.center = at;
          else if (Array.isArray(f.centers) && Array.isArray(f.centers[0])) {
            const [x0, y0] = f.centers[0] as number[];
            f.centers = (f.centers as number[][]).map(([x, y]) => [Math.round((at[0] + x - x0) * 1e3) / 1e3, Math.round((at[1] + y - y0) * 1e3) / 1e3]);
          }
        }
    }
    const problem = treeDispatch({ type: "insertFeatures", features: p.features, ...(opts.index !== undefined ? { index: opts.index } : {}) });
    if (problem) {
      if (problem !== FINISH_FIRST) setNotice({ kind: "error", text: problem });
      return;
    }
    const last = String(p.features[p.features.length - 1].id);
    setSelectedFeature(last);
    requestTree("reveal", last);
    setNotice({ kind: "info", text: `Pasted ${p.features.map((f) => f.id).join(", ")}${onto ? " onto the selected face" : ""}.${p.notes.length ? ` ${p.notes.join("; ")}.` : ""}` });
  };
  const duplicateFeature = (id: string) => {
    if (!doc) return;
    const c = copyFeatures(doc, [id]);
    if (typeof c === "string") return setNotice({ kind: "error", text: c });
    clip.current = c;
    pasteTree({ index: features.findIndex((g) => g.id === id) + 1, here: true });
  };
  const newFolder = (ids: string[]) => {
    if (!doc) return;
    const order = features.map((g) => String(g.id));
    const list = [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const id = nextFolderId(doc);
    const n = foldersOf(doc).length + 1;
    const problem = run({ type: "setFolder", id, folder: { name: `Folder ${n}`, features: list } });
    if (!problem) requestTree("renameFolder", id);
  };
  /** Right-click on a folder's head. */
  const folderMenu = (id: string, x: number, y: number) => {
    const f = foldersOf(doc).find((g) => g.id === id);
    if (!f) return;
    const members = features.filter((g) => f.features.includes(String(g.id)));
    const allOff = members.every((g) => g.suppressed === true);
    setMenu({
      x,
      y,
      title: `Folder ${f.name}`,
      items: [
        { label: "Rename…", icon: "note", onClick: () => requestTree("renameFolder", id), testId: "ctx-folder-rename" },
        { label: allOff ? "Unsuppress its features" : "Suppress its features", icon: allOff ? "eye" : "suppress", onClick: () => run({ type: "suppressFolder", id, suppressed: !allOff }), testId: "ctx-folder-suppress" },
        { label: "Copy its features", icon: "copy", onClick: () => copyTree(f.features), testId: "ctx-folder-copy" },
        "sep",
        { label: "Remove the folder (keep its features)", icon: "trash", onClick: () => run({ type: "setFolder", id, folder: null }), testId: "ctx-folder-remove" },
      ],
    });
  };

  /** Every error and warning, with its fixes; the row shown (its ghost in the view). */
  const problems = useMemo(() => diagnose(doc, previewDoc ? null : view), [doc, view, previewDoc]);
  const showProblem = (p: Problem) => {
    setShownProblem(p.key);
    if (p.feature) {
      setSelectedFeature(p.feature);
      requestTree("reveal", p.feature);
    }
  };
  const fixProblem = (p: Problem, fix: FixKind) => {
    const id = p.feature;
    if (!id || !doc) return;
    const raw = features.find((g) => g.id === id);
    switch (fix) {
      case "edit":
        return editFeature(id);
      case "suppress":
        return void treeDispatch({ type: "suppressFeature", id, suppressed: true });
      case "rollback":
        return rollTo(features.findIndex((g) => g.id === id));
      case "delete": {
        const problem = treeDispatch({ type: "deleteFeature", id });
        if (problem && problem !== FINISH_FIRST) setNotice({ kind: "error", text: problem });
        return;
      }
      case "accept": {
        if (!raw || !p.heal?.healed) return;
        const patch = replaceSelectorPatch(raw, p.heal.selector, p.heal.healed);
        if (!patch) return setNotice({ kind: "error", text: `Could not find that reference in ${id} any more: Re-pick it.` });
        if (!treeDispatch({ type: "updateFeature", id, patch })) setNotice({ kind: "info", text: `${id}: the reference is written for where it is now.` });
        return;
      }
      case "repick": {
        if (p.ghost) setRepick({ feature: id, at: p.ghost, label: `${p.ref?.kind === "edge" ? "The edge" : "The face"} was here` });
        setShownProblem(p.key);
        editFeature(id, p.ref?.key);
        setNotice({ kind: "info", text: `Re-pick: click the ${p.ref?.kind ?? "face or edge"} ${id} should use (the red ring shows where it was), then OK.` });
        return;
      }
      case "robust":
        return void makeRobust(p);
    }
  };
  /** Writes a fragile reference again from what it means now: by maker, with a hint. */
  const makeRobust = async (p: Problem) => {
    const id = p.feature!;
    const raw = features.find((g) => g.id === id);
    if (!raw || !p.ref || !doc) return;
    try {
      const before = await kernel.rebuildBefore(doc, id);
      let value: unknown;
      if (p.ref.kind === "face") {
        const m = selectFaces(before.faces, p.ref.selector as unknown as FaceSelector).matches;
        if (!m.length) return setNotice({ kind: "error", text: `${id}: ${p.ref.path} matches no face now: Re-pick it.` });
        const made = m.map((f) => faceSelectorFor(before.faces, f.index));
        const bad = made.find((s) => !s.ok);
        if (bad && !bad.ok) return setNotice({ kind: "error", text: `${id}: ${bad.error}` });
        value = made.length === 1 ? (made[0] as { selector: FaceSelector }).selector : made.map((s) => (s as { selector: FaceSelector }).selector);
      } else {
        const r = selectEdges(before.edges, before.faces, p.ref.selector as unknown as EdgeSelector);
        if (r.error || !r.matches.length) return setNotice({ kind: "error", text: `${id}: ${p.ref.path} matches no edge now: Re-pick it.` });
        const made = r.matches.map((e) => edgeSelectorFor(before.edges, before.faces, e.index));
        const bad = made.find((s) => !s.ok);
        if (bad && !bad.ok) return setNotice({ kind: "error", text: `${id}: ${bad.error}` });
        value = made.length === 1 ? (made[0] as { selector: EdgeSelector }).selector : made.map((s) => (s as { selector: EdgeSelector }).selector);
      }
      const problem = treeDispatch({ type: "updateFeature", id, patch: writeSelectorPatch(raw, p.ref.path, value) });
      if (!problem) setNotice({ kind: "info", text: `${id}: ${p.ref.path} now names its ${p.ref.kind} by the feature that made it and where it is, so it survives edits upstream.` });
      else if (problem !== FINISH_FIRST) setNotice({ kind: "error", text: problem });
    } catch (e) {
      setNotice({ kind: "error", text: `Could not make it robust: ${(e as Error).message}` });
    }
  };
  // A re-pick ends with its session: the ring goes.
  useEffect(() => {
    if (!session) setRepick(null);
  }, [session]);
  /** The ring where a broken reference was: while it is re-picked, or its row is shown in What's wrong. */
  const ghosts = useMemo(() => {
    if (repick && session?.id === repick.feature) return [{ at: repick.at, label: repick.label }];
    const p = whatsWrongOpen ? problems.find((x) => x.key === shownProblem) : undefined;
    return p?.ghost ? [{ at: p.ghost, label: p.severity === "fragile" ? "It is found by position here" : `${p.ref?.kind === "edge" ? "The edge" : "The face"} was here` }] : [];
  }, [repick, session, whatsWrongOpen, problems, shownProblem]);
  const shownOverlay = useMemo<EvalOverlay | null>(() => (ghosts.length ? { ...(overlay ?? { lines: [], points: [] }), ghosts } : overlay), [overlay, ghosts]);
  /** The other way: the features that made the faces and edges picked on the part, marked in the tree. */
  const fromModel = useMemo(() => {
    if (!view || session) return [];
    const ids = new Set<string>();
    for (const i of selection.faces) {
      const f = view.faces[i];
      if (f?.createdBy) ids.add(f.createdBy);
    }
    for (const i of selection.edges) {
      const e = view.edges[i];
      if (e?.createdBy) ids.add(e.createdBy);
    }
    return [...ids];
  }, [view, session, selection]);
  /** A feature's row hovered in the tree: the faces it made light up in the view. */
  const hoverPeek = useMemo<PickTarget[] | null>(() => {
    if (!hoverFeature || !view || session) return null;
    const list = view.faces.filter((x) => x.createdBy === hoverFeature).map((x): PickTarget => ({ kind: "face", index: x.index, point: x.centroid }));
    return list.length ? list : null;
  }, [hoverFeature, view, session]);
  /** A session's pointer tip, with whose face or edge is under the pointer (on the part before the feature). */
  const withMaker = (hint: string | null, t: PickTarget): string | null => {
    if (!hint || !pickView) return hint;
    const made = t.kind === "face" ? pickView.faces[t.index]?.createdBy : t.kind === "edge" ? pickView.edges[t.index]?.createdBy : undefined;
    return made ? `${hint} (the ${t.kind} ${made} made)` : hint;
  };
  /** A number field right-clicked: make a parameter of its value, or link it to one. */
  const valueMenu = useCallback(
    (x: number, y: number, field: ValueField) => {
      const params = rawParameters(doc);
      const names = Object.keys(params);
      setMenu({
        x,
        y,
        title: field.label ? `${field.label}: ${String(field.value)}` : String(field.value),
        items: [
          {
            label: "Create parameter from this value",
            icon: "parameters",
            hint: "A named parameter with this value; the field reads it (=name), so one change drives every field that uses it",
            onClick: () => setNameParam({ x, y, field, suggested: suggestName(field.label, [...names, ...Object.keys(documentParameters(doc))]) }),
            testId: "ctx-create-parameter",
          },
          ...(names.length ? [{ heading: "Link to parameter" } as MenuEntry] : []),
          ...names.map((n): MenuEntry => ({ label: `=${n}`, icon: "link", hint: `${String(params[n])}`, onClick: () => field.commit(`=${n}`), testId: `ctx-link-parameter-${n}` })),
          "sep",
          { label: "Parameters manager…", icon: "parameters", onClick: () => setPmOpen(true), testId: "ctx-parameters-manager" },
        ],
      });
    },
    [doc],
  );
  const createParameter = (name: string | null) => {
    const req = nameParam;
    setNameParam(null);
    if (!req || !name) return;
    const value = req.field.value;
    if (run({ type: "setParameter", name, value })) return;
    req.field.commit(`=${name}`);
    setNotice({ kind: "info", text: `Parameter ${name} = ${String(value)}: the field reads =${name}. Right-click another field: Link to parameter, to drive it too.` });
  };

  const [shortcutBar, setShortcutBar] = useState<{ x: number; y: number } | null>(null);
  /** Share project: send the open project to another device by a code, or get one. */
  const [shareOpen, setShareOpen] = useState(false);

  // ------------------------------------------------------------ editing a part carried in an assembly
  /**
   * A part of the assembly opened on the Model tab (Assembly > Edit part): the assembly as it was, kept aside (and in
   * the browser, so a reload in the middle keeps it), until Done puts the part back (one undo step) or Cancel drops it.
   */
  const PART_EDIT_KEY = "cocaide.partEdit.v1";
  const [partEdit, setPartEdit] = useState<{ key: string; name: string; assembly: string; outer: string } | null>(() => {
    try {
      const raw = localStorage.getItem(PART_EDIT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const startPartEdit = (key: string) => {
    if (key === "self") return setMode("model");
    if (!parsed.ok) return setNotice({ kind: "error", text: `Fix the document first: ${parsed.error}` });
    const outerDoc = parsed.value as Record<string, unknown>;
    const part = ((outerDoc.assembly as { parts?: Record<string, Record<string, unknown>> } | undefined)?.parts ?? {})[key];
    if (!part) return setNotice({ kind: "error", text: `There is no part "${key}" in the file.` });
    const pe = { key, name: typeof part.name === "string" ? part.name : key, assembly: typeof outerDoc.name === "string" ? outerDoc.name : "assembly", outer: formatDocument(outerDoc) };
    try {
      localStorage.setItem(PART_EDIT_KEY, JSON.stringify(pe));
    } catch {
      /* private window: kept for this page only */
    }
    setPartEdit(pe);
    needsFit.current = true;
    d.load(formatDocument(part));
    setSelectedFeature(null);
    setSketch(null);
    // A sub-assembly opens on its Assembly tab (its parts and their places), a part on the Model tab.
    const sub = isSubAssembly(part);
    setMode(sub ? "assembly" : "model");
    setNotice({ kind: "info", text: `Editing ${pe.name}, a ${sub ? "sub-assembly" : "part"} of ${pe.assembly}: Done puts it back in the assembly.` });
  };
  const finishPartEdit = (keep: boolean) => {
    const pe = partEdit;
    if (!pe) return;
    let next: RawDocument | null = null;
    if (keep) {
      if (!parsed.ok) return setNotice({ kind: "error", text: `Fix the part first: ${parsed.error}` });
      const outer = parseDocumentText(pe.outer);
      if (!outer.ok) return setNotice({ kind: "error", text: `The assembly kept aside can't be read: ${outer.error}` });
      const o = structuredClone(outer.value) as Record<string, unknown>;
      const asm = o.assembly as { parts?: Record<string, unknown> };
      asm.parts = { ...(asm.parts ?? {}), [pe.key]: parsed.value };
      next = o as RawDocument;
    }
    try {
      localStorage.removeItem(PART_EDIT_KEY);
    } catch {
      /* private window */
    }
    setPartEdit(null);
    needsFit.current = true;
    d.load(pe.outer);
    // Done: the part back in the assembly, as one undo step on top of the assembly as it was.
    if (next) d.replaceDoc(next);
    setSelectedFeature(null);
    setSketch(null);
    setMode("assembly");
    setNotice({ kind: "info", text: keep ? `${pe.name} is back in ${pe.assembly}: every component using it updated (Ctrl+Z takes the change back).` : `Stopped editing ${pe.name}: ${pe.assembly} is as it was.` });
  };
  /** The tab Settings opens on: the assistant's when an ask needs it set up, else Units. */
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("assistant");
  const openSettings = (tab: SettingsTab) => {
    setSettingsTab(tab);
    ask.setSettingsOpen(true);
  };
  const prefs = useInputPrefs();
  const [leftHidden, setLeftHidden] = useState(false);
  const dock = useDock();
  const modelling = !sketch && mode === "model";
  useCommands(
    {
      save: () => saveRef.current(),
      open: () => fileInput.current?.click(),
      new: () => replaceDocument(BLANK, "New part"),
      undo: d.undo,
      redo: d.redo,
      settings: () => openSettings("units"),
      toggleTree: () => setLeftHidden((h) => !h),
      shortcutBar: () => setShortcutBar({ x: pointer.x, y: pointer.y }),
      ...(modelling
        ? {
            delete: () => {
              if (!selectedFeature) return setNotice({ kind: "info", text: "Select a feature in the tree to delete it." });
              const id = selectedFeature;
              const open = sessionRef.current;
              if (open && open.id === id) {
                // The feature open now: a new one is simply dropped (as Cancel); one being edited goes back as it was, then is deleted (Ctrl+Z brings it back).
                sessionApi.cancel();
                if (open.kind === "create") return;
                const problem = d.dispatch({ type: "deleteFeature", id: open.originalId });
                if (problem) return setNotice({ kind: "error", text: problem });
                setSelectedFeature(null);
                return setNotice({ kind: "info", text: `Deleted ${open.originalId}. Ctrl+Z brings it back.` });
              }
              sessionApi.finishFirst(`delete ${id}`, () => {
                const problem = d.dispatch({ type: "deleteFeature", id });
                // A new feature cancelled just now is gone already: nothing more to do.
                if (problem && !problem.startsWith("deleteFeature: no feature")) setNotice({ kind: "error", text: problem });
                else setSelectedFeature(null);
              });
            },
            // Enter in the view: OK in a session; else the last tool again, as a new session.
            repeat: () => (sessionRef.current ? sessionApi.ok() : lastTool.current && runTool(lastTool.current)),
            ...Object.fromEntries(MODEL_TOOLS.map((t) => [t.id, () => runTool(t.id)])),
            palette: () => setPaletteOpen(true),
            ...Object.fromEntries(FILTER_KINDS.map((f) => [f.command, () => setFilter((x) => toggleFilter(x, f.kind))])),
            "select.clear": () => setFilter(NO_FILTER),
            ...Object.fromEntries(Object.entries(SMART_COMMANDS).map(([id, kind]) => [id, () => smartCommand(kind)])),
            "rollback.previous": rollPrevious,
            "rollback.next": rollNext,
            "rollback.end": rollEnd,
          }
        : {}),
    },
    !sketch,
  );

  const saveRef = useRef(save);
  saveRef.current = save;

  /**
   * The part as a sketch being edited sees it: as it stands before the sketch,
   * not with the features after it or the one made from it (DESIGN §2.4), so
   * what it shows, snaps to and references is what the rebuild will find. A
   * new sketch goes at the end: it sees the part as it is.
   */
  const [before, setBefore] = useState<{ id: string; view: RebuildView | null } | null>(null);
  useEffect(() => {
    if (!sketch || sketch.isNew || !doc) return;
    let live = true;
    kernel.rebuildBefore(doc, sketch.id).then(
      (v) => live && setBefore({ id: sketch.id, view: v }),
      () => live && setBefore({ id: sketch.id, view: null }),
    );
    return () => {
      live = false;
    };
  }, [sketch?.id, sketch?.isNew, kernel]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The part as the sketch sees it: the view it is drawn in shows this, and the sketcher draws, hits and references it. */
  const sketchSees = sketch ? (sketch.isNew ? view : before?.id === sketch.id ? before.view : null) : null;
  const sketchModel = useMemo(() => {
    if (!sketch) return EMPTY_MODEL;
    const frame = planeFrame(sketch.plane.normal, sketch.plane.origin, sketch.plane.xDir, sketch.plane.yDir);
    // The other sketches it may reference are those in the part it sees (earlier ones), not itself.
    // A hidden sketch is not offered (show it, or select it in the tree, to reference it).
    const seen = sketchSees?.sketches && hiddenSketchIds.size ? { ...sketchSees, sketches: sketchSees.sketches.filter((k) => !hiddenSketchIds.has(k.id)) } : sketchSees;
    return modelView(seen, frame, { exclude: sketch.id });
  }, [sketch, sketchSees, hiddenSketchIds]);

  // ------------------------------------------------------------ Phase P wave 2A: the sketch in the 3D view
  /** The view's camera for the sketch canvas (only the canvas follows it), its picking, the slots the sketcher's parts go into, the draft's entities. */
  const sketchFeed = useMemo(() => new CameraFeed(), []);
  const sketchViewApi = useRef<SketchViewApi | null>(null);
  const sketchDraft = useRef<SketchEntity[]>([]);
  const [sketchTop, setSketchTop] = useState<HTMLDivElement | null>(null);
  const [sketchOver, setSketchOver] = useState<HTMLDivElement | null>(null);
  const [sketchStageEl, setSketchStageEl] = useState<HTMLDivElement | null>(null);
  /** The sketch view's own toggles: the part see-through, and the part cut away in front of the sketch plane. Each sketch starts with them off. */
  const [seeThrough, setSeeThrough] = useState(false);
  /** In a sketch, the model's edges and vertices catch clicks and snaps (off: sketching over a busy part). */
  const [modelSnaps, setModelSnaps] = useState(true);
  const [sectionAtSketch, setSectionAtSketch] = useState(false);
  useEffect(() => {
    setSeeThrough(false);
    setSectionAtSketch(false);
  }, [sketch?.id]);
  const vprefs = useViewPrefs();
  const sketchFrame = sketchModel.frame;
  const sketchView3d = useMemo<SketchView3D>(
    () => ({
      canvas: {
        feed: sketchFeed,
        pick: (x, y) => sketchViewApi.current?.pick(x, y) ?? null,
        fit: () => sketchViewApi.current?.fit(),
        drag: (phase, dx, dy, pan) => sketchViewApi.current?.drag(phase, dx, dy, pan),
        extentChanged: () => sketchViewApi.current?.replane(),
      },
      top: sketchTop,
      stage: sketchStageEl,
      over: sketchOver,
      draft: sketchDraft,
    }),
    [sketchFeed, sketchTop, sketchStageEl, sketchOver],
  );
  const sketchSection = useMemo(() => (sketch && sectionAtSketch ? sketchPlaneSection(sketchFrame) : null), [sketch, sectionAtSketch, sketchFrame]);
  /** What the view takes while a sketch is open: the part the sketch sees, nothing of the model's selection, tools or handles, always orthographic. */
  const sketchViewport: Partial<Parameters<typeof Viewport>[0]> = sketch
    ? {
        view: sketchSees,
        selection: EMPTY_SELECTION,
        onPick: () => {},
        onContext: undefined,
        onPhotoPoint: null,
        display: { ...display, perspective: false },
        // The view is shown orthographic (perspective false), so a next with perspective on is the toggle: whatever was set before the sketch.
        onDisplay: (next: DisplayState) =>
          next.perspective
            ? setNotice({ kind: "info", text: "A sketch is drawn in an orthographic view: perspective comes back when you finish or cancel the sketch." })
            : changeDisplay({ ...next, perspective: display.perspective }),
        ...(sketchSection ? { section: sketchSection } : {}),
        onSectionPanel: () => {},
        overlay: null,
        dims: [],
        handles: [],
        filter: NO_FILTER,
        onFilter: undefined,
        onBox: undefined,
        onDoubleClick: undefined,
        sketch: {
          id: sketch.id,
          frame: sketchFrame,
          face: vprefs.sketchFace,
          back: vprefs.sketchReturn,
          seeThrough,
          feed: sketchFeed,
          onStage: setSketchStageEl,
          api: sketchViewApi,
          extent: () => sketchWorldPoints(sketchDraft.current, sketchFrame),
          buttons: (
            <>
              <button
                className="icon-only"
                aria-pressed={seeThrough}
                onClick={() => setSeeThrough((v) => !v)}
                aria-label="See-through model"
                title="See-through model: the part translucent, so the edges behind its faces show and can be picked"
                data-testid="sketch-see-through"
              >
                <Icon name="seeThrough" />
              </button>
              <button
                className="icon-only"
                aria-pressed={modelSnaps}
                onClick={() => setModelSnaps((v) => !v)}
                aria-label="Model snaps"
                title="Model snaps: the part's edges and vertices catch clicks and snaps while sketching. Off, only the sketch's own geometry does (sketching over a busy part)"
                data-testid="tool-model-snaps"
              >
                <Icon name="filterEdges" />
              </button>
              <button
                className="icon-only"
                aria-pressed={sectionAtSketch}
                onClick={() => setSectionAtSketch((v) => !v)}
                aria-label="Section at sketch plane"
                title="Section at sketch plane: cut away the part in front of the sketch plane, to sketch inside it"
                data-testid="sketch-section"
              >
                <Icon name="sectionSketch" />
              </button>
            </>
          ),
        },
      }
    : {};
  // ------------------------------------------------------------ end Phase P wave 2A

  /** Everything the command palette can run: the model tools, the view commands, the general ones. */
  const paletteEntries = (): PaletteEntry[] => {
    const label = (id: string) => COMMANDS.find((c) => c.id === id)?.label ?? id;
    const entry = (id: string, group: string, run: () => void, extra: Partial<PaletteEntry> = {}): PaletteEntry => ({ id, label: label(id), group, key: keyFor(id, prefs), run, ...extra });
    const tabOf = (t: ToolDef) => (t.tab === "pinned" ? "Sketch" : (TABS.find((x) => x.id === t.tab)?.label ?? "Model"));
    return [
      ...MODEL_TOOLS.map((t) => entry(t.id, tabOf(t), () => runTool(t.id), { label: t.label, keywords: `${label(t.id)},${t.hint ?? ""}`, disabled: t.disabled?.(toolCtx) })),
      ...COMMANDS.filter((c) => c.group === "View" && !c.planned).map((c) => entry(c.id, "View", () => viewCommands.current?.(c.id))),
      ...FILTER_KINDS.map((f) => entry(f.command, "Selection", () => setFilter((x) => toggleFilter(x, f.kind)))),
      entry("select.clear", "Selection", () => setFilter(NO_FILTER)),
      ...Object.entries(SMART_COMMANDS).map(([id, kind]) => entry(id, "Selection", () => smartCommand(kind))),
      entry("rollback.previous", "History", rollPrevious, { disabled: bar === 0 ? "The bar is at the top" : undefined }),
      entry("rollback.next", "History", rollNext, { disabled: rolledCount === 0 ? "The bar is at the end" : undefined }),
      entry("rollback.end", "History", rollEnd, { disabled: rolledCount === 0 ? "The bar is at the end" : undefined }),
      entry("history.whatsWrong", "History", () => setWhatsWrongOpen(true)),
      entry("history.list", "History", () => setHistoryOpen(true)),
      entry("params.manager", "General", () => setPmOpen(true)),
      entry("tree.copy", "History", () => copyTree(treePicked.length ? treePicked : selectedFeature ? [selectedFeature] : []), { disabled: selectedFeature ? undefined : "Select a feature in the tree first" }),
      entry("tree.paste", "History", () => pasteTree(), { disabled: clip.current ? undefined : "Copy a feature first" }),
      entry("tree.duplicate", "History", () => selectedFeature && duplicateFeature(selectedFeature), { disabled: selectedFeature ? undefined : "Select a feature in the tree first" }),
      entry("tree.newFolder", "History", () => newFolder(treePicked.length ? treePicked : selectedFeature ? [selectedFeature] : []), { disabled: selectedFeature ? undefined : "Select features in the tree first" }),
      entry("undo", "General", d.undo, { disabled: d.canUndo ? undefined : "Nothing to undo" }),
      entry("redo", "General", d.redo, { disabled: d.canRedo ? undefined : "Nothing to redo" }),
      entry("save", "General", () => saveRef.current()),
      entry("open", "General", () => fileInput.current?.click()),
      entry("new", "General", () => replaceDocument(BLANK, "New part")),
      entry("settings", "General", () => openSettings("units")),
      entry("toggleTree", "General", () => setLeftHidden((h) => !h)),
    ];
  };

  // Drawing a 3D sketch: the view places points on the work plane; each click is one edit (one undo step).
  const draw = useDraw();
  const drawFeature = draw.feature && !sketch && (!session || session.id === draw.feature) ? doc?.features.find((f) => f.id === draw.feature && f.op === "sketch3d") : undefined;
  useEffect(() => {
    // Its feature gone (deleted, undone): drawing stops.
    if (draw.feature && doc && !doc.features.some((f) => f.id === draw.feature && f.op === "sketch3d")) setDraw({ feature: null, anchor: null });
  }, [doc, draw.feature]);
  const draw3d = useMemo<Draw3d | null>(() => {
    if (!drawFeature) return null;
    const resolved = resolveExpressions(drawFeature, params, []) as Record<string, unknown>;
    const follow = (l: unknown) => resolveNodeLink(doc!.features, l, params, sketchFrames);
    const placed = sketch3dPositions(Array.isArray(resolved.points) ? resolved.points : [], follow);
    const at = placed.ok ? placed.at : new Map<string, Vec3>();
    const anchor = draw.anchor && at.has(draw.anchor) ? draw.anchor : null;
    const raw = drawFeature as { id: string; points?: Record<string, unknown>[]; lines?: { id: string; start: string; end: string }[] };
    return {
      sketch: raw.id,
      plane: draw.plane,
      anchor: anchor ? at.get(anchor)! : null,
      onMovePoint: (id, p) => {
        // Dragged: its numbers change (an offset stays an offset from its point); the points measured from it go with it.
        const points = (raw.points ?? []).map((q) => {
          if (q.id !== id) return q;
          const base = typeof q.from === "string" ? at.get(q.from) : undefined;
          return base ? { ...q, by: p.map((x, k) => Math.round((x - base[k]) * 1e6) / 1e6 + 0) } : { ...q, at: p };
        });
        const problem = d.dispatch({ type: "updateFeature", id: raw.id, patch: { points } });
        if (problem) setNotice({ kind: "error", text: problem });
      },
      points: [...at].map(([id, p]) => ({ id, at: p })),
      segments: sketch3dSegments(resolved, at),
      onPlane: (plane) => setDraw({ plane }),
      onEnd: () => setDraw(anchor ? { anchor: null } : { feature: null }),
      evaluate: (expr: string) => {
        const r = evaluateWith(expr, recordLookup(params));
        return r.ok ? r.value : null;
      },
      onPlace: ({ at: p, snap, link, by }) => {
        const points = [...(raw.points ?? [])];
        const lines = [...(raw.lines ?? [])];
        const ids = [...points.map((q) => String(q.id)), ...lines.map((l) => l.id)];
        const joined = (a: string, b: string) => lines.some((l) => (l.start === a && l.end === b) || (l.start === b && l.end === a));
        if (snap) {
          // On an existing point: a line to it (unless there is one), and the next line starts there.
          if (anchor && snap !== anchor && !joined(anchor, snap)) {
            const problem = d.dispatch({ type: "updateFeature", id: raw.id, patch: { lines: [...lines, { id: nextSketch3dId(ids, "l"), start: anchor, end: snap }] } });
            if (problem) return setNotice({ kind: "error", text: problem });
          }
          return setDraw({ anchor: snap });
        }
        const id = nextSketch3dId(ids, "p");
        const base = anchor ? at.get(anchor)! : null;
        // On another sketch's point or line: it follows it; else measured from the last point (or where it is).
        points.push(link ? { id, at: link } : base ? { id, from: anchor, by: by ?? p.map((x, k) => Math.round((x - base[k]) * 1e6) / 1e6 + 0) } : { id, at: p });
        if (anchor) lines.push({ id: nextSketch3dId([...ids, id], "l"), start: anchor, end: id });
        const problem = d.dispatch({ type: "updateFeature", id: raw.id, patch: { points, lines } });
        if (problem) return setNotice({ kind: "error", text: problem });
        setDraw({ anchor: id });
      },
    };
  }, [drawFeature, draw, params, sketchFrames]); // eslint-disable-line react-hooks/exhaustive-deps
  // A frame's corners: markers in the view; a click selects one (its joint, when it has one) and its panel opens.
  const corners = useMemo(() => (shown && !sketch && mode === "model" ? framesCorners(shown as RawDocument, view) : []), [shown, view, sketch, mode]);
  const cornerMarks = useMemo<CornerMark[]>(
    () =>
      corners.map((c) => ({
        node: c.node,
        at: (view && validateDocument(shown, { sketchFrames }).nodes[c.node]) || [0, 0, 0],
        kind: c.kind,
        text: c.kind === "none" ? "not joined" : c.kind === "mitre" ? `mitre · ${c.ending.map((m) => m.id).join(" and ")}` : `butt · ${c.order[0]} runs through`,
      })),
    [corners], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const corner = selectedCorner ? corners.find((c) => c.node === selectedCorner) : undefined;
  const pickCorner = (node: string | null) => {
    if (!node) return setSelectedCorner(null);
    const c = corners.find((x) => x.node === node);
    setSelectedCorner(node);
    setSelectedFeature(c?.joint ? String(c.joint.id) : null);
    setRightTab("properties");
  };
  // Another feature selected (not this corner's joint): the corner isn't selected any more.
  useEffect(() => {
    if (!selectedCorner || !selectedFeature) return;
    const c = corners.find((x) => x.node === selectedCorner);
    if (!c?.joint || String(c.joint.id) !== selectedFeature) {
      const f = doc?.features.find((x) => x.id === selectedFeature);
      setSelectedCorner(f?.op === "joint" && typeof f.node === "string" ? f.node : null);
    }
  }, [selectedFeature]); // eslint-disable-line react-hooks/exhaustive-deps
  // The corner selected: C steps through its usual arrangements (not while typing).
  useEffect(() => {
    if (!corner || memberCmd || session) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key.toLowerCase() !== "c" || e.ctrlKey || e.metaKey || e.altKey || (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT"))) return;
      if (!doc) return;
      const next = cycleCorner(corner);
      const cmds = cornerCommands(doc, corner, next.kind, next.order);
      if (typeof cmds === "string") return setNotice({ kind: "error", text: cmds });
      const problem = batch(cmds);
      if (problem) setNotice({ kind: "error", text: problem });
      else {
        // The joint it made (or took away) is what is selected now.
        const add = cmds.find((x) => x.type === "addFeature") as { feature: { id: string } } | undefined;
        setSelectedFeature(add ? add.feature.id : next.kind === "none" ? null : corner.joint ? String(corner.joint.id) : null);
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  // The Member command picking sketch lines in the view (not while a sketch is open or a feature is being edited).
  const linePicking = !!memberCmd && memberCmd.source === "lines" && !sketch && !session;
  const pickMemberLine = (hit: SketchEntityHit): boolean => {
    if (hit.type !== "line") return false;
    setMemberCmd((st) => {
      if (!st) return st;
      const has = st.lines.some((x) => x.sketch === hit.sketch && x.entity === hit.entity);
      return { ...st, lines: has ? st.lines.filter((x) => !(x.sketch === hit.sketch && x.entity === hit.entity)) : [...st.lines, { sketch: hit.sketch, entity: hit.entity }] };
    });
    return true;
  };
  /** A box over sketch lines while picking: they all go in (Shift: they all come out). */
  const pickMemberBox = (hits: { sketch: string; entity: string }[], additive: boolean) =>
    setMemberCmd((st) => {
      if (!st || !hits.length) return st;
      const has = (h: { sketch: string; entity: string }) => st.lines.some((x) => x.sketch === h.sketch && x.entity === h.entity);
      return additive ? { ...st, lines: st.lines.filter((x) => !hits.some((h) => h.sketch === x.sketch && h.entity === x.entity)) } : { ...st, lines: [...st.lines, ...hits.filter((h) => !has(h)).map((h) => ({ sketch: h.sketch, entity: h.entity }))] };
    });
  /** How a sketch line runs in space, as the last rebuild drew it. */
  const lineKind = (l: { sketch: string; entity: string }): "upright" | "level" | "sloped" | undefined => {
    const sk = view?.sketches.find((k) => k.id === l.sketch);
    if (!sk) return undefined;
    const l3 = sk.lines3d?.find((x) => x.id === l.entity);
    const e = sk.entities.find((x) => x.id === l.entity) as { type: string; start: [number, number]; end: [number, number] } | undefined;
    const ab = l3 ? [l3.a, l3.b] : e?.type === "line" ? [to3DFrame(sk.frame, e.start), to3DFrame(sk.frame, e.end)] : null;
    if (!ab) return undefined;
    const k = memberKind(ab[0] as Vec3, ab[1] as Vec3, 1);
    return k === "post" ? "upright" : k === "rail" ? "level" : "sloped";
  };
  const memberLineHint = (hit: SketchEntityHit): string | null =>
    memberCmd?.lines.some((x) => x.sketch === hit.sketch && x.entity === hit.entity) ? "Click to take it out" : "Click to put a member on it";

  const dirty = d.text !== d.savedText;
  // A change waiting for (or in) its rebuild: what's shown is the last rebuild's, so it says so.
  const pending = busy || (viewDoc !== null && kernelState.phase === "ready" && builtDoc.current !== null && builtDoc.current !== viewDoc);
  const status =
    kernelState.phase === "loading"
      ? "Loading OpenCascade…"
      : kernelState.phase === "failed"
        ? kernelState.message
        : pending
          ? "Rebuilding…"
          : !parsed.ok
            ? "JSON has a syntax error"
            : view
              ? view.errors.length === 1 && view.errors[0].startsWith("document: no solid")
                ? "No solid yet"
                : `${view.ok ? "Rebuilt" : `${view.errors.length} error${view.errors.length === 1 ? "" : "s"}`}${rebuildMs !== null ? ` · ${Math.round(rebuildMs)} ms` : ""}`
              : "Waiting for kernel…";

  const shareDialog = shareOpen && (
    <ShareDialog
      project={() => (parsed.ok ? { name: view?.name ?? "part", text: formatDocument(parsed.value) } : null)}
      onReceived={(name, text) => replaceDocument(text, `Received ${name} from another device`)}
      onClose={() => setShareOpen(false)}
    />
  );
  const noticeBar = notice && (
    <div className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"} data-testid="notice">
      <span>{notice.text}</span>
      <button aria-label="Dismiss" onClick={() => setNotice(null)}>
        <Icon name="x" size={15} />
      </button>
    </div>
  );
  // The thin bar along the top while the model loads: the link's file, the kernel, the part, an assembly's parts.
  const asmShown = mode === "assembly" && docHasAssembly;
  const load = loadProgress({
    fetching,
    kernelLoading: kernelState.phase === "loading",
    building: busy || (parsed.ok && !view && kernelState.phase === "ready"),
    parts: asmShown ? assemblyWs.built : null,
  });
  const loadBar = <LoadBar progress={load} />;
  if (viewer) {
    const asm = asmShown;
    const comps = assemblyWs.asm?.components ?? [];
    const label = (id: string) => {
      const w = id.replace(/-\d+$/, "").replace(/[-_]+/g, " ").trim() || id;
      return w.charAt(0).toUpperCase() + w.slice(1);
    };
    const shownView = asm ? assemblyWs.scene.view : view;
    return (
      <>
        {loadBar}
        {shareDialog}
        <input
          ref={fileInput}
          type="file"
          accept={OPEN_ACCEPT}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) openFile(file);
            e.target.value = "";
          }}
        />
        <MobileViewer
          name={docName || "—"}
          status={kernelState.phase !== "ready" ? "Loading…" : asm ? (assemblyWs.built.done < assemblyWs.built.total ? `Building ${assemblyWs.built.done + 1} of ${assemblyWs.built.total}…` : null) : !view ? "Building…" : null}
          view={shownView}
          fitToken={asm ? assemblyWs.fitToken : fitToken}
          softFitToken={asm ? assemblyWs.softFitToken : undefined}
          parts={asm ? comps.filter((k) => !k.hidden).map((k) => ({ id: k.id, label: label(k.id) })) : (view?.bodies.length ?? 0) > 1 ? view!.bodies.map((b) => ({ id: b.name, label: b.name })) : []}
          partsNoun={asm ? "components" : "bodies"}
          appearances={asm ? assemblyWs.appearances : appearances}
          clearBodies={asm ? assemblyWs.clearBodies : undefined}
          alsoHidden={asm ? assemblyWs.isolateHides : hiddenBodies}
          memoryKey={asm ? `${docName}#assembly` : docName}
          display={display}
          onDisplay={asm ? setDisplay : changeDisplay}
          section={asm ? asmSectionCtl : sectionCtl}
          sectionBox={(asm ? asmSectionView : view)?.measurements?.boundingBox ?? null}
          capColour={asm ? "bodies" : "single"}
          vr={vrProps(true)}
          vrNotes={vrReviewOf(true)}
          vrNoteCount={vrNotes.pins.length + vrNotes.moves.length}
          notice={noticeBar}
          onOpen={() => fileInput.current?.click()}
          onShare={() => setShareOpen(true)}
          onFull={() => setLayout("full")}
        />
      </>
    );
  }

  return (
    <ParametersContext.Provider value={params}>
      <ValueMenuContext.Provider value={sketch ? null : valueMenu}>
      {loadBar}
      {phoneBrowser() && (
        // On a phone (the full app asked for): back to the touch viewer, out of the crowded top bar's way.
        <button className="layout-viewer-fab" onClick={() => setLayout("viewer")} title="The touch viewer: views, measure, section, parts" data-testid="layout-viewer">
          <Icon name="iso" size={16} />
          Viewer
        </button>
      )}
      {layoutOpen && <FrameLayoutDialog onAdd={addLayout} onClose={() => setLayoutOpen(false)} />}
      {stairOpen && <StairDialog onAdd={addStair} onClose={() => setStairOpen(false)} />}
      {wallOpen && <WallFrameDialog onAdd={addWall} onClose={() => setWallOpen(false)} />}
      <div
        className={`app${pending ? " rebuilding" : ""}${dragging ? " dragging" : ""}${sketch ? " sketching" : ""}${locked ? " bridge-locked" : ""}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragging(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          const at = { x: e.clientX, y: e.clientY };
          if (DRAWING_TYPES.includes(file.type)) void openDrawing(file, at.x, at.y);
          else
            void files.drop(file).then((handled) => {
              if (!handled) void openFile(file);
            });
        }}
      >
        <header className="topbar">
          <div className="brand">
            <img src={`${import.meta.env.BASE_URL}cocaide-mark-256.png`} alt="" width={28} height={28} />
            <span className="wordmark">Cocaide</span>
          </div>
          <div className="doc-title" title={dirty ? "Unsaved changes" : "Click to rename"}>
            {doc && typeof doc.name === "string" ? (
              <TextInput value={doc.name} onCommit={(name) => run({ type: "setName", name })} testId="doc-name" />
            ) : (
              "—"
            )}
            {FILE_EXTENSION}
            {dirty && <span className="dirty">•</span>}
          </div>
          <div className="mode-switch" role="tablist" aria-label="Model, drawing or assembly">
            <button role="tab" aria-selected={mode === "model"} onClick={() => setMode("model")} data-testid="mode-model">
              <Icon name="model" />
              Model
            </button>
            <button role="tab" aria-selected={mode === "drawing"} onClick={() => setMode("drawing")} disabled={!!sketch} data-testid="mode-drawing">
              <Icon name="drawing" />
              Drawing
            </button>
            <button role="tab" aria-selected={mode === "assembly"} onClick={() => setMode("assembly")} disabled={!!sketch} data-testid="mode-assembly">
              <Icon name="assembly" />
              Assembly
            </button>
          </div>
          <nav className="actions" aria-label="File">
            <label className="examples" title="Open one of the example parts">
              <Icon name="examples" />
              <select
                aria-label="Open an example"
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    replaceDocument(EXAMPLES[e.target.value], `Opened example "${e.target.value}"`);
                    // An assembly opens on its Assembly tab.
                    if (EXAMPLES[e.target.value].includes('"assembly"')) setMode("assembly");
                  }
                }}
              >
                <option value="">Examples</option>
                {Object.keys(EXAMPLES).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <button aria-label="New" onClick={() => replaceDocument(BLANK, "New part")} title="A new, empty part (Ctrl+Z brings the last one back)" data-testid="new-part">
              <Icon name="new" />
              <span className="label">New</span>
            </button>
            <button aria-label="Open" onClick={() => fileInput.current?.click()} title={`Open a .cocaide.json part, a STEP file (a new part holding it) or a DXF drawing (a new part with it in a sketch)${keyHint("open", prefs)}`}>
              <Icon name="open" />
              <span className="label">Open</span>
            </button>
            <input
              ref={fileInput}
              type="file"
              accept={OPEN_ACCEPT}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) openFile(file);
                e.target.value = "";
              }}
            />
            <button aria-label="Save" onClick={save} title={`Download the part as .cocaide.json${keyHint("save", prefs)}`}>
              <Icon name="save" />
              <span className="label">Save</span>
            </button>
            <button aria-label="Share" onClick={() => setShareOpen(true)} title="Share project: send it to another device (a VR headset, another computer) with a 6-digit code, or type a code to get one" data-testid="share-open">
              <Icon name="share" />
              <span className="label">Share</span>
            </button>

            <span className="sep" />
            <button aria-label="Settings" onClick={() => openSettings("units")} title="Settings: units, mouse, keyboard shortcuts, and the assistant" data-testid="ask-settings-open">
              <Icon name="settings" />
              <span className="label">Settings</span>
            </button>
            <button className="primary" onClick={exportStep} disabled={kernelState.phase !== "ready" || !!sketch} title="Download the solid as STEP, for other CAD and CAM">
              <Icon name="export" />
              Export STEP
            </button>
          </nav>
          <div className="units" title="Units: millimetres (metric). Lengths in mm, angles in degrees, mass in kg." data-testid="units">
            mm
          </div>
          {view && !sketch && mode === "model" && <ProblemBadge problems={problems} pending={pending} open={whatsWrongOpen} onClick={() => setWhatsWrongOpen((o) => !o)} />}
          <button className="icon-only history-open" aria-label="Undo history" aria-pressed={historyOpen} title="Undo history: every step, by name; click one to go back to it" onClick={() => setHistoryOpen((o) => !o)} data-testid="history-open">
            <Icon name="history" />
          </button>
          <div
            className={`status ${(view && !view.ok && status !== "No solid yet") || kernelState.phase === "failed" ? "bad" : ""}`}
            data-testid="status"
          >
            {status}
          </div>
        </header>

        {!sketch && mode === "drawing" && <DrawingCommandBar ws={drawingWs} undoLabel={d.undoLabel} redoLabel={d.redoLabel} />}
        {!sketch && mode === "assembly" && <AssemblyBar a={assemblyWs} undo={d.undo} redo={d.redo} canUndo={d.canUndo} canRedo={d.canRedo} onDrawing={() => void newAssemblyDrawing()} section={asmSectionCtl} />}
        {!sketch && mode === "model" && (
          <CommandManager ctx={toolCtx} prefs={prefs} runTool={runTool} runItem={runToolItem} undo={d.undo} redo={d.redo} canUndo={d.canUndo} canRedo={d.canRedo} undoLabel={undoTip} redoLabel={d.redoLabel} />
        )}

        {noticeBar}
        {partEdit && (
          <div className="part-edit-bar" role="status" data-testid="part-edit-bar">
            <Icon name="model" size={16} />
            <span>
              Editing <b>{partEdit.name}</b>, {parsed.ok && isSubAssembly(parsed.value) ? "a sub-assembly" : "a part"} of the assembly <b>{partEdit.assembly}</b>
            </span>
            <span className="sep" />
            <button onClick={() => finishPartEdit(false)} title="Leave the part as it was in the assembly" data-testid="part-edit-cancel">
              Cancel
            </button>
            <button className="primary" onClick={() => finishPartEdit(true)} title="Put the part back in the assembly: every component using it updates" data-testid="part-edit-done">
              Done
            </button>
          </div>
        )}


        <main className={`workspace${leftHidden ? " no-left" : ""}${dockClass(dock)}`}>
          {mode === "assembly" && !sketch ? (
            <AssemblyMain a={assemblyWs} display={display} onDisplay={setDisplay} section={asmSectionCtl} sectionView={asmSectionView} vr={vrProps(true)} onEditPart={startPartEdit} />
          ) : mode === "drawing" && !sketch ? (
            <DrawingMain
              ws={drawingWs}
              help={<DrawingHelp />}
              empty={
                <div className="sheet-empty" data-testid="sheet-empty">
                  <p>Views of the part, dimensioned and ballooned from the rebuild, with its cut list and title block.</p>
                  <button className="primary" onClick={() => void newDrawing()} disabled={kernelState.phase !== "ready" || !view?.measurements} data-testid="drawing-new-empty">
                    New drawing
                  </button>
                  {(doc?.assembly as Assembly | undefined)?.components?.length ? (
                    <button onClick={() => void newAssemblyDrawing()} disabled={kernelState.phase !== "ready"} title="A sheet of the assembly: front, top, an exploded iso, the BOM and balloons" data-testid="drawing-new-assembly-empty">
                      Assembly drawing
                    </button>
                  ) : null}
                  <button onClick={() => void blankDrawing()} disabled={kernelState.phase !== "ready" || !view?.measurements} title="An empty sheet in manual mode: you place every view and annotation yourself" data-testid="drawing-new-blank">
                    Blank sheet (manual)
                  </button>
                </div>
              }
            />
          ) : (
          <>
          <aside className="side left">
            <FeatureTree
              doc={follow.doc ?? ask.liveDoc ?? doc}
              view={view}
              selectedId={selectedFeature}
              onSelect={(id) => {
                const s = sessionRef.current;
                if (s) {
                  // In a session: the open feature stays; a feature its active field takes goes into it (a seed, a sketch); anything else asks first.
                  if (!id || id === s.id) return;
                  const picked = pickRouter.current?.feature(id, features.find((g) => g.id === id)?.op);
                  if (picked?.taken) return;
                }
                sessionApi.finishFirst(`select ${id}`, () => {
                  setSelectedFeature(id);
                  if (id) setRightTab("properties");
                  // A plane, axis or point picked in the tree is picked in the view too: shown, and what Sketch or Plane works on.
                  if (id && Object.hasOwn(DATUM_OPS, String(features.find((g) => g.id === id)?.op))) setSelection({ faces: [], edges: [], datums: [id] });
                });
              }}
              onEditSketch={(id) => void sessionApi.finishFirst(`edit ${id}`, () => editSketch(id))}
              dispatch={treeDispatch}
              onError={(text) => text !== FINISH_FIRST && setNotice({ kind: "error", text })}
              onAsk={sketch ? undefined : contextMenu}
              pickedDatums={selection.datums ?? []}
              datumView={datumView}
              onPickDatum={(id, additive) => setSelection((sel) => pickInto(sel, { kind: "datum", id, point: [0, 0, 0] }, additive))}
              onToggleEye={(id) => setDatumView(toggleEye(datumView, id))}
              sketchShown={sketchEye}
              onToggleSketch={(id) => showSketch(id, !sketchEye(id))}
              onDatumMenu={sketch ? undefined : datumMenu}
              rollback={bar}
              onRollback={sketch ? undefined : rollTo}
              onRollbackMenu={sketch ? undefined : rollbackMenu}
              // A double-click opens the feature with OK and Cancel (Edit feature); its dimensions are on its right-click menu.
              onShowDimensions={sketch ? undefined : (id) => editFeature(id)}
              onHover={setHoverFeature}
              fromModel={fromModel}
              onPicked={setTreePicked}
              onCopy={sketch ? undefined : copyTree}
              onPaste={sketch ? undefined : () => pasteTree()}
              onFolderMenu={sketch ? undefined : folderMenu}
              request={treeRequest}
            />
            <ParametersPanel doc={doc} dispatch={d.dispatch} onError={(text) => setNotice({ kind: "error", text })} onAsk={sketch ? undefined : contextMenu} onManage={sketch ? undefined : () => setPmOpen(true)} />
            <NodesPanel doc={doc} frames={sketchFrames} dispatch={d.dispatch} onError={(text) => setNotice({ kind: "error", text })} onMembers={() => openMembers({ source: "nodes" })} />
            <BodiesPanel
              measurements={view?.measurements ?? null}
              bodies={view?.bodies ?? []}
              hidden={hiddenBodies}
              onToggle={(name) =>
                setHiddenBodies((h) => {
                  const next = new Set(h);
                  if (next.has(name)) next.delete(name);
                  else next.add(name);
                  return next;
                })
              }
              onSelect={(b) => setSelection({ faces: Array.from({ length: b.faces[1] - b.faces[0] }, (_, i) => b.faces[0] + i), edges: [] })}
              onAsk={sketch ? undefined : (name, x, y) => contextMenu({ kind: "body", name }, x, y)}
              onSelectMember={(id) => {
                setSelectedFeature(id);
                setRightTab("properties");
              }}
              materials={(doc?.bodyMaterials ?? {}) as Record<string, Material>}
              onMaterial={(body, material) => run({ type: "setBodyMaterial", body, material })}
              onDelete={(name) => deleteBody(toolCtx, name)}
              onSave={saveBody}
              onExport={openExportBodies}
              lookOf={doc ? (name) => lookInfo(doc as Record<string, unknown>, view, { kind: "body", body: name }) : undefined}
              onLook={sketch ? undefined : (name, x, y) => openLook({ kind: "body", body: name }, x, y)}
            />
            {doc && !sketch && (
              <AppearancePanel
                doc={doc as Record<string, unknown>}
                view={view}
                selectedFeature={selectedFeature}
                selectedFaces={selection.faces}
                selectedEdges={selection.edges}
                onOpen={openLook}
                onReset={(t) => runLook(Array.isArray(t) ? t : [t], null)}
              />
            )}
            <MeasurementsPanel measurements={view?.measurements ?? null} />
          </aside>
          {/* Phase P wave 2A: a sketch is drawn in the 3D view, so the centre (and the view in it) stays as it opens and closes; its toolbar goes above the view and its panel takes the right side's place. */}
            <>
              <section className={`center${sketch ? " sketch-center" : ""}`}>
                {sketch && <div className="sketch-top" ref={setSketchTop} />}
                <Viewport
                  vr={vrProps(mode === "model", true)}
                  // In a feature session: the part as it stands before the feature, its active field's items lit up, and the preview over it.
                  view={(!previewDoc && pickView) || view}
                  fitToken={fitToken}
                  selection={(!previewDoc && sessionSelection) || selection}
                  preview={previewDoc ? null : previewLook}
                  // What a click would do, and whose face or edge it is ("the face fillet_2 made").
                  pickHint={session ? (t) => withMaker(pickRouter.current?.hint(t) ?? null, t) : null}
                  pickReach={session ? (t) => pickRouter.current?.reach(t) ?? null : null}
                  // A reference field active: another sketch's entity clicked in the view goes into it ({ sketch, entity, at? }).
                  sketchPick={session && activeField?.sketches ? (hit) => (pickRouter.current?.sketch(hit) ?? "none") === null : linePicking ? pickMemberLine : null}
                  sketchHint={session && activeField?.sketches ? (hit) => pickRouter.current?.sketchHint?.(hit) ?? null : linePicking ? memberLineHint : null}
                  sketchLines={!session && linePicking}
                  sketchBox={linePicking ? pickMemberBox : null}
                  sketchMarks={!session && memberCmd ? memberCmd.lines : !session && selection.sketches?.length ? selection.sketches.map((p) => ({ sketch: p.sketch, entity: p.entity })) : null}
                  // Nothing being edited: a sketch's point or line clicked in the view is selected (Plane, Axis and Point take it).
                  selectSketches={mode === "model" && !session && !sketch && !draw3d && !linePicking && !memberCmd}
                  draw3d={draw3d}
                  corners={cornerMarks}
                  selectedCorner={selectedCorner}
                  onCorner={memberCmd || session || draw3d ? undefined : pickCorner}
                  peek={peek ?? hoverPeek}
                  onPick={onPick}
                  onContext={onContext}
                  underlay={underlay}
                  onPhotoPoint={photoPick ? onPhotoPoint : null}
                  hiddenBodies={hiddenBodies}
                  appearances={appearances}
                  hiddenSketches={hiddenSketchIds}
                  nodes={shownNodes}
                  onMessage={(text) => setNotice({ kind: "info", text })}
                  commandsRef={viewCommands}
                  datumView={datumView}
                  onDatumView={setDatumView}
                  display={display}
                  onDisplay={changeDisplay}
                  memoryKey={docName}
                  section={section}
                  onSection={sectionCtl.setSection}
                  onSectionToggle={sectionCtl.toggleShown}
                  onSectionPanel={revealSection}
                  overlay={shownOverlay}
                  dims={dims}
                  onDimension={(dim, x, y) => setValueBox({ x, y, dim })}
                  handles={handles}
                  onHandle={onHandle}
                  // A locked handle's value is set by an expression: typing a number here would replace it.
                  onHandleLabel={(handle, x, y) =>
                    handle.locked
                      ? setNotice({ kind: "info", text: handle.locked })
                      : handle.kind === "flip"
                        ? onHandle(handle, "end", handle.value)
                        : handle.kind === "point"
                          ? (document.querySelector<HTMLInputElement>('[data-testid="prop-center-x"]')?.focus(), setNotice({ kind: "info", text: "Type the centre in Properties, or drag the point on its face." }))
                          : setValueBox({ x, y, handle })
                  }
                  // The selection filter follows the active field (edges for a fillet's edges, faces for a shell's faces).
                  filter={sessionFilter ?? filter}
                  onFilter={setFilter}
                  onBox={onBox}
                  onDoubleClick={(t) => void onDoubleClick(t)}
                  {...sketchViewport}
                />
              {sketch && <div className="sketch-over" ref={setSketchOver} />}
              {/* Above the view buttons, clear of the selection chip at the top (the Evaluate panels are docked in the right column). */}
              {!sketch && <div className="view-chips">
                {session && (
                  <div className={`session-prompt${effect?.error ? " failing" : ""}`} data-testid="session-prompt" role="status">
                    <strong>{sessionLabel(session)}</strong>
                    <span data-testid="session-prompt-text">
                      {session.pending && !activeField
                        ? `Pick what ${session.id} needs`
                        : activeField
                          ? promptLine(activeField)
                          : effect?.error
                            ? `It fails: ${effect.error.replace(`${session.id}: `, "")}`
                            : "Change it in the panel, or drag its handles"}
                    </span>
                    <span className="session-keys">Enter OK · Esc Cancel</span>
                  </div>
                )}
                {rolledCount > 0 && !previewDoc && (
                  <div className="rollback-banner" data-testid="rollback-banner" role="status">
                    <Icon name="rollback" />
                    <span>
                      Rolled back above <strong>{String(features[bar]?.id)}</strong>: {rolledCount} feature{rolledCount === 1 ? " is" : "s are"} not built. New features go in at the bar.
                    </span>
                    <button onClick={rollEnd} data-testid="rollback-banner-end">
                      Roll to end
                    </button>
                  </div>
                )}
                {dimsOf && dims.length > 0 && (
                  <div className="dims-chip" data-testid="dims-chip">
                    Dimensions of <strong>{dimsOf}</strong>: double-click one to change it
                    <button aria-label="Hide the dimensions" onClick={() => setDimsOf(null)} data-testid="dims-chip-close">
                      <Icon name="x" size={13} />
                    </button>
                  </div>
                )}
              </div>}
              {!sketch && follow.state && (
                <div className="bridge-banner" role="status" data-testid="follow-banner">
                  <span>
                    {follow.state.status === "connecting"
                      ? "Connecting to the bridge…"
                      : follow.state.status === "problem" && !follow.doc
                        ? `Live link: ${follow.state.message ?? "no answer"}`
                        : `Following ${follow.state.path} (read-only, ${follow.state.updates} update${follow.state.updates === 1 ? "" : "s"})${follow.state.message ? ` · ${follow.state.message}` : ""}`}
                  </span>
                  {follow.state.text && (
                    <button
                      onClick={() => {
                        const text = follow.state!.text;
                        follow.stop();
                        replaceDocument(text, "Opened a copy of the followed file");
                      }}
                      data-testid="follow-copy"
                      title="Make the followed part your document (Ctrl+Z brings back the one you had)"
                    >
                      Open a copy
                    </button>
                  )}
                  <button onClick={follow.stop} data-testid="follow-stop">
                    Stop following
                  </button>
                </div>
              )}
              {!sketch && !follow.active && ask.busy && (
                <div className="bridge-banner" role="status" data-testid="bridge-banner">
                  <span>Claude Code is working on the part: your edits wait until it finishes</span>
                  <button onClick={ask.close} data-testid="bridge-stop">
                    Stop
                  </button>
                </div>
              )}
              {!sketch && !follow.active && !ask.busy && previewDoc && (
                <div className="preview-banner" data-testid="preview-banner">
                  Previewing the proposal
                </div>
              )}
              {!sketch && !previewDoc && shownPhoto && doc && (
                <PhotoBar
                  photo={shownPhoto}
                  stored={!photoImage || photoImage.sha256 !== photoSha ? "loading" : photoShown ? "shown" : "missing"}
                  picking={photoPick ? (photoPick.from ? "to" : "from") : null}
                  opacity={photoOpacity}
                  onOpacity={setPhotoOpacity}
                  onPick={() => setPhotoPick({})}
                  onCancelPick={() => setPhotoPick(null)}
                  dispatch={d.dispatch}
                  onError={(text) => setNotice({ kind: "error", text })}
                />
              )}
              </section>
              {sketch ? (
                <SketchMode
                  modelSnaps={modelSnaps}
                  key={sketch.id}
                  session={sketch}
                  model={sketchModel}
                  onFinish={finishSketch}
                  onCancel={() => setSketch(null)}
                  applyRef={sketchApply}
                  onInsertDxf={() => void files.insertIntoSketch()}
                  onExportDxf={(entities) => files.exportSketch(entities, sketch.id)}
                  insertRef={files.sketchInsert}
                  view3d={sketchView3d}
                  onAsk={(t, draft, x, y) =>
                    openAsk(
                      t.kind === "entity"
                        ? { kind: "entity", sketch: draft.id, entity: t.entity }
                        : t.kind === "constraint"
                          ? { kind: "constraint", sketch: draft.id, index: t.index }
                          : { kind: "feature", id: draft.id },
                      x,
                      y,
                      { ...draft, plane: sketch.spec },
                    )
                  }
                />
              ) : (
              <SidePanel title={rightTab === "properties" ? "Properties" : rightTab === "sections" ? "Sections" : rightTab === "cutlist" ? "Cut list" : "Document"} hold={!!session}>
                {/* The Evaluate panels (Measure, Mass properties, Section), docked above the tabs: they never cover the part. */}
                {(measuring || weighing || (section?.on && sectionCtl.panelOpen)) && (
                  <div className="eval-panels eval-dock" data-testid="eval-dock">
                    {measuring && measured && (
                      <MeasurePanel
                        result={measured}
                        busy={!!pairKey && !closestNow}
                        error={closestNow?.error ?? null}
                        onClose={() => setMeasuring(false)}
                        onClear={() => setSelection(EMPTY_SELECTION)}
                      />
                    )}
                    {weighing && <MassPanel mass={mass?.value ?? null} error={mass?.error ?? null} busy={mass?.view !== view} onClose={() => setWeighing(false)} />}
                    {section?.on && sectionCtl.panelOpen && (
                      <SectionPanel
                        key={sectionReveal}
                        section={section}
                        choices={sectionChoices(view?.datums ?? {})}
                        faceOk={selection.faces.length === 1 && view?.faces[selection.faces[0]]?.type === "plane"}
                        box={box}
                        bodies={(view?.bodies ?? []).map((b) => b.name)}
                        onPlane={sectionCtl.planeTo}
                        onChange={sectionCtl.setSection}
                        onAdd={() => sectionCtl.setSection(addPlane(section, view?.datums ?? {}, box))}
                        onClose={sectionCtl.close}
                      />
                    )}
                  </div>
                )}
                <div className="tabs" role="tablist">
                  <button role="tab" aria-selected={rightTab === "properties"} onClick={() => setRightTab("properties")} data-testid="tab-properties">
                    Properties
                  </button>
                  <button role="tab" aria-selected={rightTab === "sections"} onClick={() => setRightTab("sections")} data-testid="tab-sections">
                    Sections
                  </button>
                  <button role="tab" aria-selected={rightTab === "cutlist"} onClick={() => setRightTab("cutlist")} data-testid="tab-cutlist">
                    Cut list
                  </button>
                  <button role="tab" aria-selected={rightTab === "document"} onClick={() => setRightTab("document")} data-testid="tab-document">
                    Document
                  </button>
                </div>
                {rightTab === "sections" ? (
                  <SectionsPanel
                    entries={library}
                    error={libraryError}
                    doc={doc}
                    density={density}
                    highlight={savedProfile}
                    onAddMember={addMember}
                    onFavourite={favourite}
                    onDelete={(e) => void removeSection(e)}
                    onUpdatePart={updateCopy}
                    onExport={exportSections}
                    onImport={(f) => void importSections(f)}
                  />
                ) : rightTab === "cutlist" ? (
                  <CutListPanel
                    doc={doc}
                    measurements={view?.measurements ?? null}
                    dispatch={d.dispatch}
                    onError={(text) => setNotice({ kind: "error", text })}
                    onSelect={(id) => {
                      setSelectedFeature(id);
                      setRightTab("properties");
                    }}
                    onSelectBodies={(names) => {
                      // Phase Q: a cut list row picks its bodies in the view (every face of each).
                      const faces = (view?.bodies ?? []).filter((b) => names.includes(b.name)).flatMap((b) => Array.from({ length: b.faces[1] - b.faces[0] }, (_, i) => b.faces[0] + i));
                      setSelection({ faces, edges: [] });
                    }}
                    onDownload={(name, data, type) => download(name, data, type)}
                    fileBase={exportBase(doc, view?.name ?? "part")}
                    onExportPlates={() => runTool("tool.exportPlates")}
                  />
                ) : rightTab === "properties" ? (
                  <section className="panel">
                    {memberCmd ? (
                      <MemberCommand
                        state={memberCmd}
                        onChange={(patch) => setMemberCmd((st) => (st ? { ...st, ...patch } : st))}
                        sizes={sizeChoices}
                        recent={memberPrefs().recent ?? []}
                        familyOf={(v) => library.find((e) => e.id === v.split("|")[1])?.name}
                        sketches={sketchLines(memberBase.current)}
                        nodes={memberBase.current ? Object.keys(validateDocument(memberBase.current, { sketchFrames }).nodes) : []}
                        lineKind={lineKind}
                        anchor={memberAnchor(memberCmd.size)}
                        summary={memberSummary}
                        busy={memberBusy}
                        pinned={memberPin}
                        onPin={setMemberPin}
                        onOk={okMembers}
                        onCancel={cancelMembers}
                        onBrowse={() => setRightTab("sections")}
                      />
                    ) : doc && corner && !corner.joint && !selectedFeature ? (
                      <CornerPanel
                        doc={doc}
                        corner={corner}
                        onBatch={(cmds) => {
                          const problem = batch(cmds);
                          const add = cmds.find((x) => x.type === "addFeature") as { feature: { id: string } } | undefined;
                          if (!problem && add) setSelectedFeature(add.feature.id);
                          return problem;
                        }}
                        onError={(text) => setNotice({ kind: "error", text })}
                        onHoverMember={setHoverFeature}
                      />
                    ) : doc && selectedFeature ? (
                      <PropertyPanel
                        key={selectedFeature}
                        doc={doc}
                        featureId={selectedFeature}
                        // In a session the editor works on the part before the feature (what the view picks on); its status is the newest rebuild's.
                        view={session?.id === selectedFeature && pickView ? pickView : view}
                        status={view?.features.find((s) => s.id === selectedFeature)}
                        session={
                          session && session.id === selectedFeature
                            ? {
                                kind: session.kind,
                                label: sessionLabel(session),
                                pending: session.pending,
                                pendingProblem: neededText(session, sessionNeeds) ?? undefined,
                                failing: effect?.error,
                                ok: () => void sessionApi.ok(),
                                cancel: sessionApi.cancel,
                                keepOpen: sessionApi.keepOpen,
                                setKeepOpen: sessionApi.setKeepOpen,
                                repeatable: session.kind === "create" && !!session.tool,
                                link: sessionLink,
                                onDraft: sessionApi.onDraft,
                                onRenamed: sessionApi.onRenamed,
                              }
                            : undefined
                        }
                        selection={session?.id === selectedFeature ? sessionClick : selection}
                        dispatch={d.dispatch}
                        // A sketch opened from a feature's panel (its Edit sketch): the feature open with OK and Cancel is finished first, as from the tree.
                        onEditSketch={(id) => void sessionApi.finishFirst(`edit ${id}`, () => editSketch(id))}
                        onSelectFeature={setSelectedFeature}
                        onAsk={contextMenu}
                        onProfileCard={setProfileCard}
                        frame={frameActions}
                      />
                    ) : (
                      <Help />
                    )}
                  </section>
                ) : (
                  <div className="document-tab">
                    <PartProperties doc={doc} dispatch={run} onError={(text) => setNotice({ kind: "error", text })} />
                    <DocumentEditor ref={editor} text={d.text} onChange={d.setText} parseError={parsed.ok ? null : parsed.error} />
                  </div>
                )}
              </SidePanel>
              )}
            </>
          </>
          )}
        </main>
        <AskPopover ask={ask} />
        {files.dialogs}
        {paletteOpen && !sketch && mode === "model" && <CommandPalette entries={paletteEntries()} onClose={() => setPaletteOpen(false)} />}
        {valueBox && (
          <ValueBox
            x={valueBox.x}
            y={valueBox.y}
            title={valueBox.handle ? `${valueBox.handle.feature}: ${valueBox.handle.label}` : (valueBox.dim?.title ?? "Value")}
            value={valueBox.handle ? valueBox.handle.value : (valueBox.dim?.edit.value ?? 0)}
            onCommit={commitValue}
            onClose={() => setValueBox(null)}
            testId={valueBox.handle ? "handle-box" : "dim-box"}
          />
        )}
        {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
        {look && doc && (
          <AppearancePicker
            key={JSON.stringify(look.targets)}
            x={look.x}
            y={look.y}
            {...lookInfoAll(doc as Record<string, unknown>, view, look.targets)}
            onChange={(a) => runLook(look.targets, a)}
            onPreview={(a) => setLookTry(a === undefined ? null : { targets: look.targets, look: a })}
            onClose={() => {
              setLook(null);
              setLookTry(null);
            }}
          />
        )}
        {whatsWrongOpen && !sketch && mode === "model" && (
          <WhatsWrong
            problems={problems}
            shown={shownProblem}
            onShow={showProblem}
            onFix={fixProblem}
            onClose={() => {
              setWhatsWrongOpen(false);
              setShownProblem(null);
            }}
          />
        )}
        {pmOpen && doc && (
          <ParametersManager
            doc={doc}
            dispatch={d.dispatch}
            onError={(text) => setNotice({ kind: "error", text })}
            onGoTo={(id) => {
              setPmOpen(false);
              setSelectedFeature(id);
              setRightTab("properties");
              requestTree("reveal", id);
            }}
            onClose={() => setPmOpen(false)}
          />
        )}
        {nameParam && <NameParameter x={nameParam.x} y={nameParam.y} suggested={nameParam.suggested} value={nameParam.field.value} onDone={createParameter} />}
        {historyOpen && (
          <HistoryList
            past={d.steps.past}
            future={d.steps.future}
            busy={!!session}
            onGo={(n) => {
              d.goTo(n);
              setHistoryOpen(false);
            }}
            onClose={() => setHistoryOpen(false)}
          />
        )}
        {session && sessionApi.guard && (
          <div className="session-guard" role="alertdialog" aria-label={`${sessionLabel(session)} is open`} data-testid="session-guard">
            <p data-testid="session-guard-text">{sessionApi.guardText}</p>
            <div className="session-guard-actions">
              {sessionApi.guard.failing ? (
                <button className="primary" onClick={() => sessionApi.answer("keepError")} data-testid="guard-keep-error" autoFocus>
                  Keep it with the error
                </button>
              ) : (
                !sessionApi.guard.noKeep && (
                  <button className="primary" onClick={() => sessionApi.answer("ok")} data-testid="guard-ok" autoFocus>
                    <Icon name="check" size={14} /> OK
                  </button>
                )
              )}
              <button onClick={() => sessionApi.answer("cancel")} data-testid="guard-cancel">
                <Icon name="x" size={14} /> {session.kind === "create" ? "Cancel it" : "Cancel the changes"}
              </button>
              <button onClick={() => sessionApi.answer("back")} data-testid="guard-back">
                Back to {session.id}
              </button>
            </div>
          </div>
        )}
        {shortcutBar && !sketch && (
          <Popup x={shortcutBar.x} y={shortcutBar.y} bar onClose={() => setShortcutBar(null)} label="Shortcut bar" testId="shortcut-bar">
            {(close) =>
              (mode === "model"
                ? MODEL_TOOLS.map((t) => ({ id: t.id, icon: t.icon, label: t.label, disabled: t.disabled?.(toolCtx), run: () => runTool(t.id) }))
                : [
                    { id: "drawing-new", icon: "drawing" as IconName, label: "New drawing", disabled: undefined, run: () => void newDrawing() },
                    { id: "drawing-new-assembly", icon: "assembly" as IconName, label: "New assembly drawing (exploded view, BOM, balloons)", disabled: (doc?.assembly as Assembly | undefined)?.components?.length ? undefined : "there is no assembly", run: () => void newAssemblyDrawing() },
                    { id: "balloon-all", icon: "balloon" as IconName, label: "Balloon all", disabled: !sheet ? "No drawing yet" : undefined, run: balloonAll },
                    { id: "export-pdf", icon: "export" as IconName, label: "Export PDF", disabled: !sheet ? "No drawing yet" : undefined, run: () => void exportDrawing("pdf") },
                  ]
              ).map((t) => (
                <ToolButton
                  key={t.id}
                  icon={t.icon}
                  label={t.label}
                  disabled={!!t.disabled}
                  title={t.disabled}
                  testId={`bar-${t.id}`}
                  onClick={() => {
                    close();
                    t.run();
                  }}
                />
              ))
            }
          </Popup>
        )}
        {profileCard && doc && (
          <ProfileCard
            key={profileCard}
            doc={doc}
            sketchId={profileCard}
            library={library}
            onSave={(def, fav, prev) => void saveProfileCard(def, fav, prev)}
            onClose={() => setProfileCard(null)}
            onSuggest={suggestNames}
          />
        )}
        {mode !== "drawing" && !vrPlacing && vrReview}
        {photosOpen && <PhotoGallery variant="dialog" photos={walkPhotos} onClose={() => setPhotosOpen(false)} />}
        {shareDialog}
        {ask.settingsOpen && (
          <AskSettingsDialog
            settings={ask.settings}
            onSave={ask.setSettings}
            onFollow={(path, bridge) => {
              ask.setSettings({ ...ask.settings, bridge: { ...bridge, followPath: path } });
              ask.setSettingsOpen(false);
              void follow.start(path, bridge);
            }}
            tab={settingsTab}
            vr={{
              start: vrStart,
              onPlace: () => {
                ask.setSettingsOpen(false);
                if (mode !== "model" && mode !== "assembly") setMode("model");
                setVrPlacing(true);
              },
              onClear: () => {
                const problem = patchVr({ start: undefined });
                if (problem) setNotice({ kind: "error", text: problem });
              },
              views: vrNotes.views,
              onViews: (views) => setVrNotes({ views }),
              site: vrSun.site,
              sun: vrSun.sun,
              onSun: (patch) => {
                const problem = patchVr(patch);
                if (problem) setNotice({ kind: "error", text: problem });
              },
            }}
            onClose={() => {
              ask.setSettingsOpen(false);
              setSettingsTab("assistant");
            }}
          />
        )}
      </div>
      </ValueMenuContext.Provider>
    </ParametersContext.Provider>
  );
}

/** What to do first, when nothing is selected: the toolbar's tools, in the order a part is made. */
function Help() {
  const step = (icon: IconName, title: string, text: ReactNode) => (
    <li>
      <span className="help-icon">
        <Icon name={icon} />
      </span>
      <span>
        <strong>{title}</strong> {text}
      </span>
    </li>
  );
  return (
    <div className="help" data-testid="help">
      <h2>Getting started</h2>
      <ol className="help-steps">
        {step("sketch", "Sketch", <>on a plane or a flat face. Draw, add relations to what you select, dimension with Smart Dimension (D), then Finish sketch.</>)}
        {step("extrude", "Extrude or Cut", "the selected (or latest) sketch into a solid, or out of one.")}
        {step("hole", "Hole, Fillet, Chamfer", "on what you click: a flat face for a hole, edges (Ctrl- or Shift-click for more) for a fillet or chamfer.")}
        {step("pattern", "Pattern or Mirror", "the feature selected in the tree; Mirror, and Split and Move on the Bodies tab, work on the clicked body too.")}
        {step("plane", "Plane, Axis, Point", "on the Reference tab: select faces, edges, vertices or planes first, and it makes the reference they mean (a face: an offset plane; three vertices: a plane through them; a round face: its axis).")}
        {step("member", "Member", "on the Weldments tab: tick Weldment profile on a sketch to add a section, then add members from Sections.")}
        {step("ask", "Right-click", "anything (a feature, face, edge, body, or empty space) for its menu; Ask AI… at the bottom asks about it or describes a change.")}
        {step(
          "move",
          "Mouse and keys",
          "the usual CAD way: middle-drag rotates the part in place, Ctrl+middle pans, the wheel zooms; middle-click the part to pin the centre it turns about (Esc clears it). The cube and the triad turn the view; Space for views, S for the shortcut bar, Ctrl+1–8 for the standard views. Settings changes them.",
        )}
      </ol>
      <p className="muted small">
        Select a feature in the tree to edit it. Every change can be undone (Ctrl+Z). Drop a part file, a STEP file (as a part or a body), a DXF (as a sketch), a drawing (PDF or image) or a photo of a part on the
        window to start from it. All lengths are in millimetres.
      </p>
    </div>
  );
}

/** Drawing mode before there is a drawing: what it will make, and how to work on it. */
function DrawingHelp() {
  const step = (icon: IconName, title: string, text: string) => (
    <li>
      <span className="help-icon">
        <Icon name={icon} />
      </span>
      <span>
        <strong>{title}</strong> {text}
      </span>
    </li>
  );
  return (
    <div className="help" data-testid="help">
      <h2>Drawings</h2>
      <ol className="help-steps">
        {step("drawing", "New drawing", "plans a sheet from the part: views, overall sizes, hole callouts, balloons and the cut list.")}
        {step("view", "Drag a view", "to place it; click a view or an annotation to edit it on the right.")}
        {step("ask", "Right-click", "a view or an annotation for its menu; Ask AI… asks for a change, like a missing dimension.")}
        {step("export", "Export PDF or SVG", "when the checks are all green.")}
      </ol>
      <p className="muted small">The sheet follows the model: change a size and the drawing updates.</p>
    </div>
  );
}




/** A view with its bounding box worked out from its mesh, when it has none (an assembly's: where a section starts and its slider runs). */
function withMeshBox(v: RebuildView): RebuildView {
  if (v.measurements?.boundingBox) return v;
  const p = v.mesh?.positions;
  if (!p?.length) return v;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3)
    for (let k = 0; k < 3; k++) {
      if (p[i + k] < min[k]) min[k] = p[i + k];
      if (p[i + k] > max[k]) max[k] = p[i + k];
    }
  const size: [number, number, number] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  return { ...v, measurements: { ...(v.measurements ?? {}), boundingBox: { min, max, size } } as RebuildView["measurements"] };
}
