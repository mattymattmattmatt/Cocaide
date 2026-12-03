// An agent's editing session on one document. Every tool call goes through
// call(): edits run as transactions (apply, rebuild, keep only if nothing new
// broke), each call is logged next to the revision it produced, and the
// document is saved after every committed change.
//
// Node only (files, hashing). The MCP server is a thin layer over this.

import { membersFromSketch } from "../weldment/sketchFrame";
import { planStair, type StairSpec } from "../weldment/stairs";
import { planWallFrame, type WallFrameSpec } from "../weldment/wallFrame";
import { frameTemplate, type FrameTemplate } from "../weldment/frameTemplates";
import { framesOf } from "../weldment/sketchNodes";
import { assemblyBom } from "../assembly/bom";
import { composePack, packParts } from "../drafting/pack";
import type { ComposeContext } from "../drafting/compose";
import { runAssemblyTool, ASSEMBLY_TOOLS, type AssemblyEnv } from "../assembly/tools";
import type { PartTopology } from "../assembly/resolve";
import { partDocuments } from "../assembly/model";
import { placementOf } from "../assembly/transform";
import { assemblyInterference, assemblyMaterialAlong, assemblySTEP } from "../kernel/assembly";
import { describeEdges, describeFaces } from "../kernel/topology";
import { scoped } from "../kernel/oc";
import { stepPart } from "../ui/files/plan";
import { exampleParts } from "./examples";
import type { Assembly } from "../doc/types";
import { libraryProfileCommand } from "../weldment/libraryTool";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { apply, nextId, type Command, type RawDocument } from "../doc/commands";
import { formatDocument } from "../doc/format";
import { createHistory, record, redo, undo, canRedo, canUndo, type History } from "../doc/history";
import { documentParameters, resolveExpressions } from "../doc/parameters";
import { exportRefusal } from "../doc/photo";
import type { DrawingGeometry } from "../ask/kernel";
import { bodyPart, bodyPartFile } from "../doc/bodyPart";
import { geometryKey } from "../doc/drawing";
import type { Constraint, SketchEntity, Vec2, Vec3 } from "../doc/types";
import { drawingChecks } from "../drafting/checks";
import { composeDrawing, type ComposedSheet } from "../drafting/compose";
import { withRefHints } from "../drafting/refHints";
import type { Drawing } from "../doc/types";
import { keepScales } from "../drafting/fit";
import { fitViews } from "../drafting/fit";
import { sheetDXF } from "../drafting/dxf";
import { listGeoRefs } from "../drafting/georef";
import { drawingPDF, type FontFile } from "../drafting/pdf";
import { DEFAULT_VIEWS, planDrawing } from "../drafting/plan";
import { viewSpecs } from "../drafting/specs";
import { sheetSVG } from "../drafting/svg";
import type { ViewSpec } from "../kernel/drawingViews";
import { deflateSync } from "node:zlib";
import { allErrors, isObject, validateDocument } from "../doc/validate";
import { sketchDof } from "../geom/solver";
import { heapBytes, loadOC, rebuild, RECYCLE_HEAP_BYTES, recycleOC, tessellate, type OC, type RebuildResult } from "../kernel";
import { edgeSummary, faceSummary, measurementSummary, newFailures, round6, selectOn, shotData, shotOf, type Picked } from "../kernel/inspect";
import { encodePNG } from "../render/png";
import { VIEWS, type Camera } from "../render/raster";
import { encodeSTL } from "../render/stl";
import { exportPartSTEP } from "../kernel/stepPart";
import { csvHeaderRows, exportBase, partProperties } from "../doc/properties";
import { cutListOf } from "../weldment/items";
import { nestCutList } from "../weldment/nesting";
import { DEFAULT_CUT_COLUMNS } from "../weldment/columns";
import { cutListCsvV2, cutListXlsx, cuttingPlanHtml } from "../weldment/exports";
import { flatQuery } from "../kernel/flat";
import { writeDxf } from "../io/dxf";
import { sketchToDxf } from "../io/dxfSketch";
import { plateFiles, platesSummary } from "../io/plates";
import { zipFiles } from "../io/zip";
import { MAX_STEP_CHARS } from "../features/import/stepText";
import { agentView, sizeText } from "../features/import/doc";
import { selectorHealth } from "./health";
import { LocalKernel } from "../ask/kernel";
import { autoDetail, findingsOf, makePlan } from "../ask/detail/auto";
import { detailState } from "../ask/detail/execute";
import { planBrief, planWith, type DetailPlan } from "../ask/detail/plan";
import { sheetRaster } from "../ask/detail/raster";
import { commandMade, expandTool, planBatch } from "../ask/tools/batch";
import { facePlane, getSketch, listDatums, listEdges, listFaces, measureBetween, partSummary } from "../ask/tools/inspect";
import { planReply, readPlan, runChecks, type Plan } from "../ask/tools/plan";
import { referenceSection, sectionIndex } from "../mcp/sections";

export interface SessionOptions {
  /** The starting document (parsed JSON). */
  doc: unknown;
  /** Saved here after every committed change. Without it the session is in memory only. */
  docPath?: string;
  /** Command log, JSON Lines, appended to. */
  logPath?: string;
  /** Exports and screenshots go here. Defaults to the document's folder, else the working directory. */
  outDir?: string;
  /** What the agent may change (see doc/scope.ts). Absent: anything. */
  writeScope?: string[];
  /** Named cameras for screenshot, in addition to the built-in views. */
  cameras?: Record<string, Camera>;
  /** Start a fresh kernel when its heap passes this size. */
  recycleBytes?: number;
}

export interface CallResult {
  /** Short JSON for the agent. Always has ok; has error when ok is false. */
  result: { ok: boolean; error?: string } & Record<string, unknown>;
  /** PNG bytes (screenshot only). */
  image?: Uint8Array;
}

/** Tools that can change the document. Replay re-runs these. */
export const EDIT_TOOLS = [
  "addFeature",
  "updateFeature",
  "deleteFeature",
  "reorderFeature",
  "suppressFeature",
  "setFolder",
  "suppressFolder",
  "setParameter",
  "deleteParameter",
  "renameBody",
  "setNode",
  "membersFromSketch",
  "frameLayout",
  "stair",
  "wallFrame",
  "renameNode",
  "setWeld",
  "setBodyMaterial",
  "setAppearance",
  "newDrawing",
  "setSheet",
  "addSheet",
  "renameSheet",
  "deleteSheet",
  "moveSheet",
  "setDrawingOptions",
  "setView",
  "moveView",
  "fitViews",
  "setTable",
  "setAnnotation",
  "editAnnotation",
  "setDimension",
  "renameDimension",
  "setDriven",
  "renameParameter",
  "addEntity",
  "updateEntity",
  "deleteEntity",
  "addConstraint",
  "deleteConstraint",
  "undo",
  "redo",
  "batch",
  "sketchProfile",
  "fullyDefine",
  "holes",
  "setProperties",
  "setCutList",
  "addLibraryProfile",
  "importStep",
  "applyDetailPlan",
  "deleteAnnotations",
  "insertComponent",
  "setComponent",
  "deleteComponent",
  "addMate",
  "editMate",
  "deleteMate",
  "copyToHoles",
  "boltHoles",
  "explodeAssembly",
  "drawPart",
] as const;
export const READ_TOOLS = [
  "listFeatures",
  "getFeature",
  "validate",
  "rebuild",
  "measure",
  "exportSTEP",
  "exportSTL",
  "screenshot",
  "drawing",
  "geoRefs",
  "exportDrawing",
  "exportDrawingPack",
  "saveBody",
  "partSummary",
  "listFaces",
  "listEdges",
  "measureBetween",
  "getSketch",
  "facePlane",
  "listDatums",
  "reference",
  "reportToolIssue",
  "plan",
  "exportDxf",
  "cutList",
  "exportCutList",
  "detailPlan",
  "checkDrawing",
  "renderSheet",
  "assembly",
  "mateFeatures",
  "suggestMates",
  "checkAssembly",
  "exportAssemblySTEP",
] as const;
export type ToolName = (typeof EDIT_TOOLS)[number] | (typeof READ_TOOLS)[number];

export interface LogSession {
  type: "session";
  at: string;
  writeScope: string[] | null;
  docPath: string | null;
  revision: number;
  hash: string;
  /** The full starting document, so the run can be replayed. */
  document: string;
}

export interface LogCall {
  type: "call";
  seq: number;
  at: string;
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  error?: string;
  /** Revision and hash after the call. */
  revision: number;
  hash: string;
  changed: boolean;
  ms: number;
  /** Written file, for exports and screenshots. */
  file?: string;
}

export type LogEntry = LogSession | LogCall;

const MAX_IMAGE = 1600;

export class AgentSession {
  doc: RawDocument;
  revision = 0;
  hash: string;
  readonly writeScope: string[] | undefined;
  /** Features this session added. The agent may keep editing what it made. */
  readonly owned = new Set<string>();
  private oc: OC;
  private built: RebuildResult;
  private history: History;
  private queue: Promise<unknown> = Promise.resolve();
  private seq = 0;
  private readonly outDir: string;
  private readonly cameras: Record<string, Camera>;
  /** The AI tools' kernel queries (listFaces, measureBetween ...): the shared tools over a port on this session's kernel. */
  private readonly inspector: LocalKernel;
  /** The agent's build plan, when it made one: partSummary runs its checks on the part as it is. */
  private plan: Plan | null = null;
  /** The drawing's detailing plan by rules (detailPlan), for applyDetailPlan (wave Q3B). */
  private detailing: DetailPlan | null = null;

