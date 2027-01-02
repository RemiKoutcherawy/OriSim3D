# OriSim3D — Development Notes

Browser-based origami simulator: 2D crease-pattern editor and live 3D fold preview, driven by a small text command language. Runtime is plain ES modules with no build step or framework — `index.html` loads `js/*.js` directly via `<script type="module">`.

---

## Build / Configuration

- **No build step, no npm, no framework.** The app is plain ES modules: `index.html` loads `js/*.js` directly via `<script type="module">`.
- The only tool is **Deno** (used for tests and a local file server). On this machine it lives at `/opt/homebrew/bin/deno` and may not be on the shell PATH — use the full path if `deno` is not found.
- `deno.json` only maps `@std/assert` (jsr) for tests; there are no other dependencies. Matrix math (`mat4`) is included directly in `js/View3d.js`.

### Commands

Run tests (Deno):
```bash
deno test --allow-read --allow-write --coverage=cov_profile test
```

Run a single test file:
```bash
deno test --allow-read --allow-write test/Model.test.ts
```

Coverage report:
```bash
deno coverage cov_profile
deno coverage cov_profile --html
open cov_profile/html/index.html
```

Serve the app locally:
```bash
deno run --allow-net --allow-read jsr:@std/http/file-server
open http://localhost:8000
```

---

## Testing

- Tests are **TypeScript** files in `test/*.test.ts` (Deno test runner + `@std/assert`), even though the app source is plain `.js`. Each test file exercises the same-named module in `js/`.
- `--allow-read --allow-write` are required because some tests (e.g. `ReadWrite.test.ts`) read/write fixture files in `test/` (`model.txt`, `test.svg`, `json.txt`, …).
- DOM-dependent tests (`View2d.test.ts`, `Helper.test.ts`) stub canvas/document objects manually — there is no jsdom; follow their pattern when testing UI code.

---

## Architecture

### Data Model
(`js/Model.js` + `js/Point.js`, `js/Segment.js`, `js/Face.js`, `js/Plane.js`, `js/Vector3.js`)
- `Point` holds both the 3D folded position (`x,y,z`) and the flat 2D crease-pattern position (`xf,yf`) — every point exists simultaneously in both spaces.
- `Segment` is just a pair of point references (`p1,p2`); `Face` is an ordered list of point references. Nothing is duplicated — segments/faces always reference the shared `Model.points` array.
- `Model` owns `points`/`segments`/`faces` arrays plus mutation methods (add/split/rotate/offset/adjust) and serialize/deserialize for save/load and undo snapshots.

### Command Layer
(`js/Command.js` + `js/CommandArea.js`)
- `Command.command(text)` tokenizes and interprets a whitespace-separated text script and applies it to a `Model`, driving animated transitions via `js/Interpolator.js` (linear / accelerate-decelerate easing).
- Scripts are embedded in `index.html` as `<template>` tags (`#cocotte`, `#plane`, `#test`), or fetched from `templates/*.txt` and `models/*.txt` by the menu, and executed by `command.command(text)`; `CommandArea` is an optional on-screen console for typing commands live.
- History: `Command` records one entry per instruction in `instructions`, the model after it in `snapshots` (index 0 is the state before the first one), and, for an animated instruction, a few intermediate positions in `paths`. `cursor` is the current step: `undo`/`redo` and the timeline slider (`js/Timeline.js`) move it with `goTo()`, interpolating along the path. `run`/`pause` (the play/pause button, `playing`) resume or halt a queued script at the end of the current line; with nothing queued, `run` plays the steps after the cursor as animated redos until the end or a `pause` instruction. A new instruction replaces the steps after the cursor.

### Input Handling
(`js/Helper.js`)
- Translates raw mouse/touch events on the 2D canvas into `Command` calls: click to select/mark points, segments, faces; drag point→point adds a crease (or a perpendicular crease if one exists); drag segment→segment adds a bisector; drag on a point rotates around the currently selected segment; swipes undo/turn the model. This is the only layer that knows about pointer gestures — it never touches rendering or the model directly, it emits commands.

