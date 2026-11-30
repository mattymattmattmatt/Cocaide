// Strict schema validation for .cocaide.json. Unknown fields are errors: a
// typo such as "diamter" must fail loudly instead of being ignored.
//
// Header problems (version, units, features not an array) make the whole
// document unusable. Feature problems are reported per feature so the rest of
// the part can still rebuild.

import { meshSpecProblems } from "../mesh/meshPart";
import { vrProblems } from "./vr";
import {
  BODY_NAME,
  type Assembly,
  COMBINE_OPERATIONS,
  SPLIT_KEEPS,
  type SplitKeep,
  DEFAULT_BODY,
  EDGE_PICKS,
  FEATURE_OPS,
  JOINT_TYPES,
  NODE_NAME,
  PATTERNABLE_OPS,
  PHOTO_KEYS,
  PHOTO_SCALE_KEYS,
  PHOTO_SCALE_SOURCES,
  PICKS,
  PROPERTY_KEYS,
  SOURCE_KEYS,
  WELD_KEYS,
  WELD_TYPES,
  WELD_SIDES,
  type ChamferFeature,
  type CircularPatternFeature,
  type CombineFeature,
  type CocaideDocument,
  type Constraint,
  type EdgeSelector,
  type EndCapFeature,
  type ExtrudeFeature,
  type FaceSelector,
  type SelectorProvenance,
  type Feature,
  type FilletFeature,
  type GussetFeature,
  type EndPlateFeature,
  type HoleFeature,
  type JointFeature,
  type LinearPatternFeature,
  type Material,
  type Appearance,
  type AppearanceFinish,
  APPEARANCE_FINISHES,
  type MemberFeature,
  type MemberCut,
  MEMBER_CUT_KEYS,
  type PartProperties,
  PROFILE_KEYS,
  type ProfileDef,
  type SketchEntity,
  type SplineEntity,
  type SketchFeature,
  type Vec2,
  type Vec3,
  type Weld,
  type Drawing,
  type MirrorFeature,
  type SplitFeature,
  type MoveFeature,
  type DeleteBodyFeature,
  type DatumRef,
  type EdgePoint,
  seedIds,
  instanceNumbers,
  type PlaneSpec,
  DERIVED_SUFFIX,
  DIRECTION2_EXTENTS,
  EXTRUDE_EXTENTS,
  type EdgeChoice,
  type ExtrudeDirection2,
  type ExtrudeDraft,
  type ExtrudeExtent,
  type FilletSet,
} from "./types";
import { validateDrawing } from "./drawing";
import { validateAssembly } from "./assembly";
import { checkCutList, type CutListSettings } from "./cutListSettings";
import { documentParameters, evaluate, isExpression, PARAMETER_NAME, resolveExpressions, type Parameters } from "./parameters";
import { defOf, type FeatureDef, type ValidateKit } from "../features/defs";
import { aKinds, CSYS_OP, CSYS_PARTS, DATUM_OPS, datumSelectors, defaultDatum, featureDatumRefs, possibleKinds, RESERVED_DATUMS, SKETCH_REF_POINTS, sketchRefKinds, sketchRefText, type DatumKind } from "../features/datum";
import { isSketchAxis } from "./sketch";
import { pointNames } from "../geom/curves";
import { MAX_TEXT, missingGlyphs, TEXT_ALIGNS, TEXT_FONTS, type TextAlign, type TextFont } from "../geom/text/text";
import { ARC_CONDITIONS, SKETCH_AXES, type ArcCondition, type CsysPart } from "./types";
import { DIMENSION_NAME, dimensionNames } from "./dimensions";
import { folderGap } from "./tree";
import { isNodeLink, resolveNodeLink, type NodeLink, type SketchFrames } from "../weldment/sketchNodes";
import { HOLE_FITS, HOLE_KINDS, HOLE_SIZES, holeKind, holeSpec, type HoleFit, type HoleKind } from "../features/hole/standards";

export interface ValidatedFeature {
  index: number;
  /** The raw id when it is a string, else a positional placeholder. */
  id: string;
  /** The raw op when it is a string, else "unknown". */
  op: string;
  /** Present only when the feature passed validation. */
  feature: Feature | null;
  errors: string[];
}

export interface ValidationResult {
  /** Errors that make the document as a whole unusable. */
  headerErrors: string[];
  name: string;
  parameters: Parameters;
  material: Material | undefined;
  features: ValidatedFeature[];
  /** The bodies the part ends with, in order of first use. */
  bodies: string[];
  /** Every body any feature makes, deleted and consumed ones too, in order. */
  madeBodies: string[];
  /** Each body's own material, where it has one. */
  bodyMaterials: Record<string, Material>;
  /** How the part looks, when it says. */
  appearance?: Appearance;
  /** Each body's own appearance, where it has one. */
  bodyAppearances?: Record<string, Appearance>;
  /** The weldment profiles that validated, by name. */
  profiles: Record<string, ProfileDef>;
  /** The frame's nodes, with expressions evaluated (a node that follows a sketch: where the sketch puts it). */
  nodes: Record<string, Vec3>;
  /** The nodes that follow a sketch point, and which. */
  nodeLinks: Record<string, NodeLink>;
  /** Nodes that follow a sketch point that can't be found, and why: not in `nodes`; what names them fails with this. */
  nodeProblems: Record<string, string>;
  /** Sketches nodes follow whose planes come from the solid, with no frame given: the rebuild finds where they are first. */
  needsFrames?: string[];
  /** The weld table. */
  welds: Weld[];
  /** The drawing, when the document has one and it is valid. */
  drawing: Drawing | null;
  /** What is wrong with the drawing. Never stops the part rebuilding. */
  drawingErrors: string[];
  /** The assembly, when the document has one and it can be read. */
  assembly?: Assembly | null;
  /** What is wrong with the assembly. Never stops the part rebuilding. */
  assemblyErrors?: string[];
  /** The tree's folders that are not right: they never stop the rebuild (a folder builds nothing), but commands may not make new ones. */
  folderErrors?: string[];
  /** The part's properties (part number, description ...); empty when it has none or they are wrong. */
  properties: PartProperties;
  /** The cut list's settings and text (Phase Q); empty when it has none or they are wrong. */
  cutList?: CutListSettings;
}

/** What a feature may refer to: the part's profiles and nodes, and the members before it. */
export interface FeatureContext {
  profiles: Record<string, ProfileDef>;
  /** Every profile the part lists, valid or not. */
  listed: string[];
  nodes: Record<string, Vec3>;
  /** Linked nodes whose sketch point can't be found, and why. */
  nodeProblems?: Record<string, string>;
  /** Where a point that follows a sketch is (a 3D sketch's points may). */
  follow?: (link: unknown) => { ok: true; at: Vec3 } | { ok: false; error: string };
  /** Valid members so far, by id. */
  members: Map<string, MemberFeature>;
  /** The joint at each node so far. */
  joints: Map<string, string>;
  /** Valid sketches so far, by id (their point entities place holes and sketch patterns). */
  sketches: Map<string, SketchFeature>;
}

const ID_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** Every error in the document, flattened, in feature order. */
export function allErrors(v: ValidationResult): string[] {
  return [...v.headerErrors, ...v.features.flatMap((f) => f.errors), ...v.drawingErrors, ...(v.assemblyErrors ?? []), ...(v.folderErrors ?? [])];
}

/** The typed document, or null when anything failed validation. */
export function toDocument(v: ValidationResult): CocaideDocument | null {
  if (allErrors(v).length > 0) return null;
  const doc: CocaideDocument = {
    version: 1,
    units: "mm",
    name: v.name,
    features: v.features.map((f) => f.feature as Feature),
  };
  if (Object.keys(v.parameters).length) doc.parameters = v.parameters;
  if (v.material) doc.material = v.material;
  return doc;
}

export interface ValidateOptions {
  /** Where sketches on faces are (their frames, by id), as a rebuild found them: nodes that follow them are placed from these. */
  sketchFrames?: SketchFrames;
}