  private constructor(
    private readonly opts: SessionOptions,
    oc: OC,
    doc: RawDocument,
  ) {
    this.oc = oc;
    this.doc = doc;
    this.writeScope = opts.writeScope;
    const text = formatDocument(doc);
    this.hash = sha256(text);
    this.history = createHistory(text);
    this.built = rebuild(doc, oc);
    this.inspector = new LocalKernel(() => this.oc);
    this.outDir = resolve(opts.outDir ?? (opts.docPath ? dirname(opts.docPath) : process.cwd()));
    this.cameras = { ...VIEWS, ...opts.cameras };
    this.log({
      type: "session",
      at: new Date().toISOString(),
      writeScope: opts.writeScope ?? null,
      docPath: opts.docPath ? resolve(opts.docPath) : null,
      revision: 0,
      hash: this.hash,
      document: text,
    });
  }

  static async open(opts: SessionOptions): Promise<AgentSession> {
    if (!isObject(opts.doc) || !Array.isArray(opts.doc.features)) {
      throw new Error("document: not a document (needs a features array)");
    }
    const oc = await loadOC();
    return new AgentSession(opts, oc, structuredClone(opts.doc) as RawDocument);
  }

  /** A new, empty document named after the file. */
  static emptyDocument(path: string): RawDocument {
    const name = basename(path).replace(/\.cocaide\.json$|\.json$/, "") || "untitled";
    return { version: 1, units: "mm", name, features: [] };
  }

