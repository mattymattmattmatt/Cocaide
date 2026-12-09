<p align="center"><img src="public/cocaide-mark-256.png" width="96" alt="Cocaide"></p>

# Cocaide

Browser parametric CAD. One JSON feature document is the source of truth; OpenCascade (WASM, in the tab) rebuilds it into a B-rep; the mesh, the measurements and the STEP file are views of that solid. Humans and agents edit the same document, through the same commands.

**Status: Phase O (the full part modeller) done.** Phases A–G were the original build spec; [docs/roadmap.md](docs/roadmap.md) continues it with H (multibody parts), I (weldment profiles and the section library), J (frames, joints and the cut list), K (the agent on weldments), L (fabrication drawings), M (multibody tools), N (sketch relations and right-click menus) and O (the full part modeller).
- Phase A gave the document, the kernel, the viewport and STEP export.
- Phase B added the human modeller: a sketcher with a constraint solver, a feature tree you can reorder, suppress, edit and undo, picking in the viewport, fillet, chamfer and patterns.
- Phase C adds an MCP server: an agent edits the same document through the same commands, inside a write scope the host sets.
  - Every edit is a transaction that rolls back if it breaks the part.
  - Every call is logged next to the revision it produced, so a run can be replayed.
  - Numeric fields can be expressions over document parameters (`"=plate_t * 2"`).
- Phase D adds the right-click ask: right-click a feature, sketch, sketch entity or constraint, face, edge, parameter or failed rebuild, and ask about it.
  - The model sees a context packet for that one thing, never the whole tree.
  - It may change only what the right-click scopes, and the API enforces that.
  - It answers, or proposes an edit you accept or discard.
- Phase E adds the part-level prompt: right-click empty space, or drop a drawing, and describe a part.
  - The request is read into intent JSON. Every number records where it came from, and a number the request doesn't contain is never used.
  - What's missing is asked for in a confirmation card. A deterministic planner then builds a parametric feature document.
  - A critic checks the rebuilt part against the request, and the agent gets one correction pass.
- Phase F adds drawing ingest: drop a PDF or an image of a drawing, and the part is read off the sheet.
  - Pages are rasterised at 200 dpi. A PDF's text layer goes with them, and how legible the pixels are is measured.
  - The model returns a structured reading: views, overall sizes, hole callouts, thickness, units, projection and title block, each with its evidence and confidence.
  - Every number lands in the confirmation card. A number not printed on the PDF, read from a blurry scan, or under 0.8 confidence is a blank. Nothing is built until the user confirms.
- Phase G adds the photo underlay: drop a photo of a part, and it is pinned in the viewport under a proposed model.
  - A photo has no scale. The model reports where the part's edges and holes are in the photo's pixels; code scales them from one dimension the user knows.
  - Every size is marked as an estimate, and what the photo doesn't show (the thickness, from above) is a guess.
  - STEP and STL export are refused until the user confirms the scale on the photo and sets every guess. An agent can't confirm it.
- Phase H adds multibody parts: one part, many named solids, the groundwork for weldments.
  - A feature says which body it adds to or starts (`"newBody": "upright"`), and which bodies it cuts. A name that doesn't exist is an error, never a new body.
  - Every rebuild measures each body and reports every pair that overlaps, with the overlap volume.
  - STEP keeps the names: FreeCAD opens `base` and `upright`, not `Solid1` and `Solid2`.
  - Right-click a body to ask about it: the agent may change that body only, and the API enforces it.
- Phase I adds weldment profiles and the section library. Sections are drawn, not typed in from tables, and the library grows as parts are made.
- The library also ships a standard set every user has (`src/weldment/standard.ts`): 18 parametric families, 371 sizes, grouped by standard in **Sections** (filter and search by code, size, tag or standard). **AS/NZS 3679.1**: UB 150UB14.0–610UB125, UC 100UC14.8–310UC158, PFC 75–380, EA and UA angles (actual thicknesses, root and toe radii), flat, square and round bar. **AS/NZS 1163**: SHS, RHS (corner radius 2t up to 3 mm wall, 2.5t above) and CHS. **Purlins**: C10010–C30030 and Z10010–Z30030 with lips (bends drawn sharp). **Timber**: MGP10/MGP12 at dressed sizes, F8 hardwood, LVL and H4 posts. Each family carries a density (steel 7850, pine 550, hardwood 1000, LVL 620 kg/m³), so members and the cut list weigh what they are made of whatever the part's material. Standard families can be starred but not deleted, and aren't exported; the agent matches them by code ("200UB25.4", "90x45 MGP10", "SHS 50x50x3"), preferring the user's own profiles when both match. TFB and glulam are not included yet.
  - Any sketch can be a weldment profile: tick **Weldment profile** in the sketcher and finish. The profile card opens in place, with no separate file or folder.
  - The parameters the sketch's dimensions use (`=b`, `=b - 2 * t`) are its size parameters, so one sketch is a whole family of sizes. The card measures each size (area, kg/m, envelope) and suggests tags from the geometry.
  - The **Sections** tab is the library, kept in this browser: search, favourites, export and import. **+ Member** on a size adds a straight member to the part, and each member is its own body.
  - A part keeps its own copy of every profile it uses, with the library id and version. It opens anywhere, and updating it from the library is a choice you can undo.
- Phase J adds frames: nodes, members between them, joints where they meet, and a cut list read from the trimmed bodies.
  - A frame is points and members, not a 3D sketch. Nodes are named points (their coordinates can be expressions), and members join them. Type a path of nodes ("A B C D A") to add the members along it, with the corners mitred.
  - Or draw the frame as a layout sketch, then **Member**: pick a size and click its lines. Each line gets a member on nodes that follow the sketch's points, so editing the sketch moves the frame. The corners are joined as they are made.
  - Joints are features at a node: a mitre, or a butt with one member running through. Every other member that ends there stops at the joint's members, and a gap can be left between the faces. End caps and gussets are plates of their own.
  - The cut list measures each member's trimmed body: its length long point to long point, and the angle of each end. Alike members are one line, and the list exports as CSV. Welds are notes in a weld table, with an all-round length taken from the joint.
- Phase K puts the agent to work on weldments.
  - "A 1200 × 600 table frame, 900 high, SHS 40×40×3" is read as a frame. The section is the user's words, matched against the section library by code: the model never picks one, and anything not in the library is asked for.
  - A frame always goes through the confirmation card, and then a planner builds it the way a person would in Phase J. A fabrication critic checks it: every member connected, no clashes after trimming, nothing longer than stock bar, alike members cut alike.
  - Right-click a joint to mitre or butt it, or a member to swap its size. In the profile card, **Suggest** asks the model for a name, designations, tags and the anchor, from the measured section.
- Phase L adds fabrication drawings, projected from the solid.
  - The drawing is part of the document: a sheet, views and annotations. Every number on it is measured on the rebuild; only notes and the title block are typed, so a drawing can't disagree with its part.
  - **New drawing** is planned by code: an A3 sheet, third-angle, with front, top and right views and an iso; the overall size dimensioned; every hole called out and placed; a balloon per cut list item; the cut list; the title block.
  - Drawing checks say what a checker would: every view shows the part, every annotation is attached, every item ballooned, the size dimensioned three ways, nothing overlapping.
  - Right-click a view or an annotation on the sheet to ask about it. The ask may change that view's annotations, never the part, and its proposal is judged by the same checks.
  - Export writes a vector PDF (real text, no fonts or libraries needed) or the SVG the app shows.
- Phase M adds the multibody tools, each a feature on Phase H's rules.
  - **Mirror** a feature, or whole bodies: each mirror image becomes a new body, or is merged into its own body.
  - **Split** a body with a plane, **move or copy** bodies, and **delete** bodies or keep only some.
  - Every new body is named in the document, and renames follow through.
  - A member that is mirrored, patterned, copied or split stays in the cut list.
  - A body can have its own material, and any body can be saved as a part of its own.
- Phase N adds the sketch relations and dimensions CAD users expect, and right-click menus everywhere.
  - Parallel, perpendicular, collinear, tangent, concentric, midpoint, coincident (on a curve too), equal, symmetric and fix, and angle, diameter and point-to-line dimensions, in the solver, the rebuild check and the agent's reference.
  - Relations are inferred while drawing, offered for what you select, and shown as glyphs; Smart Dimension (D) places a dimension with its Modify box; geometry is blue until fully defined, then black.
  - Every right-click opens a menu of what you can do to that thing, ending in **Ask AI…**. The AI may change the whole part by default, with what you right-clicked as its focus; **Just this** keeps Phase D's scopes.