export function validateDocument(input: unknown, opts: ValidateOptions = {}): ValidationResult {
  const result: ValidationResult = { headerErrors: [], name: "", parameters: {}, material: undefined, features: [], bodies: [], madeBodies: [], bodyMaterials: {}, profiles: {}, nodes: {}, nodeLinks: {}, nodeProblems: {}, welds: [], drawing: null, drawingErrors: [], properties: {} };
  const header = new Checker("document");
  if (!isObject(input)) {
    header.fail("", `must be a JSON object (got ${describe(input)})`);
    result.headerErrors = header.errors;
    return result;
  }
  header.keys(input, "", ["version", "units", "name", "parameters", "material", "bodyMaterials", "appearance", "bodyAppearances", "source", "photo", "profiles", "nodes", "welds", "features", "drawing", "rollback", "properties", "folders", "cutList", "assembly", "vr", "mesh"]);
  // A mesh part (src/mesh/meshPart.ts): a .glb carried, drawn instead of features.
  if (input.mesh !== undefined) for (const m of meshSpecProblems(input.mesh)) header.fail("mesh", m);
  if (input.version !== 1) header.fail("version", `must be 1 (got ${describe(input.version)})`);
  if (input.units !== "mm") {
    header.fail("units", `must be "mm" (got ${describe(input.units)}); v1 documents store millimetres only`);
  }
  if (typeof input.name !== "string" || input.name.trim() === "") {
    header.fail("name", `must be a non-empty string (got ${describe(input.name)})`);
  } else {
    result.name = input.name;
  }
  if (input.material !== undefined) {
    if (!isObject(input.material)) {
      header.fail("material", `must be an object (got ${describe(input.material)})`);
    } else {
      const m = input.material;
      header.keys(m, "material", ["name", "densityKgPerM3", "appearance"]);
      const density = header.num(m, "densityKgPerM3", "material", { positive: true });
      if (m.name !== undefined && typeof m.name !== "string") {
        header.fail("material.name", `must be a string (got ${describe(m.name)})`);
      }
      const look = m.appearance === undefined ? undefined : checkAppearance(m.appearance, "material.appearance", header);
      if (density !== undefined) {
        result.material = { densityKgPerM3: density };
        if (typeof m.name === "string") result.material.name = m.name;
        if (look) result.material.appearance = look;
      }
    }
  }
  if (input.source !== undefined) {
    if (!isObject(input.source)) {
      header.fail("source", `must be an object of notes (got ${describe(input.source)})`);
    } else {
      header.keys(input.source, "source", [...SOURCE_KEYS]);
      for (const [k, v] of Object.entries(input.source)) {
        if (typeof v !== "string") header.fail(`source.${k}`, `must be a string (got ${describe(v)})`);
      }
    }
  }
  if (input.properties !== undefined) result.properties = checkProperties(input.properties, header);
  // Every name an expression may read: the parameters and the sketches' dimensions, worked out together.
  const symbols = documentParameters(input);
  if (input.parameters !== undefined) {
    if (!isObject(input.parameters)) {
      header.fail("parameters", `must be an object of name: number (got ${describe(input.parameters)})`);
    } else {
      for (const [k, v] of Object.entries(input.parameters)) {
        if (!PARAMETER_NAME.test(k)) header.fail(`parameters.${k}`, "a parameter name is letters, digits and _ and starts with a letter");
        else if (!(typeof v === "number" && Number.isFinite(v)) && !isExpression(v)) header.fail(`parameters.${k}`, `must be a number or "=expression" (got ${describe(v)})`);
        else if (k in symbols) result.parameters[k] = symbols[k];
        else {
          // An expression parameter that can't be worked out: say why (an unknown name, a cycle).
          const r = evaluate(String(v), symbols);
          header.fail(`parameters.${k}`, r.ok ? "can't be worked out" : r.error);
        }
      }
    }
  }
  if (input.photo !== undefined) checkPhoto(input.photo, result.parameters, header);
  if (input.profiles !== undefined) {
    if (!isObject(input.profiles)) header.fail("profiles", `must be an object of name: profile (got ${describe(input.profiles)})`);
    else for (const [name, def] of Object.entries(input.profiles)) {
      const p = validateProfile(def, `profiles.${name}`, header);
      if (p && p.name !== name) header.fail(`profiles.${name}.name`, `must be "${name}", the name it is listed under (got ${describe(p.name)})`);
      else if (p) result.profiles[name] = p;
    }
  }
  if (input.nodes !== undefined) {
    if (!isObject(input.nodes)) header.fail("nodes", `must be an object of name: [x, y, z] or { sketch, point } (got ${describe(input.nodes)})`);
    else
      for (const [name, at] of Object.entries(input.nodes)) {
        if (!NODE_NAME.test(name)) {
          header.fail(`nodes.${name}`, "a node name is letters, digits and _ and starts with a letter");
          continue;
        }
        // A node that follows a sketch point: where the sketch puts it. A broken link fails what uses the node, not the part.
        if (isNodeLink(at)) {
          const r = resolveNodeLink(Array.isArray(input.features) ? input.features : [], at, symbols, opts.sketchFrames);
          if (r.ok) result.nodes[name] = r.at;
          else {
            result.nodeProblems[name] = r.error;
            if (r.needsFrame) result.needsFrames = [...new Set([...(result.needsFrames ?? []), String(at.sketch)])];
          }
          result.nodeLinks[name] = { sketch: String(at.sketch), point: String(at.point) };
          continue;
        }
        const exprErrors: string[] = [];
        const point = resolveExpressions(at, symbols, exprErrors, `nodes.${name}`);
        for (const e of exprErrors) header.fail("", e);
        if (exprErrors.length) continue;
        const v = header.vec3({ [name]: point }, name, "nodes");
        if (v) result.nodes[name] = v;
      }
  }
  if (!Array.isArray(input.features)) {
    header.fail("features", `must be an array (got ${describe(input.features)})`);
    result.headerErrors = header.errors;
    return result;
  }
  result.headerErrors = header.errors;
  /** Every profile the part lists, valid or not: a member of a broken one points at its errors. */
  const listed = isObject(input.profiles) ? Object.keys(input.profiles) : [];
  const follow = (link: unknown) => resolveNodeLink(input.features as unknown[], link, symbols, opts.sketchFrames);
  const ctx: FeatureContext = { profiles: result.profiles, listed, nodes: result.nodes, nodeProblems: result.nodeProblems, follow, members: new Map(), joints: new Map(), sketches: new Map() };

  const seen = new Map<string, string>(); // id -> op, for features before the current one
  // A { sketch, entity } reference is checked against the valid sketches before it.
  SKETCHES_BEFORE.set(seen, ctx.sketches);
  const bodies = new BodyNames();
  input.features.forEach((original, index) => {
    const rawId = isObject(original) && typeof original.id === "string" && original.id !== "" ? original.id : `features[${index}]`;
    const c = new Checker(rawId);
    let feature: Feature | null = null;
    // Expressions become numbers first; a bad expression fails this feature only.
    const exprErrors: string[] = [];
    const raw = isObject(original) ? (resolveExpressions(original, symbols, exprErrors) as Record<string, unknown>) : original;
    for (const e of exprErrors) c.fail("", e);
    if (!isObject(raw)) {
      c.fail("", `must be an object (got ${describe(raw)})`);
    } else {
      if (typeof raw.id !== "string" || !ID_PATTERN.test(raw.id)) {
        c.fail("id", `must be an identifier like "hole_1" (got ${describe(raw.id)})`);
      } else if (RESERVED_DATUMS.includes(raw.id)) {
        c.fail("id", `"${raw.id}" names a default plane, axis or the origin (${RESERVED_DATUMS.join(", ")}); give the feature another id`);
      } else if (seen.has(raw.id)) {
        c.fail("id", `duplicate id "${raw.id}"`);
      }
      // A bad expression already says what is wrong with that field.
      if (exprErrors.length === 0) feature = validateFeature(raw, c, seen, ctx);
      if (feature) bodies.check(feature, c);
      if (feature?.op === "member" && c.errors.length === 0) ctx.members.set(feature.id, feature);
      if (feature?.op === "joint" && c.errors.length === 0) ctx.joints.set(feature.node, feature.id);
      if (feature?.op === "sketch" && c.errors.length === 0) ctx.sketches.set(feature.id, feature);
      if (typeof raw.id === "string" && !seen.has(raw.id)) seen.set(raw.id, String(raw.op));
    }
    result.features.push({
      index,
      id: rawId,
      op: isObject(raw) && typeof raw.op === "string" ? raw.op : "unknown",
      feature: c.errors.length === 0 ? feature : null,
      errors: c.errors,
    });
  });
  result.bodies = bodies.all();
  result.madeBodies = bodies.everMade();
  if (input.bodyMaterials !== undefined) {
    const m = new Checker("document");
    if (!isObject(input.bodyMaterials)) m.fail("bodyMaterials", `must be an object of body name: material (got ${describe(input.bodyMaterials)})`);
    else
      for (const [name, raw] of Object.entries(input.bodyMaterials)) {
        if (!result.madeBodies.includes(name)) {
          m.fail(`bodyMaterials.${name}`, `no body "${name}" (bodies: ${result.madeBodies.join(", ") || "none"})`);
          continue;
        }
        const mat = checkMaterial(raw, `bodyMaterials.${name}`, m);
        if (mat) result.bodyMaterials[name] = mat;
      }
    result.headerErrors.push(...m.errors);
  }
  if (input.appearance !== undefined) {
    const look = checkAppearance(input.appearance, "appearance", header);
    if (look) result.appearance = look;
  }
  if (input.vr !== undefined) for (const [path, msg] of vrProblems(input.vr)) header.fail(path, msg);
  if (input.bodyAppearances !== undefined) {
    const m = new Checker("document");
    if (!isObject(input.bodyAppearances)) m.fail("bodyAppearances", `must be an object of body name: appearance (got ${describe(input.bodyAppearances)})`);
    else
      for (const [name, raw] of Object.entries(input.bodyAppearances)) {
        if (!result.madeBodies.includes(name)) {
          m.fail(`bodyAppearances.${name}`, `no body "${name}" (bodies: ${result.madeBodies.join(", ") || "none"})`);
          continue;
        }
        const look = checkAppearance(raw, `bodyAppearances.${name}`, m);
        if (look) (result.bodyAppearances ??= {})[name] = look;
      }
    result.headerErrors.push(...m.errors);
  }
  if (input.rollback !== undefined) {
    // The rollback bar: it sits just above this feature, which and everything after it the view leaves unbuilt.
    const ids = Array.isArray(input.features) ? input.features.map((f) => (isObject(f) ? f.id : undefined)) : [];
    if (typeof input.rollback !== "string" || !ids.includes(input.rollback)) {
      const r = new Checker("document");
      r.fail("rollback", `must be the id of a feature, the first one below the rollback bar (got ${describe(input.rollback)}); remove "rollback" to roll to the end`);
      result.headerErrors.push(...r.errors);
    }
  }
  if (input.folders !== undefined) {
    // The tree's folders: each a run of features next to each other in the history; a feature in one at most.
    const r = new Checker("document");
    const order = Array.isArray(input.features) ? input.features.map((f) => (isObject(f) ? String(f.id) : "")) : [];
    if (!Array.isArray(input.folders)) r.fail("folders", `must be a list of { "id", "name", "features": [feature ids] } (got ${describe(input.folders)})`);
    else {
      const seenIds = new Set<string>();
      const taken = new Map<string, string>();
      input.folders.forEach((f, i) => {
        const at = `folders[${i}]`;
        if (!isObject(f)) return r.fail(at, `must be { "id", "name", "features" } (got ${describe(f)})`);
        r.keys(f, at, ["id", "name", "features"]);
        if (typeof f.id !== "string" || !ID_PATTERN.test(f.id)) return r.fail(`${at}.id`, `must be an identifier like "folder_1" (got ${describe(f.id)})`);
        if (seenIds.has(f.id)) return r.fail(`${at}.id`, `duplicate folder id "${f.id}"`);
        seenIds.add(f.id);
        if (typeof f.name !== "string" || f.name.trim() === "" || f.name.length > 60) r.fail(`${at}.name`, `must be a name of 1 to 60 characters (got ${describe(f.name)})`);
        if (!Array.isArray(f.features) || f.features.length === 0 || !f.features.every((x) => typeof x === "string")) return r.fail(`${at}.features`, `must list the ids of its features, at least one (got ${describe(f.features)})`);
        for (const x of f.features as string[]) {
          if (taken.has(x)) r.fail(`${at}.features`, `"${x}" is in folder "${taken.get(x)}" already: a feature is in one folder at most`);
          taken.set(x, String(f.id));
        }
        const gap = folderGap({ id: f.id, name: String(f.name), features: f.features as string[] }, order);
        if (gap) r.fail(`${at}.features`, gap.replace(/^folder "[^"]*": /, ""));
      });
    }
    result.folderErrors = r.errors;
  }
  if (input.welds !== undefined) {
    const welds = new Checker("document");
    result.welds = checkWelds(input.welds, result.bodies, welds);
    result.headerErrors.push(...welds.errors);
  }
  if (input.cutList !== undefined) {
    const cut = checkCutList(input.cutList);
    result.cutList = cut.value;
    result.headerErrors.push(...cut.errors);
  }
  if (input.assembly !== undefined) {
    const assembly = new Checker("document");
    result.assembly = validateAssembly(input.assembly, assembly, documentParameters(input));
    result.assemblyErrors = assembly.errors;
  }
  if (input.drawing !== undefined) {
    const drawing = new Checker("document");
    result.drawing = validateDrawing(input.drawing, drawing);
    result.drawingErrors = drawing.errors;
  }
  return result;
}

/** The longest a property may be: a title block or a CSV cell, not a document. A description may say more. */
const PROPERTY_MAX = 500;
const DESCRIPTION_MAX = 2000;

/** The part's properties: each a string; "custom" an object of name: string. Errors say which field and what it must be. */
function checkProperties(raw: unknown, c: Checker): PartProperties {
  if (!isObject(raw)) {
    c.fail("properties", `must be an object of part properties: partNumber, description, revision, author, finish, custom (got ${describe(raw)})`);
    return {};
  }
  const before = c.errors.length;
  c.keys(raw, "properties", [...PROPERTY_KEYS, "fastener"]);
  const out: PartProperties = {};
  if (raw.fastener !== undefined) {
    if (typeof raw.fastener !== "boolean") c.fail("properties.fastener", `must be true or false (got ${describe(raw.fastener)})`);
    else if (raw.fastener) out.fastener = true;
  }
  const text = (v: unknown, path: string): string | undefined => {
    if (typeof v !== "string") return void c.fail(path, `must be text (got ${describe(v)})`);
    if (v.trim() === "") return void c.fail(path, "is empty; leave it out instead");
    const max = path === "properties.description" ? DESCRIPTION_MAX : PROPERTY_MAX;
    if (v.length > max) return void c.fail(path, `is ${v.length} characters long; keep it to ${max}`);
    return v;
  };
  for (const k of PROPERTY_KEYS) {
    if (k === "custom" || raw[k] === undefined) continue;
    const v = text(raw[k], `properties.${k}`);
    if (v !== undefined) out[k] = v;
  }
  if (raw.custom !== undefined) {
    if (!isObject(raw.custom)) c.fail("properties.custom", `must be an object of name: text, like { "Customer": "Acme" } (got ${describe(raw.custom)})`);
    else {
      const custom: Record<string, string> = {};
      for (const [name, v] of Object.entries(raw.custom)) {
        if (name.trim() === "" || name.length > 60) {
          c.fail("properties.custom", `a property name must be 1 to 60 characters (got ${describe(name)})`);
          continue;
        }
        const value = text(v, `properties.custom.${name}`);
        if (value !== undefined) custom[name] = value;
      }
      if (Object.keys(custom).length) out.custom = custom;
    }
  }
  return c.errors.length > before ? {} : out;
}

/** The longest a feature's note may be: a comment, not a document. */
export const NOTE_MAX = 500;

function validateFeature(input: Record<string, unknown>, c: Checker, earlier: Map<string, string>, ctx: FeatureContext): Feature | null {
  // `suppressed` is common to every op; check it here and validate the rest per op.
  const { suppressed, note, appearance, ...raw } = input;
  if (suppressed !== undefined && typeof suppressed !== "boolean") {
    c.fail("suppressed", `must be true or false (got ${describe(suppressed)})`);
  }
  // `note` too: a short comment, kept in the document and shown in the tree, never built.
  if (note !== undefined && (typeof note !== "string" || note.length > NOTE_MAX)) {
    c.fail("note", typeof note === "string" ? `is ${note.length} characters long; keep a note to ${NOTE_MAX}` : `must be text (got ${describe(note)})`);
  }
  // `appearance` too: the colour of the faces it makes. A sketch makes none.
  let look: Appearance | null = null;
  if (appearance !== undefined) {
    if (raw.op === "sketch") c.fail("appearance", "a sketch makes no faces to colour: give the feature that uses it the appearance");
    else look = checkAppearance(appearance, "appearance", c);
  }
  let feature: Feature | null;
  switch (raw.op) {
    case "sketch":
      feature = validateSketch(raw, c, earlier);
      break;
    case "extrude":
    case "cut":
      feature = validateExtrude(raw, c, earlier);
      break;
    case "hole":
      feature = validateHole(raw, c, earlier, ctx);
      break;
    case "fillet":
    case "chamfer":
      feature = validateEdgeTreatment(raw, c, earlier);
      break;
    case "linearPattern":
    case "circularPattern":
      feature = validatePattern(raw, c, earlier);
      break;
    case "combine":
      feature = validateCombine(raw, c);
      break;
    case "member":
      feature = validateMember(raw, c, ctx, earlier);
      break;
    case "joint":
      feature = validateJoint(raw, c, earlier, ctx);
      break;
    case "endCap":
      feature = validateEndCap(raw, c, earlier, ctx);
      break;
    case "gusset":
      feature = validateGusset(raw, c, earlier, ctx);
      break;
    case "endPlate":
      feature = validateEndPlate(raw, c, earlier);
      break;
    case "mirror":
      feature = validateMirror(raw, c, earlier);
      break;
    case "split":
      feature = validateSplit(raw, c, earlier);
      break;
    case "move":
      feature = validateMove(raw, c, earlier);
      break;
    case "deleteBody":
      feature = validateDeleteBody(raw, c);
      break;
    default: {
      // An op of the registry (src/features/<op>/doc.ts).
      const d = defOf(raw.op);
      if (!d) {
        c.fail("op", `unknown op ${describe(raw.op)} (supported: ${FEATURE_OPS.join(", ")})`);
        return null;
      }
      feature = d.validate(raw, c, validateKit(c, earlier, ctx));
      if (c.errors.length > 0) feature = null;
    }
  }
  if (feature && typeof suppressed === "boolean") feature.suppressed = suppressed;
  if (feature && typeof note === "string" && note.length <= NOTE_MAX) feature.note = note;
  if (feature && look) feature.appearance = look;
  return feature;
}

// ---------------------------------------------------------------- sketch

const ENTITY_FIELDS: Record<SketchEntity["type"], string[]> = {
  line: ["start", "end"],
  circle: ["center", "radius"],
  arc: ["center", "start", "end", "clockwise"],
  rect: ["center", "w", "h"],
  slot: ["center1", "center2", "width"],
  point: ["at"],
  ellipse: ["center", "major", "minor", "startAngle", "endAngle"],
  spline: ["points", "closed", "startTangent", "endTangent"],
  text: ["at", "text", "height", "font", "angle", "align", "bold", "italic"],
};

/** The point names of each type, for the messages; an entity's own come from pointNames (an arc of an ellipse has ends, a spline one per point). */
const POINT_NAMES: Record<SketchEntity["type"], string[]> = {
  line: ["start", "end"],
  circle: ["center"],
  arc: ["start", "end", "center"],
  rect: ["center"],
  slot: ["center1", "center2"],
  point: ["at"],
  ellipse: ["center", "major", "minorEnd", "start", "end"],
  spline: ["p0", "p1", "… (one per point)"],
  text: ["at"],
};

/** The most points a spline may have. */
export const MAX_SPLINE_POINTS = 200;

/** What each entity type may reference (DESIGN §2.4), as the messages say it. Rects and slots reference nothing. */
const REF_KINDS: Partial<Record<SketchEntity["type"], string>> = {
  line: 'a straight edge ({ "edge": <selector> }), an axis ({ "datum": "Z" } or an axis feature) or another sketch\'s line ({ "sketch": <id>, "entity": <id> })',
  circle: 'a whole circular edge ({ "edge": <selector> }) or another sketch\'s circle',
  arc: 'part of a circular edge ({ "edge": <selector> }) or another sketch\'s arc',
  spline: 'a piece of the curve where a face cuts the sketch plane ({ "face": <selector>, "section": [x, y] }, an intersection curve)',
  point:
    'a point of an edge ({ "edge": <selector>, "at": "start" | "end" | "mid" | "center" }), a point of another sketch ({ "sketch": <id>, "entity": <id>, "at"? }), a point feature or { "datum": "Origin" }',
};

/** What each entity type takes from another sketch: the referenced entity's types. */
const SKETCH_REF_TYPES: Partial<Record<SketchEntity["type"], readonly string[]>> = { line: ["line", "circle", "arc"], circle: ["circle"], arc: ["arc"] };

/** An entity's `ref`: a DatumRef of a kind the entity can be (the rebuild checks the geometry it finds). */
function referenceOf(v: unknown, type: SketchEntity["type"], path: string, c: Checker, opts: { earlier: ReadonlyMap<string, string>; profile: boolean }): DatumRef | undefined {
  const takes = REF_KINDS[type]!;
  if (opts.profile) {
    c.fail(path, "a weldment profile is drawn on its own, with no model to reference; remove ref");
    return undefined;
  }
  const before = c.errors.length;
  // An intersection curve: the piece nearest `section` of where the face cuts the sketch plane.
  if (isObject(v) && "face" in v && "section" in v) {
    c.keys(v, path, ["face", "section"]);
    if (!["line", "circle", "arc", "spline"].includes(type)) {
      c.fail(path, `a ${type} can't be an intersection curve: lines, circles, arcs and splines can`);
      return undefined;
    }
    const face = validateFaceSelector(v.face, `${path}.face`, c);
    const section = c.vec2(v, "section", path);
    return face && section && c.errors.length === before ? { face, section } : undefined;
  }
  if (type === "spline") {
    c.fail(path, `a spline references ${takes}`);
    return undefined;
  }
  const ref = validateDatumRef(v, path, c, opts.earlier);
  if (!ref || c.errors.length > before) return undefined;
  const refuse = (what: string) => {
    c.fail(path, `a ${type} references ${takes}, not ${what}`);
    return undefined;
  };
  // A round face is its axis: a line may reference it (the rebuild refuses a flat face, a plane, there).
  if ("face" in ref) return type === "line" ? ref : refuse("a face (pick one of its edges)");
  const kinds = possibleKinds(ref, opts.earlier);
  if ("edge" in ref) {
    if (type === "point") {
      if (!ref.at && ref.edge.kind === "line") return refuse('a straight edge without "at" (say which point of it)');
      return ref;
    }
    if (ref.at) return refuse(`a point of an edge ("at": "${ref.at}"); use a point entity for that`);
    if ((type === "circle" || type === "arc") && ref.edge.kind === "line") return refuse("a straight edge");
    return ref;
  }
  if ("point" in ref) return type === "point" ? ref : refuse("a point");
  if ("sketch" in ref) {
    // Another sketch's entity, projected into this one as a model edge is (the rebuild checks the projection).
    const target = sketchEntityOf(ref, opts.earlier);
    const what = target ? `${ref.sketch}'s ${target.type} ${target.id}` : `${ref.sketch}'s ${ref.entity}`;
    if (type === "point") {
      if (target && !sketchRefKinds(target.type, ref.at).includes("point")) return refuse(`${what}${ref.at ? "" : ' without "at" (say which point of it)'}`);
      return ref;
    }
    if (ref.at) return refuse(`a point of ${what} ("at": "${ref.at}"); use a point entity for that`);
    if (target && !SKETCH_REF_TYPES[type]!.includes(target.type)) return refuse(what);
    return ref;
  }
  // A default or a reference feature: a line takes an axis, a point a point.
  const want = type === "line" ? "axis" : type === "point" ? "point" : null;
  if (!want || !kinds.includes(want)) return refuse(`${ref.datum}, ${aKinds(kinds)}`);
  return ref;
}

/**
 * The valid sketches before the feature being validated, by id, when the
 * `earlier` map is validateDocument's own (it registers them): what a
 * { sketch, entity } reference is checked against. Unknown to a caller with a
 * map of its own: such a reference is then checked when the part rebuilds.
 */
const SKETCHES_BEFORE = new WeakMap<ReadonlyMap<string, string>, ReadonlyMap<string, SketchFeature>>();

/** The entity a { sketch, entity } reference names, when the sketches before are known. */
function sketchEntityOf(ref: { sketch: string; entity: string }, earlier: ReadonlyMap<string, string>): SketchEntity | undefined {
  return SKETCHES_BEFORE.get(earlier)
    ?.get(ref.sketch)
    ?.entities.find((e) => e.id === ref.entity);
}

/**
 * A sketch. `profile`: it is a weldment profile's sketch, drawn in a plane of
 * its own, so it has no model to reference.
 */
function validateSketch(raw: Record<string, unknown>, c: Checker, earlier: ReadonlyMap<string, string>, opts: { profile?: boolean } = {}): SketchFeature | null {
  c.keys(raw, "", ["id", "op", "plane", "entities", "constraints", "profile", "shown"]);
  const shown = flag(raw, "shown", c);
  let mark: SketchFeature["profile"];
  if (raw.profile !== undefined) {
    if (!isObject(raw.profile)) c.fail("profile", `must be { "name": ... } (got ${describe(raw.profile)})`);
    else {
      c.keys(raw.profile, "profile", ["name", "library"]);
      if (typeof raw.profile.name !== "string" || !raw.profile.name.trim()) c.fail("profile.name", `must be the profile's name (got ${describe(raw.profile.name)})`);
      const library = raw.profile.library === undefined ? undefined : libraryRef(raw.profile.library, "profile.library", c);
      if (typeof raw.profile.name === "string") mark = { name: raw.profile.name, ...(library ? { library } : {}) };
    }
  }
  // On a datum plane written out, or by reference: a face (it follows the face), a default plane, a plane feature.
  const plane = validatePlane(raw.plane, "plane", c, earlier);

  const entities: SketchEntity[] = [];
  const entityTypes = new Map<string, SketchEntity["type"]>();
  /** The entities by id: an elliptical arc has ends, a spline one point name per point, a closed spline no ends. */
  const entityById = new Map<string, SketchEntity>();
  /** The reference entities: their numbers follow the model, so nothing may fix them. */
  const references = new Set<string>();
  if (!Array.isArray(raw.entities)) {
    c.fail("entities", `must be an array (got ${describe(raw.entities)})`);
  } else {
    raw.entities.forEach((e, i) => {
      const entity = validateEntity(e, `entities[${i}]`, c, entityTypes, { earlier, profile: !!opts.profile });
      if (entity) {
        entities.push(entity);
        entityTypes.set(entity.id, entity.type);
        entityById.set(entity.id, entity);
        if (entity.ref) references.add(entity.id);
      }
    });
  }

  const constraints: Constraint[] = [];
  if (raw.constraints !== undefined) {
    if (!Array.isArray(raw.constraints)) {
      c.fail("constraints", `must be an array (got ${describe(raw.constraints)})`);
    } else {
      raw.constraints.forEach((k, i) => {
        const constraint = validateConstraint(k, `constraints[${i}]`, c, entityTypes, references, entityById);
        if (constraint) constraints.push(constraint);
      });
      // Expressions read a dimension by its name: two of one name would be ambiguous.
      const names = dimensionNames(raw.constraints);
      const seen = new Map<string, number>();
      raw.constraints.forEach((k, i) => {
        const n = names[i];
        if (!n || !isObject(k) || typeof k.name !== "string") return;
        if (seen.has(n)) c.fail(`constraints[${i}]`, `name "${n}" is already constraints[${seen.get(n)}]'s; each dimension of a sketch has its own name`);
        else seen.set(n, i);
      });
    }
  }

  if (!plane || c.errors.length > 0) return null;
  const sketch: SketchFeature = { id: raw.id as string, op: "sketch", plane, entities };
  if (raw.constraints !== undefined) sketch.constraints = constraints;
  if (mark) sketch.profile = mark;
  if (shown !== undefined) sketch.shown = shown;
  return sketch;
}

function validateEntity(
  e: unknown,
  path: string,
  c: Checker,
  known: Map<string, SketchEntity["type"]>,
  opts: { earlier: ReadonlyMap<string, string>; profile: boolean },
): SketchEntity | null {
  if (!isObject(e)) {
    c.fail(path, `must be an object (got ${describe(e)})`);
    return null;
  }
  const label = typeof e.id === "string" ? `${path} "${e.id}"` : path;
  const before = c.errors.length;
  if (typeof e.id !== "string" || !ID_PATTERN.test(e.id)) {
    c.fail(label, `id must be an identifier like "r1" (got ${describe(e.id)})`);
  } else if (isSketchAxis(e.id)) {
    c.fail(label, `"${e.id}" names the sketch's ${e.id} axis (${SKETCH_AXES.join(" and ")} are taken); give the entity another id`);
  } else if (known.has(e.id)) {
    c.fail(label, `duplicate entity id "${e.id}"`);
  }
  if (e.construction !== undefined && typeof e.construction !== "boolean") {
    c.fail(label, `construction must be true or false (got ${describe(e.construction)})`);
  }
  const type = e.type as SketchEntity["type"];
  if (!(type in ENTITY_FIELDS)) {
    c.fail(label, `unknown entity type ${describe(e.type)} (supported: ${Object.keys(ENTITY_FIELDS).join(", ")})`);
    return null;
  }
  c.keys(e, label, ["id", "type", "construction", "ref", ...ENTITY_FIELDS[type]]);
  // A rect or a slot is several curves at once: it takes no ref.
  if (e.ref !== undefined && !REF_KINDS[type]) c.fail(`${label} ref`, `${type === "ellipse" ? "an" : "a"} ${type} can't reference the model (lines, circles, arcs and points can); remove ref, or reference the edges with lines (Convert Entities)`);
  const ref = e.ref === undefined || !REF_KINDS[type] ? undefined : referenceOf(e.ref, type, `${label} ref`, c, opts);
  const base = {
    id: e.id as string,
    ...(e.construction === undefined ? {} : { construction: e.construction as boolean }),
    ...(ref ? { ref } : {}),
  };
  let entity: SketchEntity | null = null;
  switch (type) {
    case "line": {
      const start = c.vec2(e, "start", label);
      const end = c.vec2(e, "end", label);
      if (start && end) entity = { ...base, type, start, end };
      break;
    }
    case "circle": {
      const center = c.vec2(e, "center", label);
      const radius = c.num(e, "radius", label, { positive: true });
      if (center && radius !== undefined) entity = { ...base, type, center, radius };
      break;
    }
    case "arc": {
      const center = c.vec2(e, "center", label);
      const start = c.vec2(e, "start", label);
      const end = c.vec2(e, "end", label);
      if (e.clockwise !== undefined && typeof e.clockwise !== "boolean") {
        c.fail(label, `clockwise must be true or false (got ${describe(e.clockwise)})`);
      }
      if (center && start && end) {
        entity = { ...base, type, center, start, end };
        if (e.clockwise !== undefined) entity.clockwise = e.clockwise as boolean;
      }
      break;
    }
    case "rect": {
      const center = c.vec2(e, "center", label);
      const w = c.num(e, "w", label, { positive: true });
      const h = c.num(e, "h", label, { positive: true });
      if (center && w !== undefined && h !== undefined) entity = { ...base, type, center, w, h };
      break;
    }
    case "slot": {
      const center1 = c.vec2(e, "center1", label);
      const center2 = c.vec2(e, "center2", label);
      const width = c.num(e, "width", label, { positive: true });
      if (center1 && center2 && width !== undefined) entity = { ...base, type, center1, center2, width };
      break;
    }
    case "point": {
      const at = c.vec2(e, "at", label);
      if (at) entity = { ...base, type, at };
      break;
    }
    case "ellipse": {
      const center = c.vec2(e, "center", label);
      const major = c.vec2(e, "major", label);
      const minor = c.num(e, "minor", label, { positive: true });
      if (center && major && Math.hypot(major[0] - center[0], major[1] - center[1]) < 1e-9) {
        c.fail(`${label}.major`, "is the end of the major semi-axis: it must not be at the center (it sets the major radius and the tilt)");
      }
      if ((e.startAngle === undefined) !== (e.endAngle === undefined)) {
        c.fail(label, "an elliptical arc needs both startAngle and endAngle (degrees along the ellipse); give neither for a whole ellipse");
      }
      const startAngle = e.startAngle === undefined ? undefined : c.num(e, "startAngle", label, {});
      const endAngle = e.endAngle === undefined ? undefined : c.num(e, "endAngle", label, {});
      if (startAngle !== undefined && endAngle !== undefined && Math.abs((((endAngle - startAngle) % 360) + 360) % 360) < 1e-9) {
        c.fail(label, `startAngle and endAngle are the same place (${startAngle}° and ${endAngle}°); leave both out for a whole ellipse`);
      }
      if (center && major && minor !== undefined) {
        entity = { ...base, type, center, major, minor };
        if (startAngle !== undefined && endAngle !== undefined) Object.assign(entity, { startAngle, endAngle });
      }
      break;
    }
    case "spline": {
      if (e.closed !== undefined && typeof e.closed !== "boolean") c.fail(label, `closed must be true or false (got ${describe(e.closed)})`);
      const closed = e.closed === true;
      const least = closed ? 3 : 2;
      const points: Vec2[] = [];
      if (!Array.isArray(e.points) || e.points.length < least) {
        c.fail(`${label}.points`, `must be an array of at least ${least} points [x, y] (a ${closed ? "closed" : "open"} spline) (got ${describe(e.points)})`);
      } else if (e.points.length > MAX_SPLINE_POINTS) {
        c.fail(`${label}.points`, `has ${e.points.length} points; a spline takes at most ${MAX_SPLINE_POINTS}`);
      } else {
        e.points.forEach((p, i) => {
          const v = c.vec2({ [i]: p }, String(i), `${label}.points`);
          if (v) points.push(v);
        });
        if (points.length === e.points.length) {
          const n = points.length;
          for (let i = 0; i < (closed ? n : n - 1); i++) {
            const p = points[i];
            const q = points[(i + 1) % n];
            if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9) c.fail(`${label}.points`, `points ${i} and ${(i + 1) % n} are in the same place; a spline passes through each point once`);
          }
        }
      }
      for (const key of ["startTangent", "endTangent"] as const) {
        if (e[key] === undefined) continue;
        if (closed) c.fail(label, `a closed spline has no ends: remove ${key}`);
        else c.num(e, key, label, {});
      }
      if (points.length >= least && points.length === (e.points as unknown[]).length) {
        entity = { ...base, type, points };
        if (closed) entity.closed = true;
        if (!closed && typeof e.startTangent === "number") entity.startTangent = e.startTangent;
        if (!closed && typeof e.endTangent === "number") entity.endTangent = e.endTangent;
      }
      break;
    }
    case "text": {
      const at = c.vec2(e, "at", label);
      const height = c.num(e, "height", label, { positive: true });
      // "=expr" text is an expression, resolved to a number by now: the text shows its value.
      const text = typeof e.text === "number" && Number.isFinite(e.text) ? String(Math.round(e.text * 1e6) / 1e6) : e.text;
      if (typeof text !== "string" || !text.trim()) c.fail(`${label}.text`, `must be the text to write, not empty (got ${describe(e.text)})`);
      else if (text.length > MAX_TEXT) c.fail(`${label}.text`, `has ${text.length} characters; at most ${MAX_TEXT}`);
      else {
        const missing = missingGlyphs(text, { bold: e.bold === true });
        if (missing.length) c.fail(`${label}.text`, `the font has no ${missing.map((m) => JSON.stringify(m)).join(", ")}: leave ${missing.length === 1 ? "it" : "them"} out`);
      }
      if (e.font !== undefined && !TEXT_FONTS.includes(e.font as TextFont)) c.fail(`${label}.font`, `must be ${TEXT_FONTS.map((f) => `"${f}"`).join(", ")} (got ${describe(e.font)})`);
      if (e.align !== undefined && !TEXT_ALIGNS.includes(e.align as TextAlign)) c.fail(`${label}.align`, `must be "left", "center" or "right" (got ${describe(e.align)})`);
      const angle = e.angle === undefined ? undefined : c.num(e, "angle", label, {});
      for (const key of ["bold", "italic"] as const) if (e[key] !== undefined && typeof e[key] !== "boolean") c.fail(`${label}.${key}`, `must be true or false (got ${describe(e[key])})`);
      if (at && height !== undefined && typeof text === "string" && text.trim()) {
        entity = { ...base, type, at, text, height };
        if (e.font !== undefined) entity.font = e.font as TextFont;
        if (angle !== undefined && angle !== 0) entity.angle = angle;
        if (e.align !== undefined && e.align !== "left") entity.align = e.align as TextAlign;
        if (e.bold === true) entity.bold = true;
        if (e.italic === true) entity.italic = true;
      }
      break;
    }
  }
  return c.errors.length === before ? entity : null;
}