  /** Runs one tool. Calls are serialized; each is logged. */
  call(tool: string, args: Record<string, unknown> = {}): Promise<CallResult> {
    const run = this.queue.then(() => this.dispatch(tool, args ?? {}));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Frees the kernel objects this session holds. */
  close(): void {
    this.built.dispose();
    this.inspector.reset();
  }

  get text(): string {
    return this.history.present;
  }

  private async dispatch(tool: string, args: Record<string, unknown>): Promise<CallResult> {
    const t0 = performance.now();
    const before = this.revision;
    let out: CallResult;
    try {
      out = await this.run(tool, args);
    } catch (e) {
      out = { result: { ok: false, error: `${tool}: ${e instanceof Error ? e.message : String(e)}` } };
    }
    const entry: LogCall = {
      type: "call",
      seq: ++this.seq,
      at: new Date().toISOString(),
      tool,
      args,
      ok: out.result.ok,
      revision: this.revision,
      hash: this.hash,
      changed: this.revision !== before,
      ms: Math.round(performance.now() - t0),
    };
    if (out.result.error) entry.error = out.result.error;
    if (typeof out.result.file === "string") entry.file = out.result.file;
    this.log(entry);
    await this.maybeRecycle();
    return out;
  }

  /** An assembly part's faces and edges, built here and kept by its geometry. */
  private partTopology = new Map<string, PartTopology>();
  private topologyOf(part: Record<string, unknown>): PartTopology | string {
    const key = geometryKey(part);
    const known = this.partTopology.get(key);
    if (known) return known;
    const r = rebuild(part, this.oc);
    try {
      if (!r.solid) return r.errors.join("; ") || "nothing builds";
      const solid = r.solid;
      const topo = scoped((s) => {
        const f = describeFaces(this.oc, s, solid);
        return { faces: f.infos, edges: describeEdges(this.oc, s, solid, f.faces).infos, holes: r.holes, datums: r.datums, ...(Object.keys(r.nodes ?? {}).length ? { nodes: r.nodes } : {}) };
      });
      if (this.partTopology.size > 24) this.partTopology.clear();
      this.partTopology.set(key, topo);
      return topo;
    } finally {
      r.dispose();
    }
  }

  /** A part from a file next to the document: a .cocaide.json part, or a STEP file as an imported part. */
  private readPartFile(path: string): Record<string, unknown> | string {
    const full = resolve(this.opts.docPath ? dirname(this.opts.docPath) : process.cwd(), path.trim());
    let text: string;
    try {
      text = readFileSync(full, "utf8");
    } catch {
      return `no file ${full}`;
    }
    if (/\.(step|stp)$/i.test(full)) {
      const made = stepPart(basename(full), text);
      return typeof made === "string" ? made : (made.doc as Record<string, unknown>);
    }
    try {
      const doc = JSON.parse(text) as unknown;
      return isObject(doc) ? doc : `${basename(full)} isn't a part document`;
    } catch (e) {
      return `${basename(full)} isn't JSON: ${(e as Error).message}`;
    }
  }

  private assemblyEnv(): AssemblyEnv {
    return {
      doc: this.doc,
      topology: async (part) => this.topologyOf(part),
      examples: exampleParts(),
      readPart: async (path) => this.readPartFile(path),
      materialAlong: async (parts, components, lines) => {
        try {
          return scoped((s) => assemblyMaterialAlong(this.oc, s, parts, components, lines));
        } catch (e) {
          return (e as Error).message;
        }
      },
      interference: async (parts, components) => {
        try {
          return scoped((s) => assemblyInterference(this.oc, s, parts, components));
        } catch (e) {
          return (e as Error).message;
        }
      },
    };
  }

  private async assemblyTool(tool: string, a: Record<string, unknown>): Promise<CallResult> {
    const out = await runAssemblyTool(tool, a, this.assemblyEnv());
    if (!out.ok) return this.fail(`${tool}: ${out.error}`);
    if (!out.command) return { result: { ok: true, revision: this.revision, ...out.result } };
    const done = this.edit(out.command);
    return done.result.ok ? { result: { ...done.result, ...out.result } } : done;
  }

  private exportAssemblySTEP(a: Record<string, unknown>): CallResult {
    const asm = isObject(this.doc.assembly) ? (this.doc.assembly as unknown as Assembly) : null;
    if (!asm?.components?.length) return this.fail("exportAssemblySTEP: there is no assembly (insertComponent puts parts in)");
    const name = typeof a.name === "string" && a.name.trim() ? a.name.trim() : `${typeof this.doc.name === "string" ? this.doc.name : "part"}-assembly`;
    let text: string;
    try {
      text = scoped((s) => assemblySTEP(this.oc, s, name, partDocuments(this.doc as Record<string, unknown>, asm), asm.components.map((k) => ({ id: k.id, part: k.part, ...placementOf(k), ...(k.appearance ? { appearance: k.appearance } : {}) }))));
    } catch (e) {
      return this.fail(`exportAssemblySTEP: ${(e as Error).message}`);
    }
    const path = join(this.outDir, name.endsWith(".step") ? name : `${name}.step`);
    mkdirSync(this.outDir, { recursive: true });
    writeFileSync(path, text);
    return { result: { ok: true, file: path, bytes: Buffer.byteLength(text), components: asm.components.length, revision: this.revision } };
  }

  private async run(tool: string, a: Record<string, unknown>): Promise<CallResult> {
    if (ASSEMBLY_TOOLS.has(tool)) return this.assemblyTool(tool, a);
    if (tool === "exportAssemblySTEP") return this.exportAssemblySTEP(a);
    switch (tool as ToolName) {
      case "addFeature": {
        const feature = isObject(a.feature) ? { ...a.feature } : a.feature;
        if (!isObject(feature)) return this.fail("addFeature: feature must be an object");
        if (feature.id === undefined && typeof feature.op === "string") feature.id = nextId(this.doc, feature.op);
        const done = this.edit({ type: "addFeature", feature, index: a.index as number | undefined });
        if (done.result.ok) {
          this.owned.add(String(feature.id));
          done.result.id = feature.id;
        }
        return done;
      }
      case "updateFeature":
        return this.edit({ type: "updateFeature", id: String(a.id), patch: isObject(a.patch) ? a.patch : {} });
      case "deleteFeature":
        return this.edit({ type: "deleteFeature", id: String(a.id) });
      case "reorderFeature":
        return this.edit({ type: "reorderFeature", id: String(a.id), index: a.index as number, ...(a.folder === null || typeof a.folder === "string" ? { folder: a.folder } : {}) });
      case "setFolder":
        return this.edit({ type: "setFolder", id: String(a.id), folder: a.folder === null ? null : isObject(a.folder) ? (a.folder as { name?: string; features?: string[] }) : {} });
      case "suppressFolder":
        return this.edit({ type: "suppressFolder", id: String(a.id), suppressed: a.suppressed !== false });
      case "suppressFeature":
        return this.edit({ type: "suppressFeature", id: String(a.id), suppressed: a.suppressed !== false });
      case "setParameter":
        return this.edit({ type: "setParameter", name: String(a.name), value: a.value as number | string });
      case "renameParameter":
        return this.edit({ type: "renameParameter", from: String(a.from), to: String(a.to) });
      case "deleteParameter":
        return this.edit({ type: "deleteParameter", name: String(a.name) });
      case "renameBody":
        return this.edit({ type: "renameBody", from: String(a.from), to: String(a.to) });
      case "setNode":
        return this.edit({ type: "setNode", name: String(a.name), at: Array.isArray(a.at) ? (a.at as (number | string)[]) : isObject(a.at) ? { sketch: String(a.at.sketch), point: String(a.at.point) } : null });
      case "frameLayout": {
        const t = frameTemplate(this.doc, { kind: a.kind as FrameTemplate, width: Number(a.width), height: Number(a.height), ...(a.depth !== undefined ? { depth: Number(a.depth) } : {}), ...(a.posts !== undefined ? { posts: Number(a.posts) } : {}), ...(a.rise !== undefined ? { rise: Number(a.rise) } : {}), ...(a.bays !== undefined ? { bays: Number(a.bays) } : {}), ...(a.bay !== undefined ? { bay: Number(a.bay) } : {}) });
        if ("error" in t) return this.fail(`frameLayout: ${t.error}`);
        return this.editMany(t.commands, { extra: { sketch: t.sketch } });
      }
      case "wallFrame": {
        const r = planWallFrame(this.doc, a as unknown as WallFrameSpec);
        if (!r.ok) return this.fail(`wallFrame: ${r.error}`);
        return this.editMany(r.commands, { extra: { report: r.report, features: r.features.length } });
      }
      case "stair": {
        const r = planStair(this.doc, a as unknown as StairSpec);
        if (!r.ok) return this.fail(`stair: ${r.error}`);
        return this.editMany(r.commands, { extra: { report: r.report, features: r.features.length } });
      }
      case "membersFromSketch": {
        const r = membersFromSketch(this.doc, a, framesOf(this.built.sketches));
        if (!r.ok) return this.fail(`membersFromSketch: ${r.error}`);
        return this.editMany(r.commands, { extra: { members: r.members, joints: r.joints, nodes: r.nodes, ...(r.skipped.length ? { skipped: r.skipped } : {}), ...(r.warnings.length ? { warnings: r.warnings } : {}) } });
      }
      case "renameNode":
        return this.edit({ type: "renameNode", from: String(a.from), to: String(a.to) });
      case "setWeld":
        return this.edit({ type: "setWeld", id: String(a.id), weld: isObject(a.weld) ? a.weld : null });
      case "setBodyMaterial":
        return this.edit({ type: "setBodyMaterial", body: String(a.body), material: isObject(a.material) ? a.material : null });
      case "setAppearance":
        return this.edit({
          type: "setAppearance",
          ...(typeof a.body === "string" ? { body: a.body } : {}),
          ...(typeof a.feature === "string" ? { feature: a.feature } : {}),
          ...(typeof a.component === "string" ? { component: a.component } : {}),
          appearance: isObject(a.appearance) ? a.appearance : null,
        });
      case "saveBody":
        return this.saveBody(String(a.body), a.file);
      case "setProperties":
        return isObject(a.patch) ? this.edit({ type: "setProperties", patch: a.patch }) : this.fail("setProperties: patch must be an object of part properties");
      case "addLibraryProfile": {
        const cmd = libraryProfileCommand(a);
        return typeof cmd === "string" ? this.fail(cmd) : this.edit(cmd);
      }
      case "setCutList":
        return isObject(a.patch) ? this.edit({ type: "setCutList", patch: a.patch }) : this.fail("setCutList: patch must be an object of cut list settings");
      case "cutList":
        return this.cutList();
      case "exportCutList":
        return this.exportCutList(a);
      case "importStep":
        return this.importStep(a);
      case "exportDxf":
        return this.exportDxf(a);
      case "newDrawing": {
        if (!this.built.solid || !this.built.measurements) return this.fail("newDrawing: there is no solid to draw yet");
        const drawing = planDrawing(this.doc, this.built.measurements, this.geometry(DEFAULT_VIEWS), typeof a.date === "string" ? { date: a.date } : {});
        return this.edit({ type: "setDrawing", drawing });
      }
      case "setSheet":
        return this.edit({ type: "setSheet", patch: isObject(a.patch) ? a.patch : {}, ...(typeof a.sheet === "string" ? { sheet: a.sheet } : {}) });
      case "addSheet":
        return this.edit({ type: "addSheet", ...(typeof a.id === "string" ? { id: a.id } : {}), ...(isObject(a.sheet) ? { sheet: a.sheet } : {}), ...(typeof a.index === "number" ? { index: a.index } : {}) });
      case "renameSheet":
        return this.edit({ type: "renameSheet", id: String(a.id), name: String(a.name ?? "") });
      case "deleteSheet":
        return this.edit({ type: "deleteSheet", id: String(a.id) });
      case "moveSheet":
        return this.edit({ type: "moveSheet", id: String(a.id), index: Number(a.index) });
      case "setDrawingOptions":
        return isObject(a.patch) ? this.edit({ type: "setDrawingOptions", patch: a.patch }) : this.fail("setDrawingOptions: patch must be an object (standard, units, generalTolerance, properties, revisions)");
      case "setView":
        return this.edit({ type: "setView", id: String(a.id), view: isObject(a.view) ? a.view : null, ...(typeof a.sheet === "string" ? { sheet: a.sheet } : {}) });
      case "moveView":
        return this.edit({ type: "moveView", id: String(a.id), ...(a.at === null || Array.isArray(a.at) ? { at: a.at as Vec2 | null } : {}), ...(typeof a.sheet === "string" ? { sheet: a.sheet } : {}) });
      case "fitViews": {
        // Fit views to sheet (Phase Q wave Q4): the views laid out afresh at the largest standard scale that fits, stored.
        const v = validateDocument(this.doc, { sketchFrames: framesOf(this.built.sketches) });
        const sheet = v.drawing?.sheets.find((x) => (typeof a.sheet === "string" ? x.id === a.sheet : true));
        if (!v.drawing || !sheet) return this.fail(v.drawing ? `fitViews: no sheet "${String(a.sheet)}"` : "fitViews: the part has no drawing (newDrawing makes one)");
        const geometry = this.built.solid ? this.geometry(viewSpecs(v.drawing)) : null;
        const r = fitViews(this.doc, { measurements: this.built.measurements, geometry }, sheet);
        return "error" in r ? this.fail(r.error) : this.editMany(r.commands);
      }
      case "setAnnotation":
        return this.edit({ type: "setAnnotation", id: String(a.id), annotation: isObject(a.annotation) ? a.annotation : null, ...(typeof a.sheet === "string" ? { sheet: a.sheet } : {}) });
      case "editAnnotation":
        return isObject(a.patch) ? this.edit({ type: "editAnnotation", id: String(a.id), patch: a.patch }) : this.fail("editAnnotation: patch must be an object of the fields to change (null removes one)");
      case "setTable":
        return this.edit({ type: "setTable", id: String(a.id), table: isObject(a.table) ? a.table : null, ...(typeof a.sheet === "string" ? { sheet: a.sheet } : {}) });
      case "drawing":
        return this.drawing();
      case "geoRefs":
        return this.geoRefs(String(a.view ?? ""));
      case "exportDrawing":
        this.composed();
        return this.exportDrawing(a.format, a.file, a.sheet);
      case "drawPart":
        return await this.drawPart(a);
      case "exportDrawingPack":
        this.composed();
        return await this.exportDrawingPack(a);
      case "setDimension":
        return this.edit({ type: "setDimension", sketch: String(a.sketch), ...(typeof a.index === "number" ? { index: a.index } : {}), ...(typeof a.name === "string" ? { name: a.name } : {}), value: a.value as number | string });
      case "renameDimension":
        return this.edit({ type: "renameDimension", sketch: String(a.sketch), ...(typeof a.index === "number" ? { index: a.index } : {}), ...(typeof a.name === "string" ? { name: a.name } : {}), to: String(a.to) });
      case "setDriven":
        return this.edit({ type: "setDriven", sketch: String(a.sketch), ...(typeof a.index === "number" ? { index: a.index } : {}), ...(typeof a.name === "string" ? { name: a.name } : {}), driven: a.driven !== false });
      case "addEntity":
        return this.edit({ type: "addEntity", sketch: String(a.sketch), entity: isObject(a.entity) ? a.entity : {} });
      case "updateEntity":
        return this.edit({ type: "updateEntity", sketch: String(a.sketch), id: String(a.id), patch: isObject(a.patch) ? a.patch : {} });
      case "deleteEntity":
        return this.edit({ type: "deleteEntity", sketch: String(a.sketch), id: String(a.id) });
      case "addConstraint":
        return this.edit({ type: "addConstraint", sketch: String(a.sketch), constraint: isObject(a.constraint) ? a.constraint : {} });
      case "deleteConstraint":
        return this.edit({ type: "deleteConstraint", sketch: String(a.sketch), index: a.index as number });
      case "undo":
      case "redo":
        return this.step(tool as "undo" | "redo");
      case "listFeatures":
        return { result: this.listFeatures() };
      case "getFeature":
        return this.getFeature(String(a.id));
      case "validate":
        return this.validate();
      case "rebuild":
        return this.rebuildNow();
      case "measure":
        return this.measure(a.selector);
      case "exportSTEP":
      case "exportSTL":
        return this.exportFile(tool as "exportSTEP" | "exportSTL", a.file);
      case "screenshot":
        return this.screenshot(a);
      case "batch":
        return this.batch(a);
      case "sketchProfile":
      case "fullyDefine":
      case "holes":
        return this.helper(tool, a);
      case "partSummary": {
        // With a plan, its checks on the part as it is now: the self-check of a build.
        const out = await partSummary(this.doc, this.inspector);
        if (this.plan?.checks.length) out.planChecks = runChecks(this.plan.checks, this.built.measurements);
        return { result: out };
      }
      case "listFaces":
        return { result: await listFaces(this.doc, this.inspector, a) };
      case "listEdges":
        return { result: await listEdges(this.doc, this.inspector, a) };
      case "measureBetween":
        return { result: await measureBetween(this.doc, this.inspector, a) };
      case "getSketch":
        return { result: await getSketch(this.doc, this.inspector, a) };
      case "facePlane":
        return { result: await facePlane(this.doc, this.inspector, a) };
      case "listDatums":
        return { result: await listDatums(this.doc, this.inspector) };
      case "reportToolIssue": {
        if (typeof a.problem !== "string" || !a.problem.trim()) return this.fail("reportToolIssue: problem must say what went wrong");
        return { result: { ok: true, noted: true, message: "Noted in the user's tool-issue log. Carry on with the task." } };
      }
      case "reference": {
        const section = typeof a.section === "string" ? a.section : "";
        const text = section ? referenceSection(section) : null;
        if (text) return { result: { ok: true, section, text } };
        return section ? this.fail(`reference: no section "${section}"; sections:\n${sectionIndex()}`) : { result: { ok: true, sections: sectionIndex() } };
      }
      case "detailPlan":
      case "applyDetailPlan":
      case "checkDrawing":
      case "renderSheet":
      case "deleteAnnotations":
        return this.detail(tool, a);
      case "plan": {
        const p = readPlan(a);
        if (typeof p === "string") return this.fail(p);
        this.plan = p;
        return { result: planReply(p, this.built.measurements) };
      }
      default:
        return this.fail(`unknown tool "${tool}" (tools: ${[...EDIT_TOOLS, ...READ_TOOLS].join(", ")})`);
    }
  }

  // ------------------------------------------------------------ detailing (wave Q3B)

  /** The detailing tools: the plan by rules, carrying it out as one revision, the critic, the sheet as a picture. */
  private async detail(tool: string, a: Record<string, unknown>): Promise<CallResult> {
    const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);
    try {
      switch (tool) {
        case "detailPlan":
        case "applyDetailPlan": {
          const view = typeof a.view === "string" ? a.view : undefined;
          const options = isObject(a.options) ? (a.options as never) : undefined;
          const plan = tool === "applyDetailPlan" && this.detailing && !options && (!view || this.detailing.view === view) ? this.detailing : (await makePlan(this.doc, this.inspector, { ...(view ? { view } : {}), ...(options ? { options } : {}) })).plan;
          this.detailing = plan;
          if (tool === "detailPlan") return { result: { ok: true, ...planBrief(plan, false) } };
          const scope = this.writeScope ? [...this.writeScope, ...this.owned] : ["*"];
          const r = await autoDetail(this.doc, this.inspector, { plan: planWith(plan, { skip: strs(a.skip), only: strs(a.only) }), scope });
          if (!r.commands.length) return { result: { ok: true, changed: false, note: "the drawing already has everything the plan adds" } };
          const done = this.editMany(r.commands, { extra: { items: r.execution.results.map((x) => `${x.ok ? "✓" : "✗"} ${x.item}${x.error ? ` (${x.error})` : ""}`), findings: r.findings.map((f) => `${f.severity} (${f.rule}): ${f.message}`) } });
          return done;
        }
        case "checkDrawing": {
          // Composing keeps where the annotations point (and re-attaches any whose edge keys moved) before checking.
          this.composed();
          const findings = findingsOf(await detailState(this.doc, this.inspector), this.detailing ?? undefined);
          return { result: { ok: true, passes: !findings.some((f) => f.severity === "error"), findings: findings.map((f) => `${f.severity} (${f.rule}): ${f.message}`) } };
        }
        case "renderSheet": {
          // The session's composition (kept until the document changes): composing every sheet again for one picture
          // took minutes on a big assembly's drawing.
          const c = this.composed();
          const sheet = typeof a.sheet === "string" ? c?.sheets.find((x) => x.id === a.sheet) : c?.sheet;
          if (!sheet) return this.fail(c?.sheets.length ? `renderSheet: no sheet "${String(a.sheet)}" (sheets: ${c.sheets.map((x) => x.id).join(", ")})` : "renderSheet: the part has no drawing (newDrawing makes one)");
          const shot = await sheetRaster(sheet, { side: 1800 });
          return { result: { ok: true, sheet: sheet.id, width: shot.width, height: shot.height }, image: shot.png };
        }
        case "deleteAnnotations": {
          const ids = strs(a.ids) ?? [];
          if (!ids.length) return this.fail('deleteAnnotations: give "ids", the annotations to delete');
          return this.editMany(ids.map((id) => ({ type: "setAnnotation", id, annotation: null }) as Command));
        }
      }
      return this.fail(`unknown tool "${tool}"`);
    } catch (e) {
      return this.fail(`${tool}: ${(e as Error).message}`);
    }
  }