### Rendering
(`js/View2d.js`, `js/View3d.js`)
- `View2d` draws the flat crease pattern (the `xf,yf` coordinates) on `#canvas2d`.
- `View3d` renders the folded 3D paper via raw WebGL on `#canvas3d`/`#overlay`, using built-in `mat4` utilities for matrix/vector math.
- The `index.html` `loop()` function is the single render/animation loop: it calls `command.anim()` each frame to advance any in-flight command animation, then redraws both views.

### Persistence
(`js/ReadWrite.js`)
- Reads/writes models as either the native line-based command-script text format or FOLD-spec JSON (`vertices_coords`/`edges_vertices`/`faces_vertices`). `models/*.txt` are saved command scripts; `models/*.fold` is FOLD JSON.
- A `.cp` is opened as a script: `ReadWrite.cpToInstructions` translates it, or returns null when it can't be drawn from edge to edge (crease stopping inside the sheet, sheet not rectangular); the model from `cpToModel` is then loaded without history.
- `Face.offset` separates the layers of a flat pile, along the face normal. Folding sets it (`Model.stackFaces`, called by `Command.record`); the `offset` command only remains for compound folds and old scripts: positive sends the face forward (z > 0), whatever its normal (`Model.facing`), in hundredths (`o 10 f2` is one layer). Layers landing together at the same height, or in the wrong order, are put right (`Model.separateLayers`) by the mark of their crease, else by their heights before landing, else by the order they already had.
- `check` selects the segments of a wrong length, and reports the creases folded against their mark (`Model.checkAssignments`): sign of the dihedral angle, or order of the layers at 180° where that sign means nothing.
- `collapse` folds every crease marked `M`/`V` at once (`js/Collapse.js`): final place of each face by reflections, layer order by constraint search, then a motion keeping the lengths (bars and hinges, L-BFGS), the points being pulled to their exact place at the end. Where two lines cross, the mixed `M`/`V` one waits for the other to be closed (`collapseRanks`). As long as the faces can stay flat the positions are exact (`rigid`). The offsets are set as soon as a crease is closed. The whole way is computed first, then played at constant speed. It does not avoid collisions. Opening a `.cp` adds `t 3000 collapse` as the next step (`Command.prepareCollapse`), the paper staying flat until play.
- `reverseInside`, `reverseOutside`, `crimpFold`, `squashFold`, `swivelFold`, `petalFold`, `rabbitEar` (`js/CompoundFold.js`) fold several creases at once on a paper already folded flat. Each one cuts the paper and gives the reflection of each piece in the plane of the folded paper; layers, marks and motion then come from `Collapse`, which `CompoundFold` extends. The paper that does not fold is held still, except in the reverse and crimp folds, whose layers have to open. On error the model is left untouched. One per line. `templates/compound-folds.txt` shows them all.
- Crease type lives on `Segment.assignment` (`M`/`V`/`B`), set by folding (`Command.markFolds`), by commands `mountain`/`valley` or by FOLD `edges_assignment`. The borders are `B` from `define` on. `Segment.stroke` draws the matching line in both views.

---

## Coordinate Convention

Throughout the model, 2D crease-pattern coordinates are always named `xf,yf` and 3D folded coordinates are `x,y,z`. When adding geometry logic, keep operations on the correct pair — e.g., crease/split logic generally works in `xf,yf`, while folding/rotation works in `x,y,z`, and `adjust` is the operation that reconciles the two (moves 3D points so their distances match the 2D pattern).

---

## Development Tips

- Demo models are embedded in `index.html` as `<template>` tags (`#cocotte`, `#plane`, `#test`) executed with `command.command(text)`; `CommandArea` is an on-screen console for typing commands live.
- Code style: plain ES2015+ classes, no semicolon-free style, JSDoc-style comments sparsely used; keep new code framework-free and dependency-free. Comments in code and docs are partly in French — match the surrounding file.
- No linter/formatter config is committed; `deno fmt`/`deno lint` are available but not enforced — avoid mass-reformatting existing files.