function validateConstraint(
  k: unknown,
  path: string,
  c: Checker,
  entities: Map<string, SketchEntity["type"]>,
  references: ReadonlySet<string> = new Set(),
  byId: ReadonlyMap<string, SketchEntity> = new Map(),
): Constraint | null {
  if (!isObject(k)) {
    c.fail(path, `must be an object (got ${describe(k)})`);
    return null;
  }
  const label = typeof k.type === "string" ? `${path} ${k.type}` : path;
  const before = c.errors.length;
  /** `axis`: the sketch's X or Y axis may stand for the line. */
  const entityRef = (key: string, value: unknown, allowed: SketchEntity["type"][], axis = false): string | undefined => {
    if (isSketchAxis(value)) {
      if (axis && allowed.includes("line")) return value;
      c.fail(label, `${key} "${value}" is the sketch's ${value} axis; this constraint needs ${allowed.join(" or ")} of the sketch`);
      return undefined;
    }
    if (typeof value !== "string" || !entities.has(value)) {
      c.fail(label, `${key} must name an entity in this sketch (got ${describe(value)})`);
      return undefined;
    }
    const type = entities.get(value)!;
    if (!allowed.includes(type)) {
      c.fail(label, `${key} "${value}" is ${type === "ellipse" ? "an" : "a"} ${type}; this constraint applies to ${allowed.join(" or ")}`);
      return undefined;
    }
    return value;
  };
  const pointRef = (value: unknown): string | undefined => {
    if (typeof value !== "string") {
      c.fail(label, `point refs must be strings like "l1.end" (got ${describe(value)})`);
      return undefined;
    }
    if (value === "origin") return value;
    const [id, point, ...rest] = value.split(".");
    const type = entities.get(id);
    if (!type || point === undefined || rest.length > 0) {
      c.fail(label, `point ref "${value}" must be "origin" or "<entity>.<point>" for an entity in this sketch`);
      return undefined;
    }
    const own = byId.has(id) ? pointNames(byId.get(id)!) : undefined;
    if (!(own ?? POINT_NAMES[type]).includes(point)) {
      const list = own && own.length > 6 ? `${own.slice(0, 3).join(", ")}, … ${own[own.length - 1]}` : (own ?? POINT_NAMES[type]).join(", ");
      const what = type === "ellipse" && (point === "start" || point === "end") ? `"${id}" is a whole ellipse (only an elliptical arc, with startAngle and endAngle, has a start and an end); it` : `a ${type}`;
      c.fail(label, `point ref "${value}": ${what} has points ${list}`);
      return undefined;
    }
    return value;
  };
  const pointPair = (value: unknown): [string, string] | undefined => {
    if (!Array.isArray(value) || value.length !== 2) {
      c.fail(label, `points must be an array of two point refs (got ${describe(value)})`);
      return undefined;
    }
    const a = pointRef(value[0]);
    const b = pointRef(value[1]);
    return a && b ? [a, b] : undefined;
  };
  const entityPair = (allowed: SketchEntity["type"][], axis = false): [string, string] | undefined => {
    if (!Array.isArray(k.entities) || k.entities.length !== 2) {
      c.fail(label, `entities must be an array of two entity ids (got ${describe(k.entities)})`);
      return undefined;
    }
    const a = entityRef("entities[0]", k.entities[0], allowed, axis);
    const b = entityRef("entities[1]", k.entities[1], allowed, axis);
    if (a && b && a === b) {
      c.fail(label, `needs two different entities (got "${a}" twice)`);
      return undefined;
    }
    if (a && b && isSketchAxis(a) && isSketchAxis(b)) {
      c.fail(label, "relates the sketch's two axes to each other; one of the pair must be an entity of the sketch");
      return undefined;
    }
    return a && b ? [a, b] : undefined;
  };

  /** A dimension's name and driven flag (DimensionFields), checked, to go on the constraint made. */
  const dimension = (): { name?: string; driven?: true } => {
    const out: { name?: string; driven?: true } = {};
    if (k.name !== undefined) {
      if (typeof k.name !== "string" || !DIMENSION_NAME.test(k.name)) c.fail(label, `name must be letters, digits and _, starting with a letter (got ${describe(k.name)}); expressions read it as <sketch id>.<name>`);
      else out.name = k.name;
    }
    if (k.driven !== undefined) {
      if (typeof k.driven !== "boolean") c.fail(label, `driven must be true or false (got ${describe(k.driven)})`);
      else if (k.driven) out.driven = true;
    }
    return out;
  };
  const DIM_KEYS = ["name", "driven"];

  switch (k.type) {
    case "coincident": {
      c.keys(k, label, ["type", "points"]);
      const points = pointPair(k.points);
      return points && c.errors.length === before ? { type: "coincident", points } : null;
    }
    case "horizontal":
    case "vertical": {
      c.keys(k, label, ["type", "entity", "points"]);
      if ((k.entity !== undefined) === (k.points !== undefined)) {
        c.fail(label, "needs exactly one of entity (a line) or points (two point refs)");
        return null;
      }
      if (k.points !== undefined) {
        const points = pointPair(k.points);
        return points && c.errors.length === before ? { type: k.type, points } : null;
      }
      const entity = entityRef("entity", k.entity, ["line", "ellipse"]);
      return entity && c.errors.length === before ? { type: k.type, entity } : null;
    }
    case "distance":
    case "distanceX":
    case "distanceY": {
      c.keys(k, label, ["type", "entity", "points", "point", "line", "lines", "condition", "doubled", "value", ...DIM_KEYS]);
      const value = c.num(k, "value", label, { nonNegative: true });
      const dim = dimension();
      const forms = [k.entity !== undefined, k.points !== undefined, k.point !== undefined || k.line !== undefined, k.lines !== undefined].filter(Boolean).length;
      if (forms !== 1) {
        c.fail(label, k.type === "distance" ? "needs exactly one of entity, points, point with line, or lines" : "needs exactly one of entity or points");
        return null;
      }
      // Measured to a circle's or arc's near or far side, where the dimension names its centre.
      let condition: ArcCondition | undefined;
      if (k.condition !== undefined) {
        if (!(ARC_CONDITIONS as readonly unknown[]).includes(k.condition)) c.fail(label, `condition must be ${ARC_CONDITIONS.join(", ")} (got ${describe(k.condition)})`);
        else {
          condition = k.condition as ArcCondition;
          const refs = [...(Array.isArray(k.points) ? k.points : []), k.point].filter((r): r is string => typeof r === "string");
          const round = refs.some((r) => {
            const [id, name] = r.split(".");
            const t = entities.get(id);
            return name === "center" && (t === "circle" || t === "arc");
          });
          if (!round) c.fail(label, `condition "${k.condition}" needs a circle's or arc's centre among its points ("c1.center"): it measures to that circle's near (min) or far (max) side`);
        }
      }
      const cond = condition && condition !== "center" ? { condition } : {};
      if (k.lines !== undefined) {
        if (k.type !== "distance") {
          c.fail(label, "the distance between two lines is a distance, not a distanceX or distanceY");
          return null;
        }
        if (condition) c.fail(label, "condition is for a circle or arc by its centre, not two lines");
        if (!Array.isArray(k.lines) || k.lines.length !== 2) {
          c.fail(label, `lines must be two line ids (got ${describe(k.lines)})`);
          return null;
        }
        const a = entityRef("lines[0]", k.lines[0], ["line"], true);
        const b = entityRef("lines[1]", k.lines[1], ["line"]);
        if (a && b && a === b) c.fail(label, `needs two different lines (got "${a}" twice)`);
        if (value === undefined || !a || !b || c.errors.length > before) return null;
        return { type: "distance", lines: [a, b], value, ...dim };
      }
      if (k.doubled !== undefined && (typeof k.doubled !== "boolean" || k.line === undefined)) c.fail(label, "doubled (true or false) is for a point's distance from a line (a diameter across a centreline)");
      if (k.point !== undefined || k.line !== undefined) {
        if (k.type !== "distance") {
          c.fail(label, "a point's distance from a line is a distance, not a distanceX or distanceY");
          return null;
        }
        const point = pointRef(k.point);
        const line = entityRef("line", k.line, ["line"], true);
        if (point && line && point.split(".")[0] === line) c.fail(label, `"${point}" is a point of "${line}" itself`);
        if (k.doubled === true && condition) c.fail(label, "a doubled distance measures to the point itself: it takes no condition");
        if (value === undefined || !point || !line || c.errors.length > before) return null;
        return { type: "distance", point, line, value, ...(k.doubled === true ? { doubled: true } : {}), ...cond, ...dim };
      }
      // A text's distance (or distanceY) is its height.
      const allowed: SketchEntity["type"][] = k.type === "distance" ? ["line", "slot", "text"] : k.type === "distanceY" ? ["line", "rect", "slot", "text"] : ["line", "rect", "slot"];
      const entity = k.entity !== undefined ? entityRef("entity", k.entity, allowed) : undefined;
      const points = k.points !== undefined ? pointPair(k.points) : undefined;
      if (entity && condition) c.fail(label, "condition is for a circle or arc by its centre, not a line's length");
      if (value === undefined || c.errors.length > before) return null;
      return entity ? { type: k.type, entity, value, ...dim } : { type: k.type, points: points!, value, ...cond, ...dim };
    }
    case "radius":
    case "diameter":
    case "arcLength": {
      c.keys(k, label, ["type", "entity", "value", ...DIM_KEYS]);
      if (typeof k.entity === "string" && entities.get(k.entity) === "ellipse" && k.type !== "arcLength") {
        c.fail(label, `"${k.entity}" is an ellipse: it has two radii. Dimension them as distances: { "type": "distance", "points": ["${k.entity}.center", "${k.entity}.major"] } (major) or ["${k.entity}.center", "${k.entity}.minorEnd"] (minor)`);
        return null;
      }
      const entity = entityRef("entity", k.entity, k.type === "arcLength" ? ["arc"] : ["circle", "arc"]);
      const value = c.num(k, "value", label, { positive: true });
      const dim = dimension();
      return entity && value !== undefined && c.errors.length === before ? { type: k.type, entity, value, ...dim } : null;
    }
    case "intersection": {
      c.keys(k, label, ["type", "point", "entities"]);
      const point = pointRef(k.point);
      const pair = entityPair(["line"], true);
      if (point && pair?.includes(point.split(".")[0])) c.fail(label, `"${point}" is a point of one of the lines; an intersection relation places another point where they cross`);
      return point && pair && c.errors.length === before ? { type: "intersection", point, entities: pair } : null;
    }
    case "equal": {
      c.keys(k, label, ["type", "entities"]);
      const pair = entityPair(["line", "circle", "arc", "ellipse"]);
      if (!pair) return null;
      const [a, b] = pair;
      const kind = (id: string) => (entities.get(id) === "line" ? "line" : entities.get(id) === "ellipse" ? "ellipse" : "round");
      if (kind(a) !== kind(b)) {
        const words = { line: "a line", round: "a circle or arc", ellipse: "an ellipse" };
        c.fail(label, `cannot make ${words[kind(a)]} equal to ${words[kind(b)]} ("${a}", "${b}"): lines are equal in length, circles and arcs in radius, ellipses in both radii`);
        return null;
      }
      return c.errors.length === before ? { type: "equal", entities: [a, b] } : null;
    }
    case "parallel":
    case "perpendicular":
    case "collinear":
    case "concentric":
    case "coradial":
    case "angle": {
      c.keys(k, label, k.type === "angle" ? ["type", "entities", "value", "supplement", ...DIM_KEYS] : ["type", "entities"]);
      if (k.supplement !== undefined && typeof k.supplement !== "boolean") c.fail(label, `supplement must be true or false (got ${describe(k.supplement)})`);
      const round = k.type === "concentric" || k.type === "coradial";
      const pair = entityPair(round ? (k.type === "concentric" ? ["circle", "arc", "ellipse"] : ["circle", "arc"]) : ["line"], !round);
      if (k.type === "angle") {
        const value = c.num(k, "value", label, {});
        const dim = dimension();
        // A driven angle only measures: lines that have come parallel read 0 (or 180) and are still a valid sketch.
        const measured = dim.driven === true && value !== undefined && value >= 0 && value <= 180;
        if (value !== undefined && !(value > 0 && value < 180) && !measured) c.fail(label, `value must be over 0 and under 180 degrees (got ${value}); for 0 use parallel`);
        return pair && value !== undefined && c.errors.length === before ? { type: "angle", entities: pair, value, ...(k.supplement === true ? { supplement: true } : {}), ...dim } : null;
      }
      return pair && c.errors.length === before ? { type: k.type, entities: pair } : null;
    }
    case "tangent": {
      c.keys(k, label, ["type", "entities"]);
      const pair = entityPair(["line", "circle", "arc", "ellipse", "spline"], true);
      if (!pair) return null;
      if (pair.every((id) => isSketchAxis(id) || entities.get(id) === "line")) {
        c.fail(label, `two lines cannot be tangent ("${pair[0]}", "${pair[1]}"); use collinear or parallel`);
        return null;
      }
      // An ellipse touches lines; a spline leaves or meets a line, an arc, a circle or another spline at one of its ends.
      const typeOf = (id: string) => (isSketchAxis(id) ? "line" : entities.get(id));
      const ellipse = pair.find((id) => typeOf(id) === "ellipse");
      if (ellipse && typeOf(pair[0] === ellipse ? pair[1] : pair[0]) !== "line") {
        c.fail(label, `"${ellipse}" is an ellipse: it can be tangent to a line (or the X or Y axis), not to a ${typeOf(pair[0] === ellipse ? pair[1] : pair[0])}`);
        return null;
      }
      const closedSpline = pair.find((id) => typeOf(id) === "spline" && (byId.get(id) as { closed?: boolean } | undefined)?.closed);
      if (closedSpline) {
        c.fail(label, `"${closedSpline}" is a closed spline: it has no ends to be tangent at`);
        return null;
      }
      const spline = pair.find((id) => typeOf(id) === "spline");
      if (spline) {
        const other = pair[0] === spline ? pair[1] : pair[0];
        if (isSketchAxis(other)) {
          c.fail(label, `a spline is tangent at one of its ends to an entity of the sketch; draw a line along the ${other} axis and make "${spline}" tangent to it`);
          return null;
        }
      }
      return c.errors.length === before ? { type: "tangent", entities: pair } : null;
    }
    case "midpoint":
    case "pointOn": {
      c.keys(k, label, ["type", "point", "entity"]);
      const point = pointRef(k.point);
      const entity = entityRef("entity", k.entity, k.type === "midpoint" ? ["line", "slot"] : ["line", "circle", "arc", "ellipse", "spline"], k.type === "pointOn");
      if (point && entity && point.split(".")[0] === entity) c.fail(label, `"${point}" is a point of "${entity}" itself`);
      return point && entity && c.errors.length === before ? { type: k.type, point, entity } : null;
    }
    case "symmetric": {
      c.keys(k, label, ["type", "points", "entities", "line"]);
      if ((k.points !== undefined) === (k.entities !== undefined)) {
        c.fail(label, "needs exactly one of points (two point refs) or entities (two lines, arcs, circles or splines)");
        return null;
      }
      const line = entityRef("line", k.line, ["line"], true);
      if (k.entities !== undefined) {
        const pair = entityPair(["line", "arc", "circle", "spline"]);
        if (pair && entities.get(pair[0]) !== entities.get(pair[1])) c.fail(label, `mirrors a ${entities.get(pair[0])} onto a ${entities.get(pair[1])}; a line mirrors a line, an arc an arc, a circle a circle, a spline a spline`);
        else if (pair && entities.get(pair[0]) === "spline") {
          // Point for point, in order: the same number of points, both open or both closed.
          const [a, b] = pair.map((id) => byId.get(id)) as [SplineEntity | undefined, SplineEntity | undefined];
          if (a && b && (a.points.length !== b.points.length || !!a.closed !== !!b.closed)) {
            c.fail(label, `"${pair[0]}" and "${pair[1]}" can't be mirror images: a spline mirrors a spline with as many points (${a.points.length} and ${b.points.length}), both open or both closed`);
          }
        }
        if (pair && line && pair.includes(line)) c.fail(label, `"${line}" is the line they mirror about; it can't be one of the pair`);
        return pair && line && c.errors.length === before ? { type: "symmetric", entities: pair, line } : null;
      }
      const points = pointPair(k.points);
      return points && line && c.errors.length === before ? { type: "symmetric", points, line } : null;
    }
    case "offset": {
      c.keys(k, label, ["type", "entities", "offsets", "value", ...DIM_KEYS]);
      const value = c.num(k, "value", label, { positive: true });
      if (!Array.isArray(k.entities) || !Array.isArray(k.offsets) || k.entities.length === 0 || k.entities.length !== k.offsets.length) {
        c.fail(label, `entities (the bases) and offsets (one offset each) must be arrays of the same length, at least one (got ${describe(k.entities)} and ${describe(k.offsets)})`);
        return null;
      }
      const bases: string[] = [];
      const offsets: string[] = [];
      const seen = new Set<string>();
      k.entities.forEach((b, i) => {
        const o = (k.offsets as unknown[])[i];
        // A base point ref ("l1.end") has an arc or circle round it; a line has a line beside it; an arc or circle one round it.
        const base = typeof b === "string" && b.includes(".") ? pointRef(b) : entityRef(`entities[${i}]`, b, ["line", "arc", "circle"]);
        if (!base) return;
        const kind = base.includes(".") ? "round" : entities.get(base) === "line" ? "line" : "round";
        const off = entityRef(`offsets[${i}]`, o, kind === "line" ? ["line"] : ["arc", "circle"]);
        if (!off) return;
        if (off === base || off === base.split(".")[0]) c.fail(label, `offsets[${i}] "${off}" is its own base`);
        if (seen.has(off)) c.fail(label, `offsets[${i}] "${off}" is the offset of two bases`);
        seen.add(off);
        bases.push(base);
        offsets.push(off);
      });
      return value !== undefined && c.errors.length === before ? { type: "offset", entities: bases, offsets, value, ...dimension() } : null;
    }
    case "fix": {
      c.keys(k, label, ["type", "entity", "point"]);
      if ((k.entity !== undefined) === (k.point !== undefined)) {
        c.fail(label, "needs exactly one of entity or point");
        return null;
      }
      if (k.point !== undefined) {
        const point = pointRef(k.point);
        if (point === "origin") c.fail(label, "the origin is fixed already");
        else if (point && references.has(point.split(".")[0])) c.fail(label, `"${point}" is a point of a reference entity: it follows the model already`);
        return point && c.errors.length === before ? { type: "fix", point } : null;
      }
      const entity = entityRef("entity", k.entity, ["line", "circle", "arc", "rect", "slot", "point", "ellipse", "spline"]);
      if (entity && references.has(entity)) c.fail(label, `"${entity}" is a reference entity: it follows the model already`);
      return entity && c.errors.length === before ? { type: "fix", entity } : null;
    }
    default:
      c.fail(path, `unknown constraint type ${describe(k.type)} (supported: ${CONSTRAINT_TYPES.join(", ")})`);
      return null;
  }
}

export const CONSTRAINT_TYPES = [
  "coincident",
  "horizontal",
  "vertical",
  "distance",
  "distanceX",
  "distanceY",
  "radius",
  "diameter",
  "angle",
  "equal",
  "parallel",
  "perpendicular",
  "collinear",
  "tangent",
  "concentric",
  "midpoint",
  "pointOn",
  "symmetric",
  "fix",
  "offset",
  "arcLength",
  "intersection",
  "coradial",
] as const;

// ------------------------------------------------------- extrude and cut

/** The fields an extrude or a cut may have (the old ones first, as messages have always listed them). */
const EXTRUDE_KEYS = ["id", "op", "sketch", "extent", "distance", "direction", "body", "newBody", "upTo", "offset", "direction2", "startOffset", "from", "draft", "thin", "regions", "intersect"];
const CUT_KEYS = ["id", "op", "sketch", "extent", "distance", "direction", "bodies", "upTo", "offset", "direction2", "startOffset", "from", "draft", "thin", "regions", "flipSide"];
export const THIN_SIDES = ["outside", "inside", "mid"] as const;