  // ------------------------------------------------------------ editing

  /** The transaction: apply (scope and schema checked), rebuild, commit only if no feature newly fails. */
  private edit(cmd: Command): CallResult {
    return this.editMany([cmd]);
  }

  /**
   * Several commands as one transaction: applied in order (scope and schema
   * checked; a feature an earlier one added is the session's to change),
   * rebuilt once, committed as one revision (one undo step) only if no
   * feature newly fails. A dry run reports the rebuild and keeps nothing.
   */
  private editMany(cmds: Command[], opts: { dryRun?: boolean; extra?: Record<string, unknown> } = {}): CallResult {
    const scope = this.writeScope ? [...this.writeScope, ...this.owned] : undefined;
    // A sheet stored without a scale (made before Phase Q wave Q4) keeps the one it shows, as the editor does it.
    // (They store what the sheet shows, as the editor does whatever is selected: outside the write scope.)
    const own = cmds;
    const kept = this.keptScales(cmds);
    cmds = [...kept, ...cmds];
    let doc = this.doc;
    let made: Record<string, unknown> = {};
    for (const cmd of cmds) {
      const sketchFrames = framesOf(this.built.sketches);
      const applied = apply(doc, cmd, kept.includes(cmd) ? { sketchFrames } : { writeScope: scope, sketchFrames });
      if (!applied.ok) return this.fail(applied.error);
      // A single edit says what it made: an entity's id and solved geometry, a constraint's index.
      if (own.length === 1 && cmd === own[0] && cmd.type !== "addFeature") made = commandMade(doc, applied.doc, cmd);
      if (cmd.type === "addFeature") scope?.push(String((cmd.feature as Record<string, unknown>).id));
      doc = applied.doc;
    }
    const what = own.length === 1 ? own[0].type : "batch";
    const extra = { ...made, ...opts.extra };
    if (geometryKey(doc) === geometryKey(this.doc)) {
      // Only the drawing changed: the part is as it was.
      const text = formatDocument(doc);
      if (opts.dryRun) return { result: { ok: true, dryRun: true, kept: false, ...this.status(), ...extra } };
      if (text === this.history.present) return { result: { ok: true, changed: false, ...this.status(), ...extra } };
      this.history = record(this.history, text);
      this.commit(doc, text, null);
      const status = this.drawingStatus(cmds[cmds.length - 1]);
      return { result: { ok: true, changed: true, ...this.status(), ...status, ...extra } };
    }
    const next = rebuild(doc, this.oc);
    const broke = newFailures(this.built, next);
    if (broke.length) {
      next.dispose();
      return { result: { ...this.fail(`${what} rolled back: ${broke.join("; ")}`).result, ...(extra.results ? { results: extra.results } : {}) } };
    }
    if (opts.dryRun) {
      const m = next.measurements;
      const result = {
        ok: true,
        dryRun: true,
        kept: false,
        revision: this.revision,
        ...(m ? { volume: round6(m.volume), size: m.boundingBox?.size.map(round6) } : { solid: false }),
        ...(next.errors.length ? { errors: next.errors } : {}),
        ...extra,
        note: "a dry run: it rebuilds as reported, and nothing was kept; run it again without dryRun to keep it",
      };
      next.dispose();
      return { result };
    }
    const text = formatDocument(doc);
    if (text === this.history.present) {
      next.dispose();
      return { result: { ok: true, changed: false, ...this.status(), ...extra } };
    }
    this.history = record(this.history, text);
    this.commit(doc, text, next);
    for (const cmd of cmds) if (cmd.type === "addFeature") this.owned.add(String((cmd.feature as Record<string, unknown>).id));
    return { result: { ok: true, changed: true, ...this.status(), ...extra } };
  }

  /** The commands that store the scale a sheet the edit touches shows, when it has none stored (keepScales). */
  private keptScales(cmds: Command[]): Command[] {
    try {
      let c: ReturnType<AgentSession["composed"]> | undefined;
      return keepScales(this.doc, cmds, (id) => (c === undefined ? (c = this.composed()) : c)?.sheets.find((x) => x.id === id) ?? null);
    } catch {
      return [];
    }
  }

  /** A batch: its steps planned on a copy (see src/ask/tools/batch.ts), then one transaction. */
  private async batch(a: Record<string, unknown>): Promise<CallResult> {
    const scope = this.writeScope ? [...this.writeScope, ...this.owned] : undefined;
    const planned = await planBatch(this.doc, this.inspector, a.commands, { scope });
    if (!planned.ok) return { result: { ...this.fail(planned.error).result, results: planned.results } };
    return this.editMany(planned.commands, { dryRun: a.dryRun === true, extra: { results: planned.results } });
  }