- Phase O makes it a full parametric part modeller (see [Part modelling](#part-modelling-phase-o)).
  - Sketching: 19 draw tools including polygons, slots, ellipses and splines; edit tools (trim, extend, offset, mirror, sketch patterns, fillet, chamfer, move, rotate, scale); reference edges from the model that you can dimension to, and that follow the model.
  - Named and driven dimensions, and expressions with functions, units and conditions, readable from any sketch or feature.
  - Reference planes, axes and points; revolve, sweep (along a sketch, edges or a helix), loft, rib, shell, draft and scale; extrude up to a face, vertex or the next face, with a second direction, draft and thin walls; variable fillets and two-distance chamfers.
  - The Hole Wizard (ISO metric counterbore, countersink and tapped holes with callouts), patterns of several features with instances left out, sketch-driven patterns.
  - The rollback bar, Measure, Mass Properties, section view, display styles, drag handles and the command palette.
  - New AI tools: inspection, all-or-nothing batches with a dry run, profile and hole-layout helpers, and a sectioned reference.

![The flange example: circular pattern of counterbored holes, chamfered rim, filleted hub](docs/phase-b-modeller.png)

## Run it

**On GitHub Pages.** Pages can't run the source as it is (the page loads `src/main.tsx`, which only Vite understands: served raw, it is a white screen). `.github/workflows/pages.yml` builds it and publishes `dist/`:

1. In the repository on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions** (not "Deploy from a branch").
2. Push to the default branch, or run **Actions → Deploy to GitHub Pages → Run workflow**.
3. Open `https://<owner>.github.io/<repo>/` once the run is green. The first visit downloads the 23 MB kernel; after that the browser keeps it.

The build is made for the `/<repo>/` subpath (`COCAIDE_BASE`). Modelling, drawings and STEP export need nothing else; the right-click ask needs your own key in **Settings → Assistant**, which stays in that browser, or a local model through Ollama (see [Local models (Ollama)](#local-models-ollama)).

**On your computer** (Node 22.12 or newer):

```sh
npm install
npm run dev            # http://localhost:5173
npm test               # 1349 unit, kernel and agent tests, including the Phase A, C to O acceptance logic
                       #   (+14 live-model Phase D–G, K and L tests, run when ANTHROPIC_API_KEY is set)
npm run test:e2e       # 134 browser tests (Playwright, Chromium), including the Phase B, D to O acceptance suites
npm run build          # typecheck + production bundle in dist/
COCAIDE_BASE=/Cocaide/ npm run build && COCAIDE_BASE=/Cocaide/ npm run preview   # the Pages build, at http://localhost:4173/Cocaide/
```

The right-click ask needs a model. Either start the dev server with a key, so the page never holds it, or paste a key into **Settings** in the top bar (it stays in that browser):

```sh
ANTHROPIC_API_KEY=sk-ant-... npm run dev     # the dev server proxies /anthropic and adds the key
```

Or run it on a local model with Ollama, no key at all: **Settings → Assistant → AI provider: Ollama (local)** (see [Local models (Ollama)](#local-models-ollama)).

Or use your Claude subscription, no key either: **Settings → Assistant → AI provider: Claude subscription (Claude Code, local bridge)** with `npm run bridge` running (see [Use your Claude subscription (Claude Code bridge)](#use-your-claude-subscription-claude-code-bridge)).

Headless, same document and kernel as the browser:

```sh
npm run cocaide -- rebuild examples/bracket.cocaide.json          # JSON: ok, errors, features, measurements
npm run cocaide -- export-step examples/bracket.cocaide.json out/bracket.step
FREECAD_CMD=/path/to/freecadcmd npm run verify:freecad           # export every example, open each in FreeCAD, compare
FREECAD_CMD=/path/to/freecadcmd npm run verify:freecad -- out/e2e/ui-bracket.step   # open a STEP the browser exported
```

For an agent, the MCP server (stdio), and replaying what it did:

```sh
npm run -s mcp -- --doc part.cocaide.json --scope hole_1,+   # -s: npm must not print to the MCP stream
npm run replay -- part.cocaide.log.jsonl                      # re-run the logged edits, check every revision
```

## Acceptance

### Phase O: the full part modeller

Each area has its own browser suite, and the unit tests check the kernel's numbers against volumes and areas worked out by hand.

| Area | Checked in the browser by |
|---|---|
| Draw tools, flyouts, the options strip | `e2e/sketch-tools.spec.ts`, `e2e/curves.spec.ts` (ellipse, partial ellipse, spline) |
| Reference edges, Convert Entities, the sketch following the model | `e2e/sketch-references.spec.ts` |
| Sketch edit tools | `e2e/sketch-edit.spec.ts` |
| Named and driven dimensions, expressions, conflicts, Fully Define | `e2e/dimensions.spec.ts` |
| Planes, axes and points from every kind of selection | `e2e/datums.spec.ts` |
| Revolve, shell, draft, scale; extrude, fillet and chamfer options | `e2e/features-batch1.spec.ts`, `e2e/extrude-plus.spec.ts` |
| Sweep, helix, loft, rib | `e2e/sweep-loft-rib.spec.ts` |
| Hole Wizard, patterns, mirror, sketch-driven pattern | `e2e/holes-patterns.spec.ts` |
| Rollback, Measure, Mass Properties, section view, display styles, drag handles, palette | `e2e/evaluate-view.spec.ts` |
| AI inspection tools, batch, helpers | `e2e/ask-tools.spec.ts`, `tests/agent-reference.test.ts` (builds every worked example and checks its volume) |
| The fixes from the final review | `e2e/wave7-review.spec.ts`, `tests/wave7-*.test.ts`, `tests/review-*.test.ts` |

### Phase M: multibody tools

On the stand (`examples/stand.cocaide.json`: a 120 × 80 × 8 base with two Ø10 holes, and a 120 × 8 × 60 upright), and on the table frame.

| Check | Result |
|---|---|
| Mirror `hole_1` about the XZ plane | Select it in the tree, then **Mirror**, with the plane's normal +Y. The base has three holes, and the part loses 628.319 mm³, one hole's volume (π × 5² × 8): 132,515.044 mm³. |
| Move the upright 30 mm along Y, then mirror it | **Move** with copy off and Y = 30, then **Mirror** with the upright clicked. There are three bodies, `base`, `upright` and `upright_mirror`. The volume is up by 57,600 mm³, and there is no interference. |
| Split the base at x = 0 | Two halves of 37,771.681 mm³ each, one hole in each: `base` and `base_split`. |
| Keep the base alone | `{ "op": "deleteBody", "keep": ["base"] }` leaves one body. In the Bodies panel, **⋯ → Delete body** adds `{ "bodies": [name] }`. |
| The upright in aluminium | **⋯ → Material: aluminium 6061** sets `bodyMaterials.upright`. The upright weighs 0.15552 kg, the base 0.59302 kg, and the part their sum, 0.74854 kg. |
| The upright saved as a part | **⋯ → Save as part** downloads `stand-upright.cocaide.json`: the stand, ending in `{ "op": "deleteBody", "keep": ["upright"] }`, named `upright`, in aluminium. Opened, it rebuilds to 57,600 mm³, and its STEP is one solid named `upright`. |
| Half the table frame mirrored is the whole frame again | Delete `leg_b` and `leg_c`, then mirror `leg_a` and `leg_d` about x = `=frame_w / 2`. It rebuilds to 3,054,720 mm³ with no interference. The cut list is again 2 × 1200, 4 × 860 and 2 × 600, with the legs as `leg_a, leg_d, leg_a_mirror, leg_d_mirror`. |
| A pattern of a member is in the cut list | So are a copy turned to lie flat (still 900 long, measured along its own line), and the two pieces of a split member (2 × 300). A member combined into another body drops out of the cut list. |

Errors say what is wrong:
- "the plane misses body "base": it lies wholly behind it"
- "the mirror of "upright" adds nothing: it is already symmetric about the plane"
- "the mirror of "upright" doesn't touch it: merged, they would be one body of separate solids"
- "would delete every body"
- two copies that would take one name

Renames follow through every tool: renaming `upright` renames `upright_mirror` too, wherever it is named. Renaming the mirror's body names it on the mirror (`newBody`). A body's material goes with it, renamed or deleted.

These checks are covered at two levels:
- **Node** (`tests/multibody.test.ts`): everything above, plus:
  - validation;
  - merging a mirrored half into a whole;
  - write scopes;
  - a drawing of the mirrored frame;
  - `setBodyMaterial` and `saveBody` over the agent session.
- **Browser** (`e2e/multibody.spec.ts`): the stand from the toolbar and the Bodies panel, ending with the saved part opened on its own; and the half frame mirrored back into the whole.

![The stand: a hole mirrored, the upright moved and mirrored, the base split and half deleted, the upright in aluminium](docs/phase-m-bodies.png)

### Phase L: fabrication drawings

Open the example "table frame (weldment)", switch to **Drawing** and click **New drawing**.

| Check | Result |
|---|---|
| New drawing gives one A3 sheet, third-angle, with front, top and right views and an iso | Planned by code, at the largest standard scale that fits: 1:10. The top view sits above the front and the right view to its right, both lined up with it, as third-angle puts them; the iso goes top right. Hidden edges are off for a weldment, whose hollow sections would fill every view with dashes, and on for a plate. |
| It is dimensioned 1200, 600 and 900 | `d1` (front, `@left` → `@right`) reads 1200, `d2` (front, `@bottom` → `@top`) 900, `d3` (right view) 600. Each is measured on the projected part; no annotation takes a value. |
| Its balloons 1–3 sit on members of cut list items 1–3; the cut list and title block are on it | Each balloon names a member, and its number is that member's cut list item, worked out on every rebuild. The planner puts it on the member of its item the iso shows most of, and places it on the sheet near that member, clear of the others. The cut list table (item, size, length, ends, quantity, kg) sits above the title block. The title block has the name, steel (default), 23.98 kg, 1:10, A3, the date and the third-angle symbol. |
| The drawing checks pass | Every view shows the part. Every annotation is attached. Every cut list item has a balloon. The overall size is dimensioned in all three directions. Nothing overlaps or runs off the sheet. A part with holes adds "every hole is called out", and one with welds "every weld has a symbol". |
| Deleting a balloon fails "every cut list item has a balloon"; moving a view onto the title block fails the overlap check | Deleting `b5` gives "no balloon for item 2 (leg_a, leg_b, leg_c, leg_d)". Dragging the top view onto the title block holds it there (its `at`), the check names it, and the other views and the scale stay as they were. **Place with the others** puts it back. |
| Switching every member to SHS 50×50×3 updates the sheet | In the model, **All like it** → SHS 50x50x3. Back on the sheet, a leg's length dimension reads 850 instead of 860, the cut list reads SHS 50x50x3, 2 × 1200, 4 × 850 and 2 × 600, the balloons still number items 1–3, and the checks still pass. |
| Right-click the front view and ask for the leg height | The scope is `view:front`, "view front and its annotations", and the model gets the drawing's tools and no others. The packet says where the view's nodes, members and holes are on the sheet, each member's cut list item, and whether it lies flat in the view. The proposal adds `{ "type": "dimension", "view": "front", "member": "leg_a" }`, previewed on the sheet with the five checks; accepted, it reads 860. An edit to a feature from that ask is refused: `writeScope: updateFeature "leg_a" is outside the scope [view:front]`. |
| The PDF opens in a PDF reader, and its text has the title, the dimensions and the cut list | Export PDF writes one A3 page, 1190.55 × 841.89 pt, every line a vector and every word Helvetica text. Poppler's `pdfinfo` and `pdftotext` read it, and the cut list comes out row by row. Export SVG is the SVG the app shows, word for word. |

These checks are covered at three levels:
- **Node** (`tests/drafting.test.ts`, `tests/drafting-ask.test.ts`):
  - validation, commands, scope, and renames that follow onto the sheet;
  - the projection against nodes and member ends;
  - the acceptance sheet and its checks, and the SHS 50 switch;
  - a plate's drawing, with its hole callout and positions;
  - the PDF through poppler;
  - the drawing ask with a scripted model: packet, scope, rollback, the correction pass, and a refused feature edit;
  - the MCP tools, with the log replayed.
- **Browser** (`e2e/drafting.spec.ts`): the acceptance flow above, with the API answered by a script.
- **Live** (`tests/phase-l-acceptance.test.ts`, with `ANTHROPIC_API_KEY`): the leg height from a right-click, against the real model.

![The table frame's drawing in the app: the sheet, its views and annotations, the checks and the title block fields](docs/phase-l-drawing.png)

![Right-click the front view: the proposed leg dimension previewed on the sheet, with the drawing checks](docs/phase-l-ask.png)

![The exported PDF, rendered by poppler](docs/phase-l-pdf.png)

### Phase K: the agent on weldments

The section library holds the SHS drawn in Phase I, with the sizes 40 × 40 × 3 and 50 × 50 × 3. In a new part, right-click empty space and type "A 1200 × 600 table frame, 900 high, SHS 40×40×3".

| Check | Result |
|---|---|
| The table frame prompt builds after the card, from the library's profile | The model reads a frame: a table, 1200 × 600 × 900 outside, section "SHS 40×40×3", corners unspecified. The card shows the three sizes with the words they came from, and the section as **SHS 40x40x3, from the section library**. Corners is a blank, because the request doesn't say. Choose **Mitred**, then **Confirm and build**. The planner builds 8 members on nodes at the outside corners, mitred at the top, from a copy of the library's SHS (`"library": { "id", "version": 1 }`). The proposal reads "A 1200 × 600 × 900 mm table frame of SHS 40x40x3: 8 members, mitred corners. Checked against the request: 8 of 8 checks pass." Accepted, its cut list is 2 × 1200 (45°/45°), 4 × 860 (square) and 2 × 600 (45°/45°). |
| A section the library doesn't have is asked for, not guessed | Code finds the section's words in the request before it looks them up. A section the model names that the user didn't is a guess, and is blanked. "SHS 60x60x4" is not in the library: blank, with the library's sizes to choose from. "40x40x3" with two families of that size: blank, choose one. An empty library stops the request and says how to fill it. |
| The critic checks fabrication, and fails a loose member or a clash | On the built frame, each of these passes: every member connected, no clashes after trimming, no member longer than stock bar (6000 mm, or `stock_length`), and identical members grouped. Each fails when it should. A stray member gives "2 separate groups". Removing a corner joint gives three overlaps of 10,824 mm³. `stock_length` = 1000 flags the 1200 mm rails. One foot raised 0.2 mm gives "cut differently: … at 860 and leg_a at 859.8". |
| Right-click a butt joint and ask for a mitre | The joint's packet has its node, the members there and how each is cut, and the scope is the joint alone. **Mitre it** proposes `type: "mitre"` on it. Accepted, the rails are cut at 45° and the leg stops under them. An edit to another member from a member's right-click is refused by the scope. |
| In the profile card, Suggest fills the name, designations and tags | **✦ Suggest** sends the measured sizes (area, envelope, centroid, Ix/Iy, hollow or open) and nothing about the part. The reply fills the name "SHS", "SHS 40x40x3" and "SHS 50x50x3", and the tags, and says why. Every field stays editable, and a designation list that doesn't line up with the sizes is dropped. |

These checks are covered at three levels:
- **Node** (`tests/frame-ask.test.ts`): everything above, with a scripted model and the real kernel, plus butt corners and a flat rectangle.
- **Browser** (`e2e/frame-ask.spec.ts`): the prompt through the card to the accepted frame, the joint mitred from a right-click, and Suggest in the profile card, with the API answered by a script.
- **Live** (`tests/phase-k-acceptance.test.ts`, with `ANTHROPIC_API_KEY`): the frame prompt, a section not in the library, and Suggest, against the real model.

![The frame's confirmation card: the sizes with their words, the section found in the library, the corners asked](docs/phase-k-card.png)

![The proposal: the table frame previewed, with the fabrication critic's eight checks](docs/phase-k-frame.png)

### Phase J: frames, joints and the cut list

The frame is built in the browser, in a new part. The SHS profile is drawn and saved to the section library as in Phase I, with the sizes 40 × 40 × 3 and 50 × 50 × 3.
1. The parameters are `frame_w` = 1200, `frame_d` = 600 and `frame_h` = 900.
2. The nodes are the frame's eight outside corners: A to D at the top (`[0, 0, "=frame_h"]`, `["=frame_w", 0, "=frame_h"]`, …) and E to H on the floor.
3. In **Nodes**, **Members along a path**, the path `A B C D A` of the library's SHS 40×40×3 makes the four rails, with the corners mitred. The path `E A, F B, G C, H D` makes the legs.

| Check | Result |
|---|---|
| The table frame builds with no interference between members | 8 members, 8 bodies, no overlap. The outside is 1200 × 600 × 900: with **Nodes on the outside**, each member's line runs along its outer edge (`"align": [-1, 1]` for the rails). The four mitres at the top cut the rails at 45°, and each leg stops under the two rails it meets. |
| The cut list's lengths and angles match the measured bodies | The cut list reads SHS 40×40×3: 2 × 1200 mm, 45° / 45°; 4 × 860 mm, square; 2 × 600 mm, 45° / 45°. It is measured on each trimmed body: its extent along its line, and the angle of each end face. The Node test checks it against the bodies another way: each body's extent along its axis is its length, and its volume is 444 mm² × its length at the centroid. For a rail that is 1200 − 2 × 20 = 1160 mm (515,040 mm³), because each 45° end takes 20 mm off. The CSV export is the same list. |
| Switching every member to SHS 50×50×3 rebuilds the frame and updates the cut list | Select a member, then **All like it** → SHS 50x50x3: all eight change as one undo step. The outside stays 1200 × 600 × 900, the legs become 850, and the cut list reads 2 × 1200, 4 × 850 and 2 × 600. That is 3,835,200 mm³ with no interference. One undo puts SHS 40 back. |
| (Also) FreeCAD opens the frame with each member named | `examples/table-frame.cocaide.json` ("table frame (weldment)") exports eight named solids. FreeCAD 26.3 imports them by name, with the same volume (3,054,720 mm³), area, faces and bounding box (`npm run verify:freecad`). |

These checks are covered at two levels:
- **Node** (`tests/frames.test.ts`):
  - the acceptance frame, and the cut list against the bodies;
  - SHS 50, and a wider table from one parameter;
  - butt joints with the through member extended, and gaps on butts and mitres;
  - joints that can't be made (in line, too sharp), and a suppressed member;
  - end caps (and one refused on a mitred end) and gussets;
  - validation of nodes, joints, caps and gussets;
  - node moves, renames and removals that what names them follows;
  - write scopes for nodes, parameters and joints;
  - the path builder;
  - the CSVs and the weld table.
- **Browser** (`e2e/frames.spec.ts`): the whole acceptance flow above from an empty part, and on the example: a weld at a joint (353.1 mm all round: 193.1 round the mitre face, 160 round the leg), a foot cap, a gusset, and a cap refused on a mitred end.

![The table frame: mitred rails, legs under them, feet, gussets, the cut list and the weld table](docs/phase-j-frame.png)

### Phase I: weldment profiles and the section library

The section is drawn in the browser, as a normal sketch: two rectangles centred on the origin, the outer one dimensioned `=b`, the inner one `=b - 2 * t`, with the part's parameters `b` = 40 and `t` = 3.

| Check | Result |
|---|---|
| Tick "Weldment profile" and finish: the card finds `b` and `t`, shows 444 mm² and 3.49 kg/m, and suggests "hollow" and "square" | The card says "Size parameters: b = 40, t = 3 (from the sketch's dimensions)". The first size reads 444 mm² and 3.49 kg/m (steel, 7850 kg/m³). The tags `hollow`, `square` and `40x40` are suggested and ticked. Ix = Iy = 101,972 mm⁴ about the centroid. |
| Add the size 50 × 50 × 3 and save: the profile is in the section library | The new row measures 564 mm² and 4.43 kg/m. The profile is re-solved at each size, so geometry drawn at 40 follows `=b` to 50. Saved, **Sections** shows SHS v1 with both sizes, and the sketch is marked as the profile (`"profile": { "name": "SHS", "library": { "id", "version": 1 } }`). Searching "hollow 50x50" finds it, and "channel" doesn't. |
| In another part, a 900 mm member of SHS 40×40×3 and a 600 mm member of SHS 50×50×3: each is its own body with the right volume, and the members are listed with their lengths | **+ Member** puts a copy of the profile in the part and adds the member, as one undo step. Set the lengths to 900 and 600. `member_1` is 399,600 mm³ (444 × 900) and `member_2` is 338,400 mm³ (564 × 600), with no interference. The members list reads SHS 40×40×3, 900 mm, 1 off, 3.14 kg; and SHS 50×50×3, 600 mm, 1 off, 2.66 kg. |
| Clear the library: the part still opens and rebuilds from its own copy | Delete SHS from **Sections** and reload the page. The part rebuilds to 738,000 mm³ from `profiles.SHS` in its own document. |
| (Also) STEP keeps member names, and FreeCAD opens them | `examples/frame-members.cocaide.json` ("members (weldment)") exports `leg` and `rail`. FreeCAD 26.3 imports both by name, with the same volume (738,000 mm³), area and bounding box (`npm run verify:freecad`). |

These checks are covered at two levels:
- **Node** (`tests/weldment.test.ts`):
  - section properties (an SHS, an angle's centroid, a round tube), the suggested tags, and re-solving a drawn profile at another size;
  - profile and member validation, including a member of a broken profile, which points at that profile's errors;
  - members as bodies: upright and centred, rotated, anchored on the sketch origin, patterned (`leg`, `leg_2`), renamed, and grouped like a cut list;
  - the library: making a profile from a sketch, versions, search order, export and merge;
  - a part's copies: kept while they have the size, brought up to date when a member needs a new size, and refused when an update would drop a size in use.
- **Browser** (`e2e/weldment.spec.ts`): the whole acceptance flow above, the toolbar's **Member** (another like the last, undone with its copy in two steps), and editing a profile sketch, which keeps `=b` and saves version 2.

![The profile card, opened by finishing a sketch ticked "Weldment profile"](docs/phase-i-profile-card.png)

![Two legs and a rail from the section library, each its own body, listed as members](docs/phase-i-members.png)

### Phase H: multibody parts

The example is `examples/stand.cocaide.json` (in **Examples** as "stand (two bodies)"). It is a 120 × 80 × 8 base plate with two Ø10 holes, and a 120 × 8 × 60 upright plate standing on it, as two bodies.

| Check | Result |
|---|---|
| A part of two bodies rebuilds as two named solids, each measured, with no interference | `base` is 75,543.363 mm³ and `upright` is 57,600 mm³. They touch, so the overlap check reports nothing. Each is its own solid: 2 solids, 14 faces. |
| Pushed 2 mm into the base, the overlap is reported in mm³ | Set `base_t` to 10. The upright still stands at `upright_z` = 8, so the rebuild reports "base and upright overlap by 1,920 mm³" (120 × 8 × 2). Set it back, and the warning goes. |
| A hole scoped to the base leaves the upright whole | `hole_1` has `"bodies": ["base"]`. The upright stays exactly 57,600 mm³. The same hole with no list, drilled from the upright's top face, goes through both bodies. A listed body that loses nothing is an error: `hole_1: removed no material from body "upright"`. |
| STEP exports two named solids, and FreeCAD opens them by name | The STEP is an assembly `stand` with components `base` and `upright` (XCAF). FreeCAD 26.3 imports objects `base` and `upright`, with the same volume, area, faces and bounding box as Cocaide (`npm run verify:freecad`). A one-body part exports exactly as before. |
| Combine merges them into one body whose volume is the sum | **Combine** adds `upright` into `base`: one body, one solid, 133,143.363 mm³. A later feature that names `upright` is rejected, because the upright no longer exists. Subtract and common work too, and common of two bodies that only touch is an error. |
| Each body has its own colour and can be hidden; a right-click asks about that body only, and the API rejects an edit to the other | The **Bodies** panel lists each body with its colour, volume and an eye to hide it. Right-click `upright`: the scope is `ext_2` plus new features on `upright` alone. When the scripted model tries to drill the base, the API returns `writeScope: addFeature … is outside the scope [ext_2, body:upright]`, and the document is unchanged. |

These checks are covered at two levels:
- **Node** (`tests/bodies.test.ts`): everything above, plus:
  - patterns of a new body (`foot`, `foot_2`, `foot_3`);
  - selectors that name a body;
  - name errors at validation;
  - `renameBody`, including renaming the default `main`;
  - the body ask packet;
  - the measurement summary the agent reads.
- **Browser** (`e2e/bodies.spec.ts`): the bodies panel, hiding a body, the overlap warning, the hole's body checkboxes, the STEP download, Combine, and the body ask with the API answered by a script.

![Two bodies, coloured, with the overlap reported when the base is made thicker](docs/phase-h-bodies.png)

### Phase G: photo underlay

The fixture is a photo of the spec bracket from above, on a workbench with a steel rule beside it (`examples/photos`, made by `npx tsx scripts/make-photos.ts`). It is drawn so that every edge's pixel position is known: the plate spans 640 × 320 px, and the rule's 0 and 100 mm marks are 800 px apart. A second photo shows a freeform moulded part.

| Check | Result |
|---|---|
| The system refuses to export STEP until the user has confirmed the scale dimension | Drop `bracket-photo.jpg` and type "the long edge is 80 mm". The app guesses the image is a photo, and the user can switch it to a drawing. The model reads the outline and the hole in pixels. Code scales them from the typed 80 mm to give 80 × 40, Ø6.6 at (70, 20), and builds the plate. The thickness is a guess (4 mm), because a photo from above doesn't show it. The proposal is previewed over the photo. Once accepted, the photo stays pinned under the part, and Parameters marks each size as the scale, "≈ photo" or a guess. **Export STEP** is refused, with the reasons: "its scale is not confirmed … and part_t is a guess". Setting the thickness to 6 still leaves export refused. The user then picks the rule's 0 and 100 marks on the photo and types 100. Every estimate rescales with the scale; the thickness, which the user set, does not. The part is 18,994.728 mm³, the spec bracket. **Confirm scale** turns the line green, and only then does STEP export. Its header says the part was estimated from a photo, scaled from one dimension the user confirmed. |
| A freeform part is refused | `freeform-photo.jpg` is refused with "This looks freeform … Cocaide builds prismatic and turned parts; model this one by hand, with the photo for reference." Nothing is built. |

These checks are covered at three levels:
- **Browser** (`e2e/photo.spec.ts`): the photo is prepared and stored in the page, the real SDK sends it, and the API is answered by a script. The test clicks the rule's marks on the pinned photo and downloads the STEP. It also checks that the photo is found again after a reload, and that a browser without the photo shows which one to drop to pin it again.
- **Node** (`tests/photo.test.ts`): the same logic with scripted readings, plus:
  - a rule in the photo as the scale;
  - a typed number that isn't in the note becoming a guess;
  - a guessed scale that can't be confirmed as it is;
  - a disc's holes placed from its centre;
  - an agent refused the confirmation, even with `*` scope;
  - the agent session refusing STEP and STL, then writing the header note.
- **Live model** (`tests/phase-g-acceptance.test.ts`): runs both checks against Claude when `ANTHROPIC_API_KEY` is set. **No key was available where this was built, so the live-model tests for Phases D–G have not been run yet.**

![The photo pinned under the proposed part: the scale bar, and each size marked as the scale, an estimate or a guess](docs/phase-g-photo.png)

### Phase F: drawing ingest

The fixtures are a real dimensioned drawing of the spec bracket (`examples/drawings`, made by `npx tsx scripts/make-drawings.ts`): a vector PDF printed by Chromium, a clean 200 dpi scan, and a blurry scan. The drawing shows a top view and a front view, dimensions 80, 40, 6, 70 and 20, the callout "Ø6.6 THRU", and a title block: BRACKET, CD-0001, S275 STEEL, mm, third angle.

| Check | Result |
|---|---|
| A clean one-part dimensioned PDF of the bracket lands in the confirmation card with the right numbers, and builds after confirm | Drop `bracket.pdf` on the window. pdf.js rasterises the page at 200 dpi (2339 × 1655) and extracts its text layer, and both go to the model. The card shows 80, 40, 6, Ø6.6 at (70, 20), mm, third angle, BRACKET, CD-0001 and S275 STEEL, each with its quoted evidence and confidence, and no blanks. Nothing is built until **Confirm and build**. The planner then builds `sketch_1`, `ext_1` and `hole_1`, and the critic passes 6 of 6 checks. Accept, and the part is 18,994.728 mm³, the spec bracket. It is named BRACKET, and the drawing, projection, units, drawing number and material are stored in `source`. |
| A blurry drawing leaves fields blank rather than inventing them | Drop `bracket-blurry.png`. Its legibility is measured on the pixels: 2%, against 100% for the clean scan. The ask says it looks too blurry before anything is sent. The scripted model returns a confident, complete reading anyway. Every number, the units, the projection and where the holes go come back blank, with "the drawing is too blurry to read this", and Build stays disabled. Filled in from the paper copy, it builds. |

These checks are covered at three levels:
- **Browser** (`e2e/drawing.spec.ts`): the real PDF goes through pdf.js in Chromium, legibility is measured on the real pixels, and the real SDK runs with the API answered by a script. The test checks what the page sent: the 200 dpi PNG, the text layer, and a JSON-schema output format. It also opens the drawing full size from the card.
- **Node** (`tests/drawing.test.ts`): the same logic with a scripted reading, plus:
  - a misread number that is not printed on the PDF ("6.5 is not printed on the drawing");
  - legibility thresholds (a box blur of radius 3 still reads, radius 4 does not);
  - a clean scan with no text layer, read at the model's confidence;
  - the v1 limits: one part per drawing, plates and discs only;
  - an inch drawing, converted once.
- **Live model** (`tests/phase-f-acceptance.test.ts`): runs both checks against Claude when `ANTHROPIC_API_KEY` is set (not yet run: see Phase G).

![The drawing's confirmation card: the page, the views found, and every number with the text it was read from](docs/phase-f-card.png)

### Phase E: part-level prompt

| Check | Result |
|---|---|
| "80 x 40 x 6 plate, four 6.6 holes 8 mm from corners" produces the plate without a human fix | Right-click empty space and type the request. Every number is in the request, so there is nothing to ask. The planner builds `sketch_1` (80 × 40, fully defined), `ext_1` (6) and `hole_1` (Ø6.6, 8 mm in from both edges), plus a 2 × 2 `pattern_1`. Their sizes are parameters `plate_w`, `plate_h`, `part_t`, `hole_d` and `hole_inset`. The critic passes 6 of 6 checks: rebuilds, one solid, 80 × 40 × 6, 4 holes, Ø6.6 each, centres at (±32, ±12) through 6 mm. Accept, and the part is 18,378.913 mm³. |
| "a plate with some holes" asks instead of guessing | The result is **Needs your numbers**, with blanks for width, height, thickness, hole diameter, where the holes go, and how many. Nothing is built until they're filled. The check is in code: when a scripted model *invents* 80 × 40 × 6 with Ø6.6 holes and calls them stated, each comes back as "80 is not in the request" and is still a blank. |

These checks are covered at three levels:
- **Browser** (`e2e/part.spec.ts`): the real SDK with the API answered by a script, filling the card through to a built part. It also covers a question about the whole part.
- **Node** (`tests/part-ask.test.ts`, `tests/intent.test.ts`): runs the same logic with a scripted model, plus:
  - M6 standard sizes;
  - inch conversion;
  - grid, circle and point patterns;
  - the critic catching a wrong part;
  - the single correction pass.
- **Live model** (`tests/phase-e-acceptance.test.ts`): runs both checks against Claude when `ANTHROPIC_API_KEY` is set. **No key was available where this was built, so the live-model tests for Phases D and E have not been run yet.**

![The confirmation card: what was read, where each number came from, and blanks for the rest](docs/phase-e-card.png)

### Phase D: right-click ask

| Check | Result |
|---|---|
| Right-click `hole_1`, "make it 8 mm", changes that diameter only | The packet is `hole_1` with parent `ext_1`, no children, measured Ø6.6 × 6 deep, and write scope `[hole_1]`. The proposal lists exactly `hole_1 diameter: 6.6 → 8`, and the viewport previews it at 18,898.407 mm³. Accept writes it as one undo step; every other feature is byte-identical. |
| Right-click a sketch entity, "pattern the part", is refused as out of scope | With **Just this** chosen, the scope is `sketch_1/r1`, meaning r1 and the constraints on it. (With the default, the whole part, the same ask is a proposal: `e2e/context-menu.spec.ts`.) The model's `addFeature` comes back as `writeScope: addFeature "linearPattern_1" is outside the scope [sketch_1/r1]`. The ask ends as **Out of scope** with nothing to accept, and the document is unchanged. |
| "What is this face" returns text and does not write | A question is explain-only. The model is offered no write tools at all: only `measure`, `getFeature` and `escalate`. It gets one picture, framed on the face with the face outlined. The ask ends as **Answer**, with no proposal, and the document is unchanged. |

These checks are covered at three levels:
- **Browser** (`e2e/ask.spec.ts`): the page runs the real Anthropic SDK. Playwright answers its calls to `api.anthropic.com` with scripted Messages API responses and records what the page sent: the packet, the tools offered, and the user's words last and unchanged.
  - The same file also covers the conflict rule (a user edit drops the open proposal and keeps the prompt) and "fix this error" with apply-immediately.
- **Node** (`tests/ask.test.ts`): runs the same logic with a scripted model, plus:
  - rollback inside an ask;
  - the one-correction-pass limit;
  - the one-feature rule for faces and edges;
  - reads limited to what the packet names.
- **Live model** (`tests/phase-d-acceptance.test.ts`): runs the three checks against Claude when `ANTHROPIC_API_KEY` is set. **No key was available where this was built, so it has not been run against the live model yet.**

![Right-click hole_1, "make it 8 mm": the proposal, previewed](docs/phase-d-ask.png)

### Phase C: agent tools

| Check | Result |
|---|---|
| Scripted tool calls build the bracket with zero UI | A client starts the real server over stdio on a new file with scope `+`, then calls `addFeature` three times (sketch, extrude, hole). Volume 18994.728336 mm³; `validate` is clean. The file the server saved is `examples/bracket.cocaide.json` byte for byte |
| A bad diameter returns the error string and leaves the document unchanged | `updateFeature hole_1 {diameter: -2}` → `updateFeature rejected: hole_1: diameter: must be greater than 0 (got -2)`. `{diameter: 500}` is valid by the schema but breaks the part, so the transaction rolls back: `updateFeature rolled back: hole_1: removes all the material: nothing of the part would be left`. In both cases the file, the revision and the volume are unchanged |
| A tool call aimed at `ext_1` while scope is `hole_1` is rejected | `updateFeature ext_1` → `writeScope: updateFeature "ext_1" is outside the scope [hole_1]`; so are `deleteFeature ext_1` and `setParameter plate_t` (ext_1 uses it). The file is untouched, and `updateFeature hole_1` still goes through |
| The agent can add a hole, change a parameter, export STEP, take an iso screenshot | `addFeature` of a second hole; `setParameter plate_t` 6 → 10 with `ext_1.distance = "=plate_t"` (31,315.761 mm³), and `undo` back to 6. `exportSTEP` writes `bracket.step`, which OCCT reimports at the same volume and FreeCAD 26.3 opens as one valid solid named `bracket`. `screenshot iso` returns one 800×600 PNG |
| Every agent command is logged next to its revision | The JSONL log starts with the full document; replaying it reproduces every revision hash and the final file |

That suite is `tests/phase-c-acceptance.test.ts`; it drives `src/mcp/server.ts` through the MCP SDK client. The FreeCAD check runs when `FREECAD_CMD` is set. `tests/agent-session.test.ts`, `tests/scope.test.ts` and `tests/parameters.test.ts` cover the rest.

![An agent screenshot: the flange, iso, with a selector's matches highlighted](docs/phase-c-agent-screenshot.png)

### Phase B: human modeller

| Check | Result |
|---|---|
| A human makes the bracket with no JSON editing | In the browser: New → Sketch on Top → draw a rectangle → select it, type width 80 and height 40, centre it on the origin (the sketch reads "Fully defined") → Finish → Extrude, depth 6 → click the top face → Hole, centre 30, 0, diameter 6.6. Volume 18,994.728 mm³. The document those clicks produce is the spec's bracket, the face selector included (`planar, normal +Z, pick largest`) |
| Undo returns the previous solid | Undo walks back one edit at a time (diameter, centre, the hole itself) to the 19,200 mm³ plate; redo walks forward to the bracket again |
| A bad selector shows the error, not a crash | Fillet the hole rim by clicking it, then make the hole smaller: the fillet row reads `edges: selector matched 0 edges (wanted circle edges radius 3.3 on the planar face normal +Z)`, the rest of the part still rebuilds, STEP export is refused, and undo clears it |
| The bracket built in the browser opens in FreeCAD | The STEP the **Export STEP** button downloaded opens in FreeCAD 26.3 as one valid solid named `bracket`, 18994.728336 mm³ |

These are `e2e/phase-b-acceptance.spec.ts`. `e2e/modelling.spec.ts` covers the rest: editing a sketch dimension, cancelling a sketch, line chains that close themselves, circles, arcs and slots, sketch on a face, suppress, drag-to-reorder, refused moves and deletes, fillet and chamfer by picking edges, linear and circular patterns, and the JSON tab.

![The sketcher: dimensions, degrees of freedom, suggested constraints](docs/phase-b-sketcher.png)

![A plate sketched with relation glyphs, Smart Dimensions, fully defined in black, and a line's right-click menu](docs/sketch-relations.png)

![Right-click a face: Sketch on this face, Hole here, Normal to, and Ask AI…](docs/context-menu.png)

### Phase A: document and kernel

| Check | Result |
|---|---|
| The spec's bracket JSON rebuilds | `examples/bracket.cocaide.json` is the spec's JSON verbatim; 3/3 features rebuild, no errors |
| Volume matches hand calc within 0.1% | 80×40×6 − π·3.3²·6 = 18994.728336 mm³; kernel gives 18994.728336 (difference below 1e-10 mm³) |
| STEP reimports | Exported STEP read back by OCCT: valid, 7 faces, same volume |
| STEP opens in FreeCAD | Every example (bracket, mounting plate, flange) opens in FreeCAD 26.3 as one valid solid; volume, area, face count and bounding box match Cocaide to 1e-6 |
| Selector survives a thickness change | Plate thickness 6 → 10 (and → 3): `hole_1`'s selector still resolves to the top face, the hole is still through, volume matches the new hand calc |

That suite is `tests/bracket.acceptance.test.ts`. FreeCAD verification is `scripts/verify-freecad.ts`; it needs a FreeCAD install, which is not a project dependency.

## Modelling in the browser

- **Units.** Millimetres (metric) throughout, and only millimetres: every length field says mm, every angle °, masses are in g or kg, and the `mm` badge in the top bar and **Settings → Units** say so. Parts are stored in millimetres.
- **The toolbar** has a picture over each tool's name, in tabs: Features, Reference, Bodies, Weldments and Evaluate, with **Sketch** pinned to their left (see [Part modelling](#part-modelling-phase-o) for what is on each). A tool that needs something it doesn't have yet (Combine with one body) is greyed out and says why. The feature tree shows the same picture for each feature. The left column's sections fold under their headings; **Nodes** starts folded on a part without nodes.
- **Mouse, the usual CAD way.** Middle-drag rotates (freely, no fixed up), Ctrl+middle-drag pans, Shift+middle-drag zooms, Alt+middle-drag rolls. Middle-click the part and the next rotation turns about that point; a middle double-click fits. The wheel zooms at the pointer, rolled toward you to zoom in. Left-click selects (Ctrl- or Shift-click adds); right-click opens the menu for what is under the pointer; right-drag pans. In a sketch, middle-drag pans and a left-drag on empty space draws a selection box: left to right takes what is wholly inside it, right to left everything it touches. **Settings → Mouse** has a trackpad scheme (left-drag rotates, Shift+drag pans, pinch zooms) and reverses the wheel.
- **Keyboard, the usual CAD way.** Ctrl+1 to Ctrl+7 are Front, Back, Left, Right, Top, Bottom and Isometric; Ctrl+8 is Normal to the selected face (again, from behind). F fits, Z and Shift+Z zoom, the arrows turn the view 15° (Shift: 90°, Ctrl: pan, Alt: roll), Space opens the view menu, S brings the tools to the pointer, Enter repeats the last tool, Delete deletes the selected feature, F9 hides the left column, Ctrl+S saves, Ctrl+O opens, Ctrl+Z and Ctrl+Y undo and redo. Ctrl+K opens the command palette. With no tool running, X, E and V filter the selection to faces, edges or vertices. In a sketch: V select, D Smart Dimension, L line, R rectangle, C circle, A arc, O slot, P point, G polygon, T trim, E extend, M mirror, Q construction, Ctrl+B finishes (the Shift keys of the other draw tools are under [Sketching](#sketching)). **Settings → Keyboard** lists every command: click one and press a key to change it (a command that had that key loses it), Backspace to clear it; most model tools have no key until you give them one. The settings are kept in this browser, and **Reset to defaults** puts them back. Ctrl+N, Ctrl+T and Ctrl+W belong to the browser.
- **Sketch** starts a sketch on the Top, Front or Right plane, a reference plane, or a flat face you clicked. Draw with Line (clicks chain; clicking the first point closes the loop), Rectangle, Circle, Arc (centre, start, end), Slot (two centres, then the width) and the other draw tools under [Sketching](#sketching).
- **Relations.** While you draw, the sketch infers them, and a small icon by the pointer shows which: a point dropped on an end, centre or the origin is **Coincident** with it; on a line's middle, **Midpoint**; anywhere on a line, circle or arc, **Coincident** (on it); a line drawn nearly level or plumb comes out **Horizontal** or **Vertical**. Select geometry (Ctrl-click adds) and **Add relations** offers the ones that fit: Horizontal, Vertical and Fix for a line; Parallel, Perpendicular, Collinear and Equal for two lines; Tangent for a line and a circle or arc; Concentric, Tangent and Equal for two circles or arcs; Coincident and Midpoint for a point and a line; Symmetric for two points and a line; Coincident, Horizontal and Vertical for two points. Right-clicking geometry offers the same. Each relation shows as a green glyph beside what it holds (on both, for a pair); click one to select it, Delete removes it, and **Relations** in the sketch toolbar hides them.
- **Smart Dimension** (D): click a line for its length, a circle for its diameter, an arc for its radius, a rectangle's side for its width or height, or two things (points, lines, circles) for the distance or angle between them, then click where it goes. The Modify box opens with what it measures now: type a number or `=expression` and Enter. Two points can be dimensioned aligned, level or plumb. Dimensions are drawn on the sketch with extension lines and arrows; double-click one to change it. The panel lists the same dimensions with their values. The first length or distance given to a sketch scales the whole sketch to it, its proportions kept (sketch the shape roughly at any size, then give it its first real size); the view follows when that is a big change. Two level points are dimensioned horizontally, two plumb ones vertically. A point under the pointer (the origin under a line's end too) is picked before the line. **Model snaps** (beside See-through on the view while sketching) turns off the part's edges and vertices catching clicks and snaps, for sketching over a busy part.
- **Defined state.** Geometry that can still move is blue; fully defined geometry is black, and the sketch says **Under defined** (with the degrees of freedom left), **Fully defined**, or **Over defined** in red when a relation doesn't hold. A relation that repeats or contradicts what the sketch already fixes is refused. Drag points, corners, circle edges or whole entities, and the solver keeps every relation. **Finish** turns the session into one undo step.
- **Extrude** and **Cut** use the selected or latest sketch. A new cut points into the material. Click a flat face, then **Hole**: the Hole Wizard drills where you clicked (or at every point of a sketch selected in the tree). Click edges (shift-click for more), then **Fillet** or **Chamfer**. Select one or more features in the tree, then **Pattern → Linear pattern**, **Circular pattern** or **Sketch-driven pattern**, or **Mirror**. [Part modelling](#part-modelling-phase-o) has every feature and its options.
- Picks become selectors that are checked to find exactly what was clicked. The most robust form is preferred, such as "the largest face facing +Z" or "the edge between this face and that one". Four picked corners become "straight edges parallel to +Z". Position (`near`) is used only when nothing else tells two faces or edges apart.
- In the tree, select a feature to edit it in the Properties panel. Each field commits on Enter or blur as one command. You can also suppress, move up or down, drag to reorder, and delete. Moves that break a reference are refused and the notice says why.
- Ctrl+Z / Ctrl+Shift+Z undo and redo any change to the document. Inside a sketch they undo sketch edits. The Document tab is the same document as JSON.
- **Parameters** (left panel) are named numbers. Type `=plate_t` or `=plate_t * 2 + 1` in any number field; the field shows what it evaluates to, and a bad expression is shown and not committed. Changing a parameter is one undo step, and sketches whose dimensions use it are re-solved. The sketcher works on numbers but keeps every expression whose value you did not change.
- **The Member command.** **Member** (Weldments tab), **+ Member** on a size in **Sections**, and **Members along nodes…** in **Nodes** all open one panel in Properties, with OK, Cancel and a pin that keeps it open for the next group. Every change builds the members in the view as they will be; OK keeps them as one undo step, Esc (or Cancel) takes them away, Enter is OK.
  - **Size**: a searchable list, the sizes used lately first, then the part's own, then the section library by family. **Browse or make sections…** opens Sections. It remembers the last size and settings.
  - **Along**: **Sketch lines** (click lines of any sketch or 3D sketch in the view, they light up; click one again to take it out; **All lines of…** takes a whole sketch), **Nodes** (a path such as `A B C D A, A E`), or **Two points** (one member, 1000 mm along X beside the others until you set its ends; after OK it is selected, its properties open). With nothing to run along yet, the command starts on Two points.
  - **On the line**: **Outside of frame** (the lines are the frame's outside edges: each section sits on the side away from the middle), **Centred** (the profile's anchor on the line), or **Custom**: any of the nine points of the section on the 3 × 3 grid, and a turn of 0, 90, 180 or 270°.
  - **Corners**: **Mitre**, **Butt** (with **Posts**, **Rails** or the **Longer** member running through) or **None**. A member ending on another's side is butted to it. Members already there from another sketch are left alone: purlins or girts drawn on a sketch of their own start at the frame's points but aren't mitred into it (click the corner's marker to join one).
  - A member's properties also take an **Offset**: the section moved off its line across and up it (as seen from the To end), in mm or an `=expression`. A purlin sits on a rafter's top this way. Expressions can read a member's section by its profile's keys: `=rafter_1.d` is that member's depth (`b`, `tf`, `t` … as the profile lists them). Members of a C or Z purlin section running level are named `purlin_1`, `purlin_2` …. Pattern and Mirror are on the Weldments tab too, and take every feature picked in the tree. A Mirror can take a linear or circular pattern among its features: each of the pattern's copies is mirrored (the far wall's bracing). With no plane picked, Mirror uses a plane of the part's own that runs through its middle, by reference, else the middle itself.
  - The summary says how many members and joints it makes and how many metres of section, the lines that already have a member (left out), and any end that stops short of a member (by how much, so the sketch can be fixed).
  - The members follow the sketch: ends that meet share a node that follows the sketch point it is on (**Nodes** shows `l1.end` with a link; **Unlink** keeps it where it is). They are named by how they run (`post_1` within 10° of upright, `rail_1` within 10° of level, `brace_1` otherwise); rename one in Properties and its joints, end caps and gussets follow. The members and joints made together go in a folder, "Frame on <sketches>". Edit the sketch (drag a corner, change a dimension) and the members and their joints follow it.
- **Corners.** Every corner of a frame (where members meet) has a marker in the view, coloured by how it is joined: green a mitre, orange a butt, grey none. The tip says what it is ("butt · post_1 runs through"); a click selects it, and its **Corner** panel opens (selecting the joint in the tree opens it too):
  - its type: **Mitre** (two members ending at an angle), **Butt** or **None** (the joint goes; the members are left as they are);
  - for a butt, its **arrangement order**: the first member runs through, and each one after it is trimmed to every one before it. Move members up and down, or pin one to the top; a member that passes through the corner can only be the first. Hovering a member's row lights it up in the view;
  - **Cycle** (or **C** with the corner selected) steps through the usual arrangements: mitre, then butt with each member running through in turn, then none;
  - the gap between the cut faces, and **Add a gusset** or **Add a weld**. Each change is one undo step.
- **Frame layouts.** **Sketch → Frame layout…** adds a frame's sizes as parameters and a layout sketch driven by them, then opens the Member command with its lines picked, so the next step is a size and OK:
  - **Wall or panel**: a rectangle on Front with posts evenly between its sides. It is a dimensioned 2D sketch (`width = frame_w`, `height = frame_h`, each post at `frame_w * k / (n + 1)`), so it re-solves when they change;
  - **Box** (table, stand): a 3D sketch `frame_w × frame_d × frame_h` (posts through at the corners);
  - **Pitched portal**: posts `frame_h` to the eaves, the ridge `frame_rise` above, repeated in bays `frame_bay` apart, joined at the eaves and the ridge.
  Change a parameter and the frame follows. The agent has the same as `frameLayout`.
- **3D sketches.** For a frame that isn't flat (a pitched roof, splayed legs), **3D Sketch** (Weldments tab, or the Sketch menu) draws points and lines in space:
  - each click in the view places a point on the work plane through the last point, snapped to a grid whose step suits the zoom, and draws a line to it from the last point. The grid is drawn around that point, and the tip shows the offset and length;
  - **along an axis**: from the point you're drawing from, point roughly along X, Y or Z (on screen, within a few pixels of that direction) and the line locks to that axis (on the ground plane, XY, any of the three, so you needn't Tab to go up; on a plane turned to with Tab, its own two axes): its guide shows in the axis's colour and the tip says "Along Z". So a post goes straight up from a corner of another sketch without changing planes. A point of the sketch or another sketch's end or corner under the pointer still comes first;
  - **type a length** while a line is under way (the tip shows it) and press Enter: the point goes exactly that far along the line, e.g. 800 up the Z axis. Pointed within 3° of X, Y or Z, it goes square along that axis. Start with `=` for an expression (`=bays*bay`): it is kept in the point, so the line follows the parameters. Esc clears what was typed;
  - **Tab** turns the work plane (XY, XZ, YZ: the plane buttons in Properties too) for lines that aren't along an axis. A click on an existing point joins it, and Esc or a double-click ends the line;
  - a click near a corner of the part, or another sketch's end, centre or point, lands exactly on it (the tip says which). The point is placed there as numbers; it doesn't follow the part afterwards;
  - drag one of the sketch's points to move it on the work plane through where it was (snapping as clicks do). An offset stays an offset, so the points measured from it go with it; a press and release in place is a click on it, which starts the next line from it;
  - each point is at coordinates or measured from an earlier point (`from` / `by`). Properties lists them; type an exact offset (or `=expression`) and every point measured from it moves too. Lines show their lengths and can be construction;
  - a click on another sketch's point (a line's end or middle, a centre) or partway along its line makes a point that follows it (`{ "sketch": "gable", "point": "r1.end" }`, or `{ "sketch": "gable", "point": "r1", "t": 0.3 }`). Properties shows what it follows, with Unlink. A purlin drawn onto two rafters follows them when the roof's pitch changes;
  - the **Member command** takes its lines like a sketch's, the nodes following its points (`p2.at`), so editing an offset moves the frame and its joints.
  - its points and lines are references for everything else: a sketch snaps onto them (a line drawn from one of its points is tied to it, and follows it), and Plane, Axis and Point take them (`{ "sketch": "frame3d", "entity": "p2" }` for a point, `{ "sketch": "frame3d", "entity": "l1" }` for a line, with `"at": "start"`, `"end"` or `"mid"` for a point of it).
- **Stairs.** **Stair** (Weldments tab) lays out a straight, L (quarter landing) or U (half landing) stair from floor-to-floor height and a going: the fewest risers under the limit (190), and it says what breaks the rules (riser 115–190, going 240–355, 2R + G 550–700, at most 18 risers a flight) and the headroom under the floor above (2000) as you type. **Add the stair** puts two LVL stringers a flight (cut level on the floor or landing and plumb at the top), treads housed into them, closed risers if asked, and a landing on bearers in the part, in a folder, as one undo step. The agent's `stair` tool does the same.
- **Wall frames.** **Wall frame** (Weldments tab) sets out a timber wall from its length, height and rough openings, as a framer would: a bottom plate broken at the doors, a double top plate, studs at the spacing, king and jack studs, a doubled LVL lintel over each opening when the wall carries load (a flat head when it doesn't), sills, cripples, noggings and plasterboard linings. The counts, metres of each size and what doesn't fit (an opening too near an end or another, a head above the lintel) show as you type. The lines go on a sketch along the wall and the members on them with their joints, in a folder, as one undo step, so editing the sketch moves the frame. The agent's `wallFrame` tool does the same.
- **Frames.** **Nodes** (left panel) are named points; type `=frame_w` in a coordinate to tie it to a parameter. With two nodes or more, **Members along nodes…** opens the Member command on a path of them. A member's Properties set its ends (a node or a point), the point of the section its line runs through (a 3 × 3 grid, seen from its To end), and **All like it**, which switches every member of that size at once. **From end cut** and **To end cut** cut an end on a plane (Top, Front, Right or a plane feature; a face of another body in the file as `{ "face": … }`), with a gap: a stringer's foot level on the floor, its head plumb against the trimmer, a rafter's seat on a raked plate. The member is built on until its whole section reaches the plane. The labels say where each end is ("From end cut (top, node C)"), and the gap moves the plane toward the member: in from a floor, or up from the Top plane to a head height (a rod's head cut at `=eave-25`). A joint at that node leaves a cut end to its cut unless the joint lists the member. They also cap either end. A joint's Properties are its corner's panel (above); a mitre's **Add an end plate** puts a bolted plate in it (a portal's knee or apex): it opens the joint by the plate's thickness (its gap, 20 to start), the plate is the sections projected onto the mitre plus a margin (a top margin of 0 keeps it flush with the rafter's top, clear of a purlin), with a pair of bolt holes `gauge` apart at each row. **A pair** makes it two plates, half the gap each, one welded to each member and bolted face to face (the usual bolted knee). A part whose properties mark it a fastener (`"fastener": true`: a bolt set, a nut, cast-in anchors) may pass through a member whose hole isn't modelled: the assembly Check lists that overlap as expected. The Check compares solid by solid, so a frame of hundreds of members against hundreds of bolts stays quick. End plates, end caps and gussets can be patterned and mirrored with their frame. The **Cut list** tab is the cut list and the weld table, each with **Export CSV**.
- **Appearance.** Colour the part, a body, the faces a feature makes (a hole's walls, a fillet) or an assembly component. Click a body's swatch in **Bodies**, open the **Appearance** section (the part, what is selected, and every colour that is set, each with ×  to go back), or right-click a face, body, feature, the part or a component's Appearance field. The picker has neutrals, metals, timber, plain colours and clear finishes, the colours you used lately, any colour by hex or the system picker, a finish (matte, satin, gloss, metallic) and an opacity; each choice is one undo step. Hovering a swatch or dragging the opacity or colour shows it on the model before you keep it; the eyedropper takes a colour from the screen; Copy and Paste carry a look from one thing to another; with two or more bodies (or features) selected, **All** colours them together; **Clear all** takes every colour off, each in one undo step. A face shows the most particular colour set: its feature's, its body's, its body's material's, the part's, then the part's material's (picking a preset material gives that material's look); with none, the view's own colour for each body. Colours are never geometry: the mass and the drawings don't read them, but STEP files carry them (each body, coloured faces, opacity, each component), so the next CAD tool opens the part as it looks here.
- **Weldments.** A dimension in the sketcher can be typed as an expression too (`=b - 2 * t`), and it stays one. Tick **Weldment profile** and **Finish**: the profile card names the section, lists its sizes with their area and kg/m, and tags it, and **Save** puts it in the **Sections** tab. "Not now" keeps the sketch; its Properties have **Save as a weldment profile…** for later. In **Sections**, **+ Member** on a size opens the Member command with that size (on Two points in a part with nothing to run along: OK adds a 1000 mm member along X beside the others; set its ends, length or rotation in Properties). The toolbar's **Member** opens it with the selected member's size. The **Bodies** panel lists the members, with alike ones counted together, and a newer library version offers to update the part's copy.

## Part modelling (Phase O)

Phase O turns the modeller into a full parametric part modeller. Everything below is a field in the same JSON document, so the right-click AI and the MCP server can use all of it too. The model toolbar is in tabs: **Features** (shape, dress and pattern features), **Reference** (planes, axes, points), **Bodies**, **Weldments** and **Evaluate** (Measure, Mass Properties, Section); **Sketch** is pinned to the left of them. Ctrl+K opens the command palette, which finds and runs any tool by name.

![The Hole Wizard: three M6 counterbores at a sketch's points, the numbers from the ISO table and the callout in Properties](docs/phase-o-hole-wizard.png)

### Sketching

- **Draw tools.** Line (L), Centreline (Shift+L), Midpoint line; Corner rectangle (R), Centre rectangle (Shift+R), 3-point rectangle, Parallelogram; Circle (C), 3-point circle (Shift+C); Centrepoint arc (A), Tangent arc, 3-point arc (Shift+A); Straight slot (O), Centrepoint slot (Shift+O); Polygon (G, 3 to 40 sides, inscribed or circumscribed); Point (P); Ellipse (Shift+E), Partial ellipse and Spline (Shift+S). Related tools share a flyout that remembers the one you used last. In a line chain, A switches the next piece to a tangent arc and back.
- **Splines and ellipses.** A spline runs through the points you click: double-click or Enter ends it, and clicking its first point closes it. Its points and end tangents can be dimensioned and related like any others. An ellipse is its centre, the end of its major axis and its minor radius; a partial ellipse adds its start and end angles.
- **Relations and dimensions** work on the new entities too (an ellipse can't yet be tangent to a circle, arc or another ellipse). Besides the Phase N set there are intersection and coradial relations, arc length, a linear diameter, and distances to a circle's centre, nearest side or farthest side. Relations are inferred while drawing, and you can type a length or angle while a tool is running.
- **Status.** The status line says Under defined (with the degrees of freedom left), Fully defined or Over defined. When it is over defined, the Relations panel lists the relations and dimensions that conflict, with a one-click fix for each. **Fully Define** adds the dimensions and relations the sketch still needs, from the origin or a point you pick. **Check sketch** lists open ends, crossings and overlaps that would stop a feature.

### Sketch references

- **Reference edges.** Click a model edge in the sketcher and dimension or relate to it: it becomes a purple reference entity that is re-projected from the model on every rebuild, so the sketch follows when the model changes. **Convert Entities** copies picked model edges (or a face's outline) into the sketch as profile geometry that stays linked.
- The sketch's own X and Y axes can be used in any relation or dimension, as the origin already could.
- A sketch can sit on a default plane, a plane feature or a flat face, with an offset, flipped, and with its X direction set. A sketch on a face follows the face.

![A circle dimensioned 12 mm from a model edge of the plate (the purple reference) and 10 mm from the sketch's X axis, fully defined](docs/phase-o-sketch-references.png)

### Sketch editing

- Trim (T) and power trim, Extend (E), Split, sketch Fillet and Chamfer, Offset, Mirror (M), linear and circular sketch patterns, Move, Copy, Rotate and Scale, and Explode (a rectangle or slot into its lines and arcs). Each keeps the relations that still apply and adds the ones the edit implies, so a mirrored copy moves with the original.
  - **Offset**: hover a line, arc or circle (or a rectangle or slot) to see its chain's offset; click it to pick it (Ctrl or Shift adds more), then point to the side you want: the preview follows the pointer, in or out of a closed shape, either side of an open chain. Click there to place it, or press Enter (Reverse turns it round). One offset dimension holds it all. Offset inward by more than a fillet, the arc drops out and its sides meet in a sharp corner; a short side the offset closes over drops out the same way. Several shapes picked together each go their own way out (or in).
- Closed regions are shaded, so you can see what will extrude.

![The sketcher: a plate fully defined in black, relation glyphs, Smart Dimensions, and a line's right-click menu](docs/sketch-relations.png)

### Dimensions and expressions

- Name a dimension (`width`) and use it anywhere: `=s1.width / 2` in another sketch or in a feature's field. A **driven** dimension measures without fixing anything, is shown in parentheses, and can still be read by expressions.
- Expressions have functions (`sqrt`, `sin` in degrees, `min`, `max`, `round`, `hypot`, `pi`, …), units (`25.4mm`, `1in`, `30deg`, converted to millimetres and degrees), comparisons, and `if(condition, then, else)`, as in `=if(w > 100, 8, 6)`. A cycle is found and named.
- Renaming a parameter, a dimension or a sketch rewrites every expression that reads it. Double-click a dimension on the model to change it, or drag an extrude's depth handle (whole millimetres, one undo step).

### Reference geometry

- On the **Reference** tab: **Plane** (offset; parallel through a point, an edge's midpoint or a circle's centre; at an angle about an axis; through three points; midplane; normal to an edge or curve; through a line and a point; through two lines; through a line, square to a plane; tangent to a cylinder, parallel to a plane or nearest a point; half way between two points; best fit through 3 to 8 points; the part's or a body's centre plane), **Axis** (two points, an edge, a cylinder, two planes, a point and a plane's normal) and **Point** (coordinates, a centre, an intersection, on an edge). Select faces, edges, vertices or planes first, and the tool works out which kind you mean. For Plane: a face (offset); a face and a vertex, midpoint or centre (parallel through it); a plane and an edge (at an angle about it, or, when the edge slants out of it, standing square to the plane along it); an edge and a point off it, or two edges (through them); two faces (half way); two points (half way between), three (through them), four or more (best fit); an edge (square to it; with one of its own ends, square to it there); a cylinder and a plane or point (tangent). **Midpoints and centres:** with the Vertices filter on (V), or while a field that takes a point is active, the pointer snaps to the middle of an edge and the centre of a circle or arc as it does to a vertex, so "this face, through the middle of that edge" is two clicks; references to them follow the model like any other.
- **Sketches as references**: in the Model tab, a click on a sketch's point (a corner, a line's end or middle, a centre) or on its line, arc or circle drawn in the view selects it, Shift adds more, like a face or edge; 3D sketches' points and lines too. Plane, Axis and Point read it as they read the part's vertices and edges: Top and a sketch's corner gives a plane parallel to Top through the corner; three sketch points a plane through them; a 3D sketch's line an axis along it; a line's end a point there. Each follows the sketch.
- **Up to a point**: an offset plane has an **Up to a point** field: pick a vertex of the part or a point of a sketch (in the view) and it becomes parallel to its plane through that point, instead of a distance.
- The default planes, origin and axes are listed at the top of the tree and drawn in the view. Sketches, mirrors, patterns, revolve axes and extrude end conditions can all use any of them, or a face or edge of the model, through one reference system.

### Features

- **Extrude and Cut**: blind, midplane, through all, up to next, up to a face, up to a vertex, offset from a face; a second direction; a start offset; a draft (on ellipse and spline profiles too); a thin wall from an open sketch; picked regions of the sketch; Intersect.
- **Revolve** and **Revolved cut** about a sketch line or any axis, in one or two directions, solid or thin.
- **Sweep** and **Swept cut**: a profile (or a plain round tube) along a sketch, model edges or a helix (pitch, turns, taper, left or right hand), with twist. **Helix (spring)** winds a coil about an axis, cylinder or circular edge. **Loft** and **Lofted cut** through two or more sketches, smooth or ruled, open or closed, ending in a point if you like. **Rib** from an open sketch line.
- **Shell** (remove faces, inward or outward), **Draft** faces about a neutral plane, **Scale** bodies.
- **Fillet** with a radius that varies along the edge, or several radius sets in one feature; **Chamfer** by one distance, two distances, or a distance and an angle. Edges can come from picks, whole faces or whole features. Their panel puts the size first, then the edges as short chips, one per edge found ("Straight · 120 mm", "Circle · R 3.3", with its body in a part of several): a count by kind ("5 edges: 4 straight, 1 circle"), **Clear**, × on a chip to take that one edge out, hovering a chip lights its edge in the view, and a long list folds after eight. An edge that an upstream change has taken away shows in red ("an edge that isn't there now"), to re-pick in the view or remove; every other edge stays. Whole faces and the edges a feature made are under **More ways to choose edges**, open by itself when the feature uses them.
- New shape features choose an operation: a new body, add, remove or intersect.

### Holes and patterns

- **Hole Wizard**: simple, counterbore, countersink or tapped, ISO metric M3 to M24, with close, normal or loose fit. The numbers come from the table; a number you type wins, and **Use the table** takes it back. One hole, several centres, or every point of a sketch; blind, through all or up to next. The callout ("3× Ø6.6 THRU, CBORE Ø11 × 6.5 DEEP", "M8×1.25 - 6H") is shown in Properties and goes on the drawing.
- **Linear pattern** in one or two directions, **circular pattern** over a full turn or any angle, and **sketch-driven pattern** at a sketch's points or a table of positions. Each repeats one or several features, takes its direction from an edge, axis or face picked in the view, and lets you untick instances to leave them out.
- **Mirror** several features about a face or plane.

### Evaluate and view

![Section view through the bracket's hole: the cut faces hatched, with the plane and offset in the panel](docs/phase-o-section.png)

- **Rollback bar**: drag it (or right-click a feature, **Roll back to here**) to see and edit the part as it was at that point; new features go in at the bar.
- **Measure**: pick two faces, edges, vertices, planes or axes for the minimum distance (and the angle, for planes and lines), or one for its area, radius, centre or direction.
- **Mass Properties**: volume, area, mass, centre of mass (marked in the view), moments and products of inertia and the principal moments, per body or for the part, with **Copy all**.
- **Section view** on any plane or flat face, moved by an offset and flipped, with the cut faces hatched.
- **Assembly section**: Assembly → Section cuts the whole assembly the same way, up to three planes, the cut faces in each component's colour; components can be left whole, and it is kept apart from the part's own section.
- **On a phone: the touch viewer**: a phone's browser (with "Desktop site" off) opens a viewer instead of the full app: the model fills the screen, the project's name, **Open** and **Share** at the top, and big buttons at the bottom. One finger turns the model, two pinch to zoom, drag to pan and twist to roll it (past a few degrees, so a pinch doesn't roll it), a double tap zooms in where it lands (on empty space: fits it all). **Views**: fit, 3D, top, front, side, back, perspective. **Measure**: tap a face, edge or corner for its size or place, and what it is part of with that piece's size ("sofa: 3,401 × 1,881 × 820 mm"); tap a second for the distance between them. **Section**: Plan (cut level, like a floor plan), Front or Side, a slider to move the cut, Flip, Off. **Parts**: the assembly's components (or a part's bodies) to hide and show. **VR notes** (when there are any): read and edit the pins, accept or reject the furniture moved in VR. An assembly opens assembled. **Full app** switches to the full app (remembered on the phone; the floating **Viewer** button switches back); ticking "Desktop site" gives the full app too, as does a computer or a headset. Pinch, pan, twist and double tap work in the full app's view on a touch screen as well.
- **On a phone: Walk**: **Walk** in the phone viewer's bar puts you in the model at eye height (at the VR start point if there is one), full screen. Look around by moving the phone (its motion sensor; on an iPhone it asks first); with no sensor, or if you'd rather, **Drag** turns you by dragging instead. Hold a finger on the screen to walk where you look (easing up to a walking pace); two fingers walk backward; dragging a finger turns you as you go. Walls stop you (you slide along them), you step up stairs and follow the floor; **Walls** off walks through them. Double tap a floor to jump there. **Start** takes you back. The **sun** button (it shows the time) opens the date and time: a month either way, a slider through the day from sunrise to sunset, **Midsummer**, **Midwinter**, **Equinox**, **Now**, and how it looks: **Shadows** (the sun stands where it is for the VR site, with real-time shadows), **Soft shading** (corners, where walls meet and the floor under furniture darken a little; the same shading as VR, worked out once from the model in the background, so it costs the phone next to nothing as you walk) and **Edges** (the model's edges in dark lines as VR draws them, a little thicker for a phone's screen); the choice is remembered. The round shutter takes a photo of what you see (it goes to the same Photos as VR); the thumbnail beside it, and **Photos** in the viewer's top bar, open them to view, share, download or delete. **Done** comes back to the viewer. A card the first time says how it works. The screen stays on while you walk.
- **Share project**: **Share** in the top bar sends the open project to another device (a VR headset, another computer) with a 6-digit code. On this device, **Get a code** and keep the dialog open; on the other, open Cocaide, **Share**, type the code under **Get a project**, **Get it**: the project opens there (Ctrl+Z brings back what was open). The two browsers connect directly (WebRTC, through PeerJS's free public server, which only introduces them): the project goes compressed from one to the other, encrypted, and is not stored anywhere. Anyone with the code can take a copy while it is open; it closes with the dialog, with **Stop sharing**, or after 15 minutes. Both devices need to be online. There is no size limit: a big project (one carrying a .glb model can be tens of MB) goes in pieces, both devices showing how far it has got ("Sending… 40% of 21.3 MB"); the other device only gives up if nothing arrives for 30 seconds, so keep **Share** open on this one until it says **Sent ✓**.
- **VR walkthrough**: open Cocaide in a VR headset's browser (on a Meta Quest, the Browser app) and a **VR** button appears in the view's bar; on a computer it stays hidden, and Settings → VR says what it is. In VR the model is at full size around you, the floor under your feet. Left hand: the trigger throws an arc, let go to teleport where it lands (onto floors only, on any level); the stick walks (following the floor up stairs and steps, and down again when you walk off a table, a deck or a stair); X opens the menu; Y goes back to the start. Right hand: the trigger uses the tool picked in the menu; the stick snap-turns left and right, and held up or down (a quarter of a second, so a flick on the way to a turn doesn't) lifts you like a lift (to sit on a sofa or stand at a bench at its real height, rather than standing on it; you can walk about lifted, and a teleport puts you back on the floor); A undoes; B cuts the roof off (hides what is more than 2.3 m above the floor you stand on). Small labels on the hands say what each button does.
  - **Menu** (X, point and pull a trigger; the right hand's ray stops on the panel, drawn over it, with a small ball where it points, lit blue over a button): the tools, *Snap* on or off, clear the measures, **Show / hide** (every component, or every body of a part, by name: click to hide or show it, a page at a time; rays, measures and teleporting go through what is hidden; *Cut above* there, or B, still cuts away everything above head height), **Go to…** (the start and the places saved, a click to stand at one; *Save this spot* keeps where your head is and the way you face as "Spot 1", "Spot 2"…, saved in the file when you leave, to rename or remove at the desk in Settings → VR → Places, and listed again on the next visit; *Wrist map* there switches the plan on the wrist between shown when you look at it, always and off), **dollhouse** (the whole model small in front of you, its floor at table height, to hold like a part: a grip in it or pointing at it picks it up and carries and turns it with your hand, both grips turn it and stretch or shrink it, the stick pushes it away or pulls it in; *Cut above* follows it, cutting it at head height above its floor however it is held; point the trigger at a floor in it and let go to stand there at full size, facing the way it faces you), the next pin, undo, exit.
  - **Bare hands**: put the controllers down and VR goes on with your hands (hand tracking; drawn as pale, see-through hands with lit edges, as the headset draws its own): a pinch is the trigger (left: aim and let go to teleport; right: the tool, or a click on the menu where the hand points), a fist is the grip (carry furniture, hold a part or the dollhouse), the left palm turned up and pinched opens and closes the menu, and a right thumb swipe left or right turns you. The rest (back to the start, cut above, undo) is in the menu. With bare hands nothing of the controllers is drawn (no cones, no button labels, and no rays: the right hand's ray shows only while it points at the menu, the wrist plan, a spoken pin or what the tool lands on); the menu's bottom line lists the gestures instead. Pick a controller up and it takes over again (a Quest that keeps tracking a controller you've put down doesn't get in the way: the hand works that side).
  - **Plan on the wrist**: turn your left wrist toward you and a small floor plan of the model shows on it, cut just above the floor you stand on, with a dot for you and an arrow the way you face. Point the right hand at a spot on it and pull the trigger to stand there (on the floor or deck at that spot, nearest your level). Settings → VR → Wrist map makes it always shown or never.
  - **Settings** (top right of the menu): the wrist map (when you look, always, off), the menu floating or on your hand, the labels on the controllers on or off, the snap turn (30°, 45°, 90°), walking with the stick, and dimming the edges while walking. Kept in this browser, the same settings as Settings → VR at the desk. The left hand's label makes way whenever that wrist is turned to you (where the plan shows). With the camera out and the menu shut, neither hand shows its cone or ray, so nothing gets in the way of framing a photo.
  - **Menu on the hand**: *Menu on my hand* in Settings (or Settings → VR → Menu) holds the menu above your left hand, smaller, so it moves with you; *Menu floats* puts it back in front of you. While it is on the hand, the plan makes way.
  - **Measure**, **Points** (the menu's measure row): click two points, or hold the trigger and let go like a tape; with *Snap* on the ends snap to corners (within 60 mm) and edges (within 40 mm), off they go where you point. The length floats over the line. Before the first click, the point under the ray says how high it is above the floor beneath it (a sill, a bench top). A measure taken on a slope says both how far along and how far up (↔ 2,400 · ↕ 300).
  - **Measure**, **Faces · holes**: point at a face and it lights up with what it is: *Ø12 hole*, *Ø40 round*, *R5 fillet*, *flat face*. Click it for a card (the number big, a few words under it): a hole's or round face's diameter and depth (or length); a flat face's area and whether it is level, plumb or sloping (and by how much). Click a second face for the two together, drawn as a dimension from the point you clicked on the first face, with its card: two parallel flat faces give the **gap** square to them (a wall's thickness, a room's width, with the closest distance too when they are offset); two holes give the **centre to centre** distance and wall to wall; anything else the distance from your point to the second face (and the **closest** distance between the faces when that is less), with a hole's centre to a face and the angle between faces that aren't parallel. While one face is picked, pointing at another already says the answer. One card a measure, on dark glass with an amber bar (cyan for what you are pointing at), hung just above its line or face and kept readable from across the room; A undoes, Clear clears.
  - **Pin**: drop a note pin where you point; it opens a keyboard on the menu panel as it lands (pins from older files, tagged *Too tight*, *Move this*, *Love this* or *Check this*, still show in their colours): point and pull the trigger on the keys (a capital starts each sentence by itself; Shift, Space, backspace, Clear), then Done or X; what you typed goes on the pin, its label wrapped into a tidy block and sized to the words (a few words on one line, a longer note a few lines, at most eight). **● Speak** on the keyboard records the note instead (up to 30 seconds, from the headset's microphone; the browser asks the first time): where the browser can make out speech, what you say is typed in as you say it, and either way the recording is kept on the pin (🔊 on its label) and plays back in the VR notes at the desk. In VR, point at a 🔊 pin (its label grows a little) and pull the trigger to hear it, again to stop: whoever walks the model after you hears your notes where you left them.
  - **Move furniture** (the Move tool): point at a bed, sofa, chair, table... and click the trigger to pick it: it goes green and a ring with two knobs appears round it on the floor. Click more pieces to pick them too (they move and turn as a group); click a green piece again to let it go. Click a knob to turn the group 10° that way, or hold the trigger on a knob and sweep it round the ring (10° steps). Hold either grip to carry the group along the floor (the stick turns it 10° while you carry it); let go to put it down. With nothing picked, the grip carries the piece you point at. The grip carries only in Move: switching to another tool lets go of what was picked. A moved piece keeps its colours (a chair's frame and its cushion). A undoes a move or a turn. Only furniture moves (bodies or parts named for it); walls, benches and robes stay put.
  - **Finish** (the menu's **Finish** tool): try finishes on at full size. The Finish page has a tab a group (**Paint**: warm white, sage, terracotta, charcoal, concrete and more; the picker's neutrals, metals, timbers and colours), its swatches in their colours; pick one and pull the trigger on a wall, a floor, a bench or a piece of furniture and all of it takes the finish at once. *Take a finish off* puts one back as it was; A undoes. The finish is drawn over the surface, under its black edges, so you still point, measure and teleport onto it as before (a piece moved in VR carries its finish). Each body's last finish is kept as a proposal when you leave, and shown again next visit.
  - **Holding a part** (the Model tab, no start point set): the part floats in front of you at true size (a big one shown smaller to fit), on a lawn with a metre grid. Grip to pick it up, pointing at it or reaching into it: it follows the hand, turning with it; let go and it stays where it is in the air. The holding hand's stick pushes it away or pulls it in. Both grips: move it with your hands, turn it, and spread them to scale it up (together to scale down); measures stay true size, whatever size it is shown. A undoes the last measure or pin (one at a time), B puts it back to true size (1:1) where it is, Y brings it back in front of you; the menu has Measure, Pin, Spin it (a slow turntable), Walk in it (stand in it at full size, as a part with a start point does; Hold it goes back). Measure snaps to corners and edges within about a centimetre and a half of what you see, and its lengths and pins are drawn at a hand's size.
  - **Sun and shadows** (the menu's **Sun · 14:00** button): the sun stands where it really is in the sky for the site, date and time, and the model casts real-time shadows from it onto itself and the ground (one 2048 shadow map fitted to the model, longer as the sun gets lower). The light follows the sun: warm and low at sunrise and sunset, a dark sky once it is down. The Sun page moves it: a month or a week either way, an hour or 15 minutes either way, **Midsummer**, **Midwinter** and the **Equinox** (by the site's hemisphere), **Now**, **Sunrise** and **Sunset**, **Play the day** (half an hour of sun a second), and **Shadows** off and on (lighter on a big model), and **Torch**: a warm spotlight from the left hand, for a site visit after dark (VR says so when it starts at night). **Soft shading** (on to start with, remembered on the headset): corners, the floor along walls, round furniture's feet and under things darken a little, as light really falls. It is worked out once from the model, not every frame, so it costs the headset nothing while you look around: a grid over the model holds how far each point is from the nearest surface, worked out in the background when VR starts (a second or two for a house) and again when what is shown changes (a body hidden from the list, furniture moved), and each surface looks a little way out from itself to see how close something is. It darkens the sky's light fully and the sun's partly, and it is in the camera's photos too. Off takes it out of the materials altogether. If the headset's graphics driver can't build the shading, it turns itself off so the model still draws, and the Sun page shows the driver's message. It shows where the sun is ("sun 33° up in the N"), the day's sunrise and sunset and the site. What the menu does is for the visit: the file keeps what was set at the desk. Set the site in Settings → VR → **Site**: paste its latitude and longitude ("-33.87, 151.21", or "33.87° S 151.21° E"), its clock's offset from UTC (guessed from the longitude) and which way north is in plan (degrees counter-clockwise from +X; 90 means +Y is north). A date and time there starts VR at that moment (this year), else it starts now, and *Shadows* there can start it with shadows off. With no site set, VR guesses one from the computer's clock and says so on the Sun page. In the file: `vr.site` (`latitude`, `longitude`, `utcOffset`, `north`) and `vr.sun` (`month`, `day`, `minutes` after midnight, `shadows`).
  - **Camera** (the menu's **Camera** tool): your right hand holds a camera with a live screen on its back (the shot as it will come out, with a rule-of-thirds grid), and the trigger takes the photo: a white flash on the screen, a shutter click, and the shot held there a moment. Your hands, rays, the menu and labels are never in it. The right stick zooms (14–85 mm) instead of lifting you. The Camera page: lens presets **16**, **24**, **35**, **50 mm** (full-frame equivalents); the shape: **3:2**, **16:9**, **Square**, **Portrait 4:5**; how it is held: **Free** (as your hand holds it), **Level** (no tilt sideways), **Upright** (walls stay vertical when you aim up or down, like an architect's shift lens); **360° photo** (the whole view round you from your eyes, level, the way you face in the middle: a 4096 × 2048 panorama tagged so photo apps and sites show it as one you can look round; held into a dollhouse, from the camera's lens; opened in Photos at the desk, drag or swipe to look round it, the wheel or a pinch to zoom); **Pins & measures** in the photo or not; **Grid** on the screen; the Sun (the photo has the sun and shadows you see); **◀ Menu** back to the main menu with the camera still in your hand; and **Put camera away**. While you hold it, that hand's pointer is hidden. The lens is at the camera's glass and works at a dollhouse's size too, so you can hold it into the small model and shoot a room as if you stood in it. Photos are 2400 px on the long side, saved as JPEG in this browser (not in the project file), named after the project and the time. Back at the desk, **Photos (n)** in the view's bar opens them: a grid, tap one to see it big (arrow keys or swipe for the next), **Download**, **Share** (where the browser can), **Delete** (asks twice), **Download all**.
  - **Quick on big models**: rays (the teleport arc, the tool pointer, the floor under you) go through a tree of the model's triangles built when VR starts, so a house of hundreds of thousands of triangles doesn't slow the arc down.
  - **Back at the desk**: pins and moves are saved in the file as notes, not changes. Moved furniture shows as an orange ghost where it was put, linked to where it is; a **VR notes** chip at the top of the view opens the list: write a note on a pin, tick it off when it has been dealt with (it goes grey, drops to the bottom of the list, and **Next pin** in VR skips it) or take it away; **Accept** a move (it becomes a Move feature on the part that holds the body: one undo step) or **Reject** it; **Accept all** / **Reject all** do every move in one step. Finishes tried in VR are listed with their swatch and shown in the view while the notes are (as accepting them would make it look); **Accept** makes one the body's appearance (on the part that holds it, in an assembly: every copy of that part, which the notice says; a .glb model's component takes it itself), **Reject** leaves it as it was. Measures taken in VR are kept too (drawn as amber dimension lines, and again in VR next time) until taken away. The magnifier beside any note glides the view to it.
  - Settings → VR → **Set the start point in the view…**: click the floor where you want to stand, then the way to face; it is saved in the file, shown as a figure in the view, so whoever opens it in a headset starts there. Settings → VR also has smooth or snap turning, the turn step, walking speed, the comfort vignette, the roof cut height and **Picture** (smoother: fewer pixels for a big model; sharper: crisper writing, harder work for the headset). To get a project onto a headset, use **Share** (below), or open it from a link, `?open=<url of a .cocaide.json>`.
  - While a model loads (a file from a link downloading, the kernel starting, the part or an assembly's parts building) a thin bar runs along the top of the window: it fills as an assembly's parts come in, moves along when how far can't be told, and fades once everything is in.
- **Assembly parts: edit and replace**: a part put in from a file (or an example, or STEP) is carried in the assembly's file, a copy of its own; the assembly's own part ("This part") is the Model tab, and changes there show at once. Select a component: **Edit part** opens a carried part on the Model tab with every tool, a bar saying whose part it is; **Done** puts it back (every component using it updates, one undo step), **Cancel** leaves the assembly as it was, and a reload in the middle keeps the edit going. **Replace from file…** puts a newer copy of the part in from its file (.cocaide.json or STEP): every component using it updates where it is, and its mates find their faces again where those still exist (a mate whose face is gone shows red: pick it again).
- **Mates: which way round**: every mate that has two ways round has a **Flip** in its properties, saying which way it is now. Flat faces coincident or a distance apart: face to face, or aligned (the same way). Parallel, concentric, and edges or axes in line: aligned (the same direction) or anti-aligned (opposite), set from how the parts sit when the mate is made. Angle: measured the other way (θ ↔ 180° − θ). Distance: **Flip side** puts the part on the other side of the first face. **Tangent** (new): a round face on a flat one (Flip: the flat face's other side), or two round faces touching side by side (Flip: one inside the other). Perpendicular has no other way round.
- **More mates**: **Lock** holds two parts together as they are now (pick anything on each; they move as one; "Lock here again" keeps a new position). A concentric mate's **Lock rotation** stops it spinning about the axis (the part is then fully placed). **Limit** on a distance or angle mate turns it into a range (min to max): the parts can sit anywhere in it, dragging stops at its ends, Solve brings a part outside it back to the nearer end, and the panel says where it is now.
- **Bolt holes**: select a component with holes (a cleat, a frame with end plates) and press **Bolt its holes**. Each hole is followed along its axis through the holes it lines up with (the web behind a cleat, the other plate of a pair), and on through any material touching the stack where there is no hole. That gives the grip. The bolt is the size the hole clears, M5 to M24 with the hole 0.4 to 3 mm over the shank (Ø6.6 takes M6) (a Ø22 hole takes M20), unless **Bolt size** says otherwise. Its length is the shortest stock length that takes the grip, a washer, the nut and two threads past it. The head goes on this component's side, or **On the far side**. Each bolt is a fastener part (hex head, shank, washer and nut, part number `M20x70`), made once per size, length and grip and then reused, and placed as a fixed component. The bolts join the component's patterns and mirrors, so every copy gets its own. Holes that already hold a bolt, or something else along their axis (a rod), are left out. A message names any part the bolts pass through where it has no hole, so you can drill it to match. A pattern copy you pick stands for its original. On the warehouse, this gives the knee and apex pairs M20x70 at grip 40, and the purlin cleats M12x30 at grip 11.9 (cleat plus purlin web).
- **Component patterns**: select a component, **Pattern this component**: copies along a direction at a spacing, with an optional second direction for a grid (a base plate at every column of every frame: `=bay` × `=bays+1`, then `=span-post_1.d` × 2). Every number may be an =expression of the part's parameters and dimensions, the direction too (`=cos(pitch)`, 0, `=sin(pitch)` up a roof slope), so the copies follow the model. Copies follow their original (moved, turned or mated), and count in the parts list, interference, drawings and STEP. A pattern can carry several components (both walls' girt cleats); it is listed under **Patterns** in the tree. In the file: `"patterns": [{ "id", "components", "direction", "spacing", "count", "direction2"?, "spacing2"?, "count2"? }]`.
- **Component mirrors**: **Mirror this component** (component panel) puts its mirror image about a plane of the assembly: Front, Top or Right, moved by an offset (`=span/2`, the middle, when the part has a `span`). Its pattern copies are mirrored too, and the copies follow the original. The copy is the same part placed as its mirror image: exact for a part symmetric about one of its own middle planes (a plate, a cleat). **Opposite hand** makes each copy the part reflected instead (a left-hand bracket for a right-hand one): exact for any part, drawn, measured, checked for interference and exported reflected, and listed as its own line in the parts list ("bracket (opposite hand)"). **Group turned as one** keeps the same parts but turns the whole set (each pattern copy's) half a turn about an upright line in the plane, so parts fitted to each other stay fitted: mirror a cleat together with its bolts and the copies' bolts are still in the copy's holes, whatever the cleat's shape. Listed under **Mirrors** in the tree; in the file `"mirrors": [{ "id", "components", "plane", "offset"?, "hand"?: "opposite" | "together" }]`.
- **Mates to default planes, nodes and datum features; values as expressions**: the selected component's row has **Front**, **Top** and **Right** buttons, and a **Node / datum…** list of its part's frame nodes (a portal's corners B, C…) and its own plane, axis and point features. A node or a point is coincident with, or a distance from, a plane, an axis or another point (a cleat's origin on the knee node). In the file: `{ "component", "node": "B" }`, `{ "component", "datum": "plane_1" }`. Pick one on each of two components (or a plane and a face) and mate them, so a plate is mated to the building's planes without hunting for faces. A distance or angle mate's value may be an =expression of the part's parameters and dimensions (`=post_1.d/2`, half the column's depth); the file keeps the expression. A new distance mate keeps the part on the side it was on (**Flip side** for the other).
- **Positions as expressions**: a component's Position and Rotation take =expressions of the part's parameters as well as numbers (a purlin cleat at `=67.1*cos(pitch)`, `-60`, `=eave+67.1*sin(pitch)`, turned `=-pitch`): kept in the file, so it follows a steeper roof or a taller eave. Moved by hand or by mates, a coordinate becomes a number again.
- **Duplicate** (component panel or right-click): another of the component, turned as it is, beside it, ready to move or mate.
- **Interference: touching isn't a clash.** Each overlap is measured for how thick it is. Faces lying on each other (a cleat flat on a purlin's web, which comes out a few mm³ by the numbers) count as touching and aren't listed.
- **Sub-assemblies (an assembly in an assembly)**: Insert → From a file… takes a `.cocaide.json` that has an assembly of its own (a shed, a gate, a kitchen run) and puts it in as one component: its parts where it keeps them, moving together. It is listed once in the parts list ("shed (sub-assembly, 47 components)"), mated by a face of any of its parts (pick a face of its wall and one of the slab: coincident, distance…), moved with the handles or Position, hidden, isolated, exploded and carried in VR as one piece. Sub-assemblies nest (a gate in a fence in a yard). In the kernel it is one compound of its parts' solids, so STEP export (one named product holding its solids), interference (it clashes as one component; overlaps inside it aren't counted) and drawings take it as one component. **Edit part** on it opens it on its own Assembly tab (its parts, its mates); Done puts it back and every copy updates. In the file it is a part document with an `assembly` in the outer assembly's `parts`; its components' `at` and `rotation` are where it keeps them, in its own frame.
- **.glb models in an assembly** (Insert → From a file… on the Assembly tab takes a `.glb`): furniture made elsewhere (a 3D model generator, a maker's download) carried in the file as a mesh part, drawn with its colours and texture on the desktop, the phone viewer and in VR. Select it: its properties show its size as modelled; type its real width, depth or height and the rest follow in proportion. Place it with Position and Rotation (or the handles). It is picked, hidden, isolated and measured point to point like any component, and in VR it is furniture you can pick up, carry and turn (a move accepted at the desk moves the component). It has no features, faces to mate or solid, so STEP export, interference and drawings leave it out. In the file it is a part with no features and a `mesh` (`{ "glb": "<base64>" }` or `{ "url": "https://..." }`, with its `scale`); the document stays one `.cocaide.json`. A .glb is big (a few MB, a third more as text): a project carrying one is too big for the browser to keep across a reload, so save it as a file. For VR, keep a model to tens of thousands of triangles (a generator's remesh or low-poly option) and its textures to 1–2K; compressed .glb files (Draco, meshopt) aren't read: export without compression. Replace from file… on a model puts a newer .glb in, keeping its size.
- **The timber shed example** (Examples → timber shed (assembly)): a 5000 × 2000 garden shed, 64 components from 22 parts: the MGP10 timber frame (wall frames and rafters, H3 bottom plates) as the project's own part, plywood cladding and roof sheets, the door, the window, two workbenches and two shelving units, with its drawing sheets. Its test (tests/example-timber-shed.test.ts) checks the document and builds the frame and every part.
- **The engine example** (Examples → engine (assembly)): a single-cylinder engine and its intake manifold, eleven parts held by every kind of mate: coincident (face to face, aligned, and on default planes), distance (aligned, flipped, and a 0–60 limit on the piston's stroke), parallel, perpendicular, angle (it turns the crank: set it to 40° and the rod and piston follow), concentric (aligned and opposed; the piston's rotation locked), tangent (the pipe resting on its stand) and lock (the wrist pin to the piston). The cylinder is see-through, so the piston and rod show. Its test (tests/assembly-engine.test.ts) builds it with the assistant's tools from parts put in out of place, checks every part comes home exactly, and checks the piston against the slider-crank formula as the crank turns.
- **Small things that were easy to get wrong**:
  - **Angle mates are signed.** They're measured about the direction square to both things, from the first to the second. So 60° and −60° are the two turns, not the same one, and Flip turns it the other way (its limits mirrored). An angle between two things that are already parallel stays unsigned (0–180°), as before.
  - **Mate arrows.** A mate hovered in the tree (or the selected one) shows an arrow for each side's direction, labelled: blue for the first part, orange for the second. "Aligned" or "opposed" is then something you can see.
  - **Lock notices.** A lock holds two parts as they are now. When one of them had no other mates, the notice says it was locked wherever it happened to be, so place it first and use "Lock here again". Lock rotation on a concentric says the same.
  - **Picking through labels.** With Ctrl, Shift or Cmd held, the handles' labels let the click through to the face under them.
  - **Fit on insert.** Each part put in is brought into view.
  - **A view picked while it loads stays.** A big assembly comes in component by component; it is framed when it first shows, and again as more comes in only until you turn, pan, zoom or pick a view: then the view is yours.
  - **Sketch plane up (`yDir`).** A written-out sketch plane takes `"yDir"` (the sketch's up) instead of `xDir`. A plane facing +Y otherwise has its own y pointing down (−Z), so a sketch y of +10 lands 10 lower; the rebuild now warns when a written-out plane's up points down.
  - **Component names as said.** The assistant's mate tools accept a component named as it reads, with spaces or other case ("cylinder head-1" for `cylinder_head-1`), when only one matches.
- **Dragging parts**: press on a part that isn't fixed and drag: it follows the mouse (across the view, at the depth you grabbed it), as far as its mates let it: mated flush it slides along the face, a pin slides along its hole, a limit stops it at its end; a part its mates hold every way doesn't move (and says so). The parts connected to it follow as their mates let them (a part locked or mated to another that is free brings it along; a linkage moves with the link dragged), while the fixed parts stay put; every part moved is one undo step. A click still selects it, Ctrl or Shift-click picks faces for a mate, and the fixed part doesn't drag. The selected part's arrows and turn handle move it the same way, live. Esc while dragging puts it back.
- **The mates tree**: each mate says what it is with its value ("Distance 20 mm", "Angle 0–110°", "Concentric, rotation locked", "Lock") and what it joins ("pin-1 round face Ø6 ↔ plate-1 flat face"). Hovering a mate lights up the two faces or edges it holds in the view (a lock: both parts); hovering a component lights it up. Each row has Suppress and Delete buttons (and a component's, Hide and Delete); right-click a row for its menu (Flip, Flip side, Suppress, Delete; for a component Hide, Fix, Isolate, Edit part, Replace from file…, Delete); the Delete key deletes what is selected.
- **Assembly measure**: Assembly → Measure measures across components: click a face or edge for its size (named with its component), a second for the distance and angle between them, the closest points drawn in the view; no Ctrl needed, a third pick starts again, and it makes no mates while it is on. Distances come from the placed parts' shapes: exact for flat faces and straight edges, to the display tessellation for curved ones.
- **Display styles**: shaded with edges, shaded, hidden lines removed, hidden lines visible, wireframe; perspective; zoom to selection; previous view. They are remembered for the document.
- **Selection filters** for faces (X), edges (E), vertices (V), planes and **bodies (B)**: with Bodies on, a click selects the whole body (Ctrl or Shift adds another, or takes it out). While a feature that takes bodies is open (Mirror bodies, Move/Copy, Delete/Keep, Combine, a cut's bodies), the filter switches to bodies by itself: click as many bodies as you want in the view, and click one again to take it out. Box select, hover highlighting in the tree, and hovering a feature in the tree lights up what it is built on and what is built on it.
- **The right-hand panel** (Properties, the sketch's panel, the drawing's panel) docks at the side, **minimises** to a strip along the screen's edge (point at the strip, or click it, and the panel slides out over the view; move away and it tucks back in; it stays out while a feature is open; the pin docks it again), or **pops out** as a window you drag by its title and resize from its corner (the pin puts it back). The choice is remembered.

### AI tools

The right-click AI and the MCP server get the same new tools:
- inspection: a part summary, faces, edges, a measurement between any two things, a sketch with its solved geometry, a face's plane, the datums, and a screenshot (in the part's colours, as the app shows them; more shots of the same revision reuse its mesh);
- **batch**: several edits, all or nothing, with a dry run that reports the volume and what each step made;
- helpers: **sketchProfile** (draws rectangles, circles, slots and polygons and dimensions them, keeping `=expressions`), **fullyDefine**, and **holes** (a bolt circle or grid as a hole and its pattern);
- **plan** with a self-check after the build, and a bigger turn and token budget when the AI builds a part;
- a sectioned **reference** with worked examples, fetched a section at a time.

## Right-click menus and Ask AI

Right-click anything for its menu:
- a feature in the tree: Edit feature, Edit sketch, Suppress, Rename, Delete; a failed rebuild row the same;
- a face in the viewport: Sketch on this face, Hole here, Normal to, Zoom to fit, Hide its body; an edge: Fillet, Chamfer;
- empty space: Sketch on Top, Front or Right, the standard views, Undo;
- a body: Hide, Select its faces, Export as STEP, Save as a part, Delete body; a parameter: Delete;
- in the sketcher, geometry: the relations it can take, Smart Dimension, Construction geometry, Delete; a relation or dimension: Edit value, Delete; empty space: the sketch tools, Show relations, Exit sketch;
- on the drawing sheet, a view or annotation: Delete; empty paper: Balloon every item, Export PDF.

The last entry of every menu is **Ask AI…**, which opens the ask panel about that thing. The panel is labelled with the target ("Ask about hole_1").

**What the AI may change.** By default, anything in the part: what you right-clicked is where you pointed, not a fence. The packet then carries an outline of the whole part beside the target, the agent can read any feature, it gets every tool (the part's, the sketches' relations and dimensions, the drawing's), and it can add as many features as the request needs. **Just this** in the panel (or **Settings → Assistant → May change**) limits it to what you right-clicked, with the scopes below. Either way the result is a proposal you accept or discard. Under the prompt box are scoped actions such as *Hole here*, *Fillet this edge*, *Fully define this sketch*, *Fix this error*, and for a weldment *Mitre it* (a joint) or *Swap its size* (a member). Each is a prompt with the intent already filled in; the ones that need a number put the text in the box for you to finish. Right-click empty space to ask about the whole part (see below).

**Attachments.** The **+** beside the prompt box attaches reference files to the request; you can also paste a screenshot into the box or drop files on the AI window (dropped elsewhere, a drawing or photo still starts a new part as before). Images (PNG, JPG, WebP, GIF; scaled to at most 1568 px and sent as PNG or JPEG), PDFs, text files (TXT, MD, CSV; up to 100,000 characters) and DXF or STEP files (sent as a summary: a DXF's units, layers, entity counts and extents; a STEP file's header and product names) show as chips you can remove. Limits: 6 files, 10 MB per image, 20 MB per PDF, 30 MB together. Claude gets images and PDFs as they are; a local model (Ollama) gets images if it has vision, and a PDF as its text layer plus its first pages rendered as images.

**The window and the history.** The AI window stays open while you click the model, the tree or the view; it closes with its Close button, or Escape when nothing is typed. Text you typed and didn't send comes back when you reopen the ask on the same thing. Every request is kept in the window's **History** tab for that part: the prompt, the files' names, what the assistant said, its tool calls, the changes it proposed and whether you accepted or discarded them. Click one to read it again (with the conversation it belongs to), **Follow up** to ask more with that conversation sent along (the earlier requests, replies and changes as a summary; the packet shows the part as it is now), **Download** to save it as JSON, or **Clear history**. The history is kept in this browser per document name, not in the part file, so part files stay small and don't carry your prompts to whoever gets them.

**Tool issues.** When the AI hits a problem with Cocaide's tools it is logged, whichever assistant ran the ask (Claude, Ollama, Claude Code or Grok through the bridge): every tool call that failed (not the ones your own write scope refused), anything the bridge reported (Cocaide's tools not loaded, a version of the part that failed the checks), and the AI's own reports: it has a `reportToolIssue` tool and is told to use it when a tool looks buggy, refuses what it should take, is described wrongly, or doesn't exist for what you asked (it says what it tried, what happened and what would have helped, then carries on). After an ask, a line says how many issues it logged. The AI window's **Tool issues** tab keeps them across parts and sessions in this browser, groups alike ones (same tool and error, names and numbers aside) with a count, and **Copy report** / **Download report** gives them as one Markdown report, with the AI's reports first and an example call and request for each, ready to paste into a chat with whoever works on Cocaide; **JSON** gives every entry, **Clear** empties it.

**The packet is the prompt** (`src/ask/packet.ts`). It holds:
- the target node, its parent and its direct children;
- the target's own measurements (for a hole, its measured diameter and depth);
- the selector for a picked face or edge;
- the error, if the feature failed;
- the parameters the target uses;
- for a member, the sizes its profile has in this part and its measured cut; for a joint, its node and the members there;
- the write scope.

The user's text comes last, unchanged. A visual prompt ("what is this face", "make it look like…") adds one image, framed on the target and outlined.

**Scope with Just this** (`src/ask/packet.ts` → `scopeFor`, enforced by `apply`):

| Right-click | May change |
|---|---|
| Sketch entity or constraint | that entity, and constraints on it (`sketch_1/r1`) |
| Sketch | its entities and constraints, not the feature or what uses it (`sketch_1/*`) |
| Feature | its fields, or a new child that references it (`hole_1`) |
| Face or edge | one new feature that uses that face or edge (a hole drilled into it, a fillet of it, or a sketch on it with its cut); the feature that made the face is untouched |
| Failed rebuild | the feature named in the error |
| Parameter | that parameter |

**Cheap before smart.** The agent answers if the packet is enough. Otherwise it changes one field, then makes a scoped edit, and if none of those fit it escalates ("cannot be done from here"). A question gets no write tools, so it cannot write.

Edits run in a sandbox copy of the document. Each one is a checked transaction, kept only if nothing newly fails. The agent gets one correction pass after it sees the result. What comes back is a **proposal**: the list of changes down to the field, and volume before and after, previewed in the viewport. Accepting it replays the agent's commands on your document as it is then, as one undo step. **Apply immediately** (per prompt, off by default) accepts it as soon as it checks out.

If you edit a feature the open proposal touches, the proposal is dropped and your prompt is kept (spec 6.4).

Every ask is logged in the browser next to the revisions it produced:
- the target, prompt and model;
- each tool call with the sandbox revision and hash after it;
- whether the proposal was accepted, and the hash of what was accepted.

**Settings → Download ask log** saves it as JSON Lines.

**Model.** The default is Claude Opus 5.5 at low effort; Sonnet 5.5 and Haiku 4.5 can be chosen under **Settings**. The SDK is loaded on the first ask, not with the app. What leaves the machine is the packet, plus the one framed image for a visual prompt. Modelling and STEP export never need a key.

## Local models (Ollama)

The assistant can run on a model on your own computer through [Ollama](https://ollama.com) instead of Claude. Everything else is the same: the same agent, tools, context packets, checked transactions with rollback, write scopes, proposals you accept or discard, and the ask log. Nothing is sent anywhere else, and no API key is needed.

**Set it up (Windows 11):**

1. Download and install Ollama from **ollama.com/download**. It runs in the background; its icon sits in the system tray.
2. Pull a model, in a terminal (or with **Pull a model** in the settings):
   ```sh
   ollama pull qwen3.5:9b
   ```
3. Let the hosted site talk to it. Ollama only answers web pages whose origin it allows; pages on `localhost` are allowed by default, the GitHub Pages site is not. In a terminal:
   ```sh
   setx OLLAMA_ORIGINS "https://mattymattmattmatt.github.io,http://localhost:*"
   ```
   then quit Ollama from its tray icon (right-click → Quit) and start it again from the Start menu, so it reads the new setting. (macOS: `launchctl setenv OLLAMA_ORIGINS "<same value>"` and restart the app. Linux with systemd: `systemctl edit ollama.service`, add `Environment="OLLAMA_ORIGINS=<same value>"`, then `systemctl restart ollama`.)
4. In Cocaide: **Settings → Assistant → AI provider: Ollama (local)**. The status line should say *Connected to Ollama …*; pick the model, press **Test connection**, then **Save**.

The hosted page is https and Ollama is `http://localhost:11434`. Browsers treat `localhost` as a trustworthy address, so this works; Chrome may ask once whether the site may access devices on your local network: allow it. If Ollama runs on another machine, its address has to be reachable from the browser and allowed the same way; nothing more than that is supported.

**Which model** (sizes from the Ollama library's tag pages, November 2026):

| Model | Download | Notes |
|---|---|---|
| `qwen3.5:9b` | 6.6 GB (Q4_K_M) | Recommended. Tools, thinking and vision (drawings, photos and screenshots work). |
| `qwen3.5:4b` | 3.3 GB (Q4_K_M) | The smaller fallback: fits an 8 GB GPU with room to spare and answers faster, but is less reliable on long builds. |

Any Ollama model with tool support works; the settings show what the chosen one can do (tools, vision, thinking, its maximum context). A model without vision still edits and answers, but cannot read a dropped drawing or photo (the ask says so), and screenshots are described to it as not shown. A model without tool support is refused with a message, because the assistant works through tools.

**Hardware** (for example an RTX 3080 Laptop GPU with 8 GB, 32 GB RAM): `qwen3.5:9b` at Q4_K_M is 6.6 GB of weights, and the context cache comes on top, so at the default 16k context it may not fit wholly in 8 GB of video memory. When it doesn't, Ollama runs part of it on the CPU: it still works, several times slower. Check with

```sh
ollama ps
```

while an ask runs: the PROCESSOR column says `100% GPU`, or a split such as `25%/75% CPU/GPU`. If it is split and too slow, lower the context length to 8k (short edits only) or use `qwen3.5:4b`. The first ask after a while also loads the model (Keep loaded, default 10 minutes, keeps it in memory between asks).

**Settings** (Settings → Assistant, Ollama): the address (default `http://localhost:11434`) with the connection status and Refresh; the installed models; Pull a model (with progress); Test connection (a one-word chat, timed); Context length (num_ctx, default 16384: the instructions, tools and part are about 10k tokens before the conversation starts, so 16k is the practical minimum); Thinking (default Off, the fastest; on, or a level, makes the model reason first: sometimes better plans, always slower); Keep loaded; Temperature (default 0.2). Switching back to **Anthropic Claude** brings back the Claude settings as they were (the key is kept).

**What is different for a small model.** With a context under 64k the ask sends a compact version of the instructions (the same rules, with more of the document reference behind the reference tool) and offers the commonly used tools directly; the rarely used edits (folders, reordering, renaming dimensions, cut list text, …) stay available as batch steps. Every tool call is checked against its tool's schema before it runs, and the model gets the exact problem back. Common slips are repaired: arguments sent as a JSON string or with text after them, a nested object sent as a string, numbers and booleans in quotes, a tool name in the wrong case or snake_case, and tool calls written into the reply as `<tool_call>{…}</tool_call>` (Qwen style). Unknown tools and arguments that are not JSON are refused with the reason. The same failing call made three times ends the ask; the turn limits, the rebuild check and rollback, the write scope and the accept step are the same as with Claude: the model can only change the part through the same commands, and only as a proposal.

**Offline.** Once Ollama and a model are installed, the model needs no internet. Run Cocaide locally (`npm run build && npm run preview`, or `npm run dev`; localhost pages are allowed by Ollama without OLLAMA_ORIGINS) and everything works offline. The hosted site needs the internet to load the page (and the 23 MB kernel on the first visit; the browser caches it after that, but a cached page is not guaranteed to open offline).

**Troubleshooting** (the settings show the fix for the first three):

- *Nothing answers at http://localhost:11434* (connection refused): Ollama is not running. Start it from the Start menu (tray icon) or run `ollama serve`; check the address in the settings. In Chrome, check the site's permission for local network access.
- *Ollama is running but refuses requests from this page* (CORS): OLLAMA_ORIGINS does not include this page's origin. Run the `setx` command above and restart Ollama from the tray. `setx` only affects programs started afterwards.
- *Model not found*: pull it (`ollama pull qwen3.5:9b`) or choose an installed one; `ollama list` shows them.
- *Out of memory, or very slow*: lower the context length, close other programs using the GPU, or use `qwen3.5:4b`; `ollama ps` shows the CPU/GPU split. A turn that makes no progress for 3 minutes ends with a message.
- *Tool calls ignored* (the model answers in text, or says what it would do instead of doing it): use a model with tool support (the settings show "Tools ✓"), keep Thinking off or low, keep the context at 16k or more so the instructions are not cut, and keep the request specific. Small models follow long multi-step builds less reliably than Claude; if one keeps failing, the ask log (Settings → Assistant → Download ask log) shows every call and its error.

Tests: `tests/ollama-provider.test.ts` and `tests/ollama-agent.test.ts` run the provider against a scripted stand-in that speaks Ollama's wire format (it is not a model), on the real kernel, through ten scenarios checked by rebuilding the result; `e2e/ollama-settings.spec.ts` checks the settings and one ask in the browser against a stubbed server. The live suite runs the same ten scenarios against a real Ollama, and through Claude for comparison when `ANTHROPIC_API_KEY` is also set, and prints a table:

```sh
OLLAMA_URL=http://localhost:11434 OLLAMA_MODEL=qwen3.5:9b npx vitest run tests/ollama-live.test.ts
```

It has not been run yet: the environment this was built in cannot reach the Ollama registry to download a model.

## Use your Claude subscription (Claude Code bridge)

**Grok (xAI) instead, or as well.** The same bridge also runs xAI's **Grok Build** CLI (`grok`) with your SuperGrok or X Premium+ subscription (or an `XAI_API_KEY` set on your computer). Install it (on Windows in Git Bash or WSL: `curl -fsSL https://x.ai/cli/install.sh | bash`), run `grok login` once, and start the bridge: it finds `grok` by itself (on PATH or in `~/.grok/bin`), and Settings → Assistant → Test lists Claude Code and Grok Build with whether each is signed in. **Assistant** picks which one asks use; the default, "whichever is installed and signed in", uses Claude Code when both are and Grok when only Grok is. The launcher does the same: with Grok and no Claude Code it installs nothing and opens the app set to use Grok. Grok works like Claude Code here: it gets Cocaide's tools only (its shell, file-editing and web tools are denied, and nothing waits for a question it can't ask), the part changes live in the 3D view, and you accept or discard the result. Grok Build reads MCP servers from the folder it runs in, so the bridge writes a `.mcp.json` into `<data folder>/work-grok`; if an ask says Grok started without Cocaide's tools, run `grok` once in that folder and trust it (or `grok mcp doctor` to see why). Pick a Grok model in Settings (`grok models` lists the ones your account has), or leave it on Grok's default.

**One click (Windows):** double-click `start-cocaide.bat` in the Cocaide folder (or a desktop shortcut to it). It installs what is missing on the first run (Claude Code, the app's packages; it asks you to log in to Claude Code once), updates the Cocaide folder (`git pull`, then `npm install` if anything changed, restarting a bridge it started earlier), starts the bridge in a minimised "Cocaide bridge" window if it isn't already running, and opens Cocaide already paired with it and set to use your subscription. Close the "Cocaide bridge" window to stop it. The bridge runs the AI's tools from this folder, so an old folder means an AI without the newest tools: the app checks the bridge's version and, when it is older than the app, says so at the top of the ask and in Settings → Assistant. The pairing token travels in the link's `#` part only, which never leaves your browser, and the app wipes it from the address bar at once.

If you have a Claude subscription (Pro or Max) and no API key, the AI window can drive **Claude Code** on your computer, logged in as you, with Cocaide's MCP tools. You watch the part being built in the 3D view as it happens, then accept or discard the result like any other ask.

**What runs where.** The app (hosted page or `npm run dev`) talks over a WebSocket to a small **bridge** on your computer (`npm run bridge`, `http://127.0.0.1:8787`). For each ask the bridge writes the part to a working file (`~/.cocaide-bridge/sessions/<id>/part.cocaide.json`), starts `claude -p` headless with the Cocaide MCP server on that file, and streams back its words, each tool call and each new version of the part. Claude Code gets **only Cocaide's tools**: no shell, no file editing, no web; Read only for the files you attached to that ask. Everything stays on your computer except what Claude Code itself sends to Anthropic, exactly as when you use it in a terminal.

**Set it up (Windows, Git Bash; the same on macOS and Linux)**

```sh
npm install -g @anthropic-ai/claude-code   # once
claude                                     # once: log in with your Claude subscription, then /exit
cd /g/Cocaide                              # your clone of this repository
npm install                                # once
npm run bridge                             # leave this window open
```

The bridge prints a **pairing token**. In the app: **Settings → Assistant → AI provider: Claude subscription (Claude Code, local bridge)**, paste the token (kept in that browser), choose the model (Claude Code's default, Sonnet or Opus), press **Test** (it should show the bridge paired, Claude Code installed and logged in), then **Save**. Only the hosted app and `http://localhost` pages can use the bridge, and only with the token. `npm run bridge -- --new-token` makes a new one; `--port 8800` uses another port (change the address in Settings too).

**Asking.** Right-click as usual and ask. While Claude Code works, the AI window lists its steps (each tool call, ✓ or ✗) and what it says, the 3D view and the feature tree show each change as it lands, and your own edits wait (the panels are locked; **Stop** ends the run and leaves the part as it was). When it finishes, the changes are a proposal: **Accept** keeps them as one undo step, **Discard** leaves the part as it was. **Follow up** continues the same Claude Code session. The AI history records these asks like any others.

**Live link.** If you run `claude` yourself in a terminal with the cocaide MCP server on a file, the app can follow that file: **Settings → Assistant → Claude subscription → Live link**, give its full path (for example `G:/CocaideParts/part.cocaide.json`) and **Follow this file**. The view shows each saved change, read-only; **Open a copy** makes it your document, **Stop following** brings yours back. Adding the server in Git Bash needs `MSYS_NO_PATHCONV=1` so `/c` is not turned into a path:

```sh
MSYS_NO_PATHCONV=1 claude mcp add cocaide -- cmd /c npx tsx src/mcp/server.ts --doc G:/CocaideParts/part.cocaide.json
```

**Troubleshooting**

- *The bridge is not answering*: is `npm run bridge` running, on the address in Settings? Chrome may ask whether the site may reach devices on your local network: allow it (the bridge is on 127.0.0.1). Safari does not let an https page reach a local `ws://` address; use Chrome, Edge or Firefox, or `npm run dev`.
- *The pairing token does not match*: copy it again from the bridge's window (it is also in `~/.cocaide-bridge/token`).
- *Claude Code was not found*: install it (above); with a non-standard install start the bridge with `--claude <path to claude>` or set `COCAIDE_CLAUDE`.
- *Not logged in*: run `claude` and log in (or `claude auth login`), then Test again.
- *Usage limit reached*: Claude Code's own message is shown as it is; wait for the reset or choose another model.
- *Port in use*: another bridge is running; stop it or use `--port`.
- Runs stop after 30 minutes, or 10 minutes without any output (`--timeout-minutes`). Each session's files stay in `~/.cocaide-bridge/sessions` for you to look at; delete them whenever you like.

## The part-level prompt

Right-click empty space, or drop a drawing (PDF or image) or a photo on the window. This target is the whole part, the weakest scope, so the result is always a proposal; there is no "apply immediately" here (spec 6.2).
- A question about the part is answered from a packet of the whole part: each feature in one line with its status, the parameters and the measurements. It gets no write tools.
- A change to the existing part runs the ordinary ask with scope `*`.
- A new part goes through intent (spec 5.1).

**Intent** (`src/intent/schema.ts`). The model reads the request (and the drawing) into intent JSON as structured output, for example a plate with hole groups at corners, centre, grid, points or on a circle. Each number is `{ value, evidence, source, confidence }`, where source is `stated`, `standard` (M6 → 6.6), `inferred` or `missing`. The model never converts units.

**Ask if missing** (`src/intent/review.ts`). This is enforced in code, not left to the prompt:
- A number marked stated must actually appear in the request; otherwise it is a guess.
- `standard` is accepted only when the evidence names a metric size whose clearance hole or tap drill gives that value.
- Thickness and hole diameter are ask-first: a guess is never used.
- Anything the part needs that is missing, guessed or under 0.8 confidence becomes a blank in the confirmation card. What the user typed is used exactly.
- A number read from a drawing must be printed in the PDF's text layer. A scan has no text layer, so its numbers are trusted at 0.8 confidence or above, and none are trusted from a blurry one (see [Drawing ingest](#drawing-ingest)).

**Plan, rebuild, criticise** (`src/intent/plan.ts`, `src/intent/critic.ts`).
- The planner is deterministic. A request in inches is converted once, and the conversion is reported.
- Its output is parametric: the user's numbers become document parameters, and the holes are expressions over them. A wider plate keeps its holes 8 mm from the corners.
- The critic reads the rebuilt part's measurements, not the plan: size, solid count, hole count, diameters, and each hole's centre and depth.
- If anything disagrees, the agent gets one correction pass with the findings. Then the part goes back to the human, with the checks on the proposal.
- A part that is not a plate or a disc is built by the agent from the confirmed description.

**Frames** (Phase K: `src/intent/frame.ts`, `src/weldment/fabrication.ts`).
- A frame's intent is its type (`table` or `rectangle`), its outside length, width and height, the section as the user wrote it, and its corners.
- The review finds the section's words in the request, then matches them against the section library and the part's own copies. Words differ only in spacing, "×" or "by". Numbers in a named family also match. Only one match fills the card.
- The card is always shown, and **Confirm and build** is the confirmation.
- The planner builds it like Phase J's path tool: parameters `frame_w`, `frame_d` and `frame_h`; nodes at the outside corners; members with the nodes on the outside; and mitre or butt joints (the legs run through on a table). It expects the cut list from the section's envelope.
- The critic checks the size, the member count, the fabrication checks and the planned cut list. The fabrication checks are also in the part packet of any part with members, so "Check it" from empty space answers with them.

Accepting a new part replaces the document, as one undo step. Any edit to the document while the proposal is open drops it.

## Drawing ingest

Drop a PDF or an image (PNG, JPEG, WebP, GIF; up to 20 MB) on the window. This opens the part-level ask with the drawing attached; a note typed with it goes along, but none is needed (spec 5.2).

1. **Rasterise** (`src/drawing/rasterize.ts`, in the browser). pdf.js renders each page at 200 dpi, up to 3 pages, and extracts the text layer. An image is used at its own resolution, flattened onto white. pdf.js and its worker load only when a PDF is dropped.
2. **Measure legibility** (`src/drawing/legibility.ts`). This is computed from the pixels, not judged by the model. It combines the contrast between paper and ink with how much of the ink is solid rather than smeared grey. Under 50% the drawing is too blurry to read, and the ask says so before anything is sent.
3. **Read** (`src/intent/drawing.ts`, `DRAWING_SYSTEM` in `src/ask/part.ts`). The pages go to the model as images, with the text layer "exactly as printed on the sheet". It returns structured output only:
   - the views found (top, front, side, section, detail);
   - the projection, the title block's units, the part name, the drawing number and the material;
   - notes, such as thickness notes;
   - the part as intent: overall sizes and hole callouts.

   Every field is `{ value, evidence, source, confidence }`, where evidence is the quoted text or "inferred". The top view gives the outline and the holes; a front, side or section view or a thickness note gives the thickness. The model is told not to invent geometry no view shows.
4. **Confirm** (the card). The card is always shown, with the page (click it to open full size), the views found, and each value with its evidence. A value is a blank the user fills when:
   - it is missing, inferred or under 0.8 confidence;
   - on a PDF, the number is not in the text layer;
   - the drawing is too blurry, in which case nothing read from it is used, not even where the holes go.

   The units and the projection are required. If the sheet doesn't state them, the user declares them. **Confirm and build** is the user's confirmation of everything on the card.
5. **Build.** The confirmed reading goes through the same planner, critic and single correction pass as a typed request. Numbers are in the title block's units and are converted once. The result is a proposal to accept.

v1 limits:
- One part per drawing. A sheet showing more gets a message on the card, and Build stays disabled.
- Flat plates and discs: one outline with holes through it. For anything else the card says to build it by hand or describe it.
- No GD&T solver. Tolerances are not read into the part.
- The projection is stored. v1's flat parts read the same in either projection, because only the arrangement of the views differs.
- The material note is stored in the document's `source`, never simulated: mass still uses the document's `material` density.

## Photo underlay

Drop a photo of a part (JPEG, PNG, WebP, GIF). An image could be a drawing or a photo, so the ask offers both, with a guess made from the pixels: a drawing is mostly bright, colourless paper. Type one size you know, such as "the long edge is 80 mm", or leave it blank (spec 5.3).

1. **Prepare** (`src/photo/prepare.ts`, in the browser). The photo is scaled to at most 1568 px on its long side. Every model in the picker reads that size without resizing it, so the pixel positions the model gives are the photo's own. The pixels are kept in this browser's IndexedDB under the file's SHA-256 (`src/photo/store.ts`). The document names the photo but never holds it.
2. **Read** (`src/intent/photo.ts`, `PHOTO_SYSTEM` in `src/ask/part.ts`). Structured output, in pixels:
   - prismatic, turned, freeform or not a part;
   - face-on or oblique;
   - the outline's box and each hole's centre and diameter;
   - the thickness, only where an edge is seen side-on;
   - the scale: the size the user typed, else two marks on a reference in the photo (a rule), else a guess at the long side.
3. **Scale and plan** (code, not the model). Millimetres per pixel come from the one dimension. A typed length must be in the user's note, or it becomes a guess. Each size is rounded to 0.1 mm and becomes a parameter, hole positions included. The document's `photo.estimated` records each parameter's size in pixels, so the whole part can be rescaled. The thickness is a guess (a tenth of the short side) unless it is typed or shown. The planner, critic and correction pass are the Phase E ones.
4. **Propose, pinned.** The proposal is previewed over the photo, which is pinned on XY at its scale. Accepted, the photo stays under the part as a reference, never as geometry. The photo bar holds the scale:
   - type the real length, or **Pick on photo**: the part turns see-through and the view frames the whole photo from above, then two clicks set the line;
   - changing the scale rescales every estimate, and leaves the sizes the user has set;
   - **Confirm scale**, from the user only, marks it confirmed. A guessed length must be typed before it can be confirmed.
5. **Correct in the tree.** Parameters marks each photo size as the scale, "≈ photo" or a guess. Setting a value, or keeping it with ✓, makes it the user's.
6. **Export.** STEP and STL are refused until the scale is confirmed and no guesses are left, whatever asks: the app, the worker, the agent session or the CLI (`exportRefusal` in `src/doc/photo.ts`). Only the app can confirm the scale: `apply()` refuses a confirmation that isn't marked as the user's, even with `*` scope. A confirmed export still says in its STEP header that the part was estimated from a photo. The app never calls such a part ready to make.

v1 limits: flat plates and discs, one part per photo, and the photo pinned on XY. A freeform part is refused. Any other shape gets a message to describe it or build it by hand. A photo taken at an angle is read, with a note that its sizes are rougher and it won't line up exactly.

## Drawings

**Drawing** in the top bar shows the part's drawing: one sheet, made of views of the rebuilt part. **New drawing** plans it:
- the sheet is A3, at the largest standard scale that fits, third-angle; that scale is stored on the sheet and kept (see **Scale and layout** below);
- there are front, top and right views, lined up as the projection puts them, and an iso where there is room (a step or two smaller if it needs to be);
- a part with hidden insides gets its front view as a section through the most holes, unless that cut would take away what the front view shows (a stand's upright standing in front of its holes): then the front stays a view and the holes show hidden;
- the overall length, height and width are dimensioned;
- every hole is called out where it shows as a circle ("2× Ø10 THRU", with the counterbore or countersink), and placed from the view's left and bottom edges;
- every cut list item has a balloon, plates and gussets included (on the view that shows them best);
- the cut list (members, then plates and gussets with their thickness and size) and the weld table sit above the title block.

Ctrl+Z puts back the drawing it replaced.

**Views** are projected by OCCT's hidden-line removal, every body at once, so one body hides another. The lines are read back per body, so a balloon knows which lines are its member's. Tick **Hidden edges** to see what's behind, dashed. A view without `at` is placed with the others; drag one to hold it where you put it, and **Place with the others** lets it go. A view can have its own scale.

**Scale and layout.** A sheet's scale is chosen once and then kept: New drawing stores the scale it picked (and the iso's, when it drew the iso a step smaller), and after that the scale changes only when you change it, in the sheet's **Scale** field, a view's own scale, or with **Fit views** (View Layout tab, the sheet panel's **Fit views** button, or the sheet tab's menu). Fit views lays the views out afresh at the largest standard scale at which they fit and stores that scale; the places you dragged views to are let go (Ctrl+Z puts them back). Moving a view never changes a scale, a view's size or where the other views are:
- the layout is worked out as if no view had been moved, then each view you placed goes where you put it;
- a view lined up with its parent (a projected view, a section) goes with the parent when the parent moves, and stays on the parent's line when it is moved itself; its dimensions and callouts go with it;
- a view dragged partly or wholly off the sheet keeps its scale and is drawn where it is, so you can drag it back; the checks say "view iso is partly off the sheet";
- a sheet saved before the scale was stored shows the scale it always showed, and the first edit to it stores that scale, so nothing jumps; an edit by the assistant (the in-app ask, the MCP server, Claude Code through the bridge) stores it the same way, before its own commands (in an ask's proposal, outside the ask's scope, since it changes nothing you see).
Auto-detail fits the views again only when the tables it adds take the room of views nobody has moved.

**Manual mode.** For drafting by hand, with nothing laid out for you: press **Manual** in the drawing toolbar (or right-click the sheet). It holds everything where it is drawn at that moment, in one undo step, so nothing visibly moves: each view's place, the scale, every dimension's distance and every balloon, note, callout and table's place. From then on new views go where you click (Projected View, Model View, Section View…), new annotations go where you place them, and whatever is added without a place (Standard 3 View, Auto Dimension, Model Items, the AI) is placed once and then held on your next edit, never shuffled to make room. Nothing else moves when something is added. **Fit views** is off on a manual sheet. Auto-detail and Auto Dimension still work when you ask for them. Sheets added to a manual sheet's drawing start in manual mode too, and **Blank sheet (manual)** on an empty drawing starts with a manual sheet and no views. Press **Manual: on** again to turn it off: anything you haven't placed yourself is then laid out automatically again. The AI respects it: on a manual sheet it gives new views and annotations their places, and its edits hold what is there.

How New drawing and Fit views choose a scale: the largest standard scale at which the views truly fit. At each scale the usual arrangement is tried first (the projection's group from the top left, beside or below a table there, the iso down the right); when that doesn't fit, other arrangements are tried before a smaller scale: the group against each corner of the frame and beside each table and the title block, its views packed closer (two views side by side share the room kept round them for callouts; their dimension stacks never overlap, and may run to the border), the iso in whatever room is left, and a cut list or weld table with no place of its own moved to the top right. So the mounting plate is drawn at 2:1 (it was 1:1 on a mostly empty A3) and the table frame at 1:10 with its cut list (it was 1:20). A table moved like that has its place stored when Fit views or Auto-detail moves it, so it doesn't move back. A sheet saved without a stored scale (before this) is still drawn as it always was, until Fit views.

**Readability.** The section's cutting-plane line keeps its arrows and letters off the dimension stacks: each end stays where it is when clear, else stops just past the outline (before the first row), else runs past the last row. Datum symbols are placed clear of other symbols, frames and dimension lines: along their surface, out from it, or on the surface's line drawn on past its end (ISO 5459), and a datum on a dimension's line goes to whichever end is clear. A callout or dimension with a frame hung under it is placed where both fit, and that room is kept for the frame. A balloon keeps off dimension lines. Leaders end where along their surface reads best.

**Annotations** never take a value: what each one says is read from the rebuild when the sheet is drawn.
- **Dimension:** between two points, horizontal, vertical or aligned. A point is a node, a member end (`leg_a.start`), a hole's centre, or a side of the view (`@left`, `@right`, `@top`, `@bottom`). Or `{ "member": "leg_a" }`: the member's cut length along it, where it lies flat in the view. Dimensions stack outside the view, away from its neighbours, and never go in an iso view.
- **Hole callout:** the hole feature's size and count, with a centre mark.
- **Balloon:** a member's cut list item number.
- **Weld symbol:** a weld from the weld table, with its arrow to where its bodies meet, the fillet, butt or plug symbol, its size and length, and the all-round circle.
- **Table:** the cut list or the weld table. A long cut list or BOM splits into blocks side by side that fit the sheet from where it sits; whatever is still left over goes to a table on a later sheet that **continues** it (its title marked "(continued)", the totals at the very end), and until there is one the sheet's checks say how many rows are missing.
- **Note:** free text.
- **Door** and **Room** (plans): a door's leaf and swing from three clicks (the hinge, the other jamb, the side it opens to; double doors too), and a room's name with its area (and size across, if asked) worked out from the plan's lines round where you click. A door on the plan closes its opening for the room on either side; a bench or island standing in a room counts in its area; a room left open says so instead of guessing. Both are kept in the view's own millimetres, so they scale and move with the plan.

Click a view or annotation, on the sheet or in the list, to edit it; drag a balloon, callout, weld symbol, table or note to move it.

**The drawing follows the model.** Rename a node or a member, and the sheet follows. Delete a member that a balloon points at, and the delete goes through: the balloon is listed as a problem (in red, and in the checks) until it's moved or deleted. A broken drawing never stops the part rebuilding.

**Checks** run on every change: every view shows the part, every annotation is attached, every cut list item has a balloon, the overall size is dimensioned three ways, every hole is called out, every weld has a symbol, and nothing overlaps or runs off the sheet.

**Asking about the sheet.** Right-click a view, an annotation or empty paper.
- **Scope:** the ask may change that view and its annotations, that annotation, or the drawing. The API refuses anything else, the part's features included.
- **The packet:** the view's direction and scale, where its nodes, members and holes are on the sheet, and its annotations with what they read.
- **Checking the edits:** an edit that leaves an annotation unable to be drawn (a member seen end-on, say) is rolled back with the reason. The finished proposal is judged by the drawing checks, and a check it breaks gets one correction pass.

**Detailing a drawing (Phase Q).** On the Annotation tab, **Detail with AI…** fully details the sheet for manufacture, and **Auto-detail** does the same by rules with no model.
- **The plan comes first, as a card.** It reads what each feature is for: tapped holes from the Hole Wizard, ISO 273 clearance holes (Ø6.6 is M6 medium: a plain size), dowel holes (H7 for an m6 dowel), bearing seats (H7, the shaft k6), sliding fits (H7/g6), bores; a weldment's joints and welds. From that: a section through hidden insides, the sizes and locations a view lacks, datums (A the mounting face, B and C the locating edges, or B a round part's bore), the fits, position Ø0.1 Ⓜ to A|B|C on hole patterns with basic locating dimensions (Ø0.05 without Ⓜ on fitted holes), flatness on A, perpendicularity of fitted bores, Ra 3.2 on A and Ra 1.6 in fits with a general Ra 6.3, weld symbols, ISO 2768-mK (a weldment ISO 13920-BF), the notes, the cut list and balloons, the title block and revision A. Untick what you don't want, change the standard, the tolerance class, the position tolerance or the general surface texture.
- **Then it is carried out** through the drawing's own commands, in batches, with what it added moved clear of other text (frames stay against their callouts). With the AI, the model starts from the applied plan, refines what rules can't judge, and is checked by the **critic** in up to three rounds (a model that can see also gets a picture of the sheet): every hole sized and located once, nothing given twice or dimensioned to a hidden line, valid GD&T with the datums on the drawing, the planned tolerances present, tolerance stacks on chains (worst case and RSS against twice the general tolerance of the span), and lines or text running into each other. The result is a proposal to accept or discard; Auto-detail is one undo step (OK keeps it).
- **Right-click asks:** a view's **Detail this view** and **Add GD&T…**, a hole's circle **Add a fit…** (the AI gets the circle's GeoRef and what it is), a hole callout's **Add a fit…**, a dimension's **Tolerance this…**.
- It works the same with Claude, a local model through Ollama (a compact packet within a measured token budget, lean tools, no picture), and Claude Code through the bridge, which uses the MCP tools `detailPlan`, `applyDetailPlan`, `checkDrawing`, `renderSheet` and `deleteAnnotations` (reference section "detailing").

**Export PDF** writes the sheet as one page of vector lines and Helvetica text, which every PDF reader has built in, so nothing is embedded or rasterised. **Export SVG** writes the sheet the app shows. DWG/DXF stay out of scope, as the spec says.

## Agents (MCP)

`src/mcp/server.ts` is an MCP server over stdio, one document per server. The host sets the document, the write scope, and where files go; the agent cannot change any of them.

```sh
tsx src/mcp/server.ts --doc part.cocaide.json   # created on the first edit if it does not exist
                      [--scope hole_1,+]         # default "*": everything
                      [--out dir]                # exports and screenshots; default the document's folder
                      [--log file.jsonl]         # default part.cocaide.log.jsonl next to the document
                      [--camera name=dx,dy,dz[/ux,uy,uz]]   # extra named views for screenshot
```

For Claude Code, for example, in `.mcp.json`:

```json
{ "mcpServers": { "cocaide": { "command": "npx", "args": ["tsx", "src/mcp/server.ts", "--doc", "parts/bracket.cocaide.json", "--scope", "hole_1,+"] } } }
```

**Tools.** Results are short JSON with `ok`, and with `error` when it failed (the MCP result is then `isError`).

| Tool | |
|---|---|
| `listFeatures`, `getFeature(id)` | The document at a glance (revision, scope, parameters, each feature's status and fields), or one feature's full JSON |
| `addFeature(feature, index?)` | `id` is optional |
| `updateFeature(id, patch)`, `deleteFeature(id)`, `reorderFeature(id, index)`, `suppressFeature(id, suppressed)` | The same commands as the UI |
| `setParameter(name, value)`, `deleteParameter(name)`, `setDimension(sketch, index, value)` | `setDimension` sets the value of constraint `index` and re-solves the sketch |
| `addEntity`, `updateEntity`, `deleteEntity`, `addConstraint`, `deleteConstraint` | Edits inside a sketch; it re-solves after each. `updateEntity` holds the fields it sets, and a change the constraints forbid is refused |
| `rebuild`, `validate` | `validate` is schema + rebuild + selector health: each selector picks exactly one thing, and is flagged if it picks by position, or if a runner-up face is within 80% of the area it chose by |
| `measure(selector?)` | The part (volume, area, bounding box, mass, holes), or what a face or edge selector picks right now |
| `exportSTEP(file?)`, `exportSTL(file?)` | Written to the output folder; refused while the part has errors |
| `screenshot(view \| direction, highlight?)` | One PNG per call. Views `iso`, `front`, `back`, `left`, `right`, `top`, `bottom`, `isoBack`, plus host-named cameras. `highlight` outlines a selector's matches, hidden ones included |
| `setBodyMaterial(body, material)`, `saveBody(body, file?)` | A body's own material (null: the part's), and one body written out as a part of its own |
| `newDrawing(date?)`, `setSheet(patch)`, `setView(id, view)`, `setAnnotation(id, annotation)` | The part's drawing: planned by code, then edited. A drawing edit doesn't rebuild the part, and its result says what the annotation reads and which drawing checks fail |
| `drawing` | The composed sheet: each view's scale and place, what each annotation reads (or why it can't be drawn), and the drawing checks |
| `exportDrawing(format, file?)` | The sheet as PDF or SVG, written to the output folder |
| `renameDimension(sketch, index \| name, to)`, `setDriven(sketch, index \| name, driven)` | Rename a sketch dimension (every expression that reads it follows), or make it driven (measured only) |
| `partSummary`, `listFaces`, `listEdges`, `measureBetween(a, b)`, `getSketch(id)`, `facePlane`, `listDatums` | Inspection: what the part has and where, before deciding what to change |
| `batch(steps, dryRun?)` | Several edits, all or nothing; a dry run reports the volume and what each step would make |
| `sketchProfile`, `fullyDefine`, `holes` | Helpers: a dimensioned profile from shapes (keeping `=expressions`), the dimensions a sketch still needs, a bolt circle or grid of holes |
| `plan`, `reference(section)` | Write down a plan the build is checked against; fetch a section of the reference, with worked examples |
| `undo`, `redo` | The agent's own revisions |

The server's instructions say how edits work. The resource `cocaide://reference` documents every op, field and selector, and `cocaide://document` is the current file.

**Transactions.** Each edit runs `apply` (scope and schema), then a full rebuild, and is kept only if no feature newly fails. Otherwise the result is the error, and nothing changes: not the file, not the revision. A kept edit becomes a new revision, numbered and hashed (sha256 of the saved text). The file is replaced atomically.

**Write scope.** `apply(doc, cmd, { writeScope })` enforces it, so no client can get round it:
- a feature id: change, suppress, delete or move that feature, or add a feature that uses it (a pattern of it);
- `<sketch>/*`: that sketch's entities and constraints, nothing else;
- `<sketch>/<entity>`: that entity, and the constraints on it;
- `+`: add features and new parameters;
- `param:<name>`: set that parameter (also allowed when every feature that uses it is in scope);
- `name`: rename the document;
- `drawing`: anything in the drawing; `view:<id>`: that view, its annotations and new ones in it; `annotation:<id>`: that annotation. None of them reach the part's features;
- `*`: everything.

Features the agent adds in a session are its own to keep editing.

**Log and replay.** The log is JSON Lines. It opens with a `session` entry holding the scope and the full starting document. Then there is one `call` entry per tool call: tool, arguments, ok/error, and the revision and hash after it. `npm run replay -- log.jsonl` re-runs the edits from the logged document and checks every hash. `--revision N --out file` stops at revision N and writes the document as it was.

## The document

File extension `.cocaide.json`. Units are millimetres, always. Unknown fields are errors, not ignored: `"diamter"` fails loudly.

```jsonc
{
  "version": 1,
  "units": "mm",
  "name": "bracket",
  "parameters": { "plate_t": 6 },                            // optional named numbers
  "material": { "name": "S275", "densityKgPerM3": 7850 },   // optional; default steel 7850
  "source": { "drawing": "bracket.pdf", "projection": "third-angle", "units": "mm",
              "drawingNumber": "CD-0001", "material": "S275 STEEL" },   // optional: the drawing it was read from
  // features may say which body they make: "newBody": "upright", "body": "upright"; cuts: "bodies": ["base"]
  "profiles": { "SHS": { /* a weldment profile: see below */ } },   // optional: the part's copies of library sections
  "nodes": { "A": [0, 0, "=frame_h"], "B": ["=frame_w", 0, "=frame_h"] },   // optional: a frame's points
  "welds": [{ "id": "w1", "between": ["AB", "EA"], "type": "fillet", "size": 3, "length": 160, "allRound": true }],   // optional: notes
  "drawing": { "sheet": { "size": "A3", "projection": "third" }, "views": [ /* … */ ], "annotations": [ /* … */ ] },   // optional: see Drawings
  "photo": { "image": "bracket-photo.jpg", "sha256": "…", "width": 1400, "height": 1000, "origin": [620, 420],
             "scale": { "from": [300, 420], "to": [940, 420], "length": 80, "what": "the plate's long edge",
                        "source": "typed", "parameter": "plate_w", "confirmed": false },
             "estimated": { "plate_w": 640, "plate_h": 320, "part_t": null } },   // optional: a pinned photo (pixels; null = a guess)
  "features": [ /* run in order */ ]
}
```

Any numeric field of any feature may be an expression over the parameters: `"distance": "=plate_t"`, `"center": ["=plate_w / 2 - 10", 0]`. Expressions are numbers, parameter names, `+ - * /` and parentheses, nothing else. They are evaluated before validation, so a bad one fails its feature (`hole_1: diameter: unknown parameter "hole_dia" in "=hole_dia"`).

### Operations

Every feature has an `id` and may be `"suppressed": true` (kept, but skipped by the rebuild).

| op | Fields |
|---|---|
| `sketch` | `plane: { type: "datum", normal, origin, xDir? \| yDir? }`, `entities[]`, `constraints[]?` |
| `extrude` / `cut` | `sketch` (id of an earlier sketch), `extent?: "blind" \| "midplane" \| "throughAll"` (default blind), `distance` (blind/midplane; midplane is the total), `direction?` (default the sketch normal) |
| `hole` | `face` (planar selector, must match exactly one face), `center: [x, y]`, `diameter`, `depth: number \| "through"`, optional `counterbore: { diameter, depth }` or `countersink: { diameter, angle }` |
| `fillet` / `chamfer` | `edges` (one edge selector, or a list whose matches are combined), `radius` / `distance` |
| `linearPattern` | `feature` (an earlier extrude, cut or hole), `direction`, `spacing`, `count` (including the original); optional `direction2`, `spacing2`, `count2` for a grid |
| `circularPattern` | `feature`, `axis: { origin, direction }`, `count` (including the original), `angle?` (total sweep, default 360) |
| `member` | `profile` (a name in the part's `profiles`), `size` (one of its designations), `from`, `to` (points, or node names), `rotation?` (degrees about the line), `align?` (`[ax, ay]`, -1 to 1, where the line runs through the section's envelope), `newBody?` (default: the member's id) |
| `joint` | `node`, `type: "mitre" \| "butt"`, `members` (mitre: the two it cuts; optional when only two end there) or `through` (butt: the member that runs through), `gap?` (mm) |
| `endCap` | `member`, `end: "start" \| "end"`, `thickness`, `newBody?`: a plate of the section's outline on a square end |
| `gusset` | `node`, `members` (two), `size`, `thickness`, `chamfer?`, `newBody?`: a triangular plate in their inside corner |

A pattern repeats the seed feature's tool body. An instance that adds or removes no material is an error that names the instance (`instance 5 (offset [-80, 0, 0]) removes no material`).

### Bodies

A part is one or more named solids. Other CAD packages have bodies too; Cocaide's rules are stricter, so an agent can work with them:
- **Where material goes.** An `extrude` adds to the body `main` unless it says otherwise. `"newBody": "upright"` starts a body, and `"body": "upright"` adds to one. A name that hasn't been made by an earlier feature is a validation error, not a new body.
- **What a cut removes.** A `cut` or `hole` takes `"bodies": ["base"]` to cut only those, and each listed body must lose material. Without the list it cuts every body it reaches.
- **Selectors.** Any face or edge selector can add `"body": "base"`. A face picked in a part of several bodies gets its body in the generated selector, so the pick keeps meaning that face when other bodies change.
- **Patterns follow their seed.** A pattern of a cut cuts the same bodies, and a pattern of an extrude into a body adds to it. A pattern of a new body makes new bodies: `foot`, `foot_2`, `foot_3`.
- **`combine`.** `{ "op": "combine", "operation": "add" | "subtract" | "common", "target": "base", "tools": ["upright"] }`. The tools are used up. Adding bodies that don't touch is an error, because it would make one body of separate solids.
- **`renameBody`** is one command. Every feature and selector that names the body follows, and so do a pattern's copies. Renaming `main` writes the name into the extrude that makes it.
- **Measurements.** They list each body (volume, mass, size, holes) and `interference`: every pair that shares volume, and how much. Bodies that only touch don't count.
- **STEP.** A part of several bodies is written as an assembly named after the part, with one solid per body, named. A part of one body is written exactly as before.
- **Agents.** Right-click a body (in the Bodies panel) to ask about it. The write scope is the features that make it, plus `body:<name>`: new features that touch only that body. A cut that lists only it counts; a cut that reaches every body does not.

The multibody tools (Phase M) are features too:
- **`mirror`.** `{ "op": "mirror", "plane": { "type": "datum", "normal": [1, 0, 0], "origin": ["=frame_w / 2", 0, 0] }, "feature": "hole_1" }` mirrors one feature, the way a pattern repeats it. `"bodies": [...]` instead mirrors whole bodies as they are, each into `<name>_mirror`, or into itself with `"merge": true`.
- **`split`.** `{ "op": "split", "body": "base", "plane": { ... } }` cuts a body in two. The piece the normal points to is `newBody`, default `<body>_split`.
- **`move`.** `{ "op": "move", "bodies": [...], "rotate": { "axis": { "origin", "direction" }, "angle" }, "translate": [x, y, z], "copy": true }` turns the bodies first, then moves them. A copy is `<name>_copy`, or `newBody`.
- **`deleteBody`.** `{ "bodies": [...] }` deletes these bodies; `{ "keep": [...] }` deletes all but these.
- **Naming.** A body a tool makes without a name is named after the one it came from, and follows it when that one is renamed. Renaming the made body names it on the tool.
- **Members stay members.** Mirrored, patterned, moved, copied and split members are measured into the cut list along their own lines, under their body names.
- **Materials.** `"bodyMaterials": { "upright": { "name": "aluminium 6061", "densityKgPerM3": 2700 } }` gives a body its own material (`setBodyMaterial`). Each body's mass uses it, and the part's mass is their sum.
- **Appearances.** `{ "color": "#rrggbb", "opacity"?: 0.1–1, "finish"?: "matte" | "satin" | "gloss" | "metallic" }` as `"appearance"` on the document (the part), in `"bodyAppearances": { "lug": {...} }`, on a feature (the faces it makes; a member's stays on its own body), on a material, or on an assembly component. `setAppearance` (body, feature or component, or none for the part; `null` clears) sets them. Never geometry: the rebuild, the mass and drawings ignore them; the viewport and STEP export show them.
- **Save as part.** `bodyPart(doc, body)` is the part as a copy, ending in a `deleteBody` that keeps that body. It is named after the body, in its material, and it never links back to the original. It is in the Bodies panel's **⋯** menu, and over MCP as `saveBody`.
- **Export body (STEP).** On the Bodies tab, **Export body** (also the Bodies panel's **Export…**, a body's **⋯ → Export STEP…** and its right-click menu) adds an Export body feature and opens it in Properties like any other: **Bodies** (click them in the view, which picks whole bodies while the field is active, or tick them; none ticked: every body), **Origin** (the model's, the centre of the bodies' box, the middle of their bottom along Up, or a point picked in the view: a vertex, an edge's midpoint or a circle's centre), **Up** and **Front faces** (a flat face's normal or an edge picked in the view, or a default plane or axis; none: +Z and the Front plane's −Y; each can be reversed), **For** Z-up programs (up becomes +Z, the front faces −Y) or Y-up ones (up +Y, front +Z), and the **File name**. The new axes show in the view as a coordinate system, **In the file** says where the bodies will sit, and **Export STEP** writes the file (several bodies: one file, each a named solid). The feature stays in the tree, so after a change you open it and export again; it makes no geometry and the part is not changed.

### Weldment profiles and members

A weldment profile is a sketch with size parameters. In a part it lives under `profiles`, a copy of a section-library entry:

```jsonc
"profiles": {
  "SHS": {
    "name": "SHS",
    "entities": [ /* the sketch, as drawn: expressions use the profile's own parameters */ ],
    "constraints": [ { "type": "distanceX", "entity": "r1", "value": "=b" }, /* … */ ],
    "parameters": { "b": 40, "t": 3 },                       // the values it was drawn at
    "sizes": [ { "designation": "SHS 40x40x3", "values": { "b": 40, "t": 3 } },
               { "designation": "SHS 50x50x3", "values": { "b": 50, "t": 3 } } ],
    "anchor": "centroid",                                     // or "origin": what sits on a member's line
    "tags": ["hollow", "square", "40x40"],
    "material": "S355",                                       // optional note; mass uses the part's density
    "library": { "id": "…", "version": 1 }                    // optional: which library entry this is a copy of
  }
}
```

- **Sizes re-solve the sketch.** A size sets the parameters, and the profile's constraints are solved again, so geometry drawn as numbers follows its `=b` dimensions to the new size.
- **Section properties** (`src/geom/section.ts`): the area is exact. The centroid, the envelope and Ix/Iy about the centroid are taken from the loops, sampled finely enough that arcs are within millionths of a millimetre. kg/m = area × density.
- **A `member`** sweeps one size along a straight line, as its own body. It is upright: along a horizontal line the profile's y is +Z, and along a vertical line it is +Y. The frame is right-handed, so the profile reads as drawn from the `to` end. `rotation` turns it about the line. Measurements list each member's designation, length and mass.
- **The sketch it came from** is marked with `"profile": { "name": "SHS", "library": { "id", "version" } }`, so editing it opens the card again and saves the next version.
- **The section library** is IndexedDB in this browser (`src/weldment/store.ts`). It is not part of any document. Export writes `{ "cocaide": "sections", "version": 1, "profiles": [...] }`, and import keeps a profile already here unless the file has a later version of it.

### Annotations that keep hold of their geometry

A GeoRef names an edge by its key ("post_b0/l23": the 23rd line post_b0 made, by position). A key can change when the model's faces split differently though the shape is the same: joints rearranged, a feature reordered. So the drawing keeps `refHints`: where each GeoRef its annotations use was in its view (view mm), its body, and whether its line was hidden (`src/drafting/refHints.ts`).
- A GeoRef whose key is gone, or now names something elsewhere while the same thing is still where it was, is found again there: the same kind of thing (an end, a centre, a line) on the same body, a seen line's end before a hidden one's. Composing does this, and the re-found GeoRef is written back with its new key.
- When nothing is left where it was, the model really moved it, and the annotation follows its key as before.
- The app records the places once every view of the document as it is has projected (no undo step; a saved document stays saved). The agent does it after every drawing edit, check and export. A drawing made before this has no places to go by until it is next composed.

### Frames

- **Nodes** are named points at the top of the document. A coordinate can be an expression. A member whose `from` or `to` names a node moves with it, and so do its joints.
- **A node can follow a sketch point**: `"A": { "sketch": "layout", "point": "l1.end" }`. The point is a line's `start`, `end` or `mid`, an arc's or circle's `center`, a point's `at`, or a slot's `center1` or `center2`. Validation works out where it is from the sketch's stored geometry and its plane, without the kernel (`src/weldment/sketchNodes.ts`). The plane can be written out, be Top, Front or Right (with `offset`, `flip` and `xDir`), or be a plane feature offset from one of those, however deep.
  - A sketch on a face (or on a plane made from the part: at an angle, tangent, through edges) needs the solid to say where it is. Validation can't see the solid, so it lists the sketch in `needsFrames`. The rebuild then builds the part as far as the last such sketch, keeps the frames the sketches resolved to, and validates again with them (`validateDocument(doc, { sketchFrames })`) before the real build. It is two builds only when a node follows such a sketch, and a frame on a plate's top face follows the face when the plate gets thicker.
  - The app passes the last rebuild's sketch frames to its edits (`apply(..., { sketchFrames })`), its panels and the Member command; so does the agent's session. A link to such a sketch is accepted before it has built.
  - A link that can't be found (the entity was deleted, the sketch is on a face) doesn't stop the part. What names the node fails, with the reason: `node A follows layout's l9.start, but layout has no l9 any more`.
  - Renaming the sketch carries its links. Deleting a sketch that nodes follow keeps the frame: those nodes stay where they are, as coordinates (one undo step).
  - A point that follows can also be partway along a line: `{ "sketch", "point": "l1", "t": 0.25 }`.
  - A member put on a sketch line remembers it (`along`). Where two sketches meet, the shared node follows only one of them, so a corner moved in that sketch leaves the other sketch's line behind. The rebuild then warns on the member that has left its line, saying by how much and which line, and the tree shows the warning.
- **A 3D sketch** (`{ "op": "sketch3d", "points": [...], "lines": [...] }`, `src/geom/sketch3d.ts`) holds points `{ "id", "at": [x, y, z] }` or `{ "id", "from": <earlier point>, "by": [dx, dy, dz] }` (numbers or `=expressions`) and lines `{ "id", "start", "end", "construction"? }`. Validation places the points in order and refuses a `from` that isn't earlier, a line with no length, or two lines on one pair of points. It makes no body; the rebuild draws it in the view (`lines3d`, `points3d` on the sketch overlay), where it is picked like a sketch. A node follows `"p2.at"`, or a line's `"l1.start"`, `"l1.end"`, `"l1.mid"`.
- **`membersFromSketch`** (`src/weldment/sketchFrame.ts`, the agent's tool and the panel's) makes the nodes, members and joints from a list of lines, as plain commands (`setNode`, `addFeature`) in one transaction.
- **`align`** puts a member's line on the section's envelope instead of its anchor. `[0, 0]` is the middle, and `[-1, 1]` the top left edge as seen from the `to` end (x across, y up). A frame whose nodes are its outside corners has each member aligned to the outside, away from the middle of the nodes. Its outside size then stays put when the section changes.
- **Joints** (`src/weldment/joints.ts`) are worked out before the members are built, from their lines and sections. Each member end gets an extension and the planes that cut it.
  - A mitre cuts its two members on the plane through the node that halves the angle between them, half the gap either side. They are first extended by r·cot(θ/2), where r is how far the section reaches from the line.
  - A butt's `through` member, if it ends at the node, is extended square far enough to cover the others.
  - Every other member that ends at the node stops at a plane perpendicular to the way it comes in. The whole of the joint's members' section is behind that plane, plus the gap.
  - So a joint's members never overlap, and each joint checks that once everything is built. A mitre sharper than 5°, or a butt against a member in line, fails and makes no cuts.
- **End caps** go on square ends (a cut end is refused). **Gussets** sit in the inside corner where the two members' inner faces meet, in the plane of their lines, centred across their sections.
- **The cut list** (`src/kernel/cutlist.ts`, `src/weldment/cutlist.ts`) is measured on each member's body.
  - Its length is the body's extent along the member's line. Curved edges are sampled finely enough that a round tube's long point is within a micron.
  - Each end's angle is the angle from square of the biggest planar face at that end. The length round that face is kept for welds.
  - Members of the same profile, size, length (0.1 mm) and end angles (0.1°) are one line.
- **Welds** are a list of notes: `between` (bodies), `type` (`fillet`, `butt`, `plug`), `size`, `length`, `allRound?` and `note?`. Renaming a body renames it in the welds.

Sketch entities: `line {start, end}`, `circle {center, radius}`, `arc {center, start, end, clockwise?}` (counter-clockwise by default), `rect {center, w, h}`, `slot {center1, center2, width}`. Any entity can be `"construction": true`. Closed loops are found by chaining endpoints. A loop inside a loop is a hole, and a loop inside that is an island. Loops must not cross or touch.

Constraints: `coincident {points: ["l1.end", "a1.start"]}` (a point may be `"origin"`), `horizontal`/`vertical {entity}`, `distance`/`distanceX`/`distanceY {entity | points, value}`, `radius {entity, value}`, `equal {entities: [a, b]}`.
- **In the sketcher, constraints are solved:** typing a value drives the geometry.
- **In the rebuild, they are only checked:** the document stores solved geometry, and a constraint that doesn't hold (for example, after hand-editing the JSON) fails the sketch with the measured value.

### Plane frames

A sketch's 2D axes come from its plane normal: x is `xDir` if given, else `yDir` × normal if the plane gives `yDir` (its up), else global X projected onto the plane (global Y if the normal is parallel to X), and y = normal × x. A hole's `center` uses the same rule on the selected face's plane, with the origin at the global origin projected onto that plane. So on a +Z face, `[30, 0]` means x = 30, y = 0; on a −Z face the y axis points to −Y. The Front plane is normal −Y, so its sketch x is +X and its y is +Z.

### Selectors

Faces and edges are chosen by query, re-run on every rebuild. Topology indexes are never stored.

```jsonc
{ "type": "planar", "normal": [0, 0, 1], "pick": "largest", "offset": 6 }       // offset optional
{ "type": "cylindrical", "radius": 3.3, "axis": [0, 0, 1], "pick": "all" }      // radius, axis optional
{ "type": "edge", "kind": "line", "direction": [0, 0, 1], "pick": "all" }       // the vertical corners
{ "type": "edge", "between": [<face selector>, <face selector>], "pick": "all" } // the edge two faces share
{ "type": "edge", "kind": "circle", "radius": 3.3, "onFace": <face selector>, "pick": "all" }
```

- **Face `pick`:** `largest`, `smallest` or `all`.
- **Edge `pick`:** `all`, `longest` or `shortest`.
- **Edge filters:** `kind` (`line`, `circle`, `other`), `direction`, `radius`, `length`, `onFace`, `between`.
- **`near: [x, y, z]`:** any selector may add this. It keeps the match whose centre is closest to that point, for faces or edges that are otherwise identical.

A selector that matches the wrong number of faces fails, including a tie. It never guesses. Hole seams (where a cylinder's surface closes on itself) are never selected.

### Rebuild contract

`rebuild(doc) → { ok, solid, measurements, errors[], features[] }`. Features run in order. A failed feature adds nothing and the rebuild carries on, so one bad hole doesn't hide the rest of the part. Every error names its feature:

```
hole_1: selector matched 0 faces (wanted 1 planar face normal +Z)
hole_1: center [130, 0] is not on the selected face (it is 90 mm outside it)
fillet_1: edges: selector matched 0 edges (wanted circle edges radius 3.3 on the planar face normal +Z)
ext_1: sketch "sketch_1" is suppressed, so there is no profile to extrude
sketch_1: profile is open at [0, 0] (start of "l1")
```

Every operation is verified before it is accepted: the result must be a valid solid, and it must actually have added or removed material. `measurements` is read from the B-rep: bounding box, volume, surface area, hole count and diameters, and mass at the document's density. A hole is a run of full concave coaxial cylinders, so slot ends and fillets don't count. STEP export is refused while the rebuild has errors.

### Commands and undo

Every edit goes through `apply(doc, command, { writeScope? })` (`src/doc/commands.ts`). The commands are:
- `addFeature`, `updateFeature` (where `null` removes a field), `replaceFeature`, `deleteFeature`, `reorderFeature`, `suppressFeature`, `setName`;
- `setParameter`, `deleteParameter`;
- `renameBody`, which every feature and selector naming the body follows;
- `setProfile`, which puts a copy of a profile in the part, replaces it, or removes it (refused while a member uses it);
- `setNode` (add, move, or remove a node nothing names), `renameNode` (members, joints and gussets follow), and `setWeld` (add, replace or remove a weld by id);
- `setBodyMaterial`, which gives a body its own material, or puts it back on the part's;
- `setDrawing` (the whole drawing, or none), `setSheet`, `setView` (a view's removal takes its annotations) and `setAnnotation`, which refuses one that points at nothing in the part;
- `renameParameter`, which rewrites every expression that reads the parameter;
- `setRollback`, which moves the rollback bar (new features go in at it);
- `setDimension`, which changes a sketch constraint's value and re-solves the sketch; `renameDimension` and `setDriven`, which name a dimension (expressions that read it follow) or make it driven;
- `addEntity`, `updateEntity`, `deleteEntity`, `addConstraint`, `deleteConstraint`, inside one sketch, each followed by a re-solve.

When a parameter or dimension changes, the sketches it affects are re-solved. Fields that are expressions are held fixed, and only plain numbers move. `apply` never mutates its input. It refuses an edit that falls outside the write scope, would introduce a validation error, would delete a feature something uses, or would move a feature above one it uses, and it says why. Undo is a stack of document snapshots (`src/doc/history.ts`); restoring the document restores the solid. The UI and the agent session are both clients of `apply`.

## Layout

```
src/doc       document types, strict validation, parameters, formatting, commands, write scope, undo history, the photo rules,
              the drawing's schema, a body saved as a part   (no kernel)
src/features  one folder per Phase O op (revolve, sweep, loft, rib, shell, draft, scale, hole, patterns, planes, axes, points…):
              its document schema, kernel build and Properties editor, listed in the docIndex, kernelIndex and uiIndex registries
src/geom      plane frames, 2D profiles, constraint checks, the constraint solver, section properties, member placement     (no kernel)
src/kernel    OCCT: operations, bodies, selectors, picking -> selector synthesis, measurements, interference, the cut list, mesh,
              STEP (named bodies), hidden-line projection for drawings, rebuild()
src/worker    the kernel in a Web Worker; meshes, topology and STEP text cross the boundary, shapes never do
src/agent     the MCP agent session (Node): transactions, revisions, log, replay, selector health
src/ask       the right-click ask: context packet and scope, prompt and tools, the agent loop and sandbox, kernel port, the part-level prompt,
              the profile card's suggestions
src/intent    intent JSON, the ask-if-missing review, the drawing and photo readings, the planners (parts and frames), the critic
src/drawing   drawing ingest in the browser: pdf.js rasterising at 200 dpi, text layer, legibility
src/photo     photos in the browser: preparing for the model, the drawing-or-photo guess, IndexedDB storage
src/drafting  drawings: view frames and projection placement, the sheet composer (layout, scale, dimensions, balloons, callouts,
              weld symbols, tables, title block), the New drawing planner, the drawing checks, SVG and PDF writers   (no kernel)
src/weldment  the section library (profiles from sketches, versions, search, export and merge, part copies, IndexedDB);
              joints, members along a path, the cut list and the weld table, the fabrication checks
src/render    software renderer (PNG screenshots without a GPU), binary STL, PNG decoding
src/mcp       the MCP server and the reference it serves
src/ui        React + Three.js: viewport with picking, feature tree, properties, measurements, JSON tab, the ask popover,
              the profile card and the Sections tab; the icon set (icons.tsx), toolbar buttons and menus (tools.tsx), folding
              sections (Section.tsx), the mouse and keyboard settings and commands (input.ts), the CAD camera
              (cadControls.ts); src/ui/drawing: the sheet, and the drawing's panels
src/ui/model     the CommandManager tabs and the model tool registry (tools/), selection, datums in the view
src/ui/evaluate  Measure, Mass Properties, section view, display styles, drag handles, selection filters, the command palette
src/ui/sketcher  the 2D sketcher: canvas, constraint panel, status; tools/ the draw tool registry, edit/ trim, offset, mirror, patterns, move
scripts       headless CLI, FreeCAD verification, log replay, the drawing and photo fixtures (make-drawings.ts, make-photos.ts)
examples      bracket (the spec's JSON), mounting plate (every Phase A op), flange (patterns, chamfer, fillet), stand (two bodies),
              frame-members (an SHS profile, a leg and a rail), table-frame (nodes, mitred rails, legs);
              drawings/: the bracket as a PDF, a clean scan and a blurry scan; photos/: the bracket, and a freeform part
tests         unit, kernel, agent, MCP and ask tests (Vitest, Node)
e2e           browser tests (Playwright)
```

The kernel is `replicad-opencascadejs` (OCCT 8.0 compiled to WASM), called directly. The `replicad` modelling API is not used.

## Notes

- **WASM heap growth.** The OCCT WASM build never returns the memory of deleted B-rep topology, while native OCCT does. Measured: a box created and deleted 30 000 times grows the WASM heap by about 290 MB, and FreeCAD's native OCCT doesn't grow at all. Older `replicad-opencascadejs` releases behave the same.
  - A rebuild costs about 0.3 MB (bracket) to 4 MB (mounting plate).
  - The kernel holds nothing the document doesn't, so the worker swaps in a fresh OCCT instance (about 250 ms) once the heap passes 1 GB (`RECYCLE_HEAP_BYTES`, `recycleOC()`).
  - The MCP server's session does the same after any call that leaves the heap past that size.
- **Where documents live.** The working document is kept in `localStorage` between reloads. Open and Save use `.cocaide.json` files, and you can also drop a file on the window.
- **Test hook.** `?e2e` in the URL exposes `window.__cocaideViewport.project([x, y, z])`, which the browser tests use to click a known face or edge.