function validateExtrude(
  raw: Record<string, unknown>,
  c: Checker,
  earlier: Map<string, string>,
): ExtrudeFeature | null {
  c.keys(raw, "", raw.op === "extrude" ? [...EXTRUDE_KEYS, "operation"] : CUT_KEYS);
  // "operation", as revolve and sweep take it: "add" (the default), "new" (a body of its own: newBody, or the
  // feature's id), "intersect"; material taken away is op "cut".
  const operation = raw.op === "extrude" ? raw.operation : undefined;
  if (operation !== undefined && !["add", "new", "intersect"].includes(operation as string)) {
    c.fail("operation", operation === "remove" ? 'an extrude adds material: to take it away use op "cut" with the same fields' : `must be "add", "new" or "intersect" (got ${describe(operation)})`);
  }
  if (typeof raw.sketch !== "string") {
    c.fail("sketch", `must be the id of a sketch feature (got ${describe(raw.sketch)})`);
  } else if (!earlier.has(raw.sketch)) {
    c.fail("sketch", `"${raw.sketch}" is not a feature before this one`);
  } else if (earlier.get(raw.sketch) !== "sketch") {
    c.fail("sketch", `"${raw.sketch}" is a ${earlier.get(raw.sketch)}, not a sketch`);
  }
  const extent = (raw.extent ?? "blind") as ExtrudeExtent;
  const end = EXTRUDE_EXTENTS.includes(extent) ? endCondition(raw, "", extent, c, earlier) : null;
  if (!EXTRUDE_EXTENTS.includes(extent)) c.fail("extent", `must be ${quoted(EXTRUDE_EXTENTS)} (got ${describe(raw.extent)})`);
  const direction = raw.direction === undefined ? undefined : c.unitVec(raw, "direction", "");

  // The second direction, with its own end condition.
  let direction2: ExtrudeDirection2 | undefined;
  if (raw.direction2 !== undefined) {
    const d2 = raw.direction2;
    if (extent === "midplane" || extent === "throughAllBoth") {
      c.fail("direction2", `extent ${extent} already goes both ways from the sketch: leave direction2 out`);
    } else if (!isObject(d2)) {
      c.fail("direction2", `must be { "extent": ${quoted(DIRECTION2_EXTENTS)}, "distance"?, "upTo"?, "offset"?, "draft"? } (got ${describe(d2)})`);
    } else {
      c.keys(d2, "direction2", ["extent", "distance", "upTo", "offset", "draft"]);
      const e2 = d2.extent as ExtrudeExtent;
      if (!DIRECTION2_EXTENTS.includes(e2 as never)) {
        c.fail("direction2.extent", `must be ${quoted(DIRECTION2_EXTENTS)} (got ${describe(d2.extent)})`);
      } else {
        const end2 = endCondition(d2, "direction2", e2, c, earlier);
        const draft2 = d2.draft === undefined ? undefined : extrudeDraft(d2.draft, "direction2.draft", c);
        if (end2) direction2 = { extent: e2 as ExtrudeDirection2["extent"], ...end2, ...(draft2 ? { draft: draft2 } : {}) };
      }
    }
  }

  // Where it starts: the sketch plane, moved along its normal, or another plane or point.
  const startOffset = raw.startOffset === undefined ? undefined : c.num(raw, "startOffset", "", {});
  const from = raw.from === undefined ? undefined : validateDatumRef(raw.from, "from", c, earlier, ["plane", "point"]);
  if (raw.startOffset !== undefined && raw.from !== undefined) c.fail("from", "give startOffset (from the sketch plane) or from (a plane, flat face or point), not both");

  const draft = raw.draft === undefined ? undefined : extrudeDraft(raw.draft, "draft", c);
  let thin: ExtrudeFeature["thin"];
  if (raw.thin !== undefined) {
    if (!isObject(raw.thin)) c.fail("thin", `must be { "thickness": <mm>, "side": "outside" | "inside" | "mid" } (got ${describe(raw.thin)})`);
    else {
      c.keys(raw.thin, "thin", ["thickness", "side"]);
      const thickness = c.num(raw.thin, "thickness", "thin", { positive: true });
      const side = raw.thin.side;
      if (side !== undefined && !THIN_SIDES.includes(side as never)) c.fail("thin.side", `must be ${quoted(THIN_SIDES)} (got ${describe(side)})`);
      if (thickness !== undefined) thin = { thickness, ...(side !== undefined ? { side: side as (typeof THIN_SIDES)[number] } : {}) };
    }
  }
  if (raw.thin !== undefined && (raw.draft !== undefined || (isObject(raw.direction2) && raw.direction2.draft !== undefined))) {
    c.fail("draft", "a thin feature has no draft here: leave draft out, or make it a solid extrude");
  }
  let regions: Vec2[] | undefined;
  if (raw.regions !== undefined) {
    if (!Array.isArray(raw.regions) || raw.regions.length === 0) c.fail("regions", `must be a list of points [x, y] in the sketch, one inside each region to use (got ${describe(raw.regions)})`);
    else {
      const pts = raw.regions.map((p, i) => {
        if (Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number" && Number.isFinite(x))) return [p[0], p[1]] as Vec2;
        c.fail(`regions[${i}]`, `must be a point [x, y] in the sketch (got ${describe(p)})`);
        return undefined;
      });
      if (pts.every((p) => p !== undefined)) regions = pts as Vec2[];
    }
  }

  // Where the material goes: an extrude names a body; a cut, the bodies it cuts. (keys() reports the other fields.)
  const extrude = raw.op === "extrude";
  const body = extrude && raw.body !== undefined ? bodyName(raw.body, "body", c) : undefined;
  const newBody = extrude && raw.newBody !== undefined ? bodyName(raw.newBody, "newBody", c) : extrude && operation === "new" && typeof raw.id === "string" ? raw.id : undefined;
  if (extrude && raw.body !== undefined && raw.newBody !== undefined) c.fail("", "give body (add to it) or newBody (start one), not both");
  const intersect = extrude ? flag(raw, "intersect", c) || operation === "intersect" || undefined : undefined;
  if (intersect && raw.newBody !== undefined) c.fail("intersect", "keeps the overlap with an existing body: name it with body (or leave it out for the part's body), not newBody");
  const flipSide = extrude ? undefined : flag(raw, "flipSide", c);
  const bodies = !extrude && raw.bodies !== undefined ? bodyList(raw.bodies, "bodies", c) : undefined;
  if (c.errors.length > 0 || !end) return null;
  const feature: ExtrudeFeature = { id: raw.id as string, op: raw.op as "extrude" | "cut", sketch: raw.sketch as string };
  if (raw.extent !== undefined) feature.extent = extent;
  Object.assign(feature, end);
  if (direction) feature.direction = direction;
  if (direction2) feature.direction2 = direction2;
  if (startOffset !== undefined) feature.startOffset = startOffset;
  if (from) feature.from = from;
  if (draft) feature.draft = draft;
  if (thin) feature.thin = thin;
  if (regions) feature.regions = regions;
  if (intersect) feature.intersect = true;
  if (flipSide) feature.flipSide = true;
  if (body) feature.body = body;
  if (newBody) feature.newBody = newBody;
  if (bodies) feature.bodies = bodies;
  return feature;
}

/**
 * The fields an end condition needs, and none it does not: a distance for
 * blind and midplane; a face, plane or point (upTo) for the up-to ones; and
 * an offset from it for offsetFromFace. `path` is "" or "direction2".
 */
function endCondition(obj: Record<string, unknown>, path: string, extent: ExtrudeExtent, c: Checker, earlier: ReadonlyMap<string, string>): Pick<ExtrudeFeature, "distance" | "upTo" | "offset"> | null {
  const at = (k: string) => (path ? `${path}.${k}` : k);
  const before = c.errors.length;
  const out: Pick<ExtrudeFeature, "distance" | "upTo" | "offset"> = {};
  if (extent === "blind" || extent === "midplane") {
    const d = c.num(obj, "distance", path, { positive: true });
    if (d !== undefined) out.distance = d;
  } else if (obj.distance !== undefined) c.fail(at("distance"), `must be omitted when extent is ${extent}`);
  if (extent === "upToFace" || extent === "upToVertex" || extent === "offsetFromFace") {
    if (obj.upTo === undefined) {
      c.fail(at("upTo"), extent === "upToVertex" ? 'needed: the point to go up to ({ "edge": <selector>, "at": "end" }, { "datum": "<point feature>" }, { "point": [x, y, z] })' : 'needed: the face or plane to go up to ({ "face": <selector> }, { "datum": "Top" or a plane feature })');
    } else {
      const ref = validateDatumRef(obj.upTo, at("upTo"), c, earlier, extent === "upToVertex" ? "point" : "plane");
      if (ref) out.upTo = ref;
    }
  } else if (obj.upTo !== undefined) c.fail(at("upTo"), `must be omitted when extent is ${extent}`);
  if (extent === "offsetFromFace") {
    const o = c.num(obj, "offset", path, {});
    if (o !== undefined) out.offset = o;
  } else if (obj.offset !== undefined) c.fail(at("offset"), `goes with extent offsetFromFace (got extent ${extent})`);
  return c.errors.length > before ? null : out;
}

/** { "angle": degrees, "outward"?: true }. */
function extrudeDraft(v: unknown, path: string, c: Checker): ExtrudeDraft | undefined {
  if (!isObject(v)) {
    c.fail(path, `must be { "angle": <degrees>, "outward"?: true } (got ${describe(v)})`);
    return undefined;
  }
  c.keys(v, path, ["angle", "outward"]);
  const angle = c.num(v, "angle", path, { positive: true });
  if (angle !== undefined && angle >= 90) c.fail(`${path}.angle`, `must be under 90 degrees (got ${angle})`);
  const outward = flag(v, "outward", c, path);
  return angle !== undefined && angle < 90 ? { angle, ...(outward ? { outward: true } : {}) } : undefined;
}

/** An optional true/false field. */
function flag(obj: Record<string, unknown>, key: string, c: Checker, path = ""): boolean | undefined {
  const v = obj[key];
  if (v === undefined || typeof v === "boolean") return v;
  c.fail(path ? `${path}.${key}` : key, `must be true or false (got ${describe(v)})`);
  return undefined;
}

/** "a", "b" or "c". */
function quoted(values: readonly string[]): string {
  const q = values.map((v) => `"${v}"`);
  return q.length <= 1 ? q.join("") : `${q.slice(0, -1).join(", ")} or ${q[q.length - 1]}`;
}

// ------------------------------------------------------------------ hole

function validateHole(raw: Record<string, unknown>, c: Checker, earlier: ReadonlyMap<string, string>, ctx: FeatureContext): HoleFeature | null {
  c.keys(raw, "", ["id", "op", "face", "center", "centers", "points", "size", "kind", "fit", "diameter", "depth", "counterbore", "countersink", "thread", "bodies"]);
  const bodies = raw.bodies === undefined ? undefined : bodyList(raw.bodies, "bodies", c);

  // Where: one centre, several, or a sketch's points.
  const where = (["center", "centers", "points"] as const).filter((k) => raw[k] !== undefined);
  if (where.length !== 1) c.fail("", where.length ? `give one of ${where.join(" and ")}, not both` : 'needs where it goes: "center": [x, y], "centers": [[x, y], ...] or "points": "<sketch id>"');
  const center = raw.center === undefined ? undefined : c.vec2(raw, "center", "");
  let centers: Vec2[] | undefined;
  if (raw.centers !== undefined) {
    if (!Array.isArray(raw.centers) || raw.centers.length === 0) c.fail("centers", `must be a list of [x, y] centres, at least one (got ${describe(raw.centers)})`);
    else {
      const list = raw.centers.map((p, i) => c.vec2({ [`centers[${i}]`]: p }, `centers[${i}]`, ""));
      list.forEach((p, i) => {
        const j = list.findIndex((q) => p && q && Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9);
        if (p && j < i) c.fail(`centers[${i}]`, `is the same point as centers[${j}]`);
      });
      if (list.every((p) => p)) centers = list as Vec2[];
    }
  }
  let points: string | undefined;
  if (raw.points !== undefined) {
    const id = raw.points;
    if (typeof id !== "string") c.fail("points", `must be the id of a sketch before this one, whose points are the hole centres (got ${describe(id)})`);
    else if (!earlier.has(id)) c.fail("points", `"${id}" is not a feature before this one`);
    else if (earlier.get(id) !== "sketch") c.fail("points", `"${id}" is ${article(earlier.get(id)!)}, not a sketch`);
    else if (ctx.sketches.has(id) && !ctx.sketches.get(id)!.entities.some((e) => e.type === "point")) {
      c.fail("points", `sketch "${id}" has no points: put a point (the Point tool) where each hole goes`);
    } else points = id;
  }

  // The face: needed, except with a sketch's points (they bring their plane).
  let face: FaceSelector | null | undefined;
  if (raw.face !== undefined || raw.points === undefined) {
    face = validateFaceSelector(raw.face, "face", c);
    if (face && face.type !== "planar") c.fail("face", `a hole needs a planar face selector (got "${face.type}")`);
  }

  // What: a size from the table, a kind, a fit, and the numbers the hole gives itself.
  if (raw.size !== undefined && (typeof raw.size !== "string" || !HOLE_SIZES.includes(raw.size))) {
    c.fail("size", `must be an ISO metric size: ${HOLE_SIZES.map((x) => `"${x}"`).join(", ")} (got ${describe(raw.size)})`);
  }
  if (raw.kind !== undefined && !HOLE_KINDS.includes(raw.kind as HoleKind)) c.fail("kind", `must be ${quoted(HOLE_KINDS)} (got ${describe(raw.kind)})`);
  if (raw.fit !== undefined && !HOLE_FITS.includes(raw.fit as HoleFit)) c.fail("fit", `must be ${quoted(HOLE_FITS)} (got ${describe(raw.fit)})`);
  // Without a size the hole gives its own diameter (a tapped hole is told it needs a size instead).
  const sized = raw.size !== undefined || raw.kind === "tapped" || raw.thread !== undefined;
  const diameter = raw.diameter === undefined && sized ? undefined : c.num(raw, "diameter", "", { positive: true });
  let depth: HoleFeature["depth"] | undefined;
  if (raw.depth === "through" || raw.depth === "upToNext") depth = raw.depth;
  else if (typeof raw.depth === "number" && Number.isFinite(raw.depth) && raw.depth > 0) depth = raw.depth;
  else c.fail("depth", `must be a positive number (blind), "through" or "upToNext" (got ${describe(raw.depth)})`);

  if (raw.counterbore !== undefined && raw.countersink !== undefined) c.fail("", "use counterbore or countersink, not both");
  /** A counterbore, countersink or thread: an object of positive numbers, each optional here (the size may give it). */
  const part = (key: "counterbore" | "countersink" | "thread", fields: string[]): Record<string, number> | undefined => {
    const v = raw[key];
    if (v === undefined) return undefined;
    if (!isObject(v)) {
      c.fail(key, `must be an object (got ${describe(v)})`);
      return undefined;
    }
    c.keys(v, key, fields);
    const out: Record<string, number> = {};
    for (const k of fields) {
      if (v[k] === undefined) continue;
      const n = c.num(v, k, key, { positive: true });
      if (n !== undefined) out[k] = n;
    }
    return out;
  };
  const counterbore = part("counterbore", ["diameter", "depth"]);
  const countersink = part("countersink", ["diameter", "angle"]);
  const thread = part("thread", ["pitch", "depth"]);
  const kind = holeKind({ kind: raw.kind as HoleKind | undefined, counterbore, countersink, thread });
  for (const [key, own] of [["counterbore", "counterbore"], ["countersink", "countersink"], ["thread", "tapped"]] as const) {
    if (raw[key] !== undefined && raw.kind !== undefined && kind !== own) c.fail(key, `goes with kind "${own}" (the hole is "${kind}")`);
  }
  if (raw.fit !== undefined && kind === "tapped") c.fail("fit", "is the clearance of a hole a screw passes through; a tapped hole's drill comes from its thread");
  if (c.errors.length > 0) return null;

  const spec = holeSpec({ size: raw.size as string | undefined, kind, fit: raw.fit as HoleFit | undefined, diameter, counterbore, countersink, thread, depth });
  if (typeof spec === "string") {
    c.fail(spec.startsWith("needs a diameter") ? "diameter" : "", spec);
    return null;
  }
  const d = spec.diameter;
  if (spec.counterbore) {
    const { diameter: cd, depth: ct } = spec.counterbore;
    if (cd <= d) c.fail("counterbore.diameter", `must be larger than the hole diameter ${d} (got ${cd})`);
    if (typeof depth === "number" && ct >= depth) c.fail("counterbore.depth", `must be less than the hole depth ${depth} (got ${ct})`);
  }
  if (spec.countersink) {
    const { diameter: sd, angle } = spec.countersink;
    if (angle >= 180) c.fail("countersink.angle", `must be below 180 degrees (got ${angle})`);
    if (sd <= d) c.fail("countersink.diameter", `must be larger than the hole diameter ${d} (got ${sd})`);
    if (angle < 180 && sd > d && typeof depth === "number") {
      const sinkDepth = (sd - d) / 2 / Math.tan(((angle / 2) * Math.PI) / 180);
      if (sinkDepth >= depth) c.fail("countersink", `is ${round(sinkDepth)} deep, which reaches the hole depth ${depth}`);
    }
  }
  if (spec.thread) {
    const t = spec.thread;
    if (d >= t.major) c.fail("diameter", `a tapped hole's drill must be smaller than its thread (${t.designation}: ${t.major}) (got ${d})`);
    if (t.pitch >= t.major / 2) c.fail("thread.pitch", `must be less than half the thread's diameter ${t.major} (got ${t.pitch})`);
    if (typeof t.depth === "number" && typeof depth === "number" && t.depth > depth) c.fail("thread.depth", `must be at most the drill depth ${depth} (got ${t.depth})`);
    // Drilled through (or up to next), the thread runs through the wall: a depth of its own would be dropped.
    if (thread?.depth !== undefined && depth !== undefined && typeof depth !== "number") c.fail("thread.depth", `a thread depth goes with a blind hole; drilled "${depth}", the hole is threaded all the way through: leave thread.depth out, or give the hole a depth`);
  }
  if (c.errors.length > 0 || face === null || depth === undefined) return null;
  const hole: HoleFeature = { id: raw.id as string, op: "hole", diameter: d, depth };
  if (face) hole.face = face;
  if (center) hole.center = center;
  if (centers) hole.centers = centers;
  if (points) hole.points = points;
  if (raw.size !== undefined) hole.size = raw.size as string;
  if (raw.kind !== undefined) hole.kind = kind;
  if (raw.fit !== undefined) hole.fit = raw.fit as HoleFit;
  if (spec.counterbore) hole.counterbore = spec.counterbore;
  if (spec.countersink) hole.countersink = spec.countersink;
  if (spec.thread) hole.thread = spec.thread;
  if (bodies) hole.bodies = bodies;
  return hole;
}

// ---------------------------------------------------- fillet and chamfer

function validateEdgeTreatment(raw: Record<string, unknown>, c: Checker, earlier: ReadonlyMap<string, string>): FilletFeature | ChamferFeature | null {
  const id = raw.id as string;
  if (raw.op === "chamfer") {
    c.keys(raw, "", ["id", "op", "edges", "distance", "faces", "features", "distance2", "angle", "flip"]);
    const choice = edgeChoice(raw, "", c, earlier, true);
    const distance = c.num(raw, "distance", "", { positive: true });
    const distance2 = raw.distance2 === undefined ? undefined : c.num(raw, "distance2", "", { positive: true });
    const angle = raw.angle === undefined ? undefined : c.num(raw, "angle", "", { positive: true });
    if (angle !== undefined && angle >= 90) c.fail("angle", `must be under 90 degrees (got ${angle}); 45 is the same as equal distances`);
    if (raw.distance2 !== undefined && raw.angle !== undefined) c.fail("", "give distance2 (two distances) or angle (a distance and an angle), not both");
    const flip = flag(raw, "flip", c);
    if (flip && raw.distance2 === undefined && raw.angle === undefined) c.fail("flip", "swaps which face takes the distance: it goes with distance2 or angle (an equal chamfer is the same either way)");
    if (c.errors.length > 0 || !choice || distance === undefined) return null;
    return {
      id,
      op: "chamfer",
      ...choice,
      distance,
      ...(distance2 !== undefined ? { distance2 } : {}),
      ...(angle !== undefined ? { angle } : {}),
      ...(flip ? { flip } : {}),
    };
  }
  c.keys(raw, "", ["id", "op", "edges", "radius", "faces", "features", "radius2", "sets"]);
  // Without sets the feature is one set: it needs edges and a radius. With sets, its own edges and radius are one more set, or left out.
  const own = raw.sets === undefined || raw.edges !== undefined || raw.faces !== undefined || raw.features !== undefined || raw.radius !== undefined;
  const choice = own ? edgeChoice(raw, "", c, earlier, true) : {};
  const radius = own ? c.num(raw, "radius", "", { positive: true }) : undefined;
  const radius2 = raw.radius2 === undefined ? undefined : c.num(raw, "radius2", "", { positive: true });
  if (!own && raw.radius2 !== undefined) c.fail("radius2", "goes with radius: give both, or put them in sets");
  let sets: FilletSet[] | undefined;
  if (raw.sets !== undefined) {
    if (!Array.isArray(raw.sets) || raw.sets.length === 0) c.fail("sets", `must be a list of { "edges", "radius", "radius2"? } (got ${describe(raw.sets)})`);
    else {
      const list = raw.sets.map((s, i): FilletSet | null => {
        const path = `sets[${i}]`;
        if (!isObject(s)) {
          c.fail(path, `must be { "edges", "radius", "radius2"? } (got ${describe(s)})`);
          return null;
        }
        c.keys(s, path, ["edges", "faces", "features", "radius", "radius2"]);
        const ch = edgeChoice(s, path, c, earlier, true);
        const r = c.num(s, "radius", path, { positive: true });
        const r2 = s.radius2 === undefined ? undefined : c.num(s, "radius2", path, { positive: true });
        return ch && r !== undefined ? { ...ch, radius: r, ...(r2 !== undefined ? { radius2: r2 } : {}) } : null;
      });
      if (list.every((s) => s !== null)) sets = list as FilletSet[];
    }
  }
  if (c.errors.length > 0 || !choice) return null;
  return {
    id,
    op: "fillet",
    ...choice,
    ...(radius !== undefined ? { radius } : {}),
    ...(radius2 !== undefined ? { radius2 } : {}),
    ...(sets ? { sets } : {}),
  };
}

/**
 * Which edges: "edges" (selectors), "faces" (every edge of these faces),
 * "features" (every edge of the faces these earlier features made); at
 * least one when `needed`.
 */
function edgeChoice(raw: Record<string, unknown>, path: string, c: Checker, earlier: ReadonlyMap<string, string>, needed: boolean): EdgeChoice | null {
  const at = (k: string) => (path ? `${path}.${k}` : k);
  const before = c.errors.length;
  const out: EdgeChoice = {};
  if (raw.edges !== undefined) {
    const e = edgeSelectors(raw.edges, at("edges"), c);
    if (e) out.edges = e;
  }
  if (raw.faces !== undefined) {
    if (!Array.isArray(raw.faces) || raw.faces.length === 0) c.fail(at("faces"), `must be a list of face selectors, every edge of each is treated (got ${describe(raw.faces)})`);
    else {
      const list = raw.faces.map((s, i) => validateFaceSelector(s, `${at("faces")}[${i}]`, c));
      if (list.every((s) => s !== null)) out.faces = list as FaceSelector[];
    }
  }
  if (raw.features !== undefined) {
    if (!Array.isArray(raw.features) || raw.features.length === 0) c.fail(at("features"), `must be a list of earlier feature ids: every edge of the faces each made is treated (got ${describe(raw.features)})`);
    else
      raw.features.forEach((id, i) => {
        const where = `${at("features")}[${i}]`;
        if (typeof id !== "string") c.fail(where, `must be the id of an earlier feature (got ${describe(id)})`);
        else if (!earlier.has(id)) c.fail(where, `"${id}" is not a feature before this one`);
        else if (earlier.get(id) === "sketch" || Object.hasOwn(DATUM_OPS, earlier.get(id)!)) c.fail(where, `"${id}" is ${article(earlier.get(id)!)}: it makes no faces (name the feature that made the edges)`);
      });
    if (c.errors.length === before && Array.isArray(raw.features)) out.features = [...(raw.features as string[])];
  }
  if (needed && raw.edges === undefined && raw.faces === undefined && raw.features === undefined) {
    c.fail(at("edges"), 'needed: the edges to treat (an edge selector or a list), or "faces" (every edge of them), or "features" (the edges they made)');
  }
  return c.errors.length > before ? null : out;
}

/** One edge selector, or a non-empty list of them whose matches are combined. */
function edgeSelectors(v: unknown, path: string, c: Checker): EdgeSelector | EdgeSelector[] | null {
  if (!Array.isArray(v)) return validateEdgeSelector(v, path, c);
  if (v.length === 0) c.fail(path, "must list at least one edge selector");
  const list = v.map((e, i) => validateEdgeSelector(e, `${path}[${i}]`, c));
  return v.length > 0 && list.every((e) => e !== null) ? (list as EdgeSelector[]) : null;
}

export function validateEdgeSelector(raw: unknown, path: string, c: Checker): EdgeSelector | null {
  if (!isObject(raw)) {
    c.fail(path, `must be an edge selector object (got ${describe(raw)})`);
    return null;
  }
  const before = c.errors.length;
  c.keys(raw, path, ["type", "kind", "onFace", "between", "direction", "radius", "length", "near", "pick", "body", ...PROVENANCE_KEYS]);
  const body = raw.body === undefined ? undefined : bodyName(raw.body, `${path}.body`, c);
  const prov = selectorProvenance(raw, path, c);
  if (raw.type !== "edge") c.fail(`${path}.type`, `must be "edge" (got ${describe(raw.type)})`);
  if (raw.pick === undefined && raw.near !== undefined) {
    // The edge nearest "near" is the one meant.
  } else if (!EDGE_PICKS.includes(raw.pick as never)) {
    c.fail(`${path}.pick`, `must be one of ${EDGE_PICKS.map((p) => `"${p}"`).join(", ")} (got ${describe(raw.pick)})${raw.pick === undefined ? ', or give "near": [x, y, z] for the edge nearest a point' : ""}`);
  } else if (raw.pick === "nearest" && raw.near === undefined) c.fail(`${path}.pick`, '"nearest" needs "near": [x, y, z], the point to be nearest to');
  if (raw.kind !== undefined && !["line", "circle", "other"].includes(raw.kind as string)) {
    c.fail(`${path}.kind`, `must be "line", "circle" or "other" (got ${describe(raw.kind)})`);
  }
  const onFace = raw.onFace === undefined ? undefined : validateFaceSelector(raw.onFace, `${path}.onFace`, c);
  let between: [FaceSelector, FaceSelector] | undefined;
  if (raw.between !== undefined) {
    if (!Array.isArray(raw.between) || raw.between.length !== 2) {
      c.fail(`${path}.between`, `must be an array of two face selectors (got ${describe(raw.between)})`);
    } else {
      const a = validateFaceSelector(raw.between[0], `${path}.between[0]`, c);
      const b = validateFaceSelector(raw.between[1], `${path}.between[1]`, c);
      if (a && b) between = [a, b];
    }
  }
  const direction = raw.direction === undefined ? undefined : c.unitVec(raw, "direction", path);
  const radius = raw.radius === undefined ? undefined : c.num(raw, "radius", path, { positive: true });
  const length = raw.length === undefined ? undefined : c.num(raw, "length", path, { positive: true });
  const near = raw.near === undefined ? undefined : c.vec3(raw, "near", path);
  if (direction && raw.kind !== undefined && raw.kind !== "line") {
    c.fail(`${path}.direction`, `applies to straight edges, but kind is ${describe(raw.kind)}`);
  }
  if (radius !== undefined && raw.kind !== undefined && raw.kind !== "circle") {
    c.fail(`${path}.radius`, `applies to circular edges, but kind is ${describe(raw.kind)}`);
  }
  if (c.errors.length > before) return null;
  const sel: EdgeSelector = { type: "edge", pick: (raw.pick ?? "nearest") as EdgeSelector["pick"] };
  if (raw.kind !== undefined) sel.kind = raw.kind as EdgeSelector["kind"];
  if (onFace) sel.onFace = onFace;
  if (between) sel.between = between;
  if (direction) sel.direction = direction;
  if (radius !== undefined) sel.radius = radius;
  if (length !== undefined) sel.length = length;
  if (near) sel.near = near;
  if (body) sel.body = body;
  return Object.assign(sel, prov);
}

/** The provenance fields any face or edge selector may carry (types.ts SelectorProvenance). */
const PROVENANCE_KEYS = ["createdBy", "hint"] as const;

/** A selector's createdBy and hint, checked. */
function selectorProvenance(raw: Record<string, unknown>, path: string, c: Checker): SelectorProvenance {
  const out: SelectorProvenance = {};
  if (raw.createdBy !== undefined) {
    if (typeof raw.createdBy !== "string" || !ID_PATTERN.test(raw.createdBy)) c.fail(`${path}.createdBy`, `must be the id of the feature that made the face or edge (got ${describe(raw.createdBy)})`);
    else out.createdBy = raw.createdBy;
  }
  if (raw.hint !== undefined) {
    const h = raw.hint;
    if (!isObject(h)) c.fail(`${path}.hint`, `must be { "centroid": [x, y, z], "normal"?: [x, y, z], "size"?: number }: where the face or edge was when it was picked (got ${describe(h)})`);
    else {
      const before = c.errors.length;
      c.keys(h, `${path}.hint`, ["centroid", "normal", "size"]);
      const centroid = c.vec3(h, "centroid", `${path}.hint`);
      const normal = h.normal === undefined ? undefined : c.unitVec(h, "normal", `${path}.hint`);
      const size = h.size === undefined ? undefined : c.num(h, "size", `${path}.hint`, { positive: true });
      if (centroid && c.errors.length === before) out.hint = { centroid, ...(normal ? { normal } : {}), ...(size !== undefined ? { size } : {}) };
    }
  }
  return out;
}

// -------------------------------------------------------------- patterns

function validatePattern(
  raw: Record<string, unknown>,
  c: Checker,
  earlier: Map<string, string>,
): LinearPatternFeature | CircularPatternFeature | null {
  const linear = raw.op === "linearPattern";
  c.keys(
    raw,
    "",
    linear
      ? ["id", "op", "feature", "features", "direction", "along", "reverse", "spacing", "count", "direction2", "along2", "reverse2", "spacing2", "count2", "skip"]
      : ["id", "op", "feature", "features", "axis", "count", "angle", "reverse", "skip"],
  );
  const seeds = seedList(raw, c, earlier, "pattern");
  const count = instanceCount(raw, "count", c);
  const reverse = flag(raw, "reverse", c);
  if (linear) {
    const direction = lineDirection(raw, "direction", "along", c, earlier);
    const spacing = c.num(raw, "spacing", "", { positive: true });
    const reverse2 = flag(raw, "reverse2", c);
    const second = ["direction2", "along2", "spacing2", "count2"].filter((k) => raw[k] !== undefined);
    let direction2: Vec3 | DatumRef | undefined;
    let spacing2: number | undefined;
    let count2: number | undefined;
    if (second.length > 0 && !(raw.spacing2 !== undefined && raw.count2 !== undefined && (raw.direction2 !== undefined || raw.along2 !== undefined))) {
      c.fail("", "a second direction needs direction2 (or along2), spacing2 and count2 together");
    } else if (second.length > 0) {
      direction2 = lineDirection(raw, "direction2", "along2", c, earlier);
      spacing2 = c.num(raw, "spacing2", "", { positive: true });
      count2 = instanceCount(raw, "count2", c);
      // Both written out: they must differ (a reference is checked when the part rebuilds).
      if (Array.isArray(direction) && Array.isArray(direction2)) {
        const cos = Math.abs(dot3(normalize3(direction), normalize3(direction2)));
        if (cos > 1 - 1e-9) c.fail("direction2", "must not be parallel to direction");
      }
    }
    if (reverse2 !== undefined && direction2 === undefined && second.length === 0) c.fail("reverse2", "turns the second direction round: give one (direction2 or along2, spacing2, count2)");
    const skip = count === undefined ? undefined : skipList(raw, count * (count2 ?? 1), c);
    if (c.errors.length > 0 || !seeds || !direction || spacing === undefined || count === undefined) return null;
    const f: LinearPatternFeature = { id: raw.id as string, op: "linearPattern", ...seeds, ...(Array.isArray(direction) ? { direction } : { along: direction }), spacing, count };
    if (reverse) f.reverse = true;
    if (direction2 && spacing2 !== undefined && count2 !== undefined) {
      Object.assign(f, Array.isArray(direction2) ? { direction2 } : { along2: direction2 }, { spacing2, count2 });
      if (reverse2) f.reverse2 = true;
    }
    if (skip) f.skip = skip;
    return f;
  }
  let axis: CircularPatternFeature["axis"] | undefined;
  if (!isObject(raw.axis)) {
    c.fail("axis", `must be { "origin": [x, y, z], "direction": [x, y, z] } or { "ref": <an edge, axis or cylindrical face> } (got ${describe(raw.axis)})`);
  } else if (raw.axis.ref !== undefined) {
    c.keys(raw.axis, "axis", ["ref"]);
    const ref = validateDatumRef(raw.axis.ref, "axis.ref", c, earlier, "axis");
    if (ref) axis = { ref };
  } else if (raw.axis.origin === undefined && raw.axis.direction === undefined && ["datum", "edge", "face", "sketch"].some((k) => k in (raw.axis as object))) {
    // The reference itself, unwrapped ({ "datum": "Z" }): the same as { "ref": { "datum": "Z" } }.
    const ref = validateDatumRef(raw.axis, "axis", c, earlier, "axis");
    if (ref) axis = { ref };
  } else {
    c.keys(raw.axis, "axis", ["origin", "direction"]);
    const origin = c.vec3(raw.axis, "origin", "axis");
    const direction = c.unitVec(raw.axis, "direction", "axis");
    if (origin && direction) axis = { origin, direction };
  }
  const angle = raw.angle === undefined ? undefined : c.num(raw, "angle", "", { positive: true });
  if (angle !== undefined && angle > 360) c.fail("angle", `must be at most 360 degrees (got ${angle})`);
  const skip = count === undefined ? undefined : skipList(raw, count, c);
  if (c.errors.length > 0 || !seeds || !axis || count === undefined) return null;
  const f: CircularPatternFeature = { id: raw.id as string, op: "circularPattern", ...seeds, axis, count };
  if (angle !== undefined) f.angle = angle;
  if (reverse) f.reverse = true;
  if (skip) f.skip = skip;
  return f;
}

/** A pattern's or mirror's seeds: `feature` (one) or `features` (several, different), each an earlier feature a pattern can repeat. */
function seedList(raw: Record<string, unknown>, c: Checker, earlier: ReadonlyMap<string, string>, what: "pattern" | "mirror"): { feature: string } | { features: string[] } | null {
  const repeats = what === "pattern" ? "a pattern repeats an extrude, cut, hole, member or plate (end cap, gusset, end plate)" : "a mirror repeats an extrude, cut, hole, member, plate or linear or circular pattern";
  const ok = (op: string | undefined) => patternable(op) || (what === "mirror" && (op === "linearPattern" || op === "circularPattern"));
  const one = (v: unknown, path: string): boolean => {
    if (typeof v !== "string") c.fail(path, `must be the id of an earlier extrude, cut, hole or member (got ${describe(v)})`);
    else if (!earlier.has(v)) c.fail(path, `"${v}" is not a feature before this one`);
    else if (!ok(earlier.get(v))) c.fail(path, `"${v}" is a ${earlier.get(v)}; ${repeats}`);
    else return true;
    return false;
  };
  if (raw.feature !== undefined && raw.features !== undefined) {
    c.fail("", 'give "feature" (one) or "features" (several), not both');
    return null;
  }
  if (raw.features !== undefined) {
    if (!Array.isArray(raw.features) || raw.features.length === 0) {
      c.fail("features", `must be a list of earlier features' ids, at least one (got ${describe(raw.features)})`);
      return null;
    }
    const list = raw.features as unknown[];
    const ok = list.map((v, i) => one(v, `features[${i}]`));
    const dup = list.find((v, i) => list.indexOf(v) !== i);
    if (dup !== undefined) c.fail("features", `lists "${String(dup)}" twice`);
    return ok.every(Boolean) && dup === undefined ? { features: list as string[] } : null;
  }
  return one(raw.feature, "feature") ? { feature: raw.feature as string } : null;
}

/** A linear pattern's direction: written out (`key`) or from the model (`refKey`: an edge, an axis, a face's normal), one of them. */
function lineDirection(raw: Record<string, unknown>, key: string, refKey: string, c: Checker, earlier: ReadonlyMap<string, string>): Vec3 | DatumRef | undefined {
  if (raw[key] !== undefined && raw[refKey] !== undefined) {
    c.fail("", `give ${key} (written out) or ${refKey} (from the model), not both`);
    return undefined;
  }
  if (raw[refKey] !== undefined) {
    const ref = validateDatumRef(raw[refKey], refKey, c, earlier, ["axis", "plane"]);
    return ref ?? undefined;
  }
  // A reference written where the direction goes ({ "datum": "X" }, { "edge": ... }): the same as refKey.
  const v = raw[key];
  if (isObject(v) && ["datum", "edge", "face", "sketch"].some((k) => k in v)) return validateDatumRef(v, key, c, earlier, ["axis", "plane"]) ?? undefined;
  return c.unitVec(raw, key, "");
}

/**
 * Instances to leave out, by number (the original is 1): different whole
 * numbers from 2 to `total`, sorted. At least one copy must be left.
 */
function skipList(raw: Record<string, unknown>, total: number, c: Checker): number[] | undefined {
  const v = raw.skip;
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) {
    c.fail("skip", `must be a list of instance numbers (the original is 1) (got ${describe(v)})`);
    return undefined;
  }
  const before = c.errors.length;
  v.forEach((n, i) => {
    if (n === 1) c.fail(`skip[${i}]`, "instance 1 is the original feature: it can't be skipped");
    else if (typeof n !== "number" || !Number.isInteger(n) || n < 2 || n > total) c.fail(`skip[${i}]`, `must be an instance number from 2 to ${total} (got ${describe(n)})`);
    else if (v.indexOf(n) !== i) c.fail(`skip[${i}]`, `skips instance ${n} twice`);
  });
  if (c.errors.length > before) return undefined;
  if (v.length >= total - 1) {
    c.fail("skip", `skips every copy (${total - 1} of them): nothing would be left to make`);
    return undefined;
  }
  return [...(v as number[])].sort((a, b) => a - b);
}