  /** A helper (sketchProfile, fullyDefine, holes): the commands it stands for, as one transaction. */
  private async helper(tool: string, a: Record<string, unknown>): Promise<CallResult> {
    const x = await expandTool(this.doc, this.inspector, tool, a);
    if (typeof x === "string") return this.fail(x);
    if (!x.commands.length) return { result: { ok: true, changed: false, ...this.status(), ...x.info } };
    // What each command made (an id, an entity), as the result reports it.
    let doc = this.doc;
    for (const cmd of x.commands) {
      const r = apply(doc, cmd, { sketchFrames: framesOf(this.built.sketches) });
      if (!r.ok) break;
      Object.assign(x.info, commandMade(doc, r.doc, cmd));
      doc = r.doc;
    }
    return this.editMany(x.commands, { extra: x.info });
  }

  private step(which: "undo" | "redo"): CallResult {
    if (which === "undo" ? !canUndo(this.history) : !canRedo(this.history)) return this.fail(`${which}: nothing to ${which}`);
    this.history = which === "undo" ? undo(this.history) : redo(this.history);
    const doc = JSON.parse(this.history.present) as RawDocument;
    this.commit(doc, this.history.present, geometryKey(doc) === geometryKey(this.doc) ? null : rebuild(doc, this.oc));
    return { result: { ok: true, changed: true, ...this.status() } };
  }

  /** Commits a new revision; `built` is its rebuild, or null when the part didn't change. */
  private commit(doc: RawDocument, text: string, built: RebuildResult | null) {
    if (built) {
      this.built.dispose();
      this.built = built;
    }
    this.doc = doc;
    this.revision++;
    this.hash = sha256(text);
    if (this.opts.docPath) {
      const tmp = `${this.opts.docPath}.tmp-${process.pid}`;
      writeFileSync(tmp, text);
      renameSync(tmp, this.opts.docPath);
    }
  }

  /** Revision and part state, appended to every edit result. */
  private status() {
    const m = this.built.measurements;
    const out: Record<string, unknown> = { revision: this.revision, hash: this.hash.slice(0, 12) };
    // A document that is only an assembly (no features of its own) has no part to build: that's no error.
    const assemblyOnly = !this.doc.features.length && isObject(this.doc.assembly);
    if (m) out.volume = round6(m.volume);
    else if (!assemblyOnly) out.solid = false;
    const errors = assemblyOnly ? this.built.errors.filter((e) => !/no solid/.test(e)) : this.built.errors;
    if (errors.length) out.errors = errors;
    return out;
  }

  private fail(error: string): CallResult {
    return { result: { ok: false, error, revision: this.revision, hash: this.hash.slice(0, 12) } };
  }

  // ------------------------------------------------------------ reading

