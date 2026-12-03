// What the agent is told about Cocaide: short server instructions, and the
// full document reference as a resource. Each registry op (src/features)
// documents itself: its def's `reference` text is part of REFERENCE.

import { LIBRARY_SIZE_RULE, WELDMENT_RULE } from "../weldment/libraryTool";
import { TOOL_ISSUE_RULE } from "../ask/tools/specs";
import { DOC_DEFS } from "../features/docIndex";
import { examplesText, STRATEGY } from "./examples";

export const INSTRUCTIONS = `Cocaide is parametric CAD. The part is one JSON feature document (.cocaide.json); every tool reads or edits it.

How edits work:
- Each edit is a transaction: it is applied, the part is rebuilt, and it is kept only if no feature newly fails. Otherwise the result has ok:false and an error string, and the document is unchanged.
- Each kept edit makes a new revision. undo and redo step through them.
- writeScope (set by the host, shown by listFeatures) limits what you may change: a feature id lets you edit that feature, "<sketch>/*" that sketch's entities and constraints, "<sketch>/<entity>" one entity and its constraints, "+" lets you add features, "param:<name>" lets you set that parameter, "*" is everything. Features you add are yours to edit. A call outside the scope is rejected.

Start with partSummary (or listFeatures). The reference tool gives one section of the document reference at a time (reference() lists them; the resource cocaide://reference is all of it): read an op's section before you first use it. Faces and edges are chosen by selector queries (e.g. the largest planar face with normal +Z), never by index: take them from listFaces and listEdges, which give a selector for each one; facePlane gives a flat face's frame for sketches and holes.
Build with batch: a sketch (sketchProfile makes it fully defined), the feature made from it, its holes and patterns in one transaction, kept only if everything rebuilds; dryRun tries without keeping. For a whole part: plan first, build in batches, then verify with partSummary, measureBetween and screenshot.
Weldments: ${WELDMENT_RULE} ${LIBRARY_SIZE_RULE}
Tool problems: ${TOOL_ISSUE_RULE}
Units are millimetres. Numeric fields may be expressions over document parameters and sketch dimensions: "=plate_t * 2", "=sketch_1.width / 2 + 1in".`;