function instanceCount(raw: Record<string, unknown>, key: string, c: Checker): number | undefined {
  const v = raw[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < 2 || v > 1000) {
    c.fail(key, `must be a whole number from 2 to 1000, counting the original (got ${describe(v)})`);
    return undefined;
  }
  return v;
}

export function validateFaceSelector(raw: unknown, path: string, c: Checker): FaceSelector | null {
  if (!isObject(raw)) {
    c.fail(path, `must be a face selector object (got ${describe(raw)})`);
    return null;
  }
  const before = c.errors.length;
  const pick = raw.pick;
  // With "near" the face nearest that point is the one meant: "pick" may be left out.
  if (pick === undefined && raw.near !== undefined) {
    // nothing to check
  } else if (!PICKS.includes(pick as never)) {
    c.fail(`${path}.pick`, `must be one of ${PICKS.map((p) => `"${p}"`).join(", ")} (got ${describe(pick)})${pick === undefined ? ', or give "near": [x, y, z] for the face nearest a point' : ""}`);
  } else if (pick === "nearest" && raw.near === undefined) c.fail(`${path}.pick`, '"nearest" needs "near": [x, y, z], the point to be nearest to');
  switch (raw.type) {
    case "planar": {
      c.keys(raw, path, ["type", "normal", "pick", "offset", "rank", "near", "body", ...PROVENANCE_KEYS]);
      const prov = selectorProvenance(raw, path, c);
      const normal = c.unitVec(raw, "normal", path);
      const offset = raw.offset === undefined ? undefined : c.num(raw, "offset", path, {});
      const rank = raw.rank;
      if (rank !== undefined && (typeof rank !== "number" || !Number.isInteger(rank) || rank === 0)) {
        c.fail(`${path}.rank`, `must be a whole number other than 0: 1 the level furthest out along the normal, -1 the furthest in (got ${describe(rank)})`);
      } else if (rank !== undefined && offset !== undefined) {
        c.fail(path, "give offset or rank, not both");
      }
      const near = raw.near === undefined ? undefined : c.vec3(raw, "near", path);
      const body = raw.body === undefined ? undefined : bodyName(raw.body, `${path}.body`, c);
      if (!normal || c.errors.length > before) return null;
      const s: FaceSelector = { type: "planar", normal, pick: (pick ?? "nearest") as FaceSelector["pick"] };
      if (offset !== undefined) s.offset = offset;
      if (rank !== undefined) s.rank = rank as number;
      if (near) s.near = near;
      if (body) s.body = body;
      return Object.assign(s, prov);
    }
    case "cylindrical": {
      c.keys(raw, path, ["type", "radius", "axis", "pick", "near", "body", ...PROVENANCE_KEYS]);
      const prov = selectorProvenance(raw, path, c);
      const radius = raw.radius === undefined ? undefined : c.num(raw, "radius", path, { positive: true });
      const axis = raw.axis === undefined ? undefined : c.unitVec(raw, "axis", path);
      const near = raw.near === undefined ? undefined : c.vec3(raw, "near", path);
      const body = raw.body === undefined ? undefined : bodyName(raw.body, `${path}.body`, c);
      if (c.errors.length > before) return null;
      const s: FaceSelector = { type: "cylindrical", pick: (pick ?? "nearest") as FaceSelector["pick"] };
      if (radius !== undefined) s.radius = radius;
      if (axis) s.axis = axis;
      if (near) s.near = near;
      if (body) s.body = body;
      return Object.assign(s, prov);
    }
    default:
      c.fail(`${path}.type`, `must be "planar" or "cylindrical" (got ${describe(raw.type)})`);
      return null;
  }
}

// ------------------------------------------------------- weldment profiles

const XY = { type: "datum", normal: [0, 0, 1], origin: [0, 0, 0] };

/** A weldment profile: its sketch, checked like any sketch with its own size parameters, and its sizes. */
export function validateProfile(input: unknown, path: string, c: Checker): ProfileDef | null {
  if (!isObject(input)) {
    c.fail(path, `must be a profile object (got ${describe(input)})`);
    return null;
  }
  const before = c.errors.length;
  c.keys(input, path, [...PROFILE_KEYS]);
  if (typeof input.name !== "string" || !input.name.trim()) c.fail(`${path}.name`, `must be the profile's name (got ${describe(input.name)})`);
  const parameters: Record<string, number> = {};
  if (!isObject(input.parameters)) c.fail(`${path}.parameters`, `must be an object of name: number (got ${describe(input.parameters)})`);
  else {
    for (const [k, v] of Object.entries(input.parameters)) {
      if (!PARAMETER_NAME.test(k)) c.fail(`${path}.parameters.${k}`, "a parameter name is letters, digits and _ and starts with a letter");
      else if (typeof v !== "number" || !Number.isFinite(v)) c.fail(`${path}.parameters.${k}`, `must be a number (got ${describe(v)})`);
      else parameters[k] = v;
    }
  }
  // The sketch, checked as one: its expressions use the profile's own parameters.
  const exprErrors: string[] = [];
  const sketchRaw = resolveExpressions({ id: "profile", op: "sketch", plane: XY, entities: input.entities, ...(input.constraints !== undefined ? { constraints: input.constraints } : {}) }, parameters, exprErrors) as Record<string, unknown>;
  for (const e of exprErrors) c.fail(path, e);
  const inner = new Checker(path);
  if (!exprErrors.length) validateSketch(sketchRaw, inner, new Map(), { profile: true });
  for (const e of inner.errors) c.errors.push(e);
  const sizes: ProfileDef["sizes"] = [];
  if (!Array.isArray(input.sizes) || input.sizes.length === 0) c.fail(`${path}.sizes`, `must list at least one size (got ${describe(input.sizes)})`);
  else {
    input.sizes.forEach((sz, i) => {
      const at = `${path}.sizes[${i}]`;
      if (!isObject(sz)) return c.fail(at, `must be { "designation", "values" } (got ${describe(sz)})`);
      c.keys(sz, at, ["designation", "values"]);
      const designation = typeof sz.designation === "string" ? sz.designation.trim() : "";
      if (!designation) c.fail(`${at}.designation`, `must name the size, like "SHS 40x40x3" (got ${describe(sz.designation)})`);
      else if (sizes.some((x) => x.designation === designation)) c.fail(`${at}.designation`, `"${designation}" is listed twice`);
      const values: Record<string, number> = {};
      if (!isObject(sz.values)) c.fail(`${at}.values`, `must be an object of parameter: number (got ${describe(sz.values)})`);
      else {
        for (const [k, v] of Object.entries(sz.values)) {
          if (!(k in parameters)) c.fail(`${at}.values.${k}`, `is not one of the profile's parameters (${Object.keys(parameters).join(", ") || "none"})`);
          else if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) c.fail(`${at}.values.${k}`, `must be a number greater than 0 (got ${describe(v)})`);
          else values[k] = v;
        }
        for (const k of Object.keys(parameters)) if (!(k in sz.values)) c.fail(`${at}.values`, `needs a value for ${k}`);
      }
      if (designation) sizes.push({ designation, values });
    });
  }
  if (input.anchor !== "centroid" && input.anchor !== "origin") c.fail(`${path}.anchor`, `must be "centroid" or "origin" (got ${describe(input.anchor)})`);
  if (!Array.isArray(input.tags) || !input.tags.every((t) => typeof t === "string")) c.fail(`${path}.tags`, `must be a list of words (got ${describe(input.tags)})`);
  if (input.material !== undefined && typeof input.material !== "string") c.fail(`${path}.material`, `must be a string (got ${describe(input.material)})`);
  if (input.density !== undefined && (typeof input.density !== "number" || !Number.isFinite(input.density) || input.density <= 0)) c.fail(`${path}.density`, `must be a density in kg/m³ greater than 0 (got ${describe(input.density)})`);
  const library = input.library === undefined ? undefined : libraryRef(input.library, `${path}.library`, c);
  if (c.errors.length > before) return null;
  const def: ProfileDef = {
    name: input.name as string,
    entities: input.entities as ProfileDef["entities"],
    ...(input.constraints !== undefined ? { constraints: input.constraints as ProfileDef["constraints"] } : {}),
    parameters,
    sizes,
    anchor: input.anchor as ProfileDef["anchor"],
    tags: input.tags as string[],
  };
  if (typeof input.material === "string") def.material = input.material;
  if (typeof input.density === "number") def.density = input.density;
  if (library) def.library = library;
  return def;
}