  private listFeatures() {
    const status = new Map(this.built.features.map((f) => [f.id, f]));
    const params = documentParameters(this.doc);
    const features = this.doc.features.map((f) => {
      const id = String(f.id);
      const s = status.get(id);
      const row: Record<string, unknown> = { id, op: f.op, ok: s?.ok ?? false };
      if (s?.suppressed) row.suppressed = true;
      if (s?.error) row.error = s.error;
      if (f.op === "sketch") {
        const entities = Array.isArray(f.entities) ? (f.entities as Record<string, unknown>[]) : [];
        const constraints = Array.isArray(f.constraints) ? f.constraints : [];
        row.plane = f.plane;
        row.entities = entities.map((e) => `${String(e.id)} ${String(e.type)}`).join(", ");
        row.constraints = constraints.length;
        const resolved = resolveExpressions(f, params, []) as { entities?: SketchEntity[]; constraints?: Constraint[] };
        try {
          row.dof = sketchDof(resolved.entities ?? [], resolved.constraints ?? []);
        } catch {
          // a malformed sketch has no DOF; its error says why
        }
      } else {
        const { id: _id, op: _op, suppressed: _s, ...fields } = agentView(f);
        row.fields = fields;
        // A plane, axis or point: where it is now, for sketches and other features to stand on by { "datum": id }.
        const d = this.built.datums[id];
        if (d) row.now = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Array.isArray(v) ? v.map((x: number) => round6(x) + 0) : v]));
      }
      if (f.op === "sketch") {
        // Where the sketch sits now (a sketch placed by reference follows what it stands on).
        const placed = this.built.sketches.find((x) => x.id === id)?.frame;
        if (placed && isObject(f.plane) && f.plane.type === "ref") row.frame = { origin: placed.origin.map((x) => round6(x) + 0), normal: placed.z.map((x) => round6(x) + 0), xDir: placed.x.map((x) => round6(x) + 0) };
      }
      return row;
    });
    const out: Record<string, unknown> = {
      ok: true,
      name: this.doc.name,
      revision: this.revision,
      hash: this.hash.slice(0, 12),
      writeScope: this.writeScope ? [...this.writeScope, ...this.owned] : ["*"],
    };
    if (Object.keys(params).length) out.parameters = params;
    const props = partProperties(this.doc);
    if (Object.keys(props).length) out.properties = props;
    out.features = features;
    const m = this.built.measurements;
    if (m) out.part = { volume: round6(m.volume), size: m.boundingBox?.size.map(round6), holes: m.holeCount };
    if (this.built.errors.length) out.errors = this.built.errors;
    return out as CallResult["result"];
  }

  private getFeature(id: string): CallResult {
    const f = this.doc.features.find((x) => x.id === id);
    if (!f) return this.fail(`getFeature: no feature "${id}" (features: ${this.doc.features.map((x) => String(x.id)).join(", ")})`);
    const s = this.built.features.find((x) => x.id === id);
    const result: CallResult["result"] = { ok: true, feature: agentView(f), status: s ? { ok: s.ok, ...(s.error ? { error: s.error } : {}), ...(s.suppressed ? { suppressed: true } : {}) } : null };
    const resolved = resolveExpressions(f, documentParameters(this.doc), []);
    if (JSON.stringify(resolved) !== JSON.stringify(f)) result.resolved = agentView(resolved);
    return { result };
  }

  private validate(): CallResult {
    const schema = allErrors(validateDocument(this.doc, { sketchFrames: framesOf(this.built.sketches) }));
    const health = selectorHealth(this.doc, this.oc);
    const rebuildErrors = this.built.errors.filter((e) => !schema.includes(e));
    const selectors = health.filter((h) => !h.ok || h.note);
    const ok = schema.length === 0 && rebuildErrors.length === 0 && health.every((h) => h.ok);
    return {
      result: {
        ok: true,
        valid: ok,
        revision: this.revision,
        schema,
        rebuild: rebuildErrors,
        selectors: { checked: health.length, healthy: health.filter((h) => h.ok && !h.note).length, issues: selectors },
      },
    };
  }

  private rebuildNow(): CallResult {
    const t0 = performance.now();
    this.built.dispose();
    this.built = rebuild(this.doc, this.oc);
    const failing = this.built.features.filter((f) => !f.ok).map((f) => f.id);
    return {
      result: { ok: true, valid: this.built.ok, ms: Math.round(performance.now() - t0), ...this.status(), ...(failing.length ? { failing } : {}) },
    };
  }

  private measure(selector: unknown): CallResult {
    const solid = this.built.solid;
    if (!solid) return this.fail(`measure: there is no solid yet${this.built.errors.length ? ` (${this.built.errors.join("; ")})` : ""}`);
    if (selector === undefined || selector === null) {
      return { result: { ok: true, revision: this.revision, ...measurementSummary(this.built.measurements!) } };
    }
    const picked = this.select(selector, "measure");
    if (typeof picked === "string") return this.fail(picked);
    const LIMIT = 20;
    if (picked.faces) {
      return {
        result: { ok: true, revision: this.revision, matched: picked.faces.length, faces: picked.faces.slice(0, LIMIT).map(faceSummary) },
      };
    }
    return {
      result: { ok: true, revision: this.revision, matched: picked.edges!.length, edges: picked.edges!.slice(0, LIMIT).map(edgeSummary) },
    };
  }

  /** Runs a face or edge selector on the current solid. */
  private select(selector: unknown, tool: string): Picked | string {
    const solid = this.built.solid;
    if (!solid) return `${tool}: there is no solid yet`;
    return selectOn(this.oc, solid, selector, tool, this.built.bodies);
  }

  /** The cut list v2 (items with their end cuts, plates, typed text), the totals and the nesting: what a workshop gets. */
  private cutList(): CallResult {
    const m = this.built.measurements;
    if (!m) return this.fail("cutList: there is no solid yet");
    const list = cutListOf(this.doc, m);
    const nesting = nestCutList(list, validateDocument(this.doc, { sketchFrames: framesOf(this.built.sketches) }).parameters.stock_length);
    return {
      result: {
        ok: true,
        revision: this.revision,
        items: list.items.map((i) => ({
          item: i.item,
          kind: i.kind,
          quantity: i.quantity,
          description: i.description,
          size: i.designation,
          material: [i.material, i.grade].filter(Boolean).join(" "),
          length: i.length,
          ...(i.cuts ? { ends: i.endsText } : {}),
          ...(i.thickness !== undefined && i.kind === "plate" ? { plate: { thickness: i.thickness, width: i.width, length: i.length, areaMm2: round6(i.plateArea ?? 0) } } : {}),
          kgEach: round6(i.massEach),
          paintM2: round6(i.areaTotal / 1e6),
          ...(i.finish ? { finish: i.finish } : {}),
          ...(i.notes ? { notes: i.notes } : {}),
          ...(i.weldPrep ? { weldPrep: i.weldPrep } : {}),
          ...(i.group ? { group: i.group } : {}),
          ...(Object.keys(i.properties).length ? { properties: i.properties } : {}),
          members: i.members,
        })),
        totals: { pieces: list.totals.quantity, kg: round6(list.totals.massKg), paintM2: round6(list.totals.paintArea), byProfile: list.totals.byProfile, plates: list.totals.plates },
        nesting: nesting.map((r) => ({ size: r.designation, options: r.options, buy: r.buy, wastePct: r.wastePct, bars: r.bars.map((b) => ({ stock: b.stock, pieces: b.pieces.map((p) => `#${p.item} ${p.length}`), offcut: b.offcut, kept: b.kept })), ...(r.tooLong.length ? { tooLong: r.tooLong } : {}) })),
      },
    };
  }

  /** The cut list to a file: CSV (the standard columns or `columns`), XLSX (cut list, stock, cutting plan, plates, welds) or the printable cutting plan (HTML). */
  private exportCutList(a: Record<string, unknown>): CallResult {
    const m = this.built.measurements;
    if (!m) return this.fail("exportCutList: there is no solid yet");
    const format = a.format === "xlsx" || a.format === "plan" ? a.format : "csv";
    const list = cutListOf(this.doc, m);
    const v = validateDocument(this.doc, { sketchFrames: framesOf(this.built.sketches) });
    const nesting = nestCutList(list, v.parameters.stock_length);
    const columns = Array.isArray(a.columns) && a.columns.every((c) => typeof c === "string") ? (a.columns as string[]) : DEFAULT_CUT_COLUMNS;
    const header = csvHeaderRows(this.doc, this.built.name);
    const ext = format === "xlsx" ? ".xlsx" : format === "plan" ? ".html" : ".csv";
    const name = typeof a.file === "string" && a.file.trim() ? basename(a.file.trim()) : `${exportBase(this.doc, this.built.name)}-${format === "plan" ? "cutting-plan" : "cut-list"}${ext}`;
    const path = join(this.outDir, name.endsWith(ext) ? name : `${name}${ext}`);
    const bytes =
      format === "xlsx"
        ? cutListXlsx(list, nesting, v.welds, columns, { header, title: `${this.built.name} cut list` })
        : new TextEncoder().encode(format === "plan" ? cuttingPlanHtml(list, nesting, { header, title: `${this.built.name}: cutting plan` }) : cutListCsvV2(list, columns, { header }));
    mkdirSync(this.outDir, { recursive: true });
    writeFileSync(path, bytes);
    return { result: { ok: true, file: path, bytes: bytes.length, items: list.items.length, revision: this.revision } };
  }

  private exportFile(tool: "exportSTEP" | "exportSTL", file: unknown): CallResult {
    const refused = exportRefusal(this.doc);
    if (refused) return this.fail(`${tool}: ${refused}`);
    const solid = this.built.solid;
    if (!solid || !this.built.ok) {
      const why = this.built.errors.length ? this.built.errors.join("; ") : "there is no solid yet";
      return this.fail(`${tool}: the part does not rebuild cleanly: ${why}`);
    }
    const ext = tool === "exportSTEP" ? ".step" : ".stl";
    const name = typeof file === "string" && file.trim() ? basename(file.trim()) : `${exportBase(this.doc, this.built.name)}${ext}`;
    const path = join(this.outDir, name.endsWith(ext) ? name : `${name}${ext}`);
    const bytes = tool === "exportSTEP" ? new TextEncoder().encode(exportPartSTEP(this.oc, this.built, this.doc)) : encodeSTL(tessellate(this.oc, solid), this.built.name);
    mkdirSync(this.outDir, { recursive: true });
    writeFileSync(path, bytes);
    return { result: { ok: true, file: path, bytes: bytes.length, sha256: sha256(bytes).slice(0, 12), revision: this.revision } };
  }

  /** What a screenshot of this revision draws (kept for more shots of it). */
  private shotCache: (ReturnType<typeof shotData> & { revision: number }) | null = null;
  private shotData() {
    if (this.shotCache?.revision !== this.revision) this.shotCache = { ...shotData(this.oc, this.built, this.doc), revision: this.revision };
    return this.shotCache;
  }

  private async screenshot(a: Record<string, unknown>): Promise<CallResult> {
    const solid = this.built.solid;
    if (!solid) return this.fail(`screenshot: there is no solid yet${this.built.errors.length ? ` (${this.built.errors.join("; ")})` : ""}`);
    let camera: Camera;
    let view: string;
    if (Array.isArray(a.direction)) {
      if (a.direction.length !== 3 || !a.direction.every((x) => typeof x === "number" && Number.isFinite(x)) || a.direction.every((x) => x === 0)) {
        return this.fail("screenshot: direction must be a non-zero [x, y, z]");
      }
      camera = { direction: a.direction as Vec3, up: Array.isArray(a.up) ? (a.up as Vec3) : undefined };
      view = `direction [${a.direction.join(", ")}]`;
    } else {
      view = typeof a.view === "string" ? a.view : "iso";
      if (!(view in this.cameras)) return this.fail(`screenshot: unknown view "${view}" (views: ${Object.keys(this.cameras).join(", ")}; or pass direction)`);
      camera = this.cameras[view];
    }
    const size = (v: unknown, d: number) => (typeof v === "number" && v >= 64 ? Math.min(MAX_IMAGE, Math.round(v)) : d);
    let highlightFaces: number[] | undefined;
    let highlightEdges: number[] | undefined;
    let highlighted: number | undefined;
    if (a.highlight !== undefined) {
      const picked = this.select(a.highlight, "screenshot");
      if (typeof picked === "string") return this.fail(picked);
      highlightFaces = picked.faces?.map((f) => f.index);
      highlightEdges = picked.edges?.map((e) => e.index);
      highlighted = (picked.faces ?? picked.edges)!.length;
    }
    const data = this.shotData();
    const img = shotOf(this.oc, solid, {
      cached: data,
      faceColors: data.colors,
      camera,
      width: size(a.width, 800),
      height: size(a.height, 600),
      highlightFaces,
      highlightEdges,
      hiddenEdges: a.hiddenEdges === true,
    });
    const png = await encodePNG(img);
    const dir = join(this.outDir, "screenshots");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${safeName(this.built.name)}-r${this.revision}-${safeName(view)}.png`);
    writeFileSync(file, png);
    const result: CallResult["result"] = { ok: true, view, revision: this.revision, width: img.width, height: img.height, file };
    if (highlighted !== undefined) result.highlighted = highlighted;
    return { result, image: png };
  }

  // ------------------------------------------------------------ drawing

  /** The part projected for these views, with where its holes were drilled. */
  /** The drawing's views, from the inspector's cache where nothing they show changed (a sheet edit projects nothing again). */
  private geometry(views: ViewSpec[]): DrawingGeometry {
    return this.inspector.projectNow(this.doc, views) ?? { views: [], holes: this.built.holes };
  }

  /** The drawing composed for the document as it stands: kept until the document changes (a big assembly's sheets take minutes). */
  private composedFor: { hash: string; value: ReturnType<AgentSession["composeNow"]> } | null = null;

  private composed() {
    if (this.composedFor && this.composedFor.hash === this.hash) return this.composedFor.value;
    const value = this.composeNow();
    // Keeping the refs' places may rewrite the document (its hash with it); the composition is the same.
    this.composedFor = { hash: this.hash, value };
    return value;
  }

  private composeNow() {
    const v = validateDocument(this.doc, { sketchFrames: framesOf(this.built.sketches) });
    if (!v.drawing) return null;
    const geometry = this.built.solid ? this.geometry(viewSpecs(v.drawing)) : null;
    const c = composeDrawing(this.doc, { measurements: this.built.measurements, geometry });
    if (c && geometry) this.keepRefs(c.drawing, c.sheets);
    return { sheets: c?.sheets ?? [], sheet: c?.sheets[0] ?? null, geometry, drawingErrors: v.drawingErrors };
  }

  /**
   * Remembers where the annotations' GeoRefs are (and writes back any found
   * again after their keys changed): kept in the document as it stands, not
   * a revision of its own, so a later model edit can't detach them.
   */
  private keepRefs(drawing: Drawing, sheets: ComposedSheet[]) {
    if (!isObject(this.doc.drawing)) return;
    const next = withRefHints(this.doc.drawing as Record<string, unknown>, drawing, sheets);
    if (!next) return;
    const doc = { ...this.doc, drawing: next };
    const text = formatDocument(doc);
    this.doc = doc as RawDocument;
    this.history = { ...this.history, present: text };
    this.hash = sha256(text);
    if (this.opts.docPath) writeFileSync(this.opts.docPath, text);
  }

  /** After a drawing edit: what the annotation it set reads, and the checks that fail. */
  private drawingStatus(cmd: Command): Record<string, unknown> {
    const c = this.composed();
    if (!c?.sheet) return {};
    const id = cmd.type === "setAnnotation" || cmd.type === "editAnnotation" || cmd.type === "setView" || cmd.type === "moveView" ? cmd.id : null;
    const a = id ? c.sheets.flatMap((x) => x.annotations).find((x) => x.id === id) : undefined;
    const problems = id ? c.sheets.flatMap((x) => x.problems).filter((p) => p.startsWith(`${id}:`)) : [];
    const failing = drawingChecks(c.sheets, this.doc, this.built.measurements, c.geometry).filter((x) => !x.ok);
    return {
      ...(a ? { annotation: { id: a.id, type: a.type, ...(a.problem ? { problem: a.problem } : { reads: a.text }) } } : {}),
      ...(problems.length && !a ? { problems } : {}),
      ...(failing.length ? { failingChecks: failing.map((x) => `${x.label}: ${x.actual}`) } : {}),
    };
  }

  private drawing(): CallResult {
    const c = this.composed();
    if (!c) return this.fail("drawing: the part has no drawing (newDrawing makes one)");
    if (!c.sheet) return this.fail(`drawing: the drawing is not valid: ${c.drawingErrors.join("; ")}`);
    const { sheets, geometry } = c;
    const sheetOf = (sheet: ComposedSheet) => ({
      id: sheet.id,
      name: sheet.name,
      size: sheet.size,
      template: sheet.template,
      scale: sheet.scaleText,
      projection: sheet.projection,
      views: sheet.views.map((v) => ({ id: v.id, kind: v.kind, look: v.look, ...(v.parent ? { parent: v.parent } : {}), ...(v.label ? { label: v.label } : {}), scale: v.scaleText, centre: v.centre.map((x) => Math.round(x * 10) / 10), placed: !v.auto })),
      annotations: sheet.annotations.map((a) => ({ id: a.id, type: a.type, ...(a.view ? { view: a.view } : {}), ...(a.problem ? { problem: a.problem } : { reads: a.text }) })),
      ...(sheet.problems.length ? { problems: sheet.problems } : {}),
    });
    const first = sheetOf(sheets[0]);
    return {
      result: {
        ok: true,
        revision: this.revision,
        // The first sheet as before; every sheet in `sheets`.
        sheet: { size: first.size, scale: first.scale, projection: first.projection },
        views: first.views,
        annotations: first.annotations,
        sheets: sheets.map(sheetOf),
        checks: drawingChecks(sheets, this.doc, this.built.measurements, geometry),
      },
    };
  }

  /** What a view offers to attach annotations to: its edges, their ends and circle centres, as GeoRefs. */
  private geoRefs(view: string): CallResult {
    const c = this.composed();
    if (!c?.sheet) return this.fail("geoRefs: the part has no drawing (newDrawing makes one)");
    if (!c.sheets.some((s) => s.views.some((v) => v.id === view))) return this.fail(`geoRefs: no view "${view}" (views: ${c.sheets.flatMap((s) => s.views.map((v) => v.id)).join(", ")})`);
    const r1 = (x: number) => Math.round(x * 10) / 10 + 0;
    const refs = listGeoRefs(c.sheets, view).map((g) => ({ ...g, at: [r1(g.at[0]), r1(g.at[1])], ...(g.length !== undefined ? { length: round6(g.length) } : {}), ...(g.radius !== undefined ? { radius: round6(g.radius) } : {}) }));
    return { result: { ok: true, view, revision: this.revision, geoRefs: refs } };
  }

  private exportDrawing(format: unknown, file: unknown, sheetId?: unknown): CallResult {
    if (format !== "pdf" && format !== "svg" && format !== "dxf") return this.fail('exportDrawing: format must be "pdf", "svg" or "dxf"');
    const c = this.composed();
    if (!c?.sheet) return this.fail(c ? `exportDrawing: the drawing is not valid: ${c.drawingErrors.join("; ")}` : "exportDrawing: the part has no drawing (newDrawing makes one)");
    const ext = `.${format}`;
    const name = typeof file === "string" && file.trim() ? basename(file.trim()) : `${safeName(this.built.name)}-drawing${ext}`;
    const path = join(this.outDir, name.endsWith(ext) ? name : `${name}${ext}`);
    // A PDF has every sheet, a page each; an SVG or a DXF one sheet (the first unless named).
    const sheet = typeof sheetId === "string" ? c.sheets.find((x) => x.id === sheetId) : c.sheet;
    if (!sheet) return this.fail(`exportDrawing: no sheet "${String(sheetId)}" (sheets: ${c.sheets.map((x) => x.id).join(", ")})`);
    const title = this.drawingTitle();
    const bytes =
      format === "pdf"
        ? drawingPDF(typeof sheetId === "string" ? [sheet] : c.sheets, { title, ...(sheetFonts() ? { fonts: sheetFonts()! } : {}), ...(familyFonts("serif") ? { serifFonts: familyFonts("serif")! } : {}), ...(familyFonts("mono") ? { monoFonts: familyFonts("mono")! } : {}) })
        : new TextEncoder().encode(format === "svg" ? sheetSVG(sheet) : sheetDXF(sheet));
    mkdirSync(this.outDir, { recursive: true });
    writeFileSync(path, bytes);
    const failing = drawingChecks(c.sheets, this.doc, this.built.measurements, c.geometry).filter((x) => !x.ok).map((x) => `${x.label}: ${x.actual}`);
    return { result: { ok: true, file: path, bytes: bytes.length, sha256: sha256(bytes).slice(0, 12), revision: this.revision, ...(format === "pdf" ? { pages: typeof sheetId === "string" ? 1 : c.sheets.length } : {}), ...(failing.length ? { failingChecks: failing } : {}) } };
  }

  /**
   * A drawing for a part the assembly carries, kept with the part (assembly.parts[key].drawing): planned from the
   * part as New drawing plans this document's, or the drawing given.
   */
  private async drawPart(a: Record<string, unknown>): Promise<CallResult> {
    const asm = isObject(this.doc.assembly) ? (this.doc.assembly as unknown as Assembly) : null;
    const key = typeof a.part === "string" ? a.part : "";
    const part = asm?.parts?.[key] as Record<string, unknown> | undefined;
    if (!part) return this.fail(`drawPart: no part "${key}" in the assembly (parts: ${Object.keys(asm?.parts ?? {}).join(", ") || "none"}; this document's own part is drawn by newDrawing)`);
    let drawing: unknown = a.drawing;
    if (!isObject(drawing)) {
      const check = await this.inspector.check(part);
      if (!check.measurements) return this.fail(`drawPart: ${key} doesn't build: ${check.errors.join("; ")}`);
      const g = await this.inspector.project(part, DEFAULT_VIEWS);
      drawing = planDrawing(part, check.measurements, g, typeof a.date === "string" ? { date: a.date } : {});
      // The part's own name (as a title: "BACK PANEL"), number and description in its title block; how many the
      // assembly needs, and its item in the parts list, in its notes.
      const d = drawing as { sheets: { format: Record<string, unknown>; annotations: { id: string; type: string; text?: string }[] }[]; properties?: Record<string, unknown>; font?: unknown; lettering?: unknown };
      // The pack's own drawing sets the company, who drew and checked it, and the lettering: every part's sheet says the same.
      const host = isObject(this.doc.drawing) ? (this.doc.drawing as Record<string, unknown>) : null;
      if (host && isObject(host.properties)) d.properties = { ...(host.properties as Record<string, unknown>), ...(d.properties ?? {}) };
      if (host?.font !== undefined && d.font === undefined) d.font = host.font;
      if (host?.lettering !== undefined && d.lettering === undefined) d.lettering = host.lettering;
      const props = (isObject(part.properties) ? part.properties : {}) as Record<string, unknown>;
      const item = assemblyBom(this.doc as Record<string, unknown>)?.items.find((i) => (asm?.components ?? []).some((k) => k.part === key && i.bodies.includes(k.id)));
      for (const sh of d.sheets) {
        if (typeof part.name === "string" && !sh.format.title) sh.format.title = part.name.replace(/[-_]+/g, " ").toUpperCase();
        if (typeof props.description === "string" && !sh.format.subtitle) sh.format.subtitle = props.description;
        if (typeof props.partNumber === "string" && !sh.format.number) sh.format.number = props.partNumber;
        const notes = sh.annotations.find((x) => x.id === "general_notes" && x.type === "note");
        if (notes && item) {
          notes.text = [`REQUIRED: ${item.quantity} PER ASSEMBLY (ITEM ${item.item} OF THE PARTS LIST).`, ...(notes.text ?? "").split("\n")].join("\n");
          // A line more: the block grows up from where it was placed, clear of the border.
          const at = (notes as { at?: number[] }).at;
          if (at) at[1] += 6;
        }
      }
    }
    const next = { ...part, drawing };
    const problems = validateDocument(next).drawingErrors;
    if (problems.length) return this.fail(`drawPart: the drawing is not valid: ${problems.join("; ")}`);
    return this.editMany([{ type: "setAssemblyPart", key, part: next as Record<string, unknown> }], { extra: { part: key, sheets: (drawing as { sheets: unknown[] }).sheets.length } });
  }

  /**
   * The drawing pack as one PDF: this document's drawing (its assembly sheets first, as it orders them), then each
   * carried part's drawing in the parts list's order, every sheet numbered in the pack. "png": also a picture of each
   * sheet, to look over.
   */
  private async exportDrawingPack(a: Record<string, unknown>): Promise<CallResult> {
    if (!validateDocument(this.doc, { sketchFrames: framesOf(this.built.sketches) }).drawing) return this.fail("exportDrawingPack: the document has no drawing (newDrawing, then the assembly's sheets)");
    const parts = packParts(this.doc as Record<string, unknown>);
    const ctx = new Map<unknown, ComposeContext>();
    const main = validateDocument(this.doc, { sketchFrames: framesOf(this.built.sketches) }).drawing!;
    ctx.set(this.doc, { measurements: this.built.measurements, geometry: this.geometry(viewSpecs(main)) });
    for (const p of parts) {
      const check = await this.inspector.check(p.doc);
      const d = validateDocument(p.doc).drawing;
      ctx.set(p.doc, { measurements: check.measurements, geometry: d ? await this.inspector.project(p.doc, viewSpecs(d)) : null });
    }
    const sheets = composePack(this.doc as Record<string, unknown>, parts, (d) => ctx.get(d) ?? { measurements: null, geometry: null });
    if (!sheets.length) return this.fail("exportDrawingPack: nothing to draw");
    const name = typeof a.file === "string" && a.file.trim() ? basename(a.file.trim()) : `${safeName(this.built.name)}-drawing-pack.pdf`;
    const path = join(this.outDir, name.endsWith(".pdf") ? name : `${name}.pdf`);
    const bytes = drawingPDF(sheets, { title: this.drawingTitle(), ...(sheetFonts() ? { fonts: sheetFonts()! } : {}), ...(familyFonts("serif") ? { serifFonts: familyFonts("serif")! } : {}), ...(familyFonts("mono") ? { monoFonts: familyFonts("mono")! } : {}) });
    mkdirSync(this.outDir, { recursive: true });
    writeFileSync(path, bytes);
    const pictures: string[] = [];
    if (a.png === true) {
      for (const [i, sh] of sheets.entries()) {
        const shot = await sheetRaster(sh, { side: 2000 });
        const file = join(this.outDir, `${safeName(this.built.name)}-sheet-${String(i + 1).padStart(2, "0")}.png`);
        writeFileSync(file, shot.png);
        pictures.push(file);
      }
    }
    const problems = sheets.flatMap((sh, i) => sh.problems.map((p) => `sheet ${i + 1}: ${p}`));
    return { result: { ok: true, file: path, pages: sheets.length, bytes: bytes.length, parts: parts.map((p) => p.key), ...(pictures.length ? { pictures } : {}), ...(problems.length ? { problems: problems.slice(0, 40) } : {}) } };
  }

  /** The drawing's title for a PDF: the first sheet's title, else the part's name. */
  private drawingTitle(): string {
    const d = validateDocument(this.doc, { sketchFrames: framesOf(this.built.sketches) }).drawing;
    return d?.sheets[0]?.format.title ?? this.built.name;
  }

  /** A STEP file from disk into the part: an import feature, its solids bodies (relative paths from the document's folder). */
  private importStep(a: Record<string, unknown>): CallResult {
    if (typeof a.path !== "string" || !a.path.trim()) return this.fail("importStep: path must be the STEP file to read (.step or .stp)");
    const path = resolve(this.opts.docPath ? dirname(this.opts.docPath) : process.cwd(), a.path.trim());
    let size: number;
    try {
      size = statSync(path).size;
    } catch {
      return this.fail(`importStep: no file ${path}`);
    }
    if (size > MAX_STEP_CHARS) return this.fail(`importStep: ${basename(path)} is ${sizeText(size)}; a part holds at most ${sizeText(MAX_STEP_CHARS)} of STEP`);
    const feature: Record<string, unknown> = { id: nextId(this.doc, "import"), op: "import", format: "step", fileName: basename(path), data: readFileSync(path, "utf8") };
    for (const k of ["newBody", "at", "rotate"]) if (a[k] !== undefined) feature[k] = a[k];
    const done = this.edit({ type: "addFeature", feature });
    if (done.result.ok) {
      this.owned.add(String(feature.id));
      done.result.id = feature.id;
      done.result.bodies = this.built.bodies.map((b) => b.name);
    }
    return done;
  }

  /** DXF to the output folder: a sketch in its plane, a flat face's outline, or every flat plate (a ZIP). */
  private exportDxf(a: Record<string, unknown>): CallResult {
    const version = a.version === "R12" ? "R12" : "R2000";
    const base = exportBase(this.doc, this.built.name);
    const out = (name: string, bytes: Uint8Array, extra: Record<string, unknown>): CallResult => {
      const file = typeof a.file === "string" && a.file.trim() ? basename(a.file.trim()) : name;
      const path = join(this.outDir, file);
      mkdirSync(this.outDir, { recursive: true });
      writeFileSync(path, bytes);
      return { result: { ok: true, file: path, bytes: bytes.length, revision: this.revision, ...extra } };
    };
    const text = (s: string) => new TextEncoder().encode(s);
    switch (a.what) {
      case "sketch": {
        const id = String(a.sketch ?? "");
        const shown = this.built.sketches.find((k) => k.id === id);
        if (!shown) return this.fail(`exportDxf: no sketch "${id}" built (sketches: ${this.built.sketches.map((k) => k.id).join(", ") || "none"})`);
        return out(`${base}-${id}.dxf`, text(writeDxf(sketchToDxf(shown.entities), { version })), { entities: shown.entities.length });
      }
      case "face": {
        const picked = this.select(a.face, "exportDxf");
        if (typeof picked === "string") return this.fail(picked);
        if (!picked.faces || picked.faces.length !== 1) return this.fail("exportDxf: face must be a selector that picks one flat face");
        const r = flatQuery(this.oc, this.built, { kind: "face", face: picked.faces[0].index });
        if (r.kind !== "face") return this.fail(`exportDxf: ${r.kind === "error" ? r.error : "not a face"}`);
        return out(`${base}-face.dxf`, text(writeDxf({ entities: r.entities, layers: [{ name: "CUT", color: 7 }] }, { version })), { entities: r.entities.length, frame: r.frame });
      }
      case "plates": {
        const r = flatQuery(this.oc, this.built, { kind: "plates" });
        if (r.kind !== "plates") return this.fail(`exportDxf: ${r.kind === "error" ? r.error : "no plates"}`);
        if (!r.plates.length) return this.fail(`exportDxf: no flat plates in the part${r.others.length ? ` (${r.others.map((o) => `${o.body}: ${o.why}`).join("; ")})` : ""}`);
        const density = validateDocument(this.doc, { sketchFrames: framesOf(this.built.sketches) }).material?.densityKgPerM3 ?? 7850;
        const files = plateFiles(r.plates, base, { version, density });
        return out(`${base}-plates.zip`, zipFiles(files), { plates: platesSummary(r.plates), files: files.map((f) => f.name), notPlates: r.others });
      }
      default:
        return this.fail('exportDxf: what must be "sketch" (with sketch), "face" (with a face selector) or "plates"');
    }
  }

  /** One body as a part of its own, written to the output folder. */
  private saveBody(body: string, file: unknown): CallResult {
    const r = bodyPart(this.doc, body);
    if (!r.ok) return this.fail(`saveBody: ${r.error}`);
    const name = typeof file === "string" && file.trim() ? basename(file.trim()) : bodyPartFile(this.doc, body);
    const path = join(this.outDir, name.endsWith(".json") ? name : `${name}.cocaide.json`);
    const text = formatDocument(r.doc);
    mkdirSync(this.outDir, { recursive: true });
    writeFileSync(path, text);
    return { result: { ok: true, file: path, body, features: r.doc.features.length, revision: this.revision } };
  }

  // ------------------------------------------------------------ plumbing

  private log(entry: LogEntry) {
    if (!this.opts.logPath) return;
    mkdirSync(dirname(resolve(this.opts.logPath)), { recursive: true });
    appendFileSync(this.opts.logPath, `${JSON.stringify(entry)}\n`);
  }

  /** The WASM heap never shrinks; start a fresh kernel when it gets large. */
  private async maybeRecycle() {
    if (heapBytes(this.oc) < (this.opts.recycleBytes ?? RECYCLE_HEAP_BYTES)) return;
    this.built.dispose();
    this.inspector.reset();
    this.oc = await recycleOC();
    this.built = rebuild(this.doc, this.oc);
  }
}