export const REFERENCE = `# Cocaide document reference

A document:
{
  "version": 1, "units": "mm", "name": "bracket",
  "parameters": { "plate_t": 6, "lip": "=sketch_1.width / 4" },   // optional named numbers or "=expressions"
  "material": { "name": "steel", "densityKgPerM3": 7850 },   // optional
  "properties": { "partNumber": "BR-1001", "description": "Base bracket" },   // optional: see "properties"
  "features": [ ...in build order... ]
}
Every feature has "id" (letters, digits, _; unique) and "op", and may have "suppressed": true.
Unknown fields are errors. Any numeric field may be "=expression".

### Expressions
"=<expression>" in any numeric field, a parameter's value, or a sketch dimension's value. They read:
  parameter names ("plate_t"), and sketch dimensions as <sketch id>.<dimension name> ("sketch_1.width", "sketch_1.d3").
  numbers, + - * / ( ), unary -, comparisons < <= > >= == != (1 or 0), && ||.
  functions: sqrt, abs, min, max, round, floor, ceil, pow, hypot, sin, cos, tan (degrees), asin, acos, atan, atan2
    (degrees), if(condition, then, else) (only the branch taken is worked out); constant pi.
  units on literals, converted to mm and degrees: mm cm m in ft, deg (or °) rad ("=1in + 3mm" is 28.4).
A name that goes round (a parameter reading a dimension that reads it) is refused, saying which names go round.

### Dimension names, driven dimensions
Every sketch dimension (a constraint with "value") has a name: its "name" field if set, else d<n>, n its place among
the sketch's dimensions (d1, d2 …, constraints without a value not counted). Expressions read it as "sketch_1.d2".
Once an expression reads a default name, the name is written into the dimension ("name": "d2") so deleting an earlier
dimension can't move it onto another. renameDimension renames one and every expression that read it; renaming a
sketch (its id) renames <old id>.<name> everywhere too.
"driven": true makes a dimension a reference (driven) one: never solved, never over-defining,
its value kept equal to what the geometry measures (so expressions can read it). Add a dimension that would
over-define the sketch as driven; setDriven turns one driving again only if the sketch stays solvable.

A part estimated from a photo also has "photo": the image it was read from, its "scale" (two points on the photo
and the real length between them, "confirmed" only when the user has checked it in the app) and "estimated" (the
parameters measured on the photo; null marks a guess the photo doesn't show). Those sizes are estimates, never
exact. exportSTEP and exportSTL refuse until the user confirms the scale and sets every guess; an agent cannot.

## sketch
{ "id": "sketch_1", "op": "sketch",
  "plane": { "type": "datum", "normal": [0,0,1], "origin": [0,0,0], "xDir": [1,0,0] (optional) },
  "entities": [ ... ], "constraints": [ ... ] (optional) }
Sketch x axis: xDir if given, else global X projected onto the plane (global Y when the normal is along X); y = normal x xDir.
Or give "yDir" (the sketch's up) instead of xDir: x = yDir x normal, so the sketch's +y is yDir. Not both.
With neither, the sketch's axes by normal: [0,0,1] x=+X y=+Y; [0,0,-1] x=+X y=-Y; [0,1,0] x=+X y=-Z (upside down:
a sketch y of +10 is 10 LOWER; give "yDir": [0,0,1]); [0,-1,0] x=+X y=+Z; [1,0,0] x=+Y y=+Z; [-1,0,0] x=+Y y=-Z.
A rebuild warns when a written-out plane's own up points down.
Or place it by reference, so it follows the model: "plane": { "type": "ref", "ref": <reference>, "offset": 5 (optional,
mm along the plane's normal), "flip": true (optional: turned over), "xDir": [1,0,0] (optional) }.
  On a face: { "type": "ref", "ref": { "face": { "type": "planar", "normal": [0,0,1], "pick": "largest" } } } - the
  plane of the face as it is when the sketch rebuilds (change an earlier extrude and the sketch moves with the face);
  its origin is the global origin projected onto the face, its x by the rule above, its normal the face's outward one.
  On a default plane: { "type": "ref", "ref": { "datum": "Top" } } (or "Front", "Right"), or a plane feature's id.
A sketch whose curves make no closed profile (an open chain, a path) still builds; a feature that needs a closed
profile (extrude, cut) then fails with the reason ("profile is open at [0, 0] (start of "l1")").
"shown": true / false (optional, view only): show or hide the sketch; left out, a sketch a later feature uses is hidden.
Entities (2D, in the sketch frame; "construction": true keeps one out of the profile):
  { "id": "r1", "type": "rect", "center": [0,0], "w": 80, "h": 40 }
  { "id": "c1", "type": "circle", "center": [0,0], "radius": 5 }
  { "id": "l1", "type": "line", "start": [0,0], "end": [10,0] }
  { "id": "a1", "type": "arc", "center": [0,0], "start": [5,0], "end": [0,5], "clockwise": false }
      (it runs counter-clockwise from start to end in the sketch's frame (x right, y up); "clockwise": true runs the other
      way. So the arc above is the quarter through [3.5,3.5]; from [0,5] to [5,0] the same quarter needs "clockwise": true,
      else it is the other three quarters. The short way is counter-clockwise when (start - center) x (end - center) > 0.)
  { "id": "s1", "type": "slot", "center1": [0,0], "center2": [20,0], "width": 6 }
  { "id": "p1", "type": "point", "at": [10,5] }     (a sketch point: a hole centre, a pattern place, an anchor; never profile)
  { "id": "el1", "type": "ellipse", "center": [0,0], "major": [30,0], "minor": 12 }
      (major: the end of the major semi-axis: its distance from center is the major radius, its direction the tilt;
      minor: the minor radius, square to it. Area exactly pi*a*b. With "startAngle": 0, "endAngle": 90 (both, degrees)
      it is a partial ellipse (an elliptical arc) running counter-clockwise between those parameter angles: the point at
      angle t is center + a*cos(t) along the major axis + minor*sin(t) along the minor axis (90 is the minor end))
  { "id": "sp1", "type": "spline", "points": [[0,0],[10,8],[25,5],[40,12]] }
      (a smooth curve (cubic, curvature continuous) through every point in order; "closed": true runs on from the last
      point back to the first smoothly (3 points at least) and makes a profile loop of its own. An open spline has
      natural ends unless "startTangent" / "endTangent" (degrees from the sketch x axis, the way it runs) set them;
      a "tangent" relation to a line, arc or circle at an end does that for you. Joined end to end with lines and arcs
      (coincident ends) it is part of a profile like any other curve.)
  { "id": "t1", "type": "text", "at": [0, 0], "text": "COCAIDE", "height": 8 }
      (text: its letters' outlines are profile loops, holes in letters (O, A, B) are holes: extrude it to emboss, cut it
      to engrave; volume = letter area x depth (the sketch packet's measurements give "letterArea"). "at" is where the
      first line's baseline starts ("align": "left", default), or its middle ("center") or end ("right"); "height" is
      the capital letters' height, mm; "angle" degrees about "at"; "bold", "italic"; "\n" starts a new line; "font"
      "sans" (the bundled open-licence sans serif). Point ref "t1.at"; { "type": "distance", "entity": "t1", "value": 8 }
      dimensions its height. "text": "=plate_t" writes a parameter's value.)
Closed loops become the profile; a loop inside another is a hole in it.
rect and slot are single entities kept for older documents: they can't be trimmed or partly dimensioned. Build new
outlines from lines and arcs with relations, as the app's tools do:
  corner rectangle: 4 lines, each corner "coincident" (l1.end with l2.start ...), l1 and l3 "horizontal", l2 and l4 "vertical";
  centre rectangle: that, plus 2 construction diagonals with their ends coincident with the corners and a point
    { "type": "midpoint", "point": "p1.at", "entity": "<diagonal>" } at the centre (put it on the origin with coincident);
  polygon: N equal lines (coincident ends, "equal" to the first) with their corners "pointOn" a construction circle;
  slot: 2 lines and 2 arcs joined by coincident ends, each line "tangent" to both arcs, the arcs "equal", their centres
    coincident with the ends of a construction centreline.
Constraints are the standard CAD sketch relations and dimensions. They are checked on rebuild (the stored geometry must satisfy them); addConstraint and setDimension re-solve the sketch so they hold. Point refs are "<entity>.<point>" (line start/end, arc start/end/center, circle and rect center, slot center1/center2, point at, ellipse center/major/minorEnd (and start/end on a partial ellipse), spline p0, p1, … one per point (its points[i])) or "origin".
Ellipses: dimension the radii as distances ({ "type": "distance", "points": ["el1.center", "el1.major"] } major,
["el1.center", "el1.minorEnd"] minor); "horizontal"/"vertical" level its major axis; "tangent" to a line; "concentric"
with a circle, arc or ellipse; "equal" with another ellipse (both radii); "pointOn" it. Splines: drag or dimension
their points (p0, p1, …), "pointOn" one, "tangent" at an end to a line, arc, circle or another spline's end.
Trim, extend, split and offset don't take ellipses or splines (they refuse them); mirror, move, rotate, scale, copy
and the patterns do.
Dimensions (mm; angles in degrees). Each may carry "name" and "driven": true (see Dimension names, driven dimensions).
  { "type": "distanceX" | "distanceY" | "distance", "entity": "r1", "value": 80 }   (or "points": ["l1.start","l1.end"])
  { "type": "distance", "point": "c1.center", "line": "l1", "value": 12 }   (square to the line, extended; "X"/"Y" are the sketch axes)
  { "type": "distance", "lines": ["l1", "l2"], "value": 12 }     (two parallel lines: l2's middle from l1, extended)
  { "type": "distance", "point": "l3.end", "line": "cl", "doubled": true, "value": 40 }   (a linear diameter: twice the
                                                                 distance to a centreline, shown Ø: a revolve profile's diameter)
  "condition": "min" | "max" on a distance, distanceX or distanceY whose point is a circle's or arc's "center": measured
    to its nearest (min) or farthest (max) side instead ("center", the default). In the sketcher: Shift-click the circle.
  { "type": "radius" | "diameter", "entity": "c1", "value": 5 }
  { "type": "arcLength", "entity": "a1", "value": 25 }          (along the arc)
  { "type": "angle", "entities": ["l1", "l2"], "value": 30 }     (between their directions, start to end; over 0, under 180;
                                                                 "supplement": true measures the other quadrant, 180 − that;
                                                                 "X" or "Y" as the second entity: the angle to a sketch axis)
Relations:
  { "type": "horizontal" | "vertical", "entity": "l1" }          (or "points": ["l1.end", "c1.center"]: level / above each other)
  { "type": "coincident", "points": ["l1.end", "l2.start"] }     ("origin" is the sketch origin)
  { "type": "pointOn", "point": "l2.end", "entity": "c1" }       (on a line extended, a circle or an arc)
  { "type": "midpoint", "point": "c1.center", "entity": "l1" }
  { "type": "parallel" | "perpendicular" | "collinear", "entities": ["l1", "l2"] }
  { "type": "tangent", "entities": ["l1", "a1"] }               (a line and a circle or arc, or two circles or arcs)
  { "type": "concentric", "entities": ["c1", "a1"] }
  { "type": "coradial", "entities": ["c1", "a1"] }               (concentric and the same radius, as one relation)
  { "type": "intersection", "point": "p1.at", "entities": ["l1", "l2"] }   (the point where two lines, extended, cross)
  { "type": "equal", "entities": ["c1", "c2"] }                  (two lines' lengths, or two radii)
  { "type": "symmetric", "points": ["l1.start", "l2.start"], "line": "l3" }
  { "type": "symmetric", "entities": ["l1", "l4"], "line": "l3" }   (two lines, two arcs, two circles or two splines that are each
                                                                 other's mirror images about l3 (or "X", "Y"): ends paired
                                                                 as they lie, centres and radii mirrored; Mirror makes these)
  { "type": "fix", "entity": "l1" }                              (or "point": "l1.end", or a point entity: held where it is)
  { "type": "offset", "entities": ["l1", "a1", "l2"], "offsets": ["l5", "a3", "l6"], "value": 3 }
      Offset Entities' one driving distance: each offsets[i] lies "value" mm from entities[i], on the side it is on now
      (a line parallel to its base; an arc or circle concentric, its radius "value" more or less). A base may be a point
      ref ("l1.end"): its offset is an arc centred there, of radius "value" (a round corner, an arc cap). Change the value
      (setDimension) and the whole offset moves; the offset pieces are joined to each other by coincident (and tangent,
      where an arc runs on smoothly) relations. Deleting an offset piece drops only its pair.
A relation that repeats or contradicts what the sketch already fixes is refused (a dimension: add it with "driven": true).
validate and the sketch status report an over-defined sketch with the smallest set of constraints that conflict.

### Sketch edits the app makes (do the same with addEntity / updateEntity / deleteEntity / addConstraint)
The sketcher's edit tools (Trim, Extend, Split, Fillet, Chamfer, Offset, Mirror, Linear and Circular pattern, Move,
Copy, Rotate, Scale, Explode, Check sketch) only ever write plain entities and the relations above:
  trim / split: a line or arc shortened (its end's relations dropped), a piece cut out of the middle leaves two, the
    second collinear with the first (an arc: coincident centres and equal); a trimmed circle becomes an arc; each new
    end coincident with the end it landed on, or pointOn the entity it landed on. A split line's length dimension
    becomes a "distance" between the outer ends of its two pieces.
  fillet: both lines (or arcs) shortened, an arc between them with coincident ends and tangent to both; one "radius"
    dimension, the other fillets made with it "equal" to the first. "Keep constrained corners" leaves a construction
    point at the old corner, pointOn both entities, carrying what was related or dimensioned to the corner.
  chamfer: a line across the corner, coincident with both shortened lines, two "distance" dimensions (or a distance and
    an "angle") from a construction point left at the old corner.
  linear pattern: copies "equal" to the seed (lines also parallel), on a chain of construction lines, collinear and
    "equal" to the first, whose "distance" is the spacing (and "horizontal"/"vertical" or an "angle" to "X").
  circular pattern: copies "equal" to the seed; construction spokes from the centre, "equal"; equal construction chords
    between neighbouring places; one "angle" dimension between the first two spokes (as the relation reads it, 0-180°;
    "collinear" spokes for two places half a turn apart).
  explode: a rect becomes 4 lines (corner rectangle relations); a slot 2 lines, 2 arcs and a construction centreline.
A profile must be clean to extrude: no open ends, no ends that nearly meet, no crossings or overlaps, no zero-length or
doubled entities (the sketcher's Check sketch lists these and fixes the simple ones).

### The sketch axes, and references to the model (dimension to model edges; they follow the model)
Every sketch has two axis lines, "X" and "Y" (through its origin along its x and y), usable wherever a line id is, as
"origin" is a point: { "type": "distance", "point": "c1.center", "line": "Y", "value": 20 }, { "type": "angle",
"entities": ["l1", "X"], "value": 30 }, parallel, perpendicular, collinear, tangent, pointOn, symmetric "line". Not as an
entity with a length or ends of its own (no "X.start", no length, equal or fix); no entity may be called X or Y.
A line, circle, arc or point entity may carry "ref": a reference to the model. Such an entity is reference geometry:
the model's edge, axis or point projected into the sketch plane as the part stands at the sketch's place in history,
projected again on every rebuild. Its numbers are the projection's (write any; the rebuild replaces them) and the
solver holds them, so every relation and dimension to it follows the model: dimension a circle 12 mm from a model edge,
change the plate's width, and the circle (and the hole cut from it) moves with the edge. A reference is construction
(never profile) unless it says "construction": false (Convert Entities: the model's outline copied in as profile).
  line:   "ref": { "edge": <edge selector> }  - a straight edge (or a circular one seen edge-on, as the line it looks like)
          "ref": { "datum": "Z" }  (or "X", "Y", an axis feature's id) - an axis, drawn long enough to cross the part
          "ref": { "face": <cylindrical face selector> }  - a round face's axis (a hole's or a tube's centre line), drawn the same
  circle: "ref": { "edge": <selector of a whole circular edge> }  - its plane must face the sketch
  arc:    "ref": { "edge": <selector of a part-circle edge> }
  point:  "ref": { "edge": <selector>, "at": "start" | "end" | "mid" | "center" }, { "datum": "Origin" }, a point feature
An intersection curve: where a face of the model cuts the sketch plane, as a line, circle, arc or spline entity with
"ref": { "face": <face selector>, "section": [x, y] } (the piece of that cut nearest [x, y] in the sketch); the rebuild
cuts the face again, so it follows the model; profile geometry with "construction": false. A flat face cuts as a line,
a cylinder square to the plane as a circle or arc, along it as lines; anything else as a spline (its points spread
along the cut).
Another (earlier) sketch's entity is referenced the same way, by { "sketch": <its id>, "entity": <its entity id> }: it is
projected from that sketch as the rebuild solved it, so this sketch follows that one when it changes.
  line:   "ref": { "sketch": "sk_base", "entity": "l2" }  - a line of it (or a circle or arc of it seen edge-on)
  circle: "ref": { "sketch": "sk_base", "entity": "c1" }  - a circle of a sketch in a parallel plane; arc likewise
  point:  "ref": { "sketch": "sk_base", "entity": "l2", "at": "end" }  - "start" | "end" | "mid" of a line or arc,
          "center" of a circle or arc (a circle or arc alone is its centre), or a point entity alone
A tilted circle (an ellipse in the sketch) or a freeform edge can't be referenced; the rebuild says so. A reference that
no longer finds its edge fails the sketch, naming the entity: re-pick its selector, or delete it. A reference can't be
fixed or dragged. Edge selectors are the ones fillet uses; pick them with the measure tool first. The sketch's frame is
the face's: for a sketch on the top face of a part on Top, sketch x and y are world x and y.
Worked example: a hole 12 mm in from the right-hand edge of a plate's top face, on the plate's centre line, Ø6 through:
{ "id": "sk_hole", "op": "sketch", "plane": { "type": "ref", "ref": { "face": { "type": "planar", "normal": [0,0,1], "pick": "largest" } } },
  "entities": [
    { "id": "e1", "type": "line", "start": [40,-20], "end": [40,20], "ref": { "edge": { "type": "edge", "between": [
        { "type": "planar", "normal": [0,0,1], "pick": "largest" }, { "type": "planar", "normal": [1,0,0], "pick": "largest" } ], "pick": "all" } } },
    { "id": "c1", "type": "circle", "center": [28,0], "radius": 3 } ],
  "constraints": [
    { "type": "distance", "point": "c1.center", "line": "e1", "value": 12 },
    { "type": "distance", "point": "c1.center", "line": "X", "value": 0 },
    { "type": "diameter", "entity": "c1", "value": 6 } ] }
{ "id": "cut_1", "op": "cut", "sketch": "sk_hole", "extent": "throughAll", "direction": [0,0,-1] }
The sketch is fully defined: the reference counts no degrees of freedom. The context packet lists a sketch's reference
entities with what each references ("reference": ...).

## extrude / cut
{ "id": "ext_1", "op": "extrude", "sketch": "sketch_1", "distance": 6, "direction": [0,0,1] }
"cut" removes material with the same fields. direction defaults to the sketch normal (reverse: its negative).
In DESIGN's operation terms: extrude = "add" (or "new" with newBody), extrude with "intersect": true = "intersect",
cut = "remove" (from "bodies", default every body it reaches).
End condition, "extent" (what else each needs; anything it does not need is an error):
  "blind" (default, "distance") | "midplane" ("distance" in all, half each way) | "throughAll" | "throughAllBoth" |
  "upToNext" (a boss stops at the material it meets; a cut where the material ends) |
  "upToFace" ("upTo": { "face": <selector> } a flat or curved face, or { "datum": "Top" | "<plane feature>" }) |
  "upToVertex" ("upTo": a point: { "edge": <selector>, "at": "end" }, { "datum": "<point feature>" }, { "point": [x,y,z] };
               it ends on the plane through it parallel to the sketch) |
  "offsetFromFace" ("upTo" a flat face or plane, "offset" mm short of it toward the sketch; negative: past it).
  A flat face counts as its whole plane, so a slanted face gives a slanted end. A curved face must cover the profile.
{ "id": "boss", "op": "extrude", "sketch": "sk", "extent": "upToFace", "upTo": { "face": { "type": "planar", "normal": [0,0,-1], "pick": "largest", "body": "lid" } } }
{ "id": "pocket", "op": "cut", "sketch": "sk2", "extent": "offsetFromFace", "upTo": { "datum": "floor" }, "offset": 2 }
Second direction: "direction2": { "extent": "blind" | "throughAll" | "upToNext" | "upToFace" | "upToVertex" | "offsetFromFace",
  "distance"?, "upTo"?, "offset"?, "draft"? } goes the other way from the start with its own end (not with midplane or
  throughAllBoth): { ..., "distance": 5, "direction2": { "extent": "blind", "distance": 3 } } spans 3 below to 5 above.
Start: "startOffset": 4 (mm along the sketch normal; negative: behind) or "from": a plane, flat face or point
  ({ "datum": "<plane>" }, { "face": <selector> }, { "point": [0,0,12] }); not both.
Draft: "draft": { "angle": 5, "outward"?: true } tapers the sides (degrees, under 90; inward unless outward; midplane:
  both halves from the middle). Per direction: "direction2": { ..., "draft": { "angle": 3 } }. A 20x20 blind 10 with
  5° inward draft is a frustum: top side 20 - 2*10*tan5° = 18.25.
Thin: "thin": { "thickness": 2, "side"?: "outside" (default) | "inside" | "mid" } thickens the sketch's lines into a wall
  first. An open sketch (a chain of lines and arcs) may be used: an open L makes an L-shaped wall (outside = its convex
  side); a closed loop makes a tube (outside: the wall is outside the loop). No draft with thin.
Regions: "regions": [[x, y], ...] (points in sketch coordinates) uses only the closed regions those points lie in (the
  innermost loop around each, less the loops in it), so one sketch drives several features: a plate sketch with a
  circle in it extrudes the ring with [[x in the ring]] and the disc with [[the circle centre]]. Default: every region.
extrude "intersect": true keeps only where the extrusion and the body ("body", default main) overlap.
cut "flipSide": true removes what lies outside the profile instead (keeps what is inside it).
Measurements in the packet: extent, distance, offset, startOffset, draftAngle, thickness and direction2.

## hole (the Hole Wizard)
{ "id": "hole_1", "op": "hole", "face": <face selector>, "center": [30,0], "size": "M6", "kind": "counterbore", "depth": "through" }
Drilled into a planar face against its outward normal. center is in that face's plane frame: origin = the global origin projected onto the plane, axes by the sketch rule above (for a +Z face: x = global X, y = global Y).
Where (exactly one): "center": [x, y] (one hole); "centers": [[x, y], ...] (several holes, one feature, one callout);
  "points": "<sketch id>" (a hole at every point entity of that sketch, as the rebuild solves it: move the points and
  the holes follow). With "face" the points are dropped onto the face along its normal (the sketch must be parallel
  to it: sketch them on the face); without "face" the holes start on the sketch's own plane, drilled against its normal.
What: "size": "M3" | "M4" | "M5" | "M6" | "M8" | "M10" | "M12" | "M14" | "M16" | "M20" | "M24" (ISO metric screws) with
  "kind": "simple" | "counterbore" | "countersink" | "tapped" (default: what its fields say, else simple) and
  "fit": "close" | "normal" | "loose" (ISO 273 clearance, default normal; not for tapped). The size gives the numbers:
    clearance Ø (M6: close 6.4, normal 6.6, loose 7), counterbore for an ISO 4762 socket head cap screw (M6: Ø11 x 6.5
    deep), countersink for an ISO 10642 countersunk screw at 90° (M6: Ø13.7; none for M24), tap drill (M6: 5, M8: 6.8,
    M10: 8.5, M12: 10.2) and coarse pitch (M6: 1, M8: 1.25).
  Any number the hole gives itself wins over the table: "diameter", "counterbore": { "diameter"?, "depth"? },
  "countersink": { "diameter"?, "angle"? }, "thread": { "pitch"?, "depth"? } (tapped: a fine pitch, the thread depth).
  Without a size the hole gives "diameter" (and a whole counterbore or countersink) itself, as older documents do.
Tapped: { ..., "size": "M8", "kind": "tapped", "depth": 15 } bores the tap drill (Ø6.8) 15 deep; the thread is cosmetic,
  recorded for drawings: major diameter, pitch, class 6H, depth (default: the drill depth less 3 pitches, 11.25 here;
  through when the hole is). A drawing calls it out "M8×1.25 - 6H ⌴11.25" with "Ø6.8 ⌴15" under it.
depth: a number (blind, mm), "through" (through all) or "upToNext" (through the first wall it meets, stopping in
  the gap behind it). "bodies": ["base"] drills only those bodies.
Validated, a hole always holds the numbers it is cut with (diameter, counterbore, countersink, thread).
{ "id": "hole_2", "op": "hole", "face": <face selector>, "points": "sk_pts", "size": "M8", "kind": "tapped", "depth": 15 }

## fillet / chamfer
{ "id": "fillet_1", "op": "fillet", "edges": <edge selector or list of them>, "radius": 2 }
{ "id": "chamfer_1", "op": "chamfer", "edges": <edge selector or list>, "distance": 1 }
Which edges (any mix, at least one): "edges" (selectors), "faces": [<face selector>, ...] (every edge of those faces),
"features": ["boss_1"] (every edge of the faces that feature made: its sides, its top and where it meets the part).
Tangent edges are followed (OCCT default). A failure names the edge: "edge 3 (straight, +Z, length 6, at [10, 10, 3]): radius 4 is
too large for the 3 mm face beside it".
Variable fillet: "radius2": 4 with "radius": 2 varies the radius linearly from 2 at each edge's start to 4 at its end.
Radius sets: "sets": [{ "edges" | "faces" | "features", "radius", "radius2"? }, ...] give other edges radii of their own
in the same fillet; the feature's own edges and radius may then be left out:
{ "id": "fillet_2", "op": "fillet", "faces": [{ "type": "planar", "normal": [0,0,1], "pick": "largest" }], "radius": 1,
  "sets": [{ "edges": { "type": "edge", "direction": [0,0,1], "pick": "all" }, "radius": 3 }] }
Chamfer kinds: equal ("distance" on both faces), two distances ("distance" and "distance2"), or distance-angle
("distance" on one face, "angle" degrees from it, under 90; the other leg is distance*tan(angle)). The face that takes
"distance" is the one facing most up (+Z, then +Y, then +X); "flip": true swaps the faces (only with distance2 or angle):
{ "id": "chamfer_2", "op": "chamfer", "edges": <selector>, "distance": 2, "distance2": 1, "flip": true }
{ "id": "chamfer_3", "op": "chamfer", "edges": <selector>, "distance": 2, "angle": 30 }

## linearPattern / circularPattern (repeat earlier extrudes, cuts, holes, members, revolves ...)
{ "id": "pat_1", "op": "linearPattern", "feature": "hole_1", "direction": [-1,0,0], "spacing": 60, "count": 2,
  "direction2": [0,1,0], "spacing2": 20, "count2": 2 (optional grid) }
{ "id": "pat_2", "op": "circularPattern", "feature": "hole_1", "axis": { "origin": [0,0,0], "direction": [0,0,1] }, "count": 6, "angle": 360 }
count (and count2) include the original.
Seeds: "feature": "hole_1" (one) or "features": ["boss_1", "hole_1"] (several, each repeated the same way, in order).
Instance numbers: 1 is the original. Linear: along the first direction 1 ... count, then the next row: instance i
  along direction 1 and j along direction 2 (counting from 0) is number 1 + i + j * count. Circular: 1, 2, 3 ...
  turning about the axis. "skip": [3, 5] leaves those instances out (never 1; at least one copy must be left).
  A copy of a feature that starts a body is a new body <body>_<instance number> (a skipped one is not made).
Linear direction from the model instead of written out: "along": <reference> (a straight edge or an axis: its
  direction; a flat face or a plane: its normal), so it follows the model; "reverse": true turns it round. The second
  direction likewise: "along2", "reverse2" (instead of "direction2").
  { "id": "pat_3", "op": "linearPattern", "features": ["boss_1", "hole_1"], "along": { "edge": <edge selector> }, "spacing": 25, "count": 4, "skip": [3] }
Circular axis by reference: "axis": { "ref": <reference> } (a straight or round edge, an axis feature, "X"/"Y"/"Z", a
  cylindrical face's axis). "angle": the angle the pattern spans (default 360), instances equally spaced: a full turn
  spaces them angle/count apart, a part turn angle/(count - 1) so the last lands on the end ("angle": 180, "count": 3:
  0°, 90°, 180°). They turn right-handed about the axis direction; "reverse": true turns them the other way.
  { "id": "pat_4", "op": "circularPattern", "feature": "hole_1", "axis": { "ref": { "face": { "type": "cylindrical", "radius": 20 } } }, "count": 3, "angle": 180 }
Every copy is the seed as it is: there is no instance-number variable for expressions (no per-instance sizes).

## bodies (one part, many named solids)
An extrude adds to the body "main" unless it says otherwise: "newBody": "upright" starts a body, "body": "upright" adds to one.
A name that doesn't exist is an error. A cut or hole takes "bodies": ["base"] to cut only those (each must lose material);
without it, it cuts every body it reaches. Face and edge selectors take "body": "base" to look in one body only.
A pattern of a feature that starts a body makes new bodies: upright_2, upright_3, ...
{ "id": "combine_1", "op": "combine", "operation": "add" | "subtract" | "common", "target": "base", "tools": ["upright"] }
joins the tool bodies into the target (they are used up).
Measurements list each body (name, volume, size) and every pair that overlaps ("interference", in mm³).
STEP exports each body as a solid of its name.

## member (a straight weldment member)
{ "id": "rail", "op": "member", "profile": "SHS", "size": "SHS 40x40x3", "from": [0,0,0], "to": [1000,0,0], "rotation": 0 (optional, degrees about the line) }
sweeps one size of a profile in the part's "profiles" along the line. Each member is its own body, named by its id
(or "newBody"). A horizontal member is upright: the profile's y is up (+Z); a vertical one has its y along +Y.
The profile's anchor ("centroid" or the sketch "origin") sits on the line. Measurements list each member's
designation, length and mass. A part's "profiles" are copies of section-library entries:
"profiles": { "SHS": { "name": "SHS", "entities": [...], "constraints": [...], "parameters": { "b": 40, "t": 3 },
  "sizes": [{ "designation": "SHS 40x40x3", "values": { "b": 40, "t": 3 } }], "anchor": "centroid", "tags": ["hollow"],
  "library": { "id": "...", "version": 1 } } }
Use the part's profiles and sizes as they are; never invent one. addLibraryProfile({ query: "SHS", sizes?: ["40x40x3"], extraSizes? }) copies a
catalogue section from the standard section library into the part. If the part has no profile for a member, add one with addLibraryProfile. If the size the user asked for is not in the catalogue, do NOT substitute or create one on your own: change nothing, and ask the user whether to create that exact size as a non-catalogue size or use one of the nearest catalogue sizes (name them; the tool error lists them). Only after they answer, add it (extraSizes) or use their choice.

## frames: nodes, joints, end caps, gussets, welds
"nodes": { "A": [0, 0, "=frame_h"], "B": ["=frame_w", 0, "=frame_h"] } at the top of the document: named points,
coordinates numbers or "=expressions". A member's "from"/"to" can name a node ("from": "A"); it moves with it.
A node can follow a point of a layout sketch instead: "A": { "sketch": "layout", "point": "l1.end" }, or { "sketch",
"point": "l1", "t": 0.25 } a quarter along a line (a line's start,
end or mid, an arc's or circle's center, a point's at; the sketch on a plane or a face).
Editing the sketch then moves the members and joints on it. membersFromSketch does it all from a sketch's lines:
a member per line, shared nodes that follow the sketch, and the corners mitred or butted.
"align": [ax, ay] on a member puts its line on the section's envelope ([-1..1, -1..1], seen from the "to" end,
x across, y up): a frame whose nodes are its outside corners has its members aligned to the outside.
"offset": [ox, oy] moves the section off its line by that many mm along the same x and y (after align; =expressions
too): a purlin on a line at the rafters' eave point sits on their top with "align": [0, -1], "offset": [0, <rafter depth>].
"cutStart" / "cutEnd": { "to": <plane or flat face>, "offset"? } cut a member's from / to end on a plane ({ "datum": "Top" },
a plane feature) or a flat face of a body made before it ({ "face": <selector> }): it is built on until its whole section
reaches the plane and cut there (a stringer's foot level on the floor, its head plumb against a trimmer, a rafter's
seat on a raked plate); "offset" moves the plane toward the member (a gap from a floor; from the Top plane up to a head height). A joint at that end leaves it to the cut unless the joint lists the member.
{ "id": "corner_A", "op": "joint", "node": "A", "type": "mitre", "members": ["DA", "AB"], "gap": 0 }
{ "id": "foot_A", "op": "joint", "node": "E", "type": "butt", "through": "EA" }
{ "id": "corner_C", "op": "joint", "node": "C", "type": "butt", "through": "rail_x", "order": ["rail_x", "rail_y", "post_3"] }
  "order" (butt): the arrangement order, "through" first; each member after it is trimmed to every member before it.
  mitre: cuts the two members on the plane halving their angle. butt: "through" runs through (extended, square,
  to cover the others if it ends there). Every other member that ends at the node stops at the joint's members'
  faces. One joint a node; it comes after its members. It fails if its members still overlap.
{ "id": "cap_1", "op": "endCap", "member": "EA", "end": "start" | "end", "thickness": 3 }  a plate on a square end
{ "id": "gusset_1", "op": "gusset", "node": "A", "members": ["EA", "AB"], "size": 100, "thickness": 6, "chamfer": 10 }
  a triangular plate in the inside corner, centred on the members' depth; "align": "bottom" sits it flush with their
  undersides (a board resting on it then sits inside the frame), "top" flush with their tops; "offset" (mm) moves it
  further up (negative: down). Up is world +Z for a flat corner. End caps and gussets are bodies of their own.
{ "id": "endPlate_1", "op": "endPlate", "joint": "knee", "margin": 30, "holes": { "diameter": 22, "gauge": 100, "rows": [40, 140] } }
  a bolted plate in a mitre joint (a portal's knee or apex): on the mitre plane, as thick as the joint's "gap" (give
  the joint a gap, e.g. 20, so the members stop either side), the sections projected onto it plus "margin" all round
  ("marginTop" at the top edge: 0 keeps it flush with the rafter's top, clear of a purlin); patterns and mirrors repeat it;
  "holes": a pair "gauge" apart across the plate at each of "rows" (mm from its top edge); "pair": true makes it two plates
  half the gap each, one welded to each member, bolted face to face. A body of its own.
"welds": [{ "id": "w1", "between": ["EA", "AB"], "type": "fillet" | "butt" | "plug", "size": 3, "length": 160,
  "allRound": true, "note": "" }]: the weld table, notes only (setWeld). "length" (mm) may be left out when it isn't known or the weld is all round. Measurements list each member's length
(long point to long point) and end angles (0 square, 45 mitre), read from its trimmed body, and the cut list
groups alike members.

## multibody tools
{ "id": "mirror_1", "op": "mirror", "plane": { "type": "datum", "normal": [1,0,0], "origin": ["=frame_w / 2",0,0] }, "feature": "hole_1" }
  mirrors one earlier extrude, cut, hole or member like a pattern does: a cut cuts the same bodies, an extrude adds
  to the same body, one that starts a body (or a member) makes a new body "<body>_mirror" (or "newBody").
  "features": ["boss_1", "hole_1"] mirrors several, each the same way (each that starts a body makes <body>_mirror;
  "newBody" only when exactly one does).
  The plane by reference follows the model: "plane": { "type": "ref", "ref": { "face": <planar face selector> } } (a
  flat face of the part, e.g. the side face to mirror about), { "datum": "Right" } or a plane feature's id.
{ "id": "mirror_2", "op": "mirror", "plane": {...}, "bodies": ["leg_a", "leg_d"], "merge": false }
  mirrors whole bodies as they are here, each into a new body "<name>_mirror"; "merge": true fuses each mirror
  image into its own body (it must touch it).
{ "id": "split_1", "op": "split", "body": "base", "plane": {...}, "newBody": "base_left" }
  cuts a body in two: the piece the normal points to is newBody (default "<body>_split"); one piece each side.
  Or "sketch": "<sketch id>" instead of "plane": its closed profile runs through the body both ways, and what is
  inside is the cut-off piece (newBody). "flip": true swaps the sides. "keep": "piece" | "rest" keeps only the
  cut-off piece or only the rest, as "body" (no new body: a trim); default "both".
{ "id": "move_1", "op": "move", "bodies": ["upright"], "rotate": { "axis": { "origin": [0,0,0], "direction": [0,0,1] }, "angle": 90 },
  "translate": [0, 50, 0], "copy": true, "newBody": "upright_2" }  turns, then moves; with copy the copies are new
  bodies "<name>_copy" (or newBody for one).
{ "id": "keep_1", "op": "deleteBody", "bodies": ["scrap"] } or { ..., "keep": ["base"] }  deletes bodies, or all but these.
A member mirrored, patterned, moved, copied or split stays a member: the cut list measures it along its own line,
under its body's name.
"bodyMaterials": { "upright": { "name": "aluminium 6061", "densityKgPerM3": 2700 } } at the top of the document
gives a body its own material (setBodyMaterial); its mass and the part's follow.

## appearance (how it looks: never geometry)
An appearance is { "color": "#rrggbb", "opacity"?: 0.1-1 (1, opaque, by default), "finish"?: "matte" | "satin"
(the default) | "gloss" | "metallic" }. It goes on the part ("appearance" at the top), a body ("bodyAppearances":
{ "lug": {...} }), the faces a feature makes (its "appearance": a hole's walls, a fillet; a member's on its own body),
a material ("material": { ..., "appearance": {...} }) and an assembly component (its "appearance"). A face shows the
most particular one: its feature's, its body's, its body's material's, the part's, the part's material's, else the
viewport's default (a colour per body). setAppearance sets or clears any of them; the viewport shows them and STEP
files carry them (each body's colour, coloured faces, opacity). The rebuild, the mass and drawings never read them.

## assembly (parts put together and mated: the Assembly tab)
The document can hold an assembly beside the part: components (this part, "self", or parts the file carries — from
an example, a .cocaide.json, or a STEP file, whose faces are mateable like any), each placed by "at" [x, y, z] mm and
"rotation" [rx, ry, rz] degrees (turned about X, then Y, then Z, then moved), and mates between their faces, edges
or default planes and axes. The first component is fixed at the origin; mates move the others (never a fixed one).
The assembly never changes the part.
A carried part can instead be a mesh: a .glb model (furniture made elsewhere), drawn with its texture, picked,
hidden, measured point to point and moved in VR like any component, but with no features, faces to mate or solid
(left out of STEP export, interference and drawings): { "version": 1, "units": "mm", "name": "Sofa", "features": [],
"mesh": { "glb": "<the .glb, base64>" | "url": "https://...", "scale"?: 1.6 } }. glTF is Y up in metres: it is drawn
Z up in mm, "scale" times, the middle of its underside on the part's origin; place it with the component's "at" and
"rotation". The Assembly tab's Insert > From a file takes a .glb; its properties set its real size.
Assembling, step by step:
1. insertComponent each part ({ "part": "self" }, { "part": { "example": "flange" } }, { "part": { "file": "pin.step" } });
   a second copy of a part: insertComponent with the part key the assembly carries.
2. suggestMates(a, b) for two components: a boss or pin into a hole of its size, bolt holes in line, big faces
   flush — each suggestion lists its addMate calls. Or mateFeatures(component) for every flat face, hole and boss
   with the ref a mate takes, in the assembly's coordinates.
3. addMate { type, a, b, value?, aligned?, opposed?, flip? }: "concentric" for a pin in a hole, then "coincident" for the
   face it sits on (facing; "aligned": true when the faces should point the same way, e.g. two tops level); "distance",
   "parallel", "perpendicular", "angle", "tangent" (a round face on a flat one, two round faces touching). Which way
   round: parallel, concentric and axes in line take "aligned" (the same direction) or "opposed" (opposite; neither:
   either way); "flip" puts a distance on the other side of the first face, a tangent on the flat face's other side
   or one round face inside the other; an angle the other way is 180 − value. "lock" holds two parts together as they
   are now (a and b any face of each). A limit: "min" and "max" on a distance or angle (it holds anywhere between).
   "lockRotation": true on a concentric stops it spinning. A mate that can't hold is refused with the reason.
4. checkAssembly: mates that don't hold, components held by nothing, what each can still do (a pin in a hole can
   still turn about its axis — fine — but a plate that can still slide needs another mate), and overlaps.
5. A bolt or pin in one hole: copyToHoles { "id" } copies it into every other free hole of that size on that part,
   each with the same mates (a bolt circle filled in one go).
   boltHoles { "id", "head"?: "near" | "far", "size"? } puts a bolt, washer and nut through each free hole of a
   component, with no bolt modelled first: each hole is followed through the holes it lines up with (and the material
   along its axis) for the grip. The bolt is the size the hole clears (Ø22 → M20) and the shortest stock length; the
   head goes on that component's side unless "far". The bolts join its patterns and mirrors. The reply lists each bolt
   (size, grip, what it passes through) and warns of material with no hole on an axis (drill it).
6. explodeAssembly {} works out the exploded view from the mates (or give "steps"); exportAssemblySTEP when it is right.

Drawing the assembly: a model view with "source": "assembly" draws the assembly (each component a body named by its
id; "bodies" picks some), "exploded": true draws it exploded with explode lines (thin chain lines); views projected
from it show the same. A "bom" table on a sheet with an assembly view lists the assembly's parts (item, qty, part,
description, material, mass), and a balloon { "type": "balloon", "view", "body": "<component id>" } reads its item.
{ "id": "ex", "look": "iso", "source": "assembly", "exploded": true, "display": "shadedEdges" }
A drawing pack for fabrication: the assembly's sheets first in this document's drawing (moveSheet), drawPart for each
part the assembly carries (its drawing kept with it; give a "drawing" to replace it), then exportDrawingPack writes one
PDF of them all, numbered as one set (SHEET 3 OF 12). Give each part properties.partNumber and description: the parts
list and the part's title block show them.
{ "id": "c1", "type": "concentric", "a": { "component": "plate-1", "face": { "type": "cylindrical", "radius": 3.3,
  "pick": "nearest", "near": [30, 0, 3] } }, "b": { "component": "pin-1", "face": { "type": "cylindrical", "radius": 3,
  "pick": "largest" } } }
Selectors in a mate are on the component's own part (its own coordinates), as features use them: take them from
mateFeatures, which gives them ready made.

## drawing (sheets of views, measured on the rebuild)
"drawing": { "sheets": [{ "id": "sheet1", "name": "Sheet 1" (optional),
    "format": { "size": "A4".."A0" | "ANSI A".."ANSI E", "orientation": "landscape" | "portrait", "template": "iso" | "ansi" | "minimal" | "classic",
      title-block fields (text, optional; may link properties $PRP:"partNumber", $PRPMODEL:"mass", $PRPSHEET:"scale"): "title", "subtitle", "number",
      "revision", "drawnBy", "date", "checkedBy", "checkedDate", "approvedBy", "approvedDate", "company", "material", "finish", "mass" },
    "scale": "1:10" (optional: else the largest standard scale at which the views, laid out as if none had been moved, fit; New drawing and fitViews store it, and moving a view never changes it), "projection": "third" | "first", "views": [...], "annotations": [...], "tables": [...] (see cutList),
    "manual"?: true (the user drafts this sheet by hand: nothing is laid out for them. Give every new view an "at" and every new annotation its place ("at", a dimension's "offset"), never move what is there unless asked, and don't call fitViews: it refuses) }],
  "standard": "ISO" | "ASME", "units": "mm" | "in", "generalTolerance": "ISO 2768-mK", "properties": { "company": "Acme" },
  "revisions": [{ "rev": "A", "description": "First issue", "date": "2026-11-04", "by": "JS", "approved": "", "zone": "C3" }] }
A Phase L drawing ({ sheet, views, annotations }) is read as one sheet in the classic template. Ids are unique across sheets.
Views (kind, default "model"; every view may have at, scale, display "visible" | "hidden" | "removed" | "shaded" | "shadedEdges",
tangent "visible" | "phantom" | "removed", threads (cosmetic, default true), breaks [{ axis "x" | "y", from, to, gap?, style? }]
(view mm; dimensions still read true), crop (closed outline), brokenOut [{ profile, depth }], bodies [names], showLabel, showScale, rotation (degrees counter-clockwise on the sheet; its dimensions turn with it, notes stay upright)):
  { "id": "front", "look": "front" | "back" | "top" | "bottom" | "left" | "right" | "iso" | "dimetric" | "trimetric" }  or "orientation": { "eye": [x, y, z], "up"?: [..] }
  { "id": "top", "kind": "projected", "parent": "front", "direction": "up" | "down" | "left" | "right" | "upLeft" ... }  lined up with its parent
    (a projected or section view with "free": true is placed on its own, its alignment broken; any view with "locked": true keeps its place in the editor)
  { "id": "A", "kind": "section", "parent": "top", "line": [[x, y], [x, y], ...] (on the parent, view mm; offset lines turn at right angles),
    "half"?, "aligned"? (three points), "flip"?, "depth"?, "showBehind"?, "hatch"?: { "pattern", "angle", "spacing" }, "label"? }
    the viewer stands left of the line's first segment (flip: right); hatch by each body's material, each body its own angle
  { "id": "B", "kind": "detail", "parent": "front", "circle": { "at": [x, y], "r": 8 } or "profile": [...], "scale"? (default twice the parent's), "style"? }
  { "id": "C", "kind": "auxiliary", "parent": "front", "edge": "front:e<edge>" }  square to a straight edge of the parent
Annotations (on their view's sheet):
    { "id": "d1", "type": "dimension", "view": "front", "from": "@left", "to": "@right", "direction": "horizontal" | "vertical" | "aligned" (optional), "offset": 10 (optional, sheet mm; the sign picks the side) },
    { "id": "d2", "type": "dimension", "view": "front", "member": "leg_a" }   its cut length, where it lies flat in the view
    { "id": "h1", "type": "hole", "view": "top", "hole": "hole_1" }          "4× Ø6.6 THRU", where the hole shows as a circle
    { "id": "b1", "type": "balloon", "view": "iso", "member": "rail_front" } its cut list item number
    { "id": "w1s", "type": "weld", "view": "front", "weld": "w1" }           the weld table's weld, as a symbol
    { "id": "cut_list", "type": "table", "table": "cutList" | "welds" }     (Phase L; sheet tables are setTable's)
    { "id": "n1", "type": "note", "text": "Deburr all edges", "at": [30, 30] }
    { "id": "c1", "type": "centerMark", "view": "top", "at": "top:ehole_1/c1" }   a circle's centre mark (New drawing adds them)
    { "id": "c2", "type": "centerline", "view": "right", "between": ["right:ehole_1/s0a", "right:ehole_1/s0b"] }
GeoRefs (what annotations attach to; the geoRefs tool and the view packet list them): "<view>:e<edge>" an edge, "<view>:v<edge>.0" or
".1" its ends, "<view>:c<edge>" a circle's or arc's centre, "<view>:m<edge>" a midpoint, "<view>:q<edge>.0".."3" a quadrant. An edge
key is the feature that made it, a letter (l line, c circle or arc, o other, s a round face's side a/b) and its number: "ext_1/l3".
Keys follow the model, so they survive rebuilds that leave that feature's edges alone.
A dimension point is a node ("A"), a member end ("leg_a.start" / ".end"), a hole feature ("hole_1"), a side of the
view ("@left", "@right" for horizontal dimensions; "@bottom", "@top" for vertical), or a GeoRef point of its view (every kind of
annotation, tolerances, fits, GD&T and symbols: the "annotations" section). Dimensions
are never in a view at an angle (iso). What every annotation reads is measured; none takes a value. The drawing never blocks
the part: an annotation whose member, node, hole, weld or edge is gone is a drawing problem (the drawing's checks), not an error.

## annotations (every kind on a drawing: dimensions, tolerances and fits, GD&T, datums, surface texture, welds, notes)
Add, replace or remove with setAnnotation(id, annotation | null); change some fields with editAnnotation(id, patch) (null removes a field).
Places ("at") of an annotation in a view are sheet mm from the view's centre (they move with it); a note, text, line, sketch or
revision cloud without a view is in sheet mm from the lower left corner. Leave "at" out and the sheet places it: outside the view,
near what it points at, its text over nothing else, its leader crossing as little as can be. Text may hold **bold**, *italic*,
__underline__, linked properties ($PRP:"partNumber", $PRPMODEL:"mass", $PRPSHEET:"scale") and symbol tokens: <MOD-DIAM> Ø, <MOD-DEG> °,
<MOD-PM> ±, <MOD-SQUARE> □, <MOD-MMC> Ⓜ, <MOD-LMC> Ⓛ, <MOD-PROJ> Ⓟ, <MOD-FREE> Ⓕ, <MOD-TANG> Ⓣ, <MOD-UNEQ> Ⓤ, <MOD-ARC> ⌒, <MOD-TAPER>,
<MOD-SLOPE>, <MOD-CL> ℄, <HOLE-DEPTH> ↧, <HOLE-CBORE> ⌴, <HOLE-CSK> ⌵, <GDT-POS> ⌖, <GDT-FLAT>, <GDT-PERP> ... (drawn as lines on every export).
Dimensions ("kind", default "linear"; every value is measured; precision = decimals, the drawing's "precision" by default):
  { "type": "dimension", "view": "top", "from": "@left", "to": "top:chole_1/c1" }                 two points (nodes, member ends, holes, @sides, GeoRef points)
  { "type": "dimension", "view": "top", "refs": ["top:eplate/l7"] }                                an edge's length ("direction" to force horizontal/vertical)
  { "type": "dimension", "view": "top", "refs": ["top:eplate/l2", "top:eplate/l15"] }               two parallel edges' distance; a point and an edge: square from it
  { "kind": "angular", "refs": [edge, edge] | [point, vertex, point], "major"?: true }              the angle (major: the reflex one)
  { "kind": "radius", "refs": ["top:eplate/c1"], "typ": true, "jog"?: true }                       "R6 TYP"; jog: a large radius from a false centre
  { "kind": "diameter", "refs": ["top:ehub/c0"] }  or  { "kind": "diameter", "refs": ["right:ehub/s0a", "right:ehub/s0b"] }   a circle, or a cylinder from the side
  { "kind": "ordinate" | "baseline", "origin": "@left", "points": [...], "direction": "horizontal" }   values from one zero / stacked from it
  { "kind": "chain", "points": [p1, p2, p3] }   end to end in one row;   { "kind": "arcLength", "refs": [arc] };   { "kind": "chamfer", "refs": [edge] } "C2" (ASME "2 × 45°")
  { "kind": "pathLength", "refs": [edge, edge, ...] };  any: "offset", "at", "arrows": "auto"|"inside"|"outside", "flip", "prefix", "suffix",
  "count": 4 ("4×"), "typ", "inspection" (oval), "dual" (other units), "precision", "tolerance", "below" (a line of text under the dimension line: "2 PLACES"), "override" (text written instead of the measured value; it stops following the model, so use it only when asked). Every annotation (not a classic table) may have "hidden": true (kept, not drawn).
Tolerances: { "kind": "symmetric", "plus": 0.1 } ±0.1 · { "kind": "bilateral", "plus": 0.1, "minus": 0.05 } +0.1/−0.05 (minus is how far UNDER;
  g6 on Ø25 is plus −0.007, minus 0.020) · { "kind": "limit", ... } the limits stacked · { "kind": "fit", "fit": "H7" | "g6" | "H7/g6" }
  ISO 286 class (all of A–ZC / a–zc, IT01–IT18, 0–3150 mm) · "fitWithTol" adds "(+0.021/0)" · "fitLimits" adds the limits · "basic" (boxed)
  · "reference" (in brackets) · "min" · "max"; "precision" for the deviations. Ø25 H7 = +0.021/0, g6 = −0.007/−0.020, m6 on Ø40 = +0.025/+0.009.
  Preferred fits: H7/g6 sliding, H7/h6 location, H7/k6 transition, H7/p6 press, H7/s6 shrink, H7/m6 dowels, H8/f7 running, H9/d9 free.
  General tolerances (drawing "generalTolerance"): "ISO 2768-mK" (m on 30–120 mm ±0.3; K flatness of 100–300 mm 0.4), "ISO 13920-BF"
  (weldments), or an ASME block "X.X ±0.5, X.XX ±0.1, ANG ±0.5°". A dimension without its own tolerance has the general one.
GD&T: { "type": "gdt", "view": "top", "dimension": "d7" | "on": GeoRef | "dimension" + "extension": 0|1, "rows": [{ "characteristic":
  "position", "diameter": true, "tolerance": 0.1, "material": "M", "modifiers"?: ["P","F","T","S","U","CZ","ST","E","I"], "projected"?: 20,
  "datums": [{ "label": "A" }, { "label": "B", "modifier": "M" }, { "label": "C" }] }], "composite"?: true, "count"?: 4, "above"?, "below"? }
  characteristics: straightness flatness circularity cylindricity profileLine profileSurface angularity perpendicularity parallelism
  position concentricity symmetry circularRunout totalRunout. Rules checked: form tolerances take no datum; orientation, run-out,
  concentricity and symmetry need one; Ⓜ/Ⓛ and position only on features of size (a hole, its diameter dimension); every datum named
  must have its datum symbol on the drawing.
  { "type": "datum", "view": "front", "label": "A", "on": "front:@bottom" | "dimension": "d3" | "gdt": "g1", "open"?: true }
  { "type": "datumTarget", "view": "front", "label": "A1", "target": "point" | "line" | "area", "on": GeoRef point, "size"?: 6 }
Surface texture (ISO 1302 / ISO 21920, ASME Y14.36): { "type": "surface", "view": "top", "on": "top:@top", "symbol": "basic" |
  "removal" | "noRemoval", "values": ["Ra 1.6"], "process"?: "ground", "lay"?: "=" | "⊥" | "X" | "M" | "C" | "R" | "P", "allowance"?: 0.5,
  "allAround"? } · the general requirement by the title block: { "type": "surface", "general": true, "symbol": "removal", "values": ["Ra 3.2"] }
Welds (ISO 2553 with the dashed line for the other side; AWS A2.4 when the drawing's standard is ASME): { "type": "weld", "view": "front",
  "weld": "w1" (from the weld table) | "on": GeoRef, "arrowSide"?: { "symbol": "fillet" | "square" | "v" | "bevel" | "u" | "j" | "flareV" |
  "flareBevel" | "plug" | "slot" | "spot" | "seam" | "edge" | "backWeld" | "backing" | "surfacing" | "stud", "size": "a5" | "z7" | 6,
  "length": 50, "count": 3, "pitch": 150, "angle": 60, "root": 2, "contour": "flush" | "convex" | "concave", "finish": "G" },
  "otherSide"?: {...}, "staggered"?, "allAround"?, "field"?, "process"?: "135", "reference"?: "WPS-12", "more"?: [{ "arrowSide": ... }] }
Holes: { "type": "hole", "view": "top", "hole": "cbore_1", "count"?: 4, "pattern"?: true, "tolerance"?: { "kind": "fit", "fit": "H7" } }
  writes "4× Ø6.6 THRU", "⌴ Ø11 ↧4", "⌵ Ø13 × 90°", "M8×1.25 - 6H ↧16", "EQ SP" / "ON PCD Ø80" for a circular pattern.
  { "type": "cosmeticThread", "view": "front", "hole": "tap_1" } the thread alone.
Balloons: { "type": "balloon", "view": "iso", "member": "leg_a" | "body": "plate" | "item": 3, "shape"?: "circle" | "hexagon" | "triangle" |
  "box" | "split" | "flag", "size"?: 10, "quantity"?: true, "stack"?: ["leg_b", 4] }
Notes: { "type": "note", "text": "BREAK ALL SHARP EDGES\\nDEBURR", "at": [30, 60], "numbered": true, "title": "NOTES:", "height": 3.5,
  "leaders": [{ "to": "top:eplate/l7", "arrow": "closed" | "open" | "dot" | "none", "via"?: [[x, y]], "spline"?: true }], "frame"?: true }
  { "type": "leader", "view": "top", "to": GeoRef, "text": "↧3" }, { "type": "text", "text": "...", "at": [x, y] },
  { "type": "line", "pts": [[x, y], [x, y]], "line": "thick" | "thin" | "center" | "hidden" | "phantom" },
  { "type": "sketch", "items": [{ "kind": "line", "a", "b" } | { "kind": "arc", "c", "r", "start", "end" } | { "kind": "circle", "c", "r" } |
  { "kind": "rect", "a", "b" } | { "kind": "polyline", "pts" } | { "kind": "text", "at", "text" }] },
  { "type": "revisionCloud", "pts": [[x, y], ...], "rev": "B" }, { "type": "centerMark", ..., "style": "lines" | "cross" | "pitch" }.
Plan symbols, in the view's own mm (they scale and move with the plan; on a top view, x and y are the model's):
  { "type": "door", "view": "plan", "hinge": [x, y] | GeoRef point, "width": 820, "angle"?: 0 (the way the shut leaf runs
  from the hinge, degrees counter-clockwise), "swing"?: "left" (counter-clockwise, default) | "right", "open"?: 90,
  "double"?: true } draws the leaf open and its swing arc; { "type": "room", "view": "plan", "name": "BED 1", "at": [x, y]
  (inside the room), "area"?: true, "size"?: false, "outline"?: [[x, y], ...], "height"?: 3.5 } writes the name and the area
  (m²), worked out from the plan's visible lines round "at" (doors on the plan close their openings; a bench or island in it
  counts) or from "outline"; a room not closed on the plan is a sheet problem and shows no area.
New drawing dimensions a part from its design intent: overall sizes once (a round part's diameters from the side), alike holes in one
callout, hole places from datums A, B, C (or centre to centre when symmetric), pockets and slots sized and placed, corner radii and
fillets once TYP, a numbered general notes block. A dimension whose target goes stays where it was, red, listed by the checks.

## detailing (fully detail a drawing: the plan by rules, carrying it out, the critic)
"Fully detail this drawing" makes a manufacturing drawing: every feature sized and located once, a datum scheme, fits and GD&T by what each
feature is for, surface texture, welds, the general tolerance, notes, tables, title block and revision. Work in three steps:
1. detailPlan(view?, options?) - the plan by rules, read-only. It reads the part's design intent: a hole from the Hole Wizard is tapped
   (its thread called out), clearance for a screw (ISO 273 fine / medium / coarse: Ø6.6 is M6 medium; a plain size under the general
   tolerance), counterbored or countersunk; a plain hole named for a dowel or pin, or a small blind plain hole of a whole millimetre, is a
   dowel hole (H7, the dowel m6: fit H7/m6); named for a bearing, or a rolling bearing's outside diameter, a bearing seat (H7, shaft k6); named
   for a guide or bush, a sliding fit (H7/g6). A full round bore no hole made (a turned or extruded bore) is H7. A weldment has members,
   joints and welds. Each item: { id, group, label, why, on }. Groups: views (a section through hidden insides), dimensions (what a view
   lacks), datums (A the mounting face seen edge on, B and C the plan view's left and bottom edges; a round part's B its bore), fits, gdt
   (position Ø0.1 Ⓜ to A|B|C for a pattern of bolt holes and its locating dimensions basic; Ø0.05 without Ⓜ for fitted holes, with
   perpendicularity Ø0.02 to A for a bearing seat; flatness on A: 0.05 up to 100 mm, 0.1 up to 300, 0.2 beyond), surface (Ra 3.2 on A,
   Ra 1.6 in fitted bores, Ra 0.8 in dowel holes, a general Ra 6.3; a weldment as fabricated), welds (from the weld table, else fillet a3
   all round at each joint), tolerance (ISO 2768-mK; a weldment ISO 13920-BF), notes, tables (cut list and balloons), title (material,
   revision A; a revision row "A FIRST ISSUE"). options: { "standard": "ISO" | "ASME", "generalTolerance": "ISO 2768-fH" | "ISO 2768-mK" |
   "ISO 2768-cL" | "ISO 13920-AE" ... | "X.X ±0.5, X.XX ±0.1, ANG ±0.5°", "position": 0.1, "roughness": "Ra 6.3" | null }.
2. applyDetailPlan(skip?, only?, view?, options?) - carries it out as one edit; returns each item's result and the critic's findings.
   Example: applyDetailPlan({ "skip": ["surface_general"], "options": { "generalTolerance": "ISO 2768-fH" } }).
3. checkDrawing() - the critic; renderSheet(sheet?) - the sheet as a picture. Fix each finding, then check again. A finding names what to do:
   "hole_1 is not located: dimension its centre from the datum edges" -> setAnnotation("d9", { "type": "dimension", "view": "top",
   "from": "@left", "to": "top:chole_1/c0" }); "d1 and d7 both give 80" -> deleteAnnotations(["d7"]); "d1 closes a loop with k1 + k2" ->
   editAnnotation("d1", { "tolerance": { "kind": "reference" } }); "the chain k1 + k2 stacks up to ±0.5" -> dimension the critical size from
   the datum directly, or tighten a link ({ "tolerance": { "kind": "symmetric", "plus": 0.05 } }); "a line of h6 runs through gdt_2" or
   "gdt_2 is drawn 40 mm away from h5" -> editAnnotation("gdt_2", { "at": null }) hangs a frame back under its callout, or give it an "at"
   beside the callout's text; "d3 and d4 are drawn over one another" -> move one dimension to its own row ({ "offset": 18 }). A hole on a
   centre line with a dimensioned hole counts as located that way (holes in a row share their dimension).
   Readability findings are warnings: look at renderSheet before moving things, and keep frames against what they tolerance.
The user's right-click asks arrive as ordinary requests on a view with a selection: "Detail this view" (the plan for that view only),
"Add a fit…" on a hole's circle (selection: its GeoRef, e.g. "top:ehole_1/c0": give its callout or Ø dimension the fit its purpose
needs), "Add GD&T…" on an edge or face seen edge-on (a datum feature, flatness, perpendicularity or position on it), and on a callout
"Add a fit…" / on a dimension "Tolerance this…". The packet's selection says what each GeoRef is (what, feature, diameter, length).
Refining by hand: a fit { "kind": "fit", "fit": "H7" } on a hole callout or a Ø dimension; a frame under a callout
{ "type": "gdt", "view": "top", "dimension": "h4", "rows": [{ "characteristic": "position", "diameter": true, "tolerance": 0.1,
"material": "M", "datums": [{ "label": "A" }, { "label": "B" }, { "label": "C" }] }] }; locating dimensions basic
editAnnotation("d5", { "tolerance": { "kind": "basic" } }); flatness on a face { "type": "gdt", "view": "front", "on": "front:@bottom",
"rows": [{ "characteristic": "flatness", "tolerance": 0.05 }] }; Ra on a bore { "type": "surface", "view": "top", "symbol": "removal",
"values": ["Ra 1.6"], "on": "top:ebore/c0" }; a fillet weld { "type": "weld", "view": "front", "on": "front:A", "arrowSide":
{ "symbol": "fillet", "size": "a3" }, "allAround": true, "process": "135" }.

## properties (the part's number, description, revision ...)
"properties": { "partNumber": "BR-1001", "description": "Base bracket, 6 mm plate", "revision": "B", "author": "J. Smith",
  "finish": "Hot-dip galvanised", "custom": { "Customer": "Acme Pty Ltd", "Job": "2417" } }   every field optional text
The drawing's title block shows them (PART NO., DESCRIPTION, REV, DRAWN, FINISH; the sheet's own number, revision and
drawnBy win where set), the cut list CSV starts with the part number and description, STEP export names the product by
the part number (description and author too), and export file names start with the part number ("BR-1001-revB.step").
Change them with setProperties(patch): merged in, null or "" removes a field, "custom" replaces the custom ones whole.
Write scope: "properties" (or "drawing", whose title block shows them, or "*").

## cutList (the cut list: items, end cuts, text, stock and nesting; drawing tables)
The cut list is read from the rebuild (tool cutList): every member, grouped with the alike ones (same profile and size,
material, length within "tolerance" (0.5 mm), the same end cuts: angle 1 / angle 2 with their orientation, "same plane"
(a trapezoid like a picture frame's piece, or a parallelogram) or "twisted", and the face the angle is seen on; mitre,
cope and notch), then plates (end caps, gussets, base plates: thickness × width × length, plan area), then other bodies.
Each item: number, quantity, description, size, standard, material and grade, length, ends, kg each and total, paint
area (whole surface), finish (default the part's), weld prep, group, notes, custom properties. Item numbers stay put
across rebuilds once kept: an item takes the number of the kept entry that shares the most members with it.
"cutList": { "tolerance": 0.5,
  "stock": { "lengths": [6000, 6100], "kerf": 3, "trim": 0, "minOffcut": 300, "profiles": { "SHS 40x40x3": { "lengths": [8000], "kerf": 2 } } },
  "items": [{ "item": 1, "members": ["rail_front", "rail_back"], "description": "Top rail", "finish": "Hot-dip galvanised",
    "notes": "", "weldPrep": "Bevel 30° both ends", "group": "Frame", "properties": { "Supplier": "Steel & Co", "Heat no.": "H2231" } }],
  "members": { "leg_a": { "notes": "check fit" } } }       every field optional; text up to 500 characters
setCutList(patch) changes it: "itemText": [{ "item", "members", ...text }] sets text on items (the members come from the
cut list; "" or null removes a field; properties merge by name), "stock" merges, "members" sets one member's own text
(members with different text are different items), "items" replaces the kept numbers whole, null removes a field.
Nesting: each size's pieces packed into the stock bars (first fit decreasing, improved): bars to buy, each bar's cuts with
a kerf between pieces, the offcut (kept when at least minOffcut) and the scrap. exportCutList(format: "csv" | "xlsx" |
"plan", columns?, file?) writes it. Write scope: "cutList" (or "drawing", or "*").
Tables on a drawing sheet (DrawingSheet.tables): { "id": "t1", "kind": "cutList" | "bom" | "holes" | "welds" |
  "revisions" | "general" | "stock", "title"?: "CUT LIST" | null, "columns"?: [keys, "prop:Supplier"], "widths"?: { key: mm },
  "sort"?: [{ "column": "length", "descending": true }], "group"?: "group", "maxRows"?: 20, "continues"?: "t1", "split"?: "left" | "right",
  "headerAt"?: "top" | "bottom", "totals"?: true, "footer"?: "ALL LENGTHS IN mm",
  "anchor"?: { "corner": "topLeft" | "topRight" | "bottomLeft" | "bottomRight" | "aboveTitleBlock" | "leftOfTitleBlock", "offset"?: [x, y] } | { "at": [x, y] },
  "style"?: { "textSize": 3.5, "rowHeight": 6, "titleSize": 4.2, "boldHeader": true, "rowLines": true },
  "view"?: "top" (holes), "origin"?: "@lowerLeft" (holes), "only"?: [items or bodies] (cutList, bom), "header"?, "rows"? (general) }
A cut list or BOM with no maxRows is split into blocks that fit the sheet from its anchor, side by side while they fit;
rows still left over are a sheet problem until a table on a later sheet has "continues": <its id>, which shows them (taking
the first one's columns, sort, grouping and place unless it gives its own; "(continued)" on its title, the totals at the end).
Columns: cutList: item, quantity, description, profile, designation, standard, material, grade, length, width, thickness,
angle1, angle2, orientation, face, ends, cuts, massEach, massTotal, areaEach, areaTotal, plateArea, finish, weldPrep, group,
notes, members, prop:<name>. bom: item, quantity, part, description, material, grade, finish, massEach, massTotal, notes.
holes: tag (A1, A2 by size, smallest first), x, y (from the origin), size (from the hole feature). welds: id, type, size,
length, count, side, process, between, note. revisions: rev, zone, description, date, by, approved. stock: size, stock,
bars, cut, used, offcut, waste. Balloons show the cut list's item numbers (the BOM uses the same numbers).
Welds also take "process": "135 MAG", "side": "arrow" | "other" | "both", "count": 4 (setWeld).

## files (STEP in, DXF out and in)
A STEP file's solids come in as bodies with the import op (below; MCP: importStep(path, newBody?, at?, rotate?) reads
the file from disk). DXF is for 2D: exportDxf("sketch", sketch) writes a sketch in its own plane (profile on PROFILE,
construction on CONSTRUCTION, points on POINTS); exportDxf("face", face selector) a flat face's outline in its plane
(holes included, exact arcs); exportDxf("plates") every flat plate of the part (end caps, gussets, base plates, flat
bars: a body of one thickness with square edges) laid flat for laser, plasma or waterjet: a ZIP of one DXF per plate
(thickness and quantity in its name), an overview and a cutting list CSV. DXF files are ASCII R2000 (AC1015) in mm
($INSUNITS 4) with LWPOLYLINE contours (bulges for arcs), or version "R12" for old controllers. A DXF drawing goes INTO a
sketch in the app (Insert DXF in the sketcher, or Open a .dxf); an agent writes sketch entities directly instead.

${DOC_DEFS.map((d) => d.reference.trim()).join("\n\n")}

## References (reference geometry: planes, axes, points)
Wherever a plane, an axis or a point is needed by reference (a sketch's or a mirror's or split's "plane": { "type":
"ref", "ref": ... }, and newer features' fields), a reference is one of:
  { "datum": "Top" | "Front" | "Right" }   default planes through the origin (Z up): Top = XY (normal +Z), Front = XZ
                                           (normal -Y), Right = YZ (normal +X)
  { "datum": "Origin" }                    the origin, a point;  { "datum": "X" | "Y" | "Z" }  the axes through it
  { "datum": "plane_1" }                   a plane, axis or point feature of the component's part
  { "node": "B" }                          a node of the part's frame: a point (coincident or distance to a plane, axis or point)
  { "datum": "<id>" }                      an earlier plane, axis or point feature
  { "datum": "<cs id>", "part": "XY" | "YZ" | "ZX" | "X" | "Y" | "Z" | "origin" }
                                           a coordinate system's plane, axis or origin (op "coordinateSystem"); without
                                           "part" its XY plane, Z axis or origin, whichever is needed
  { "face": <face selector> }              a planar face is a plane (outward normal); a cylindrical face is its axis
  { "edge": <edge selector>, "at": "start" | "end" | "mid" | "center" (optional) }
                                           a straight edge is an axis (start to end), a circular edge its axis (or its
                                           centre where a point is needed); with "at", that point of it
  { "point": [x, y, z] }                   a fixed point
  { "sketch": "<id>", "entity": "<entity id>", "at": "start" | "end" | "mid" | "center" (optional) }
                                           an entity of an earlier sketch, as it is solved: a line is an axis (start to
                                           end); a circle or arc the axis through its centre square to its sketch (or
                                           its centre where a point is needed); a point entity a point; with "at",
                                           that point of it ("start", "end", "mid" of a line or arc; "center" of a
                                           circle or arc). Rectangles, slots, ellipses and splines can't be referenced.
Examples of the sketch form: a revolve about a sketch's centreline { "axis": { "sketch": "sk_profile", "entity": "l5" } };
an axis feature along a sketch line { "op": "axis", "mode": "edge", "refs": [{ "sketch": "sk_layout", "entity": "l1" }] };
a point at a circle's centre { "op": "point", "mode": "center", "refs": [{ "sketch": "sk_layout", "entity": "c1" }] };
a circular pattern about a sketch circle's axis { "axis": { "ref": { "sketch": "sk_layout", "entity": "c2" } } };
a plane square to a path sketch's line at its end (for a sweep's profile) { "op": "plane", "mode": "normalToEdge",
"refs": [{ "sketch": "sk_path", "entity": "l1" }], "t": 1 }, or a point along an arc { "op": "point", "mode": "onEdge",
"refs": [{ "sketch": "sk_path", "entity": "a1" }], "t": 0.5 }.
Renaming the sketch rewrites these references; deleting it, or an entity they name, is refused until they change.
Faces and edges are found again on every rebuild, so what stands on them follows the model. A part's packet lists
its reference geometry (part.referenceGeometry: the defaults, and each plane, axis and point feature with its frame
now); listFeatures gives each one's "now" too.
Sketch placement by reference (prefer it to a written-out plane: the sketch then follows what it stands on):
  { "id": "plane_1", "op": "plane", "mode": "offset", "refs": [{ "datum": "Top" }], "distance": 25 }
  { "id": "sketch_2", "op": "sketch", "plane": { "type": "ref", "ref": { "datum": "plane_1" } }, "entities": [...] }
  { "id": "sketch_3", "op": "sketch", "plane": { "type": "ref", "ref": { "face": { "type": "planar", "normal": [0,0,1], "pick": "largest" } } }, "entities": [...] }
sketch_2 sits 25 mm above Top; sketch_3 on the part's top face, wherever an earlier extrude puts it. A reference of the
wrong kind is an error that says so ("Top is a plane, but an axis is needed here"). Feature ids may not be Front,
Top, Right, Origin, X, Y or Z.

## Face selectors
{ "type": "planar", "normal": [0,0,1], "pick": "largest" | "smallest" | "all" | "nearest" (with "near"), "offset": 6 (optional), "rank": 1 (optional), "near": [x,y,z] (optional) }
{ "type": "cylindrical", "radius": 3.3 (optional), "axis": [0,0,1] (optional), "pick": ..., "near": [x,y,z] (optional) }
normal is the outward normal; offset is the plane's signed distance from the origin along it. rank (not with offset)
is the face's level along the normal among the planes the matching faces lie in: 1 the furthest out (the top face for
+Z), 2 the next in, -1 the furthest in; unlike offset it still finds the face when the face moves (a taller block), so
prefer it. near keeps the match whose centre is closest; it is fragile, prefer normal/rank/radius.
A feature needing one face fails if the selector picks 0 or several.
Every face and edge selector may also carry:
- "createdBy": "<feature id>" - only faces (edges) that feature made. The rebuild records who made each face and edge
  (listFaces / listEdges give madeBy); "the cylindrical face hole_2 made" stays right when other holes are added. A
  feature is refused a place in the history before a feature whose faces its selectors name this way.
- "hint": { "centroid": [x,y,z], "normal"?: [x,y,z], "size"?: area or length } - where its face (edge) was when picked.
  When the selector later matches nothing or several (an upstream edit moved it), the rebuild finds it again near the
  hint (made by the same feature) and warns "<id>: an edge moved — re-found it (check)"; when it can't tell, the feature
  fails listing the candidates. Selectors made from picks in the app carry both; write createdBy when you can.

## Edge selectors
{ "type": "edge", "pick": "all" | "longest" | "shortest" | "nearest" (with "near"),
  "kind": "line" | "circle" (optional), "direction": [0,0,1] (lines parallel to it), "radius": 3, "length": 40,
  "onFace": <face selector>, "between": [<face selector>, <face selector>], "near": [x,y,z] }
Every given filter must hold.

${examplesText()}

${STRATEGY}

## Tools
Inspect (read only): partSummary - the part at a glance (features with status, bodies, volume, size, mass, holes).
listFaces(type?, normal?, madeBy?, body?, near?) / listEdges(kind?, direction?, radius?, onFace?, madeBy?, corner?, near?) -
  every face or edge with a selector that picks it alone, the feature that made it, a flat face's sketch frame, an edge's
  corner (convex / concave / smooth) and, for several edges, one allSelector for them all.
measureBetween(a, b) - distance, closest points, angle, axis distance between faces, edges, points, datums, sketch points.
getSketch(id) - entities, constraints (index, name, label, measured), status (DOF, free points, conflicts), profile, frame.
facePlane(face, offset?, points?) - a flat face's frame and the sketch plane spec that follows it. listDatums - planes, axes, points.
reference(section?) - one section of this reference. plan(features, checks?) - the build plan and its checks (whole parts).
Build: batch(commands, dryRun?) - several steps as ONE transaction (all or none, one undo step); dryRun reports without keeping.
sketchProfile(sketch, plane?, shapes, dimensions?, datum?) - a fully defined sketch from a compact description.
fullyDefine(sketch, datum?) - adds the missing relations and dimensions. holes(face, at, size?, kind?, ...) - holes on a bolt
  circle, a grid, the face's corners or points (a hole and its pattern).
listFeatures, getFeature(id) - read the document and each feature's rebuild status.
addFeature(feature, index?) - id is optional (one is made from the op). updateFeature(id, patch) - shallow merge; null removes a field.
deleteFeature(id), reorderFeature(id, index, folder?), suppressFeature(id, suppressed).
setFolder(id, folder | null), suppressFolder(id, suppressed) - the tree's folders: { "name", "features": [ids next to each other] }.
A feature may carry "note": a short comment (500 characters at most) shown in the tree; the rebuild ignores it (updateFeature(id, { "note": "..." })).
setParameter(name, value), deleteParameter(name), renameParameter(from, to) - a value is a number or "=expression".
setDimension(sketch, index | name, value) - index into the sketch's constraints, or the dimension's name ("d2", "width").
renameDimension(sketch, index | name, to), setDriven(sketch, index | name, driven) - name a dimension (expressions follow), make it driven or driving.
renameBody(from, to) - every feature and selector that names the body follows.
addEntity(sketch, entity), updateEntity(sketch, id, patch), deleteEntity(sketch, id), addConstraint(sketch, constraint), deleteConstraint(sketch, index) - edit inside a sketch; it re-solves after each.
rebuild, validate (schema + rebuild + selector health), measure(selector?) - whole part, or what a selector picks.
exportSTEP(file?), exportSTL(file?) - written to the output folder (refused for a photo part until the user confirms its scale). screenshot(view | direction, highlight?) - one PNG.
setBodyMaterial(body, material | null) - a body's own material. setAppearance(body? | feature? | component?, appearance | null) - how the part, a body, the faces a feature makes or an assembly component look: { "color": "#rrggbb", "opacity"?: 0.1-1, "finish"?: "matte" | "satin" | "gloss" | "metallic" }; null goes back to what it inherits. saveBody(body, file?) - one body as a part of its own, written to the output folder.
setProperties(patch) - the part's properties (partNumber, description, revision, author, finish, custom); null removes one.
setCutList(patch) - the cut list's text (itemText, members), stock bars, kerf and tolerance (reference: cutList). cutList - the items, totals and nesting. exportCutList(format: "csv" | "xlsx" | "plan", columns?, file?) - written to the output folder.
importStep(path, newBody?, at?, rotate?) - a STEP file read from disk into the part as an import feature (its solids become bodies).
exportDxf(what: "sketch" | "face" | "plates", sketch?, face?, file?, version?) - DXF written to the output folder (plates: a ZIP).
newDrawing(date?) - code plans an ISO sheet: front (a section when the part has insides), top and right projected from it, iso, a detail of small crowded features, the overall size, every hole, centre marks, a balloon per cut list item, the tables.
setSheet(patch, sheet?), addSheet(id?, sheet?, index?), renameSheet(id, name), deleteSheet(id), moveSheet(id, index), setDrawingOptions(patch) - the sheets and the drawing's settings.
setView(id, view | null, sheet?), moveView(id, at?, sheet?), setAnnotation(id, annotation | null, sheet?), editAnnotation(id, patch), setTable(id, table | null, sheet?) - edit the drawing; a view takes its annotations and the views made from it with it.
fitViews(sheet?) - lay the sheet's views out afresh at the largest standard scale that fits, and store it. A sheet keeps its scale (New drawing stores one): moving views never changes a scale or the other views' places; a view off the sheet keeps its scale and the checks say so.
drawing - every composed sheet: each view's kind, scale and place, what each annotation reads (or why it can't be drawn), and the drawing checks. geoRefs(view) - what a view offers to attach to.
exportDrawing(format: "pdf" | "svg" | "dxf", file?, sheet?) - a PDF of every sheet (font embedded), or one sheet as SVG or DXF (a layer per kind of line).
detailPlan(view?, options?), applyDetailPlan(skip?, only?, view?, options?), checkDrawing, renderSheet(sheet?), deleteAnnotations(ids) - fully detail a drawing (reference: detailing).
undo, redo.
`;