function libraryRef(v: unknown, path: string, c: Checker): { id: string; version: number } | undefined {
  if (!isObject(v) || typeof v.id !== "string" || !v.id || !Number.isInteger(v.version) || (v.version as number) < 1) {
    c.fail(path, `must be { "id": "...", "version": 1 or more } (got ${describe(v)})`);
    return undefined;
  }
  c.keys(v, path, ["id", "version"]);
  return { id: v.id, version: v.version as number };
}

function validateMember(raw: Record<string, unknown>, c: Checker, ctx: FeatureContext, earlier: ReadonlyMap<string, string>): MemberFeature | null {
  const { profiles, listed } = ctx;
  c.keys(raw, "", ["id", "op", "profile", "size", "from", "to", "rotation", "align", "offset", "newBody", "along", "cutStart", "cutEnd"]);
  // A profile named by its family alone ("SHS") is the part's one profile of that family ("SHS (AS/NZS 1163)"), when just one is.
  let profileKey = typeof raw.profile === "string" ? raw.profile : undefined;
  if (profileKey !== undefined && !(profileKey in profiles) && !listed.includes(profileKey)) {
    const want = profileKey.trim().toLowerCase();
    const family = listed.filter((k) => k.replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase() === want || profiles[k]?.name?.trim().toLowerCase() === want);
    if (family.length === 1) profileKey = family[0];
  }
  const profile = profileKey !== undefined ? profiles[profileKey] : undefined;
  if (typeof raw.profile !== "string") c.fail("profile", `must name a profile in the part's profiles (got ${describe(raw.profile)})`);
  else if (!profile && listed.includes(raw.profile)) c.fail("profile", `the part's profile "${raw.profile}" has errors (see profiles.${raw.profile})`);
  else if (!profile) c.fail("profile", `no profile "${raw.profile}" in the part (${listed.length ? `profiles: ${listed.join(", ")}` : "it has none: add one with addLibraryProfile, e.g. { query: \"SHS\", sizes: [\"25x25x2.5\"] }, or from the Sections panel"})`);
  // A size written another way ("SHS 25x25x2.5", "25 x 25 x 2.50 SHS") is the designation it means, when just one matches.
  let size = typeof raw.size === "string" ? raw.size : undefined;
  if (typeof raw.size !== "string") c.fail("size", `must be one of the profile's designations (got ${describe(raw.size)})`);
  else if (profile && !profile.sizes.some((s) => s.designation === raw.size)) {
    const meant = sameDesignation(profile.sizes.map((s) => s.designation), raw.size);
    if (meant) size = meant;
    else c.fail("size", `"${raw.size}" is not a size of ${profile.name} (sizes: ${profile.sizes.map((s) => s.designation).join(", ")})`);
  }
  // An end is a point, or the name of a node.
  const end = (key: "from" | "to"): [Vec3 | undefined, string | undefined] => {
    const v = raw[key];
    if (typeof v !== "string") return [c.vec3(raw, key, ""), undefined];
    if (!(v in ctx.nodes)) {
      c.fail(key, noNode(v, ctx));
      return [undefined, undefined];
    }
    return [ctx.nodes[v], v];
  };
  const [from, fromNode] = end("from");
  const [to, toNode] = end("to");
  if (from && to && Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) < 1e-6) {
    c.fail("to", fromNode && toNode ? `nodes ${fromNode} and ${toNode} are the same point` : "must not be the same point as from");
  }
  const rotation = raw.rotation === undefined ? undefined : c.num(raw, "rotation", "", {});
  let align: Vec2 | undefined;
  if (raw.align !== undefined) {
    align = c.vec2(raw, "align", "");
    if (align && !align.every((a) => a >= -1 && a <= 1)) {
      c.fail("align", `must be two numbers from -1 to 1, a place on the section's envelope (got ${describe(raw.align)})`);
      align = undefined;
    }
  }
  // Moved off its line across the section (along the profile's x and y), in mm: a purlin sitting on a rafter's top.
  const offset = raw.offset === undefined ? undefined : c.vec2(raw, "offset", "");
  const newBody = raw.newBody === undefined ? undefined : bodyName(raw.newBody, "newBody", c);
  const along = raw.along === undefined ? undefined : isObject(raw.along) && typeof raw.along.sketch === "string" && typeof raw.along.entity === "string" ? { sketch: raw.along.sketch, entity: raw.along.entity } : undefined;
  if (raw.along !== undefined && !along) c.fail("along", 'is the sketch line it was put on: { "sketch", "entity" }');
  // An end cut on a plane or a flat face.
  const cut = (key: "cutStart" | "cutEnd"): MemberCut | undefined => {
    const v = raw[key];
    if (v === undefined) return undefined;
    if (!isObject(v)) {
      c.fail(key, `must be { "to": <a plane or flat face: { "datum": "Top" } or { "face": <selector> }>, "offset"? } (got ${describe(v)})`);
      return undefined;
    }
    c.keys(v, key, [...MEMBER_CUT_KEYS]);
    if (v.to === undefined) {
      c.fail(`${key}.to`, 'needed: the plane or flat face to cut on ({ "datum": "Top" or a plane feature }, { "face": <selector> })');
      return undefined;
    }
    const ref = validateDatumRef(v.to, `${key}.to`, c, earlier, "plane");
    const offset = v.offset === undefined ? undefined : c.num(v, "offset", key, {});
    return ref ? { to: ref, ...(offset ? { offset } : {}) } : undefined;
  };
  const cutStart = cut("cutStart");
  const cutEnd = cut("cutEnd");
  if (c.errors.length > 0 || !from || !to) return null;
  const f: MemberFeature = { id: raw.id as string, op: "member", profile: profileKey as string, size: size as string, from, to };
  if (fromNode) f.fromNode = fromNode;
  if (toNode) f.toNode = toNode;
  if (rotation !== undefined) f.rotation = rotation;
  if (align) f.align = align;
  if (offset && (offset[0] !== 0 || offset[1] !== 0)) f.offset = offset;
  if (newBody) f.newBody = newBody;
  if (along) f.along = along;
  if (cutStart) f.cutStart = cutStart;
  if (cutEnd) f.cutEnd = cutEnd;
  return f;
}

/** A designation's words, normalised and in any order: "SHS 25x25x2.5", "25 x 25 x 2.50 SHS" and "25×25×2.5 shs" are one. */
function designationWords(d: string): string {
  return d
    .toLowerCase()
    .replace(/[×*]/g, "x")
    .replace(/\s*x\s*/g, "x")
    .replace(/(\d)\.0+(?!\d)/g, "$1")
    .replace(/(\.\d*?[1-9])0+(?!\d)/g, "$1")
    .split(/[\s,]+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

/** The one designation `size` means, written another way; undefined when none or several do. */
export function sameDesignation(designations: string[], size: string): string | undefined {
  const want = designationWords(size);
  const hits = designations.filter((d) => designationWords(d) === want);
  if (hits.length) return hits.length === 1 ? hits[0] : undefined;
  // Its numbers alone ("100x100x5" for "100x100x5.0 SHS"): the family's name left off.
  const nums = (d: string) => designationWords(d).split(" ").filter((w) => /\d/.test(w)).join(" ");
  const bare = nums(size);
  const near = bare ? designations.filter((d) => nums(d) === bare) : [];
  return near.length === 1 ? near[0] : undefined;
}

// ---------------------------------------------------------------- frames

/** How a member meets a node: it ends there, its line passes through it, or neither. */
export function memberAtNode(m: MemberFeature, node: string, at: Vec3): "ends" | "passes" | null {
  if (m.fromNode === node || m.toNode === node) return "ends";
  const d: Vec3 = [m.to[0] - m.from[0], m.to[1] - m.from[1], m.to[2] - m.from[2]];
  const l2 = dot3(d, d);
  const t = dot3([at[0] - m.from[0], at[1] - m.from[1], at[2] - m.from[2]], d) / l2;
  if (t < 0 || t > 1) return null;
  const off = Math.hypot(m.from[0] + t * d[0] - at[0], m.from[1] + t * d[1] - at[1], m.from[2] + t * d[2] - at[2]);
  return off <= 0.01 ? "passes" : null;
}

/** Whether a point is within a member's length and its section's reach of its line (half its two largest sizes' diagonal). */
function insideSection(m: MemberFeature, at: Vec3, def: ProfileDef | undefined): boolean {
  const d: Vec3 = [m.to[0] - m.from[0], m.to[1] - m.from[1], m.to[2] - m.from[2]];
  const l2 = dot3(d, d);
  if (!(l2 > 0)) return false;
  const t = dot3([at[0] - m.from[0], at[1] - m.from[1], at[2] - m.from[2]], d) / l2;
  if (t < 0 || t > 1) return false;
  const off = Math.hypot(m.from[0] + t * d[0] - at[0], m.from[1] + t * d[1] - at[1], m.from[2] + t * d[2] - at[2]);
  const values = def?.sizes?.find((x) => x.designation === m.size)?.values ?? def?.parameters ?? {};
  const sizes = Object.values(values).filter((x): x is number => typeof x === "number").sort((a, b) => b - a);
  return off <= 0.5 * Math.hypot(sizes[0] ?? 0, sizes[1] ?? 0);
}

/** A member named by a joint, gusset or end cap: an earlier member, valid. */
function namedMember(id: unknown, path: string, c: Checker, earlier: Map<string, string>, ctx: FeatureContext): MemberFeature | undefined {
  if (typeof id !== "string") {
    c.fail(path, `must be a member's id (got ${describe(id)})`);
    return undefined;
  }
  const m = ctx.members.get(id);
  if (m) return m;
  if (earlier.get(id) === "member") c.fail(path, `member "${id}" has errors`);
  else if (earlier.has(id)) c.fail(path, `"${id}" is a ${earlier.get(id)}, not a member`);
  else c.fail(path, `no member "${id}" before this feature`);
  return undefined;
}

/** Why a node named isn't there: no such node, or one whose sketch link is broken (and why). */
function noNode(name: string, ctx: FeatureContext): string {
  const problem = ctx.nodeProblems?.[name];
  if (problem) return `node ${name} ${problem}`;
  const names = Object.keys(ctx.nodes);
  return `no node "${name}" (${names.length ? `nodes: ${names.join(", ")}` : "the part has no nodes"})`;
}

function nodeName(raw: Record<string, unknown>, c: Checker, ctx: FeatureContext): string | undefined {
  if (typeof raw.node === "string" && raw.node in ctx.nodes) return raw.node;
  if (typeof raw.node === "string" && ctx.nodeProblems?.[raw.node]) {
    c.fail("node", noNode(raw.node, ctx));
    return undefined;
  }
  const names = Object.keys(ctx.nodes);
  c.fail("node", `must name a node (got ${describe(raw.node)}; ${names.length ? `nodes: ${names.join(", ")}` : "the part has no nodes"})`);
  return undefined;
}

function validateJoint(raw: Record<string, unknown>, c: Checker, earlier: Map<string, string>, ctx: FeatureContext): JointFeature | null {
  c.keys(raw, "", ["id", "op", "node", "type", "members", "through", "order", "gap"]);
  const node = nodeName(raw, c, ctx);
  if (!JOINT_TYPES.includes(raw.type as never)) c.fail("type", `must be ${JOINT_TYPES.map((t) => `"${t}"`).join(" or ")} (got ${describe(raw.type)})`);
  const gap = raw.gap === undefined ? undefined : c.num(raw, "gap", "", { nonNegative: true });
  if (node && ctx.joints.has(node)) c.fail("node", `${node} already has a joint (${ctx.joints.get(node)}); a node has one`);
  if (!node || c.errors.length) return null;
  const at = ctx.nodes[node];
  const ending = [...ctx.members.values()].filter((m) => memberAtNode(m, node, at) === "ends").map((m) => m.id);
  const f: JointFeature = { id: raw.id as string, op: "joint", node, type: raw.type as JointFeature["type"] };
  if (raw.type === "mitre") {
    if (raw.through !== undefined) c.fail("through", "is for a butt joint; a mitre names its two members");
    let pair: string[] | undefined;
    if (raw.members === undefined) {
      if (ending.length !== 2) c.fail("members", `${ending.length} members end at ${node}${ending.length ? ` (${ending.join(", ")})` : ""}: name the two to mitre`);
      else pair = ending;
    } else if (!Array.isArray(raw.members) || raw.members.length !== 2 || raw.members[0] === raw.members[1]) {
      c.fail("members", `must be two different members (got ${describe(raw.members)})`);
    } else {
      raw.members.forEach((id, i) => {
        const m = namedMember(id, `members[${i}]`, c, earlier, ctx);
        if (m && memberAtNode(m, node, at) !== "ends") c.fail(`members[${i}]`, `${m.id} does not end at ${node}`);
      });
      pair = raw.members as string[];
    }
    if (pair) f.members = [pair[0], pair[1]];
  } else if (raw.type === "butt") {
    if (raw.members !== undefined) c.fail("members", "is for a mitre; a butt joint names the member that runs through");
    const through = namedMember(raw.through, "through", c, earlier, ctx);
    // On its line, or inside its section (a raked plate's end against a level plate's face).
    if (through && !memberAtNode(through, node, at) && !insideSection(through, at, ctx.profiles[through.profile])) c.fail("through", `${through.id} neither ends at ${node} nor passes through it`);
    if (through && !ending.some((id) => id !== through.id)) c.fail("through", `no other member ends at ${node} to butt against ${through.id}`);
    if (through) f.through = through.id;
    if (raw.order !== undefined) {
      const order = raw.order;
      if (!Array.isArray(order) || order.length < 2 || new Set(order).size !== order.length) c.fail("order", `must be two or more different members, the one that runs through first (got ${describe(order)})`);
      else if (through && order[0] !== through.id) c.fail("order", `starts with the member that runs through (${through.id}), got ${describe(order[0])}`);
      else {
        order.forEach((id, i) => {
          const m = namedMember(id, `order[${i}]`, c, earlier, ctx);
          if (m && i > 0 && memberAtNode(m, node, at) !== "ends") c.fail(`order[${i}]`, `${m.id} does not end at ${node}, so it can't be trimmed there (only the first may run past it)`);
        });
        if (!c.errors.length) f.order = order as string[];
      }
    }
  }
  if (gap !== undefined) f.gap = gap;
  return c.errors.length ? null : f;
}

function validateEndCap(raw: Record<string, unknown>, c: Checker, earlier: Map<string, string>, ctx: FeatureContext): EndCapFeature | null {
  c.keys(raw, "", ["id", "op", "member", "end", "thickness", "newBody"]);
  const member = namedMember(raw.member, "member", c, earlier, ctx);
  if (raw.end !== "start" && raw.end !== "end") c.fail("end", `must be "start" (the member's from end) or "end" (got ${describe(raw.end)})`);
  const thickness = c.num(raw, "thickness", "", { positive: true });
  const newBody = raw.newBody === undefined ? undefined : bodyName(raw.newBody, "newBody", c);
  if (c.errors.length || !member || thickness === undefined) return null;
  const f: EndCapFeature = { id: raw.id as string, op: "endCap", member: member.id, end: raw.end as EndCapFeature["end"], thickness };
  if (newBody) f.newBody = newBody;
  return f;
}

function validateEndPlate(raw: Record<string, unknown>, c: Checker, earlier: Map<string, string>): EndPlateFeature | null {
  c.keys(raw, "", ["id", "op", "joint", "margin", "marginTop", "holes", "pair", "newBody"]);
  if (raw.pair !== undefined && typeof raw.pair !== "boolean") c.fail("pair", `must be true or false (got ${describe(raw.pair)})`);
  if (typeof raw.joint !== "string" || earlier.get(raw.joint) !== "joint") c.fail("joint", `must be a mitre joint made before it (got ${describe(raw.joint)})`);
  const margin = c.num(raw, "margin", "", { nonNegative: true });
  const marginTop = raw.marginTop === undefined ? undefined : c.num(raw, "marginTop", "", { nonNegative: true });
  let holes: EndPlateFeature["holes"];
  if (raw.holes !== undefined) {
    const h = raw.holes as Record<string, unknown>;
    if (typeof h !== "object" || h === null || Array.isArray(h)) c.fail("holes", `must be { "diameter", "gauge", "rows": [...] } (got ${describe(raw.holes)})`);
    else {
      c.keys(h, "holes", ["diameter", "gauge", "rows"]);
      const diameter = c.num(h, "diameter", "holes", { positive: true });
      const gauge = c.num(h, "gauge", "holes", { positive: true });
      const rows = Array.isArray(h.rows) && h.rows.length && h.rows.every((v) => typeof v === "number" && Number.isFinite(v) && v > 0) ? (h.rows as number[]) : undefined;
      if (!rows) c.fail("holes.rows", `must be a list of distances from the plate's top edge, mm (got ${describe(h.rows)})`);
      if (diameter !== undefined && gauge !== undefined && rows) holes = { diameter, gauge, rows };
    }
  }
  const newBody = raw.newBody === undefined ? undefined : bodyName(raw.newBody, "newBody", c);
  if (c.errors.length || margin === undefined) return null;
  const f: EndPlateFeature = { id: raw.id as string, op: "endPlate", joint: raw.joint as string, margin };
  if (marginTop !== undefined && marginTop !== margin) f.marginTop = marginTop;
  if (holes) f.holes = holes;
  if (raw.pair === true) f.pair = true;
  if (newBody) f.newBody = newBody;
  return f;
}

function validateGusset(raw: Record<string, unknown>, c: Checker, earlier: Map<string, string>, ctx: FeatureContext): GussetFeature | null {
  c.keys(raw, "", ["id", "op", "node", "members", "size", "thickness", "chamfer", "align", "offset", "newBody"]);
  const node = nodeName(raw, c, ctx);
  if (!Array.isArray(raw.members) || raw.members.length !== 2 || raw.members[0] === raw.members[1]) {
    c.fail("members", `must be the two members it joins (got ${describe(raw.members)})`);
  } else if (node) {
    raw.members.forEach((id, i) => {
      const m = namedMember(id, `members[${i}]`, c, earlier, ctx);
      if (m && !memberAtNode(m, node, ctx.nodes[node])) c.fail(`members[${i}]`, `${m.id} neither ends at ${node} nor passes through it`);
    });
  }
  const size = c.num(raw, "size", "", { positive: true });
  const thickness = c.num(raw, "thickness", "", { positive: true });
  const chamfer = raw.chamfer === undefined ? undefined : c.num(raw, "chamfer", "", { nonNegative: true });
  if (size !== undefined && chamfer !== undefined && chamfer >= size) c.fail("chamfer", `must be less than the size (${size})`);
  const align = raw.align;
  if (align !== undefined && align !== "centre" && align !== "bottom" && align !== "top") c.fail("align", `must be "centre", "bottom" (flush with the members' undersides) or "top" (got ${describe(align)})`);
  const offset = raw.offset === undefined ? undefined : c.num(raw, "offset", "", {});
  const newBody = raw.newBody === undefined ? undefined : bodyName(raw.newBody, "newBody", c);
  if (c.errors.length || !node || size === undefined || thickness === undefined) return null;
  const pair = raw.members as [string, string];
  const f: GussetFeature = { id: raw.id as string, op: "gusset", node, members: [pair[0], pair[1]], size, thickness };
  if (chamfer !== undefined) f.chamfer = chamfer;
  if (align !== undefined && align !== "centre") f.align = align as "bottom" | "top";
  if (offset !== undefined && offset !== 0) f.offset = offset;
  if (newBody) f.newBody = newBody;
  return f;
}

/** The weld table: notes on bodies the part makes. */
function checkWelds(input: unknown, bodies: string[], c: Checker): Weld[] {
  if (!Array.isArray(input)) {
    c.fail("welds", `must be a list of welds (got ${describe(input)})`);
    return [];
  }
  const out: Weld[] = [];
  const ids = new Set<string>();
  input.forEach((w, i) => {
    const at = `welds[${i}]`;
    if (!isObject(w)) return c.fail(at, `must be a weld object (got ${describe(w)})`);
    const before = c.errors.length;
    c.keys(w, at, [...WELD_KEYS]);
    if (typeof w.id !== "string" || !ID_PATTERN.test(w.id)) c.fail(`${at}.id`, `must be an identifier like "w1" (got ${describe(w.id)})`);
    else if (ids.has(w.id)) c.fail(`${at}.id`, `duplicate weld id "${w.id}"`);
    else ids.add(w.id);
    if (!Array.isArray(w.between) || w.between.length === 0) c.fail(`${at}.between`, `must list the bodies it joins (got ${describe(w.between)})`);
    else
      w.between.forEach((b, k) => {
        if (typeof b !== "string" || !bodies.includes(b)) c.fail(`${at}.between[${k}]`, `no body ${describe(b)} (bodies: ${bodies.join(", ") || "none"})`);
      });
    if (!WELD_TYPES.includes(w.type as never)) c.fail(`${at}.type`, `must be ${WELD_TYPES.map((t) => `"${t}"`).join(", ")} (got ${describe(w.type)})`);
    c.num(w, "size", at, { positive: true });
    if (w.length !== undefined) c.num(w, "length", at, { positive: true });
    if (w.allRound !== undefined && typeof w.allRound !== "boolean") c.fail(`${at}.allRound`, `must be true or false (got ${describe(w.allRound)})`);
    if (w.note !== undefined && typeof w.note !== "string") c.fail(`${at}.note`, `must be a string (got ${describe(w.note)})`);
    if (w.process !== undefined && (typeof w.process !== "string" || !w.process.trim() || w.process.length > 60)) c.fail(`${at}.process`, `must be the process as text, 1 to 60 characters, like "135 MAG" (got ${describe(w.process)})`);
    if (w.side !== undefined && !WELD_SIDES.includes(w.side as never)) c.fail(`${at}.side`, `must be ${WELD_SIDES.map((t) => `"${t}"`).join(", ")} (got ${describe(w.side)})`);
    if (w.count !== undefined && (typeof w.count !== "number" || !Number.isInteger(w.count) || w.count < 1 || w.count > 999)) c.fail(`${at}.count`, `must be a whole number from 1 to 999 (got ${describe(w.count)})`);
    if (c.errors.length === before) out.push(w as unknown as Weld);
  });
  return out;
}

// ------------------------------------------------------- multibody tools

/**
 * A plane: written out, { "type": "datum", "normal", "origin", "xDir"? }, or
 * by reference (DESIGN §2.3), { "type": "ref", "ref": <DatumRef>, "offset"?,
 * "flip"?, "xDir"? }: a face, a default plane or a plane feature, resolved
 * when the part rebuilds.
 */
export function validatePlane(v: unknown, path: string, c: Checker, earlier: ReadonlyMap<string, string>): PlaneSpec | undefined {
  // Shorthands for a plane by reference: its name ("Right", a plane feature's id), or the reference unwrapped ({ "datum": "Right" }, { "face": ... }).
  if (typeof v === "string" && v.trim()) v = { type: "ref", ref: { datum: v.trim() } };
  else if (isObject(v) && v.type === undefined && ["datum", "face", "edge", "sketch", "point"].some((k) => k in (v as object))) {
    const { offset, flip, xDir, ...ref } = v as Record<string, unknown>;
    v = { type: "ref", ref, ...(offset !== undefined ? { offset } : {}), ...(flip !== undefined ? { flip } : {}), ...(xDir !== undefined ? { xDir } : {}) };
  }
  if (!isObject(v)) {
    c.fail(path, `must be a plane: { "type": "datum", "normal": [x, y, z], "origin": [x, y, z] } or { "type": "ref", "ref": { "face": <face selector> } } (got ${describe(v)})`);
    return undefined;
  }
  const before = c.errors.length;
  if (v.type === "ref") {
    c.keys(v, path, ["type", "ref", "offset", "flip", "xDir"]);
    const ref = validateDatumRef(v.ref, `${path}.ref`, c, earlier, "plane");
    const offset = v.offset === undefined ? undefined : c.num(v, "offset", path, {});
    if (v.flip !== undefined && typeof v.flip !== "boolean") c.fail(`${path}.flip`, `must be true or false (got ${describe(v.flip)})`);
    const xDir = v.xDir === undefined ? undefined : c.unitVec(v, "xDir", path);
    if (!ref || c.errors.length > before) return undefined;
    return { type: "ref", ref, ...(offset !== undefined ? { offset } : {}), ...(v.flip !== undefined ? { flip: v.flip as boolean } : {}), ...(xDir ? { xDir } : {}) };
  }
  if (v.type !== "datum") {
    c.fail(`${path}.type`, `must be "datum" (written out) or "ref" (by reference) (got ${describe(v.type)})`);
    return undefined;
  }
  c.keys(v, path, ["type", "normal", "origin", "xDir", "yDir"]);
  const normal = c.unitVec(v, "normal", path);
  const origin = c.vec3(v, "origin", path);
  const xDir = v.xDir === undefined ? undefined : c.unitVec(v, "xDir", path);
  const yDir = v.yDir === undefined ? undefined : c.unitVec(v, "yDir", path);
  if (normal && xDir && Math.abs(dot3(normalize3(normal), normalize3(xDir))) > 1 - 1e-9) {
    c.fail(`${path}.xDir`, "must not be parallel to the plane normal");
  }
  if (normal && yDir && Math.abs(dot3(normalize3(normal), normalize3(yDir))) > 1 - 1e-9) {
    c.fail(`${path}.yDir`, "must not be parallel to the plane normal");
  }
  if (xDir && yDir) c.fail(`${path}.yDir`, "give xDir or yDir, not both (one sets the other)");
  if (!normal || !origin || c.errors.length > before) return undefined;
  return { type: "datum", normal, origin, ...(xDir ? { xDir } : {}), ...(yDir ? { yDir } : {}) };
}

/**
 * A DatumRef (DESIGN §2.1): { "datum": <default or earlier plane, axis or
 * point feature> }, { "face": <face selector> }, { "edge": <edge selector>,
 * "at"? }, { "point": [x, y, z] }, or { "sketch": <earlier sketch>, "entity":
 * <its entity>, "at"? }. `want` refuses a reference that cannot be that kind
 * as far as the document says (a default axis where a plane is needed); faces
 * and edges are checked again when the part rebuilds, as is a sketch entity's
 * geometry.
 */
export function validateDatumRef(v: unknown, path: string, c: Checker, earlier: ReadonlyMap<string, string>, want?: DatumKind | readonly DatumKind[]): DatumRef | null {
  // A bare [x, y, z] is the point it plainly means.
  if (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x))) return validateDatumRef({ point: v }, path, c, earlier, want);
  if (!isObject(v)) {
    c.fail(path, `must be a reference: { "datum": "Top" }, { "face": <face selector> }, { "edge": <edge selector> }, { "point": [x, y, z] } or { "sketch": <sketch id>, "entity": <entity id> } (got ${describe(v)})`);
    return null;
  }
  const forms = ["datum", "face", "edge", "point", "sketch"].filter((k) => k in v);
  if (forms.length !== 1) {
    c.fail(path, forms.length ? `give one of datum, face, edge, point or sketch (got ${forms.join(" and ")})` : `needs one of datum, face, edge, point or sketch (got ${describe(v)})`);
    return null;
  }
  let kindsNow: DatumKind[] | null = null;
  const before = c.errors.length;
  let ref: DatumRef | null = null;
  switch (forms[0]) {
    case "datum": {
      // "part" (a coordinate system's plane, axis or origin) is checked on its own below.
      c.keys(v, path, v.part !== undefined ? ["datum", "part"] : ["datum"]);
      const id = v.datum;
      if (typeof id !== "string" || id === "") {
        c.fail(`${path}.datum`, `must name a default (${RESERVED_DATUMS.join(", ")}) or an earlier plane, axis or point (got ${describe(id)})`);
      } else if (!defaultDatum(id) && !earlier.has(id)) {
        c.fail(`${path}.datum`, `"${id}" is not a feature before this one (the defaults are ${RESERVED_DATUMS.join(", ")})`);
      } else if (!defaultDatum(id) && !Object.hasOwn(DATUM_OPS, earlier.get(id)!)) {
        c.fail(`${path}.datum`, `"${id}" is ${article(earlier.get(id)!)}, not a plane, axis or point`);
      } else if (v.part !== undefined && earlier.get(id) !== CSYS_OP) {
        c.fail(`${path}.part`, `only a coordinate system has parts; "${id}" is ${defaultDatum(id) ? "a default" : article(earlier.get(id)!)}: remove "part"`);
      } else if (v.part !== undefined && !CSYS_PARTS.includes(v.part as CsysPart)) {
        c.fail(`${path}.part`, `must be one of ${CSYS_PARTS.map((p) => `"${p}"`).join(", ")} (got ${describe(v.part)})`);
      } else {
        ref = v.part !== undefined ? { datum: id, part: v.part as CsysPart } : { datum: id };
      }
      break;
    }
    case "face": {
      c.keys(v, path, ["face"]);
      const face = validateFaceSelector(v.face, `${path}.face`, c);
      if (face) ref = { face };
      break;
    }
    case "edge": {
      c.keys(v, path, ["edge", "at"]);
      const edge = validateEdgeSelector(v.edge, `${path}.edge`, c);
      if (v.at !== undefined && !EDGE_POINTS.includes(v.at as EdgePoint)) {
        c.fail(`${path}.at`, `must be ${EDGE_POINTS.map((p) => `"${p}"`).join(", ")} (got ${describe(v.at)})`);
      }
      if (edge && c.errors.length === before) ref = v.at === undefined ? { edge } : { edge, at: v.at as EdgePoint };
      break;
    }
    case "point": {
      c.keys(v, path, ["point"]);
      const point = c.vec3(v, "point", path);
      if (point) ref = { point };
      break;
    }
    case "sketch": {
      c.keys(v, path, ["sketch", "entity", "at"]);
      const id = v.sketch;
      if (typeof id !== "string" || id === "") c.fail(`${path}.sketch`, `must be the id of an earlier sketch (got ${describe(id)})`);
      else if (!earlier.has(id)) c.fail(`${path}.sketch`, `"${id}" is not a feature before this one: a sketch can take only an earlier sketch's entities`);
      else if (earlier.get(id) !== "sketch" && earlier.get(id) !== "sketch3d") c.fail(`${path}.sketch`, `"${id}" is ${article(earlier.get(id)!)}, not a sketch or a 3D sketch`);
      if (typeof v.entity !== "string" || v.entity === "") c.fail(`${path}.entity`, `must be the id of an entity of that sketch (got ${describe(v.entity)})`);
      if (v.at !== undefined && !EDGE_POINTS.includes(v.at as EdgePoint)) c.fail(`${path}.at`, `must be ${EDGE_POINTS.map((p) => `"${p}"`).join(", ")} (got ${describe(v.at)})`);
      if (c.errors.length > before) break;
      const sketch = id as string;
      const entity = v.entity as string;
      const at = v.at as EdgePoint | undefined;
      const known = SKETCHES_BEFORE.get(earlier);
      // (A 3D sketch's point or line: the rebuild finds it, and says so if it isn't there.)
      if (known && earlier.get(sketch) === "sketch") {
        // Checked against that sketch as validated: the entity is there, and it can be what it is asked to be.
        const s = known.get(sketch);
        const e = s?.entities.find((x) => x.id === entity);
        if (!s) c.fail(`${path}.sketch`, `${sketch} has errors of its own, so its entities can't be referenced yet: fix it first`);
        else if (!e) c.fail(`${path}.entity`, `${sketch} has no entity "${entity}" (it has ${s.entities.map((x) => x.id).join(", ") || "none"}): re-pick the reference, or delete it`);
        else {
          kindsNow = sketchRefKinds(e.type, at);
          if (!kindsNow.length) {
            if (at !== undefined && SKETCH_REF_POINTS[e.type]) {
              const has = SKETCH_REF_POINTS[e.type];
              c.fail(`${path}.at`, `${sketch}'s ${e.id} is ${article(e.type)}: ${has.length ? `"at" may be ${has.map((p) => `"${p}"`).join(", ")}` : 'leave "at" out'} (got "${at}")`);
            } else c.fail(`${path}.entity`, `${sketch}'s ${e.id} is ${article(e.type)}: another sketch's lines, circles, arcs and points can be referenced (explode a rectangle or slot into lines and arcs first)`);
          }
        }
      }
      if (c.errors.length === before) ref = { sketch, entity, ...(at !== undefined ? { at } : {}) };
      break;
    }
  }
  if (!ref || c.errors.length > before) return null;
  const wants = want === undefined ? undefined : typeof want === "string" ? [want as DatumKind] : (want as readonly DatumKind[]);
  if (wants) {
    const kinds = kindsNow ?? possibleKinds(ref, earlier);
    if (!kinds.some((k) => wants.includes(k))) {
      c.fail(path, `${refName(ref)} is ${aKinds(kinds)}, but ${aKinds(wants)} is needed here`);
      return null;
    }
  }
  return ref;
}