export function sha256(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}


function safeName(s: string): string {
  return s.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "part";
}

let fonts: { regular: FontFile; bold: FontFile } | null | undefined;

const familyCache = new Map<string, { regular: FontFile; bold: FontFile } | null>();
/** Liberation Serif or Mono, from the app's public folder (null when they aren't there): embedded when a drawing is lettered in them. */
function familyFonts(family: "serif" | "mono"): { regular: FontFile; bold: FontFile } | null {
  if (familyCache.has(family)) return familyCache.get(family)!;
  let out: { regular: FontFile; bold: FontFile } | null = null;
  try {
    const dir = new URL("../../public/fonts/", import.meta.url);
    const stem = family === "serif" ? "LiberationSerif" : "LiberationMono";
    const read = (f: string): FontFile => {
      const data = new Uint8Array(readFileSync(new URL(f, dir)));
      return { data, deflated: new Uint8Array(deflateSync(data)) };
    };
    out = { regular: read(`${stem}-Regular.ttf`), bold: read(`${stem}-Bold.ttf`) };
  } catch {
    out = null;
  }
  familyCache.set(family, out);
  return out;
}

/** Liberation Sans, from the app's public folder, to embed in PDFs (null when it isn't there). */
function sheetFonts(): { regular: FontFile; bold: FontFile } | null {
  if (fonts !== undefined) return fonts;
  try {
    const dir = new URL("../../public/fonts/", import.meta.url);
    const read = (f: string): FontFile => {
      const data = new Uint8Array(readFileSync(new URL(f, dir)));
      return { data, deflated: new Uint8Array(deflateSync(data)) };
    };
    fonts = { regular: read("LiberationSans-Regular.ttf"), bold: read("LiberationSans-Bold.ttf") };
  } catch {
    fonts = null;
  }
  return fonts;
}