const EDGE_POINTS: readonly EdgePoint[] = ["start", "end", "mid", "center"];

/** A reference as the messages name it: "Top", "plane_1", "a face", "the start of an edge", "[1, 2, 3]". */
function refName(ref: DatumRef): string {
  if ("datum" in ref) return ref.part ? `${ref.datum}'s ${ref.part === "origin" ? "origin" : ref.part}` : ref.datum;
  if ("face" in ref) return "a face";
  if ("edge" in ref) return ref.at ? `the ${ref.at === "mid" ? "middle" : ref.at} of an edge` : "an edge";
  if ("sketch" in ref) return sketchRefText(ref);
  return `the point ${describe(ref.point)}`;
}

/** "an extrude", "a sketch". */
function article(word: string): string {
  return `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}`;
}

/** A pattern or mirror can repeat it: a built-in seed op, or a registry op that says so. */
function patternable(op: string | undefined): boolean {
  return PATTERNABLE_OPS.includes(op as never) || !!defOf(op)?.patternable;
}

/** The registry op's validation helpers, bound to this feature's checker. */
function validateKit(c: Checker, earlier: ReadonlyMap<string, string>, ctx: FeatureContext): ValidateKit {
  const where = (path: string, key: string) => (path ? `${path}.${key}` : key);
  const feature = (v: unknown, path: string, ops: readonly string[], what: string): string | undefined => {
    if (typeof v !== "string") c.fail(path, `must be the id of ${what} before this one (got ${describe(v)})`);
    else if (!earlier.has(v)) c.fail(path, `"${v}" is not a feature before this one`);
    else if (!ops.includes(earlier.get(v)!)) c.fail(path, `"${v}" is ${article(earlier.get(v)!)}, not ${what}`);
    else return v;
    return undefined;
  };
  return {
    earlier,
    ctx,
    isObject,
    describe,
    bool(obj, key, path) {
      const v = obj[key];
      if (v === undefined || typeof v === "boolean") return v;
      c.fail(where(path, key), `must be true or false (got ${describe(v)})`);
      return undefined;
    },
    oneOf(obj, key, path, values) {
      const v = obj[key];
      if (values.includes(v as never)) return v as (typeof values)[number];
      c.fail(where(path, key), `must be ${values.map((x) => `"${x}"`).join(", ")} (got ${describe(v)})`);
      return undefined;
    },
    bodyName: (v, path) => bodyName(v, path, c),
    bodyList: (v, path) => bodyList(v, path, c),
    newBody: (raw) => optionalNewBody(raw, c),
    faceSelector: (v, path) => validateFaceSelector(v, path, c),
    faceSelectors(v, path, opts = {}) {
      if (!Array.isArray(v) || (v.length === 0 && !opts.allowEmpty)) {
        c.fail(path, `must be a list of face selectors${opts.allowEmpty ? "" : " (at least one)"} (got ${describe(v)})`);
        return null;
      }
      const list = v.map((s, i) => validateFaceSelector(s, `${path}[${i}]`, c));
      return list.every((s) => s !== null) ? (list as FaceSelector[]) : null;
    },
    edgeSelector: (v, path) => validateEdgeSelector(v, path, c),
    edgeSelectors: (v, path) => edgeSelectors(v, path, c),
    datumRef: (v, path, want) => validateDatumRef(v, path, c, earlier, want),
    plane: (v, path) => validatePlane(v, path, c, earlier),
    feature,
    sketch: (v, path) => feature(v, path, ["sketch"], "a sketch"),
    direction: (obj, key, path) => c.unitVec(obj, key, path),
    seeds: (raw) => seedList(raw, c, earlier, "pattern"),
    skip: (raw, total) => skipList(raw, total, c),
  };
}

function optionalNewBody(raw: Record<string, unknown>, c: Checker): string | undefined {
  return raw.newBody === undefined ? undefined : bodyName(raw.newBody, "newBody", c);
}

function validateMirror(raw: Record<string, unknown>, c: Checker, earlier: Map<string, string>): MirrorFeature | null {
  c.keys(raw, "", ["id", "op", "plane", "feature", "features", "bodies", "merge", "newBody"]);
  const plane = validatePlane(raw.plane, "plane", c, earlier);
  const byFeature = raw.feature !== undefined || raw.features !== undefined;
  if (byFeature === (raw.bodies !== undefined)) c.fail("", raw.features !== undefined ? 'mirrors either "features" or a list of "bodies"' : 'mirrors either one "feature" or a list of "bodies"');
  let bodies: string[] | undefined;
  let seeds: { feature: string } | { features: string[] } | null = null;
  if (raw.features !== undefined || (raw.feature !== undefined && raw.bodies === undefined && raw.features === undefined)) {
    if (raw.features !== undefined) seeds = seedList(raw, c, earlier, "mirror");
    else if (typeof raw.feature !== "string" || !earlier.has(raw.feature)) c.fail("feature", `${describe(raw.feature)} is not a feature before this one`);
    else if (!patternable(earlier.get(raw.feature))) c.fail("feature", `"${raw.feature}" is a ${earlier.get(raw.feature)}; a mirror repeats an extrude, cut, hole or member`);
    else seeds = { feature: raw.feature };
  }
  if (byFeature && raw.merge !== undefined) c.fail("merge", "merges a mirrored body into itself: it goes with \"bodies\"");
  if (!byFeature && raw.bodies !== undefined) bodies = bodyList(raw.bodies, "bodies", c);
  if (raw.merge !== undefined && typeof raw.merge !== "boolean") c.fail("merge", `must be true or false (got ${describe(raw.merge)})`);
  const newBody = optionalNewBody(raw, c);
  if (newBody !== undefined && raw.merge === true) c.fail("newBody", "a merged mirror makes no new body");
  if (newBody !== undefined && bodies && bodies.length > 1) c.fail("newBody", "names one new body; with several, each is <name>_mirror");
  if (c.errors.length > 0 || !plane) return null;
  return {
    id: raw.id as string,
    op: "mirror",
    plane,
    ...(seeds ?? { bodies }),
    ...(raw.merge === true ? { merge: true } : {}),
    ...(newBody ? { newBody } : {}),
  };
}

function validateSplit(raw: Record<string, unknown>, c: Checker, earlier: Map<string, string>): SplitFeature | null {
  c.keys(raw, "", ["id", "op", "body", "plane", "sketch", "flip", "keep", "newBody"]);
  const body = bodyName(raw.body, "body", c);
  // Cut with a plane, or with a sketch's closed profile: one of them.
  if ((raw.plane === undefined) === (raw.sketch === undefined)) c.fail(raw.plane === undefined ? "plane" : "sketch", 'a split cuts with a "plane" or with a "sketch" (its closed profile, through the body both ways): one of them');
  const plane = raw.plane === undefined ? undefined : validatePlane(raw.plane, "plane", c, earlier);
  if (raw.sketch !== undefined) {
    if (typeof raw.sketch !== "string") c.fail("sketch", `must be the id of a sketch feature (got ${describe(raw.sketch)})`);
    else if (!earlier.has(raw.sketch)) c.fail("sketch", `"${raw.sketch}" is not a feature before this one`);
    else if (earlier.get(raw.sketch) !== "sketch") c.fail("sketch", `"${raw.sketch}" is a ${earlier.get(raw.sketch)}, not a sketch`);
  }
  if (raw.flip !== undefined && typeof raw.flip !== "boolean") c.fail("flip", `must be true or false (got ${describe(raw.flip)})`);
  const keep = raw.keep as SplitKeep | undefined;
  if (keep !== undefined && !SPLIT_KEEPS.includes(keep)) c.fail("keep", `must be ${SPLIT_KEEPS.map((k) => `"${k}"`).join(", ")}: both pieces, only the cut-off piece, or only the rest (got ${describe(raw.keep)})`);
  const newBody = optionalNewBody(raw, c);
  if (newBody && newBody === body) c.fail("newBody", "must differ from the body it is split from");
  if (newBody && keep && keep !== "both") c.fail("newBody", `keeping one piece makes no new body: the piece kept stays "${String(raw.body)}"`);
  if (c.errors.length > 0 || !body) return null;
  return {
    id: raw.id as string,
    op: "split",
    body,
    ...(plane ? { plane } : {}),
    ...(typeof raw.sketch === "string" ? { sketch: raw.sketch } : {}),
    ...(raw.flip === true ? { flip: true } : {}),
    ...(keep && keep !== "both" ? { keep } : {}),
    ...(newBody ? { newBody } : {}),
  };
}

function validateMove(raw: Record<string, unknown>, c: Checker, earlier: Map<string, string>): MoveFeature | null {
  c.keys(raw, "", ["id", "op", "bodies", "translate", "rotate", "fromSystem", "toSystem", "copy", "newBody"]);
  // From one coordinate system (or plane) to another: both, or neither.
  const fromSystem = raw.fromSystem === undefined ? undefined : validateDatumRef(raw.fromSystem, "fromSystem", c, earlier, "plane");
  const toSystem = raw.toSystem === undefined ? undefined : validateDatumRef(raw.toSystem, "toSystem", c, earlier, "plane");
  if ((raw.fromSystem === undefined) !== (raw.toSystem === undefined)) c.fail(raw.fromSystem === undefined ? "fromSystem" : "toSystem", 'goes with "fromSystem" and "toSystem" both: the bodies move from the one to the other');
  const bodies = bodyList(raw.bodies, "bodies", c);
  const translate = raw.translate === undefined ? undefined : c.vec3(raw, "translate", "");
  let rotate: MoveFeature["rotate"];
  if (raw.rotate !== undefined) {
    if (!isObject(raw.rotate)) c.fail("rotate", `must be { "axis": { "origin", "direction" }, "angle" } (got ${describe(raw.rotate)})`);
    else {
      c.keys(raw.rotate, "rotate", ["axis", "angle"]);
      const angle = c.num(raw.rotate, "angle", "rotate", {});
      let axis: { origin: Vec3; direction: Vec3 } | undefined;
      if (!isObject(raw.rotate.axis)) c.fail("rotate.axis", `must be { "origin": [x, y, z], "direction": [x, y, z] } (got ${describe(raw.rotate.axis)})`);
      else {
        c.keys(raw.rotate.axis, "rotate.axis", ["origin", "direction"]);
        const origin = c.vec3(raw.rotate.axis, "origin", "rotate.axis");
        const direction = c.unitVec(raw.rotate.axis, "direction", "rotate.axis");
        if (origin && direction) axis = { origin, direction };
      }
      if (axis && angle !== undefined) rotate = { axis, angle };
    }
  }
  if (raw.translate === undefined && raw.rotate === undefined && raw.fromSystem === undefined) c.fail("", 'needs "translate", "rotate", or "fromSystem" and "toSystem"');
  if (raw.copy !== undefined && typeof raw.copy !== "boolean") c.fail("copy", `must be true or false (got ${describe(raw.copy)})`);
  const newBody = optionalNewBody(raw, c);
  if (newBody !== undefined && raw.copy !== true) c.fail("newBody", "names a copy: it goes with \"copy\": true");
  if (newBody !== undefined && bodies && bodies.length > 1) c.fail("newBody", "names one copy; with several, each is <name>_copy");
  if (c.errors.length > 0 || !bodies) return null;
  return {
    id: raw.id as string,
    op: "move",
    bodies,
    ...(translate ? { translate } : {}),
    ...(rotate ? { rotate } : {}),
    ...(fromSystem && toSystem ? { fromSystem, toSystem } : {}),
    ...(raw.copy === true ? { copy: true } : {}),
    ...(newBody ? { newBody } : {}),
  };
}

function validateDeleteBody(raw: Record<string, unknown>, c: Checker): DeleteBodyFeature | null {
  c.keys(raw, "", ["id", "op", "bodies", "keep"]);
  if ((raw.bodies === undefined) === (raw.keep === undefined)) {
    c.fail("", 'names the bodies to delete ("bodies") or the ones to keep ("keep")');
    return null;
  }
  const list = raw.bodies !== undefined ? bodyList(raw.bodies, "bodies", c) : bodyList(raw.keep, "keep", c);
  if (c.errors.length > 0 || !list) return null;
  return { id: raw.id as string, op: "deleteBody", ...(raw.bodies !== undefined ? { bodies: list } : { keep: list }) };
}

function checkMaterial(v: unknown, path: string, c: Checker): Material | null {
  if (!isObject(v)) {
    c.fail(path, `must be { "name": ..., "densityKgPerM3": ... } (got ${describe(v)})`);
    return null;
  }
  const before = c.errors.length;
  c.keys(v, path, ["name", "densityKgPerM3", "appearance"]);
  if (v.name !== undefined && typeof v.name !== "string") c.fail(`${path}.name`, `must be text (got ${describe(v.name)})`);
  const density = c.num(v, "densityKgPerM3", path, { positive: true });
  const look = v.appearance === undefined ? null : checkAppearance(v.appearance, `${path}.appearance`, c);
  if (c.errors.length > before || density === undefined) return null;
  return { ...(typeof v.name === "string" ? { name: v.name } : {}), densityKgPerM3: density, ...(look ? { appearance: look } : {}) };
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** An appearance as written: { "color": "#rrggbb", "opacity"?: 0.1..1, "finish"?: matte|satin|gloss|metallic }. Colours are kept lower case. */
export function checkAppearance(v: unknown, path: string, c: Checker): Appearance | null {
  if (!isObject(v)) {
    c.fail(path, `must be { "color": "#rrggbb", "opacity"?: 0.1 to 1, "finish"?: ${APPEARANCE_FINISHES.map((f) => `"${f}"`).join(" | ")} } (got ${describe(v)})`);
    return null;
  }
  const before = c.errors.length;
  c.keys(v, path, ["color", "opacity", "finish"]);
  if (typeof v.color !== "string" || !HEX.test(v.color)) c.fail(`${path}.color`, `must be a colour "#rrggbb", like "#3a7bd5" (got ${describe(v.color)})`);
  if (v.opacity !== undefined && (typeof v.opacity !== "number" || !Number.isFinite(v.opacity) || v.opacity < 0.1 || v.opacity > 1)) c.fail(`${path}.opacity`, `must be a number from 0.1 (nearly clear) to 1 (opaque) (got ${describe(v.opacity)})`);
  if (v.finish !== undefined && !APPEARANCE_FINISHES.includes(v.finish as AppearanceFinish)) c.fail(`${path}.finish`, `must be ${APPEARANCE_FINISHES.map((f) => `"${f}"`).join(", ")} (got ${describe(v.finish)})`);
  if (c.errors.length > before) return null;
  const out: Appearance = { color: (v.color as string).toLowerCase() };
  if (typeof v.opacity === "number" && v.opacity < 1) out.opacity = v.opacity;
  if (v.finish !== undefined && v.finish !== "satin") out.finish = v.finish as AppearanceFinish;
  return out;
}

// ---------------------------------------------------------------- combine

function validateCombine(raw: Record<string, unknown>, c: Checker): CombineFeature | null {
  c.keys(raw, "", ["id", "op", "operation", "target", "tools"]);
  if (!COMBINE_OPERATIONS.includes(raw.operation as never)) {
    c.fail("operation", `must be one of ${COMBINE_OPERATIONS.map((o) => `"${o}"`).join(", ")} (got ${describe(raw.operation)})`);
  }
  const target = bodyName(raw.target, "target", c);
  const tools = bodyList(raw.tools, "tools", c);
  if (target && tools?.includes(target)) c.fail("tools", `must not include the target "${target}"`);
  if (c.errors.length > 0 || !target || !tools) return null;
  return { id: raw.id as string, op: "combine", operation: raw.operation as CombineFeature["operation"], target, tools };
}

// ----------------------------------------------------------------- bodies

function bodyName(v: unknown, path: string, c: Checker): string | undefined {
  if (typeof v === "string" && BODY_NAME.test(v)) return v;
  c.fail(path, `must be a body name like "base" (letters, digits, _ and -) (got ${describe(v)})`);
  return undefined;
}

function bodyList(v: unknown, path: string, c: Checker): string[] | undefined {
  if (!Array.isArray(v) || v.length === 0) {
    c.fail(path, `must be a list of body names (got ${describe(v)})`);
    return undefined;
  }
  const names = v.map((x, i) => bodyName(x, `${path}[${i}]`, c));
  if (names.some((n) => n === undefined)) return undefined;
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) {
    c.fail(path, `lists "${dup}" twice`);
    return undefined;
  }
  return names as string[];
}

/**
 * The body names the features so far make, in order: a name a feature uses
 * must be made before it. Whether the body really exists (its feature may
 * have failed) is the rebuild's to say.
 */
class BodyNames {
  private readonly names = new Set<string>();
  /** Every name made, in order, deleted ones too. */
  private readonly ever: string[] = [];
  /** newBody names by the feature that starts them, for patterns of it. */
  private readonly made = new Map<string, string>();

  private add(name: string) {
    this.names.add(name);
    if (!this.ever.includes(name)) this.ever.push(name);
  }

  /** New names a feature makes, refused if any is taken. */
  private fresh(names: string[], path: string, c: Checker): boolean {
    const taken = names.filter((n) => this.names.has(n));
    const twice = names.find((n, i) => names.indexOf(n) !== i);
    if (taken.length) c.fail(path, `would make body ${taken.map((n) => `"${n}"`).join(", ")}, which ${taken.length === 1 ? "is" : "are"} already a body${path === "newBody" ? "" : "; name the new body with newBody"}`);
    else if (twice) c.fail(path, `would make body "${twice}" twice`);
    return !taken.length && !twice;
  }



  /** The body an extrude adds to: the one named, else the part's only body (whatever its name), else "main". */
  extrudeInto(f: { newBody?: string; body?: string }): string {
    if (f.newBody ?? f.body) return (f.newBody ?? f.body)!;
    return this.names.size === 1 ? [...this.names][0] : DEFAULT_BODY;
  }

  check(f: Feature, c: Checker): void {
    const need = (name: string, path: string) => {
      if (!this.names.has(name)) c.fail(path, `no body "${name}" before this feature (${this.list()})`);
    };
    switch (f.op) {
      case "extrude":
        if (f.body) need(f.body, "body");
        // An intersect keeps the overlap with a body there is: it never starts one.
        else if (f.intersect && !f.newBody) need(this.extrudeInto(f), "intersect");
        if (f.newBody && this.names.has(f.newBody)) c.fail("newBody", `a body "${f.newBody}" already exists; use "body" to add to it`);
        break;
      case "cut":
      case "hole":
        f.bodies?.forEach((b, i) => need(b, `bodies[${i}]`));
        break;
      case "combine":
        need(f.target, "target");
        f.tools.forEach((b, i) => need(b, `tools[${i}]`));
        break;
      case "member":
      case "endCap":
      case "gusset":
      case "endPlate": {
        const name = f.newBody ?? f.id;
        if (this.names.has(name)) c.fail(f.newBody ? "newBody" : "id", `a body "${name}" already exists; ${f.op === "member" ? "a member" : f.op === "endCap" ? "an end cap" : f.op === "endPlate" ? "an end plate" : "a gusset"} is a body of its own`);
        break;
      }
    }
    // The multibody tools: what they need, and the names they make.
    let makes: string[] = [];
    switch (f.op) {
      case "mirror":
        if (f.bodies) {
          f.bodies.forEach((b, i) => need(b, `bodies[${i}]`));
          if (!f.merge) makes = f.newBody ? [f.newBody] : f.bodies.map((b) => `${b}${DERIVED_SUFFIX.mirror}`);
        } else {
          // Each seed that starts a body makes a mirrored one; newBody names it when there is just one.
          const seeds = seedIds(f);
          const made = seeds.filter((id) => this.made.has(id)).map((id) => this.made.get(id)!);
          if (made.length === 1) makes = [f.newBody ?? `${made[0]}${DERIVED_SUFFIX.mirror}`];
          else if (made.length > 1) {
            if (f.newBody) c.fail("newBody", `names one new body, but ${made.length} of the features start bodies of their own: each mirror is <body>_mirror`);
            makes = made.map((m) => `${m}${DERIVED_SUFFIX.mirror}`);
          } else if (f.newBody) c.fail("newBody", `${seeds.join(", ")} ${seeds.length === 1 ? "makes" : "make"} no body of ${seeds.length === 1 ? "its" : "their"} own, so its mirror makes none`);
        }
        break;
      case "split":
        need(f.body, "body");
        // Keeping one piece makes nothing new: the piece kept stays the body.
        makes = f.keep && f.keep !== "both" ? [] : [f.newBody ?? `${f.body}${DERIVED_SUFFIX.split}`];
        break;
      case "move":
        f.bodies.forEach((b, i) => need(b, `bodies[${i}]`));
        if (f.copy) makes = f.newBody ? [f.newBody] : f.bodies.map((b) => `${b}${DERIVED_SUFFIX.move}`);
        break;
      case "deleteBody": {
        const list = f.bodies ?? f.keep!;
        list.forEach((b, i) => need(b, `${f.bodies ? "bodies" : "keep"}[${i}]`));
        const gone = f.bodies ?? [...this.names].filter((n) => !f.keep!.includes(n));
        if (c.errors.length === 0 && gone.length >= this.names.size) c.fail(f.bodies ? "bodies" : "keep", "would delete every body: nothing of the part would be left");
        if (c.errors.length === 0 && f.keep && gone.length === 0) c.fail("keep", "keeps every body: there is nothing to delete");
        break;
      }
    }
    // A registry op says what it needs and makes through its def's body hooks.
    const d: FeatureDef | undefined = defOf(f.op);
    let makesPath: string | undefined;
    if (d?.bodies) {
      for (const [path, name] of d.bodies.needs?.(f) ?? []) need(name, path);
      const state = { names: this.names, made: this.made };
      for (const [path, message] of d.bodies.problems?.(f, state) ?? []) c.fail(path, message);
      const m = d.bodies.makes?.(f, state);
      if (m) {
        makes = m.names;
        makesPath = m.path;
      }
    }
    if (makes.length && c.errors.length === 0) {
      const named = (f.op === "mirror" || f.op === "split" || f.op === "move") && f.newBody !== undefined;
      this.fresh(makes, makesPath ?? (named ? "newBody" : f.op === "split" ? "body" : f.op === "mirror" && !f.bodies ? (f.features ? "features" : "feature") : "bodies"), c);
    }
    for (const [path, name] of selectorBodies(f)) need(name, path);
    if (c.errors.length > 0) return;
    if (d?.bodies) {
      for (const n of d.bodies.consumes?.(f, [...this.names]) ?? []) this.names.delete(n);
      // A seed that starts a body: its pattern and mirror copies are named after it.
      const seed = d.bodies.seedBody?.(f as unknown as Record<string, unknown>) ?? (d.patternable && makes.length === 1 ? makes[0] : undefined);
      if (seed) this.made.set(f.id, seed);
    }
    for (const n of makes) this.add(n);
    if (f.op === "mirror" && !f.bodies && makes.length === 1) this.made.set(f.id, makes[0]);
    if (f.op === "deleteBody") for (const n of f.bodies ?? [...this.names].filter((x) => !f.keep!.includes(x))) this.names.delete(n);
    // What this feature makes, for the features after it.
    if (f.op === "extrude" && !f.intersect) {
      const name = this.extrudeInto(f);
      this.add(name);
      if (f.newBody) this.made.set(f.id, f.newBody);
    } else if (f.op === "linearPattern" || f.op === "circularPattern") {
      // A copy of a seed that starts a body is a body of its own, named by its instance number (skipped ones are not made).
      const total = f.count * (f.op === "linearPattern" ? (f.count2 ?? 1) : 1);
      const made = instanceNumbers(total, f.skip);
      for (const id of seedIds(f)) {
        const seed = this.made.get(id);
        if (!seed) continue;
        const copies = made.map((k) => `${seed}_${k}`);
        const taken = copies.filter((n) => this.names.has(n));
        if (taken.length) c.fail(f.features ? "features" : "feature", `its copies of body "${seed}" would be named ${taken.join(", ")}, which ${taken.length === 1 ? "is" : "are"} already a body`);
        else for (const n of copies) this.add(n);
      }
    } else if (f.op === "combine") {
      for (const t of f.tools) this.names.delete(t);
    } else if (f.op === "member" || f.op === "endCap" || f.op === "gusset" || f.op === "endPlate") {
      const name = f.newBody ?? f.id;
      this.add(name);
      if (f.op === "member") this.made.set(f.id, name);
    }
  }

  all(): string[] {
    return [...this.names];
  }

  everMade(): string[] {
    return [...this.ever];
  }

  private list(): string {
    return this.names.size ? `bodies so far: ${[...this.names].join(", ")}` : "no bodies yet";
  }
}

/** Every selector in a feature that names a body, with its path. */
export function selectorBodies(f: Feature): [string, string][] {
  const out: [string, string][] = [];
  const face = (s: FaceSelector | undefined, path: string) => s?.body && out.push([`${path}.body`, s.body]);
  const edge = (s: EdgeSelector, path: string) => {
    if (s.body) out.push([`${path}.body`, s.body]);
    face(s.onFace, `${path}.onFace`);
    s.between?.forEach((b, i) => face(b, `${path}.between[${i}]`));
  };
  if (f.op === "hole") face(f.face, "face");
  if (f.op === "fillet" || f.op === "chamfer") {
    const choice = (ch: EdgeChoice, path: string) => {
      const at = (k: string) => (path ? `${path}.${k}` : k);
      if (Array.isArray(ch.edges)) ch.edges.forEach((e, i) => edge(e, `${at("edges")}[${i}]`));
      else if (ch.edges) edge(ch.edges, at("edges"));
      ch.faces?.forEach((s, i) => face(s, `${at("faces")}[${i}]`));
    };
    choice(f, "");
    if (f.op === "fillet") f.sets?.forEach((s, i) => choice(s, `sets[${i}]`));
  }
  // The selectors of a registry op, and those inside any reference (a sketch on a face, a plane by reference).
  const d = defOf(f.op);
  const raw = f as unknown as Record<string, unknown>;
  for (const s of [...(d?.selectors?.(f) ?? []), ...datumSelectors(featureDatumRefs(raw, d?.datumRefs))]) {
    if (s.face) face(s.face, s.path);
    else if (s.edge) edge(s.edge, s.path);
  }
  return out;
}

// ------------------------------------------------------------- utilities

/** The photo underlay: its pixels, its scale, and which parameters are estimates. */
function checkPhoto(p: unknown, parameters: Parameters, c: Checker): void {
  if (!isObject(p)) {
    c.fail("photo", `must be an object (got ${describe(p)})`);
    return;
  }
  c.keys(p, "photo", [...PHOTO_KEYS]);
  for (const k of ["image", "sha256"] as const) {
    if (typeof p[k] !== "string" || p[k] === "") c.fail(`photo.${k}`, `must be a non-empty string (got ${describe(p[k])})`);
  }
  c.num(p, "width", "photo", { positive: true });
  c.num(p, "height", "photo", { positive: true });
  c.vec2(p, "origin", "photo");
  const s = p.scale;
  if (!isObject(s)) {
    c.fail("photo.scale", `must be an object (got ${describe(s)})`);
  } else {
    c.keys(s, "photo.scale", [...PHOTO_SCALE_KEYS]);
    const from = c.vec2(s, "from", "photo.scale");
    const to = c.vec2(s, "to", "photo.scale");
    if (from && to && Math.hypot(to[0] - from[0], to[1] - from[1]) < 1) c.fail("photo.scale", "the two points must be at least a pixel apart");
    c.num(s, "length", "photo.scale", { positive: true });
    if (typeof s.what !== "string") c.fail("photo.scale.what", `must be a string (got ${describe(s.what)})`);
    if (!PHOTO_SCALE_SOURCES.includes(s.source as never)) c.fail("photo.scale.source", `must be one of ${PHOTO_SCALE_SOURCES.join(", ")} (got ${describe(s.source)})`);
    if (s.parameter !== undefined && !(typeof s.parameter === "string" && s.parameter in parameters)) {
      c.fail("photo.scale.parameter", `must name a parameter (got ${describe(s.parameter)})`);
    }
    if (typeof s.confirmed !== "boolean") c.fail("photo.scale.confirmed", `must be true or false (got ${describe(s.confirmed)})`);
  }
  if (!isObject(p.estimated)) {
    c.fail("photo.estimated", `must be an object of parameter: pixels or null (got ${describe(p.estimated)})`);
  } else {
    for (const [k, v] of Object.entries(p.estimated)) {
      if (!(k in parameters)) c.fail(`photo.estimated.${k}`, "is not a parameter");
      else if (v !== null && !(typeof v === "number" && Number.isFinite(v))) {
        c.fail(`photo.estimated.${k}`, `must be pixels on the photo, or null for a guess (got ${describe(v)})`);
      }
    }
  }
}

export class Checker {
  readonly errors: string[] = [];
  constructor(private readonly prefix: string) {}

  fail(path: string, message: string): void {
    this.errors.push(`${this.prefix}: ${path ? `${path}: ` : ""}${message}`);
  }

  keys(obj: Record<string, unknown>, path: string, allowed: string[]): void {
    for (const key of Object.keys(obj)) {
      if (!allowed.includes(key)) {
        this.fail(path, `unknown field "${key}" (allowed: ${allowed.join(", ")})`);
      }
    }
  }

  num(
    obj: Record<string, unknown>,
    key: string,
    path: string,
    opts: { positive?: boolean; nonNegative?: boolean },
  ): number | undefined {
    const v = obj[key];
    const where = path ? `${path}.${key}` : key;
    if (typeof v !== "number" || !Number.isFinite(v)) {
      this.fail(where, `must be a number (got ${describe(v)})`);
      return undefined;
    }
    if (opts.positive && v <= 0) {
      this.fail(where, `must be greater than 0 (got ${v})`);
      return undefined;
    }
    if (opts.nonNegative && v < 0) {
      this.fail(where, `must not be negative (got ${v})`);
      return undefined;
    }
    return v;
  }

  vec2(obj: Record<string, unknown>, key: string, path: string): Vec2 | undefined {
    return this.vec(obj, key, path, 2) as Vec2 | undefined;
  }

  vec3(obj: Record<string, unknown>, key: string, path: string): Vec3 | undefined {
    return this.vec(obj, key, path, 3) as Vec3 | undefined;
  }

  /** A direction: three numbers, not all zero (or an axis by name: "+Z", "-X", "Y"). Stored as written, normalised by the kernel. */
  unitVec(obj: Record<string, unknown>, key: string, path: string): Vec3 | undefined {
    const named = typeof obj[key] === "string" ? /^\s*([+-]?)\s*([XYZ])\s*$/i.exec(obj[key] as string) : null;
    if (named) {
      const axis = "XYZ".indexOf(named[2].toUpperCase());
      const sign = named[1] === "-" ? -1 : 1;
      return [0, 1, 2].map((i) => (i === axis ? sign : 0)) as Vec3;
    }
    const v = this.vec3(obj, key, path);
    if (v && Math.hypot(...v) < 1e-12) {
      this.fail(path ? `${path}.${key}` : key, "must not be the zero vector");
      return undefined;
    }
    return v;
  }

  private vec(obj: Record<string, unknown>, key: string, path: string, n: number): number[] | undefined {
    const v = obj[key];
    const where = path ? `${path}.${key}` : key;
    if (!Array.isArray(v) || v.length !== n || !v.every((x) => typeof x === "number" && Number.isFinite(x))) {
      this.fail(where, `must be an array of ${n} numbers (got ${describe(v)})`);
      return undefined;
    }
    return [...v];
  }
}

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function describe(v: unknown): string {
  if (v === undefined) return "nothing";
  const s = JSON.stringify(v);
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize3(a: Vec3): Vec3 {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
}

function round(x: number): number {
  return Math.round(x * 1e4) / 1e4;
}
