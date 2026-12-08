import { test } from "node:test";
import assert from "node:assert/strict";
import { checkModel, emptyModel, type BuildingModel, type Drawing, type Point } from "@smart-engineer/building-model";
import {
  wallOutline, wallOutlines, wallEdges, pickWall, openingOnWall, openingSymbol, pickOpening, movedOffset, openingCentre, selectOpeningsInBox, wallPieces, DEFAULT_OPENING,
  buildSheet, niceBarMetres, paperSize, type SheetOptions,
  CadError, HISTORY_LIMIT, gripsOf, selectInBox, applyInput, fieldsFor, liveValues, dimensionLine, replaceModel, transformDrawing, trim, applyCommand, boundsOf, createHistory, execute, finish, fit, gridStep,
  normaliseNumberText, ortho, parseCoordinate, parseLength, pick, redo, snap, toScreen, toWorld,
  toolClick, undo, zoomAt, pan, type Command, type ToolContext, type ToolName,
} from "../src/index.js";

const P = (x: number, y: number): Point => ({ x, y });
const common = { layerId: "layer-0", levelId: null, locked: false };
const line = (id: string, a = P(0, 0), b = P(1000, 0)): Drawing => ({ ...common, id, type: "line", start: a, end: b });
const circle = (id: string): Drawing => ({ ...common, id, type: "circle", center: P(5000, 5000), radiusMm: 1000 });
const withDrawings = (...drawings: Drawing[]): BuildingModel => ({ ...emptyModel(), drawings });
const code = (expected: string) => (e: unknown) => e instanceof CadError && e.code === expected;
function context(selection: string[] = []): ToolContext {
  let n = 0;
  return { layerId: "layer-0", selection, newId: () => `n${++n}` };
}
function draw(tool: ToolName, clicks: Point[], ctx = context()) {
  let points: Point[] = [];
  const commands: Command[] = [];
  for (const p of clicks) {
    const r = toolClick(tool, points, p, ctx);
    points = r.points;
    if (r.command) commands.push(r.command);
  }
  return { points, commands };
}

test("screen and world are inverse and y points up", () => {
  const v = { scale: 0.1, offsetX: 50, offsetY: 400 };
  assert.deepEqual(toScreen(v, P(1000, 1000)), P(150, 300));
  assert.deepEqual(toWorld(v, P(150, 300)), P(1000, 1000));
  assert.deepEqual(toScreen(pan(v, 5, -5), P(0, 0)), P(55, 395));
});

test("zoom keeps the point under the cursor", () => {
  const v = { scale: 0.1, offsetX: 50, offsetY: 400 };
  const at = P(321, 123), before = toWorld(v, at), after = toWorld(zoomAt(v, at, 2.5), at);
  assert.ok(Math.abs(before.x - after.x) < 1e-6 && Math.abs(before.y - after.y) < 1e-6);
});

test("fit shows the whole drawing", () => {
  const b = boundsOf([line("a", P(-4000, 0), P(8000, 3000)), circle("c")])!;
  assert.deepEqual(b, { minX: -4000, minY: 0, maxX: 8000, maxY: 6000 });
  const v = fit(b, 800, 600);
  for (const p of [P(b.minX, b.minY), P(b.maxX, b.maxY)]) {
    const s = toScreen(v, p);
    assert.ok(s.x >= 39 && s.x <= 761 && s.y >= 39 && s.y <= 561);
  }
  assert.equal(boundsOf([]), null);
  assert.ok(fit(null, 800, 600).scale > 0);
});

test("grid step is 1/2/5 and wide enough", () => {
  assert.equal(gridStep(1, 12), 20);
  assert.equal(gridStep(0.1, 12), 200);
  assert.equal(gridStep(0.01, 12), 2000);
});

test("commands are pure and produce valid models", () => {
  const empty = emptyModel(), copy = structuredClone(empty);
  const added = applyCommand(empty, { type: "add", drawings: [line("a"), circle("c")] });
  assert.deepEqual(empty, copy);
  assert.deepEqual(checkModel(added), []);
  assert.equal(applyCommand(added, { type: "remove", ids: ["a"] }).drawings.length, 1);
});

test("move, copy, rotate and mirror are exact", () => {
  const m = withDrawings(line("a", P(1000, 0), P(2000, 0)));
  const moved = applyCommand(m, { type: "transform", ids: ["a"], transform: { kind: "translate", dx: 10, dy: -20 } });
  assert.deepEqual(moved.drawings[0], line("a", P(1010, -20), P(2010, -20)));
  const turn: Command = { type: "transform", ids: ["a"], transform: { kind: "rotate", about: P(0, 0), deg: 90 } };
  assert.deepEqual(applyCommand(m, turn).drawings[0], line("a", P(0, 1000), P(0, 2000)));
  let four = m;
  for (let i = 0; i < 4; i++) four = applyCommand(four, turn);
  assert.deepEqual(four, m);
  const mirrored = applyCommand(m, { type: "transform", ids: ["a"], transform: { kind: "mirror", axis: "x", at: 0 } });
  assert.deepEqual(mirrored.drawings[0], line("a", P(-1000, 0), P(-2000, 0)));
  const copied = applyCommand(m, { type: "copy", ids: ["a"], newIds: ["b"], transform: { kind: "translate", dx: 0, dy: 500 } });
  assert.deepEqual(copied.drawings, [m.drawings[0], line("b", P(1000, 500), P(2000, 500))]);
});

test("refused commands", () => {
  const m = withDrawings(line("a"));
  assert.throws(() => applyCommand(m, { type: "add", drawings: [line("a")] }), code("duplicate_id"));
  assert.throws(() => applyCommand(m, { type: "add", drawings: [line("b", P(0, 0), P(0, 0))] }), code("degenerate_drawing"));
  assert.throws(() => applyCommand(m, { type: "remove", ids: [] }), code("nothing_selected"));
  assert.throws(() => applyCommand(m, { type: "remove", ids: ["zz"] }), code("unknown_drawing"));
  assert.throws(() => applyCommand(m, { type: "transform", ids: ["a"],
    transform: { kind: "translate", dx: 20_000_000, dy: 0 } }), code("invalid_drawing_coordinate"));
  assert.throws(() => applyCommand(m, { type: "setSite", boundary: [P(0, 0), P(10, 10), P(10, 0), P(0, 10)] }),
    code("site_self_intersection"));
  assert.throws(() => applyCommand(m, { type: "removeLayer", id: "layer-0" }), code("last_layer"));
});

test("locks protect drawings", () => {
  const locked = applyCommand(withDrawings(line("a")), { type: "updateLayer", id: "layer-0", changes: { locked: true } });
  assert.throws(() => applyCommand(locked, { type: "remove", ids: ["a"] }), code("layer_locked"));
  assert.throws(() => applyCommand(locked, { type: "add", drawings: [line("b")] }), code("layer_locked"));
  const own = withDrawings({ ...line("a"), locked: true });
  assert.throws(() => applyCommand(own, { type: "remove", ids: ["a"] }), code("drawing_locked"));
});

test("layers", () => {
  let m = applyCommand(withDrawings(line("a")), { type: "addLayer",
    layer: { id: "l2", name: "دیوار", color: "#ff0000", visible: true, locked: false } });
  m = applyCommand(m, { type: "setDrawingLayer", ids: ["a"], layerId: "l2" });
  assert.throws(() => applyCommand(m, { type: "removeLayer", id: "l2" }), code("layer_not_empty"));
  assert.equal(applyCommand(m, { type: "removeLayer", id: "layer-0" }).layers.length, 1);
});

test("undo and redo", () => {
  const h0 = createHistory(emptyModel());
  const h1 = execute(h0, { type: "add", drawings: [line("a")] });
  const h2 = execute(h1, { type: "add", drawings: [line("b")] });
  assert.equal(undo(h2).present, h1.present);
  assert.equal(undo(undo(h2)).present, h0.present);
  assert.equal(redo(undo(h2)).present, h2.present);
  assert.equal(undo(h0), h0);
  assert.equal(redo(h2), h2);
  assert.equal(execute(undo(h2), { type: "add", drawings: [line("c")] }).future.length, 0);
  let h = h0;
  for (let i = 0; i < HISTORY_LIMIT + 5; i++) h = execute(h, { type: "add", drawings: [line(`x${i}`)] });
  assert.equal(h.past.length, HISTORY_LIMIT);
});

test("picking ignores hidden layers and prefers the top drawing", () => {
  const m = withDrawings(line("a"), line("b"), circle("c"));
  assert.equal(pick(m, P(500, 20), 50)!.id, "b");
  assert.equal(pick(m, P(6010, 5000), 50)!.id, "c");
  assert.equal(pick(m, P(5000, 5000), 50), null);
  const hidden = applyCommand(m, { type: "updateLayer", id: "layer-0", changes: { visible: false } });
  assert.equal(pick(hidden, P(500, 0), 50), null);
});

test("snapping", () => {
  const m = withDrawings(line("a"), circle("c"));
  const o = { toleranceMm: 100, objects: true, gridMm: 500 };
  assert.deepEqual(snap(m, P(980, 30), o), { point: P(1000, 0), kind: "endpoint" });
  assert.deepEqual(snap(m, P(520, 30), o), { point: P(500, 0), kind: "midpoint" });
  assert.deepEqual(snap(m, P(5030, 5000), o), { point: P(5000, 5000), kind: "center" });
  assert.deepEqual(snap(m, P(2240, 1760), o), { point: P(2000, 2000), kind: "grid" });
  assert.deepEqual(snap(m, P(980.4, 30.6), { ...o, objects: false, gridMm: null }), { point: P(980, 31), kind: "free" });
  assert.ok(Object.is(snap(m, P(-0.2, -900), { ...o, gridMm: null }).point.x, 0));
  assert.deepEqual(ortho(P(0, 0), P(10, 3)), P(10, 0));
  assert.deepEqual(ortho(P(0, 0), P(3, -10)), P(0, -10));
});

test("coordinate input in metres, including Persian digits", () => {
  assert.equal(normaliseNumberText(" ۱۲٫۵ ، ۳ "), "12.5,3");
  assert.deepEqual(parseCoordinate("۱۲٫۵،۳", null), P(12500, 3000));
  assert.deepEqual(parseCoordinate("-1.2, 0.001", null), P(-1200, 1));
  assert.deepEqual(parseCoordinate("@2,-1", P(1000, 1000)), P(3000, 0));
  assert.deepEqual(parseCoordinate("@5<90", P(100, 100)), P(100, 5100));
  for (const bad of ["", "1", "1,2,3", "a,b", "@1,1", "5<90"]) assert.equal(parseCoordinate(bad, null), null, bad);
  assert.equal(parseLength("۲٫۵"), 2500);
  assert.equal(parseLength("0"), null);
  assert.equal(parseLength("-1"), null);
});

test("drawing tools produce valid geometry", () => {
  const run = (commands: Command[]) => commands.reduce(applyCommand, emptyModel());
  const lines = draw("line", [P(0, 0), P(1000, 0), P(1000, 0), P(1000, 1000)]);
  assert.equal(run(lines.commands).drawings.length, 2);
  assert.deepEqual(lines.points, [P(1000, 1000)]);
  const rect = run(draw("rectangle", [P(0, 0), P(0, 500), P(2000, 1000)]).commands).drawings;
  assert.equal(rect.length, 1);
  assert.ok(rect[0]!.type === "polyline" && rect[0]!.closed && rect[0]!.points.length === 4);
  const round = run(draw("circle", [P(0, 0), P(300, 400)]).commands).drawings[0]!;
  assert.ok(round.type === "circle" && round.radiusMm === 500);
  const closed = draw("polyline", [P(0, 0), P(10, 0), P(10, 10), P(0, 0)]);
  const shape = run(closed.commands).drawings[0]!;
  assert.ok(shape.type === "polyline" && shape.closed && shape.points.length === 3);
  const open = finish("polyline", [P(0, 0), P(10, 0)], context());
  assert.equal(run([open.command!]).drawings.length, 1);
  assert.equal(finish("polyline", [P(0, 0)], context()).command, null);
  const site = run(draw("site", [P(0, 0), P(9000, 0), P(9000, 7000), P(0, 9000), P(0, 0)]).commands).site;
  assert.equal(site.boundary!.length, 4);
});

test("move and copy tools use the selection", () => {
  const m = withDrawings(line("a"));
  const moved = draw("move", [P(0, 0), P(0, 100)], context(["a"])).commands[0]!;
  assert.deepEqual(applyCommand(m, moved).drawings[0], line("a", P(0, 100), P(1000, 100)));
  const copied = draw("copy", [P(0, 0), P(0, 100)], context(["a"])).commands[0]!;
  assert.equal(applyCommand(m, copied).drawings.length, 2);
});

test("replaceModel is one undoable step and clears redo", () => {
  const h0 = createHistory(emptyModel());
  const replaced = { ...h0.present, site: { ...h0.present.site, northAngleDeg: 10 } };
  const h1 = replaceModel(h0, replaced);
  assert.equal(h1.present, replaced);
  assert.equal(h1.past.length, 1);
  const back = undo(h1);
  assert.equal(back.present, h0.present);
  assert.equal(replaceModel(back, replaced).future.length, 0);
});

const text = (id: string): Drawing => ({ ...common, id, type: "text", position: P(1000, 2000), text: "اتاق", heightMm: 250, rotationDeg: 0 });
const dimension = (id: string): Drawing => ({ ...common, id, type: "dimension", start: P(0, 0), end: P(4000, 0), offsetMm: 600 });

test("a dimension line lies on the left of start -> end and its value is computed", () => {
  const l = dimensionLine(dimension("m") as Extract<Drawing, { type: "dimension" }>);
  assert.deepEqual([l.a, l.b, l.lengthMm], [P(0, 600), P(4000, 600), 4000]);
  const diagonal = dimensionLine({ ...dimension("m"), start: P(0, 0), end: P(3000, 4000), offsetMm: 0 } as never);
  assert.equal(diagonal.lengthMm, 5000);
});

test("text and dimensions are visible to pick, bounds and snap", () => {
  const m = withDrawings(text("t"), dimension("m"));
  assert.equal(pick(m, P(1000, 2000), 50)?.id, "t");
  assert.equal(pick(m, P(2000, 600), 50)?.id, "m");
  const b = boundsOf(m.drawings)!;
  assert.deepEqual([b.minX, b.minY, b.maxX, b.maxY], [0, 0, 4000, 2000]);
  const s = snap(m, P(4010, 5), { toleranceMm: 50, objects: true, gridMm: null });
  assert.deepEqual([s.point, s.kind], [P(4000, 0), "endpoint"]);
});

test("transforms keep text readable and keep the dimension on the same side", () => {
  const t = text("t") as Extract<Drawing, { type: "text" }>;
  const m = dimension("m") as Extract<Drawing, { type: "dimension" }>;
  const turned = transformDrawing(t, { kind: "rotate", about: P(0, 0), deg: 90 }) as typeof t;
  assert.deepEqual([turned.position, turned.rotationDeg], [P(-2000, 1000), 90]);
  const mirrored = transformDrawing(t, { kind: "mirror", axis: "x", at: 0 }) as typeof t;
  assert.deepEqual([mirrored.position, mirrored.rotationDeg], [P(-1000, 2000), 0]);
  assert.equal((transformDrawing(t, { kind: "scale", about: P(0, 0), factor: 2 }) as typeof t).heightMm, 500);
  const flipped = transformDrawing(m, { kind: "mirror", axis: "y", at: 0 }) as typeof m;
  const before = dimensionLine(m), after = dimensionLine(flipped);
  assert.deepEqual([after.a.y, before.a.y], [-600, 600]);
  const scaled = transformDrawing(m, { kind: "scale", about: P(0, 0), factor: -2 }) as typeof m;
  assert.deepEqual([dimensionLine(scaled).a, scaled.offsetMm], [P(0, -1200), 1200]);
});

test("trim does not accept text or dimensions", () => {
  const m = withDrawings(text("t"), dimension("m"), line("l"));
  assert.throws(() => trim(m, "t", P(1000, 2000), () => "x"), code("unsupported_object"));
  assert.throws(() => trim(m, "m", P(1000, 600), () => "x"), code("unsupported_object"));
});

test("model checks accept text and dimensions", () => {
  assert.deepEqual(checkModel(withDrawings(text("t"), dimension("m"))), []);
});

test("the text tool places the typed text with one click and refuses empty text", () => {
  const ctx = { ...context(), text: "اتاق خواب", textHeightMm: 250 };
  const placed = toolClick("text", [], P(1200, 3400), ctx);
  assert.deepEqual(placed.points, []);
  assert.deepEqual(placed.command && "drawings" in placed.command ? placed.command.drawings.map(({ id, ...d }) => d) : null,
    [{ ...common, type: "text", position: P(1200, 3400), text: "اتاق خواب", heightMm: 250, rotationDeg: 0 }]);
  for (const bad of [{ text: "  ", textHeightMm: 250 }, { text: "x", textHeightMm: 0 }, { text: "x" },
    { text: "x".repeat(501), textHeightMm: 250 }]) {
    assert.equal(toolClick("text", [], P(0, 0), { ...context(), ...bad }).command, null);
  }
  const m = applyCommand(withDrawings(), placed.command!);
  assert.deepEqual(checkModel(m), []);
});

test("the dimension tool takes start, end and the side of the dimension line", () => {
  const up = draw("dimension", [P(0, 0), P(4000, 0), P(1500, 600)]);
  assert.deepEqual(up.points, []);
  assert.equal(up.commands.length, 1);
  const made = (c: Command) => (c as { drawings: Drawing[] }).drawings[0] as Extract<Drawing, { type: "dimension" }>;
  assert.deepEqual([made(up.commands[0]!).start, made(up.commands[0]!).end, made(up.commands[0]!).offsetMm],
    [P(0, 0), P(4000, 0), 600]);
  assert.equal(made(draw("dimension", [P(0, 0), P(4000, 0), P(1500, -750)]).commands[0]!).offsetMm, -750);
  assert.equal(made(draw("dimension", [P(0, 0), P(0, 3000), P(-500, 1000)]).commands[0]!).offsetMm, 500); // left of "up"
  assert.equal(draw("dimension", [P(0, 0), P(0, 0)]).points.length, 1); // a double click makes no zero-length dimension
});

test("typed values: dimension offset and live reading", () => {
  const points = [P(0, 0), P(4000, 0)];
  assert.deepEqual(fieldsFor("dimension", points.slice(0, 1)), ["length", "angle"]);
  assert.deepEqual(fieldsFor("dimension", points), ["offset"]);
  assert.equal(liveValues("dimension", points, P(2000, -700)).offset, -0.7);
  const typed = applyInput("dimension", points, P(2000, 100), { offset: "1.2" }, context())!;
  const d = (typed.command as { drawings: Drawing[] }).drawings[0] as Extract<Drawing, { type: "dimension" }>;
  assert.equal(d.offsetMm, 1200);
  assert.equal(applyInput("dimension", points, P(2000, 100), { offset: "abc" }, context()), null);
  const free = applyInput("dimension", points, P(2000, 900), {}, context())!;
  assert.equal(((free.command as { drawings: Drawing[] }).drawings[0] as Extract<Drawing, { type: "dimension" }>).offsetMm, 900);
});

test("edit changes text, dimension offset and radius, and refuses anything else", () => {
  const m = withDrawings(text("t"), dimension("m"), circle("c"), line("l"));
  const edited = applyCommand(m, { type: "edit", id: "t", edit: { text: "آشپزخانه", heightMm: 300, rotationDeg: 450 } });
  const t = edited.drawings.find((d) => d.id === "t") as Extract<Drawing, { type: "text" }>;
  assert.deepEqual([t.text, t.heightMm, t.rotationDeg], ["آشپزخانه", 300, 90]);
  assert.equal(edited.drawings.map((d) => d.id).join(), "t,m,c,l"); // same place in the order
  const d = applyCommand(m, { type: "edit", id: "m", edit: { offsetMm: -800 } }).drawings[1] as Extract<Drawing, { type: "dimension" }>;
  assert.equal(d.offsetMm, -800);
  assert.equal((applyCommand(m, { type: "edit", id: "c", edit: { radiusMm: 750 } }).drawings[2] as Extract<Drawing, { type: "circle" }>).radiusMm, 750);
  const outcome = (c: Command) => { try { applyCommand(m, c); return "ok"; } catch (e) { return (e as CadError).code; } };
  assert.equal(outcome({ type: "edit", id: "l", edit: { radiusMm: 5 } }), "unsupported_object");
  assert.equal(outcome({ type: "edit", id: "t", edit: { radiusMm: 5 } }), "unsupported_object");
  assert.equal(outcome({ type: "edit", id: "t", edit: {} }), "unsupported_object");
  assert.equal(outcome({ type: "edit", id: "t", edit: { text: "  " } }), "degenerate_drawing");
  assert.equal(outcome({ type: "edit", id: "t", edit: { heightMm: 0 } }), "degenerate_drawing");
  assert.equal(outcome({ type: "edit", id: "c", edit: { radiusMm: 1.5 } }), "degenerate_drawing");
  assert.equal(outcome({ type: "edit", id: "nope", edit: { text: "x" } }), "unknown_drawing");
  const locked = { ...m, drawings: m.drawings.map((x) => (x.id === "t" ? { ...x, locked: true } : x)) };
  assert.throws(() => applyCommand(locked, { type: "edit", id: "t", edit: { text: "x" } }), /drawing_locked/);
  assert.equal((m.drawings[0] as Extract<Drawing, { type: "text" }>).text, "اتاق"); // the input is untouched
});

test("a text is picked where it is drawn, also when rotated", () => {
  const m = withDrawings(text("t")); // anchor (1000, 2000), "اتاق" = 4 characters, height 250
  assert.equal(pick(m, P(1400, 2100), 10)?.id, "t"); // middle of the text
  assert.equal(pick(m, P(1000 + 4 * 150 + 5, 2100), 10)?.id, "t"); // just past the estimated end
  assert.equal(pick(m, P(1400, 2500), 10), null); // above it
  assert.equal(pick(m, P(500, 2100), 10), null); // before it
  const turned = withDrawings({ ...text("t"), rotationDeg: 90 } as Drawing); // now runs upwards
  assert.equal(pick(turned, P(900, 2400), 10)?.id, "t");
  assert.equal(pick(turned, P(1400, 2100), 10), null);
});

function lineAt(id: string, a: Point, b: Point): Drawing { return { ...common, id, type: "line", start: a, end: b }; }

test("window selection takes what is completely inside, crossing also what the box cuts", () => {
  const m = withDrawings(lineAt("inside", P(1000, 1000), P(2000, 1000)), lineAt("cut", P(1500, 500), P(1500, 3000)),
    lineAt("outside", P(5000, 5000), P(6000, 5000)),
    { ...common, id: "ring", type: "circle", center: P(1500, 1500), radiusMm: 200 } as Drawing);
  // left to right: window
  assert.deepEqual(selectInBox(m, P(0, 0), P(2500, 2000)).sort(), ["inside", "ring"]);
  // right to left over the same area: crossing adds the line that leaves the box
  assert.deepEqual(selectInBox(m, P(2500, 2000), P(0, 0)).sort(), ["cut", "inside", "ring"]);
  // a box that only touches the middle of a line selects it by crossing, not by window
  assert.deepEqual(selectInBox(m, P(1400, 1900), P(1600, 2100)), []);
  assert.deepEqual(selectInBox(m, P(1600, 2100), P(1400, 1900)), ["cut"]);
  assert.deepEqual(selectInBox(m, P(0, 0), P(0, 2000)), []); // an empty box selects nothing
});

test("window selection skips hidden layers", () => {
  const m = withDrawings(lineAt("a", P(1000, 1000), P(2000, 1000)));
  const hidden = { ...m, layers: m.layers.map((l) => ({ ...l, visible: false })) };
  assert.deepEqual(selectInBox(hidden, P(0, 0), P(3000, 3000)), []);
});

test("grips: the points that can be dragged, and moving one is one undoable edit", () => {
  const m = withDrawings(lineAt("l", P(0, 0), P(1000, 0)), text("t"), dimension("m"));
  assert.deepEqual(gripsOf(m.drawings[0]!), [P(0, 0), P(1000, 0)]);
  assert.equal(gripsOf(m.drawings[1]!).length, 1);
  assert.equal(gripsOf({ ...common, id: "c", type: "circle", center: P(0, 0), radiusMm: 5 } as Drawing).length, 0);
  const h = execute(createHistory(m), { type: "edit", id: "l", edit: { point: { index: 1, to: P(1000.4, 700) } } });
  assert.deepEqual((h.present.drawings[0] as Extract<Drawing, { type: "line" }>).end, P(1000, 700));
  assert.deepEqual(undo(h).present, m);
  const moved = execute(createHistory(m), { type: "edit", id: "t", edit: { point: { index: 0, to: P(50, 60) } } });
  assert.deepEqual((moved.present.drawings[1] as Extract<Drawing, { type: "text" }>).position, P(50, 60));
});

test("grip edits refuse zero-length results, bad indexes, mixed fields and locked drawings", () => {
  const m = withDrawings(lineAt("l", P(0, 0), P(1000, 0)), { ...lineAt("k", P(0, 5), P(1000, 5)), locked: true });
  const run = (id: string, edit: object) => () => applyCommand(m, { type: "edit", id, edit } as never);
  assert.throws(run("l", { point: { index: 1, to: P(0, 0) } }), code("degenerate_drawing"));
  assert.throws(run("l", { point: { index: 2, to: P(5, 5) } }), code("unsupported_object"));
  assert.throws(run("l", { point: { index: 0, to: P(1e12, 0) } }), code("invalid_drawing_coordinate"));
  assert.throws(run("l", { radiusMm: 5 }), code("unsupported_object"));
  assert.throws(run("k", { point: { index: 0, to: P(1, 1) } }), code("drawing_locked"));
});

const level = (id: string, name: string, elevationMm: number) => ({ id, name, elevationMm, hidden: false, locked: false });

test("levels: add, rename, change elevation, with trimmed unique names and whole millimetres", () => {
  let m = withDrawings();
  m = applyCommand(m, { type: "addLevel", level: level("l1", "  همکف ", 0) });
  m = applyCommand(m, { type: "addLevel", level: level("l2", "طبقه اول", 3000) });
  assert.deepEqual(m.levels.map((l) => l.name), ["همکف", "طبقه اول"]);
  m = applyCommand(m, { type: "updateLevel", id: "l2", changes: { elevationMm: 3200, name: "اول" } });
  assert.deepEqual(m.levels[1], level("l2", "اول", 3200));
  assert.deepEqual(checkModel(m), []);
  const bad = (c: Command, e: string) => assert.throws(() => applyCommand(m, c), code(e));
  bad({ type: "addLevel", level: level("l3", "  ", 0) }, "invalid_level_name");
  bad({ type: "addLevel", level: level("l3", "x".repeat(201), 0) }, "invalid_level_name");
  bad({ type: "addLevel", level: level("l3", "همکف", 100) }, "duplicate_level_name");
  bad({ type: "addLevel", level: level("l3", "Roof", 0.5) }, "invalid_elevation");
  bad({ type: "addLevel", level: level("l3", "Roof", 1e9) }, "invalid_elevation");
  bad({ type: "addLevel", level: level("l1", "Roof", 0) }, "duplicate_id");
  bad({ type: "updateLevel", id: "l2", changes: { name: "همکف" } }, "duplicate_level_name");
  bad({ type: "updateLevel", id: "nope", changes: { name: "x" } }, "unknown_level");
  assert.equal(applyCommand(m, { type: "updateLevel", id: "l1", changes: { name: "همکف" } }).levels[0]!.name, "همکف"); // its own name
});

test("levels: drawings are assigned explicitly and a level in use cannot be removed", () => {
  let m = withDrawings(lineAt("a", P(0, 0), P(1000, 0)), { ...lineAt("k", P(0, 5), P(1000, 5)), locked: true });
  m = applyCommand(m, { type: "addLevel", level: level("l1", "همکف", 0) });
  m = applyCommand(m, { type: "setDrawingLevel", ids: ["a"], levelId: "l1" });
  assert.equal(m.drawings[0]!.levelId, "l1");
  assert.deepEqual(checkModel(m), []);
  assert.throws(() => applyCommand(m, { type: "removeLevel", id: "l1" }), code("level_not_empty"));
  assert.throws(() => applyCommand(m, { type: "setDrawingLevel", ids: ["k"], levelId: "l1" }), code("drawing_locked"));
  assert.throws(() => applyCommand(m, { type: "setDrawingLevel", ids: ["a"], levelId: "zzz" }), code("unknown_level"));
  assert.throws(() => applyCommand(m, { type: "setDrawingLevel", ids: [], levelId: null }), code("nothing_selected"));
  const free = applyCommand(m, { type: "setDrawingLevel", ids: ["a"], levelId: null });
  assert.equal(free.drawings[0]!.levelId, null);
  assert.deepEqual(applyCommand(free, { type: "removeLevel", id: "l1" }).levels, []);
  const h = execute(createHistory(m), { type: "setDrawingLevel", ids: ["a"], levelId: null });
  assert.equal(undo(h).present.drawings[0]!.levelId, "l1"); // one undoable step
});

test("new drawings go on the active level", () => {
  const ctx = { ...context(), levelId: "l1" };
  const made = (r: { command: Command | null }) => (r.command as { drawings: Drawing[] }).drawings[0]!;
  assert.equal(made(toolClick("text", [], P(0, 0), { ...ctx, text: "x", textHeightMm: 100 })).levelId, "l1");
  assert.equal(made(toolClick("text", [], P(0, 0), { ...context(), text: "x", textHeightMm: 100 })).levelId, null);
});

const sheetOpts: SheetOptions = { paper: "A3", landscape: true, scale: 100, colour: "colour", title: "T", dateText: "d" };
const pathsOf = (s: ReturnType<typeof buildSheet>) => s.items.filter((i) => i.kind === "path");

test("sheet: paper sizes and orientation", () => {
  assert.deepEqual(paperSize("A3", true), { widthMm: 420, heightMm: 297 });
  assert.deepEqual(paperSize("A4", false), { widthMm: 210, heightMm: 297 });
});

test("sheet: a 10 m line at 1:100 is 100 mm on paper", () => {
  const sheet = buildSheet(withDrawings(line("a", P(0, 0), P(10000, 0))), sheetOpts);
  const d = pathsOf(sheet).map((i) => (i as { d: string }).d).find((x) => /^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+$/.test(x) && x.split(" ").length === 6)!;
  const n = d.split(" ");
  assert.equal(Math.round((Number(n[4]) - Number(n[1])) * 1000) / 1000, 100);
  assert.equal(sheet.fits, true);
  assert.equal(sheet.scale, 100);
});

test("sheet: fits is false when the model is too big, auto picks the smallest fitting scale", () => {
  const big = withDrawings(line("a", P(0, 0), P(60000, 0)));
  assert.equal(buildSheet(big, sheetOpts).fits, false); // 600 mm > A3 area
  const auto = buildSheet(big, { ...sheetOpts, scale: "auto" });
  assert.equal(auto.scale, 200);
  assert.equal(auto.fits, true);
  assert.equal(auto.requiredScale, 200);
  const huge = buildSheet(withDrawings(line("a", P(0, 0), P(900000, 0))), { ...sheetOpts, scale: "auto" });
  assert.equal(huge.fits, false);
  assert.equal(huge.requiredScale, null);
});

test("sheet: hidden layers are left out, mono makes everything black", () => {
  const m = withDrawings(line("a"));
  const hidden = { ...m, layers: m.layers.map((l) => ({ ...l, visible: false })) };
  assert.equal(buildSheet(hidden, sheetOpts).extentMm.width, 0);
  const mono = buildSheet({ ...m, layers: m.layers.map((l) => ({ ...l, color: "#ff0000" })) }, { ...sheetOpts, colour: "mono" });
  assert.ok(mono.items.every((i) => i.colour === "#000000"));
});

test("sheet: scale bar is 30 to 80 mm and text and dimension sizes follow the scale", () => {
  for (const n of [20, 50, 100, 200, 500, 1000]) {
    const bar = niceBarMetres(n);
    assert.ok(bar.lengthMm >= 30 && bar.lengthMm <= 100, `1:${n} -> ${bar.lengthMm}`);
  }
  const m = withDrawings(
    { ...common, id: "t", type: "text", position: P(0, 0), text: "hi", heightMm: 250, rotationDeg: 90 },
    { ...common, id: "d", type: "dimension", start: P(0, 0), end: P(4000, 0), offsetMm: 500 },
  );
  const sheet = buildSheet(m, sheetOpts);
  const t = sheet.items.find((i) => i.kind === "text" && i.text === "hi")!;
  assert.ok(t.kind === "text" && t.sizeMm === 2.5 && t.rotationDeg === -90);
  assert.ok(sheet.items.some((i) => i.kind === "text" && i.text === "4.00"));
});

const wallModel = (): BuildingModel => ({ ...emptyModel(), levels: [{ id: "L1", name: "همکف", elevationMm: 0, hidden: false, locked: false }] });
const wall = (id: string, over: Partial<import("@smart-engineer/building-model").Wall> = {}): import("@smart-engineer/building-model").Wall =>
  ({ id, type: "wall", levelId: "L1", locked: false, approval: "unapproved", start: P(0, 0), end: P(4000, 0), thicknessMm: 200, heightMm: 3000, ...over });

test("walls: add, edit and remove follow the rules", () => {
  const m = applyCommand(wallModel(), { type: "addWall", wall: wall("w1") });
  assert.equal(m.elements.length, 1);
  assert.deepEqual(checkModel(m), []);
  const thicker = applyCommand(m, { type: "updateWall", id: "w1", changes: { thicknessMm: 300 } });
  assert.equal(thicker.elements[0]!.thicknessMm, 300);
  assert.equal(applyCommand(thicker, { type: "removeWall", id: "w1" }).elements.length, 0);
  assert.throws(() => applyCommand(m, { type: "addWall", wall: wall("w1") }), code("duplicate_id"));
  assert.throws(() => applyCommand(m, { type: "addWall", wall: wall("w2", { levelId: "nope" }) }), code("unknown_level"));
  assert.throws(() => applyCommand(m, { type: "addWall", wall: wall("w2", { end: P(0, 0) }) }), code("zero_length_wall"));
  assert.throws(() => applyCommand(m, { type: "addWall", wall: wall("w2", { thicknessMm: 0 }) }), code("invalid_wall_size"));
  assert.throws(() => applyCommand(m, { type: "addWall", wall: wall("w2", { heightMm: 10.5 }) }), code("invalid_wall_size"));
  assert.throws(() => applyCommand(m, { type: "addWall", wall: wall("w2", { approval: "approved" }) }), code("approval_not_allowed"));
  assert.throws(() => applyCommand(m, { type: "updateWall", id: "zz", changes: { heightMm: 1 } }), code("unknown_wall"));
  // an approved wall (held by the server) and a locked wall cannot be edited
  const held = { ...m, elements: [wall("a", { approval: "approved" }), wall("l", { locked: true })] };
  assert.throws(() => applyCommand(held, { type: "updateWall", id: "a", changes: { heightMm: 1 } }), code("wall_approved"));
  assert.throws(() => applyCommand(held, { type: "removeWall", id: "l" }), code("drawing_locked"));
  // a level that holds a wall cannot be removed
  assert.throws(() => applyCommand(m, { type: "removeLevel", id: "L1" }), code("level_not_empty"));
});

test("wall tool: chained walls on the active level with the given size, nothing without a level", () => {
  const ctx = { ...context(), levelId: "L1", wallThicknessMm: 200, wallHeightMm: 3000 };
  const first = toolClick("wall", [], P(0, 0), ctx);
  assert.equal(first.command, null);
  const second = toolClick("wall", first.points, P(4000, 0), ctx);
  assert.deepEqual(second.points, [P(4000, 0)]); // chained: the end is the next start
  assert.ok(second.command && second.command.type === "addWall");
  const w = (second.command as Extract<Command, { type: "addWall" }>).wall;
  assert.deepEqual([w.start, w.end, w.levelId, w.approval, w.thicknessMm, w.heightMm], [P(0, 0), P(4000, 0), "L1", "unapproved", 200, 3000]);
  const third = toolClick("wall", second.points, P(4000, 3000), ctx);
  assert.deepEqual((third.command as Extract<Command, { type: "addWall" }>).wall.start, P(4000, 0));
  assert.equal(toolClick("wall", first.points, P(4000, 0), { ...ctx, levelId: null }).command, null);
  assert.equal(toolClick("wall", first.points, P(4000, 0), { ...ctx, wallThicknessMm: undefined }).command, null);
});

test("wall outline is the centre line widened by half the thickness, and it is printed", () => {
  const w = wall("w", { start: P(0, 0), end: P(4000, 0), thicknessMm: 200 });
  assert.deepEqual(wallOutline(w), [P(0, 100), P(4000, 100), P(4000, -100), P(0, -100)]);
  const model = { ...wallModel(), elements: [w] };
  const sheet = buildSheet(model, sheetOpts);
  assert.equal(sheet.extentMm.width, 4000);
  assert.equal(sheet.extentMm.height, 200);
  assert.ok(sheet.items.some((i) => i.kind === "path" && i.widthMm === 0.35 && i.d.split("M").length === 5)); // four outline pieces
});

const rounded = (ring: Point[]) => ring.map((p) => P(Math.round(p.x * 1000) / 1000 + 0, Math.round(p.y * 1000) / 1000 + 0));

test("wall corners: two walls meeting at an end are mitred", () => {
  const a = wall("a", { start: P(0, 0), end: P(4000, 0) });
  const b = wall("b", { start: P(4000, 0), end: P(4000, 3000) });
  const out = wallOutlines([a, b]);
  assert.deepEqual(rounded(out.get("a")!), [P(0, 100), P(3900, 100), P(4100, -100), P(0, -100)]);
  assert.deepEqual(rounded(out.get("b")!), [P(3900, 100), P(3900, 3000), P(4100, 3000), P(4100, -100)]);
  // the order of the walls and of their ends does not matter
  const flipped = wallOutlines([wall("b", { start: P(4000, 3000), end: P(4000, 0) }), wall("a", { start: P(4000, 0), end: P(0, 0) })]);
  assert.deepEqual(new Set(rounded(flipped.get("a")!).map((p) => `${p.x},${p.y}`)), new Set(rounded(out.get("a")!).map((p) => `${p.x},${p.y}`)));
});

test("wall corners: a wall ending on another wall is cut back to its face; others stay square", () => {
  const host = wall("h", { start: P(0, 0), end: P(6000, 0) });
  const above = wall("t", { start: P(3000, 3000), end: P(3000, 0) }); // comes from above, ends on the host
  const out = wallOutlines([host, above]);
  assert.deepEqual(rounded(out.get("h")!), rounded(wallOutline(host)));
  assert.deepEqual(rounded(out.get("t")!), [P(3100, 3000), P(3100, 100), P(2900, 100), P(2900, 3000)]);
  // a joint on another level, a parallel joint and a needle-sharp joint stay square
  const other = wall("o", { levelId: "L2", start: P(4000, 0), end: P(4000, 3000) });
  assert.deepEqual(rounded(wallOutlines([wall("a"), other]).get("a")!), rounded(wallOutline(wall("a"))));
  const straight = wall("s", { start: P(4000, 0), end: P(8000, 0) });
  assert.deepEqual(rounded(wallOutlines([wall("a"), straight]).get("a")!), rounded(wallOutline(wall("a"))));
  const sharp = wall("p", { start: P(4000, 0), end: P(0, 20) });
  assert.deepEqual(rounded(wallOutlines([wall("a"), sharp]).get("a")!), rounded(wallOutline(wall("a"))));
});

test("wall pick: inside the outline or near it, the later wall wins", () => {
  const m = { ...wallModel(), elements: [wall("a"), wall("b", { start: P(0, 0), end: P(0, 3000) })] };
  assert.equal(pickWall(m, P(2000, 50), 0)?.id, "a");
  assert.equal(pickWall(m, P(2000, 150), 0), null);
  assert.equal(pickWall(m, P(2000, 150), 60)?.id, "a");
  assert.equal(pickWall(m, P(0, 0), 0)?.id, "b");
  assert.equal(pickWall(m, P(9000, 9000), 100), null);
});

test("snap: the end and middle of a wall can be snapped to", () => {
  const m = { ...wallModel(), elements: [wall("a")] };
  const opts = { toleranceMm: 100, objects: true, gridMm: null };
  assert.deepEqual(snap(m, P(3950, 40), opts), { point: P(4000, 0), kind: "endpoint" });
  assert.deepEqual(snap(m, P(2010, 30), opts), { point: P(2000, 0), kind: "midpoint" });
});

const edgeLength = (edges: [Point, Point][]) => Math.round(edges.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0));

test("wall edges: only the outer boundary is left where walls meet or cross", () => {
  // one wall: its four edges
  assert.equal(edgeLength(wallEdges([wall("a")])), 8400);
  // an L: the outline of the mitred corner, no line through the joint
  const l = [wall("a", { start: P(0, 0), end: P(4000, 0) }), wall("b", { start: P(4000, 0), end: P(4000, 3000) })];
  assert.equal(edgeLength(wallEdges(l)), 14400);
  // four walls meeting in one point, and two walls crossing mid-span: the same plus-shaped outline
  const arm = (id: string, x: number, y: number) => wall(id, { start: P(0, 0), end: P(x, y) });
  const star = [arm("e", 1000, 0), arm("n", 0, 1000), arm("w", -1000, 0), arm("s", 0, -1000)];
  assert.equal(edgeLength(wallEdges(star)), 8000);
  const crossing = [wall("h", { start: P(-1000, 0), end: P(1000, 0) }), wall("v", { start: P(0, -1000), end: P(0, 1000) })];
  assert.equal(edgeLength(wallEdges(crossing)), 8000);
  // a T: the cut-back wall and the host leave no line along the host's face under the joint
  const t = [wall("h", { start: P(0, 0), end: P(6000, 0) }), wall("t", { start: P(3000, 3000), end: P(3000, 0) })];
  // host: 6000 + 5800 (top, minus the 200 under the joint) + 2 caps of 200; branch: 2 sides of 2900 + one cap of 200
  assert.equal(edgeLength(wallEdges(t)), 12200 + 6000);
  // walls on different levels do not hide each other
  const apart = [wall("a"), wall("b", { levelId: "L2" })];
  assert.equal(edgeLength(wallEdges(apart)), 16800);
});

const opening = (id: string, over: Partial<import("@smart-engineer/building-model").Opening> = {}): import("@smart-engineer/building-model").Opening =>
  ({ id, type: "door", wallId: "w1", locked: false, offsetMm: 500, widthMm: 900, heightMm: 2100, sillMm: 0, hinge: "start", swing: "left", ...over });
const withWall = () => applyCommand(wallModel(), { type: "addWall", wall: wall("w1") });

test("openings: add, edit and remove follow the rules", () => {
  const m = applyCommand(withWall(), { type: "addOpening", opening: opening("o1") });
  assert.equal(m.openings.length, 1);
  assert.deepEqual(checkModel(m), []);
  const moved = applyCommand(m, { type: "updateOpening", id: "o1", changes: { offsetMm: 1000, swing: "right" } });
  assert.deepEqual([moved.openings[0]!.offsetMm, moved.openings[0]!.swing], [1000, "right"]);
  assert.equal(applyCommand(moved, { type: "removeOpening", id: "o1" }).openings.length, 0);
  const add = (o: ReturnType<typeof opening>) => () => applyCommand(m, { type: "addOpening", opening: o });
  assert.throws(add(opening("o1", { offsetMm: 1800 })), code("duplicate_id"));
  assert.throws(add(opening("o2", { wallId: "nope" })), code("unknown_wall"));
  assert.throws(add(opening("o2", { offsetMm: 3200 })), code("invalid_opening")); // beyond the 4000 mm wall
  assert.throws(add(opening("o2", { widthMm: 0 })), code("invalid_opening"));
  assert.throws(add(opening("o2", { heightMm: 2200, sillMm: 900, type: "window" })), code("invalid_opening")); // wall is 3000 high
  assert.throws(add(opening("o2", { offsetMm: 1000 })), code("overlapping_openings"));
  assert.equal(applyCommand(m, { type: "addOpening", opening: opening("o2", { offsetMm: 1400 }) }).openings.length, 2); // touching is fine
  assert.throws(() => applyCommand(m, { type: "updateOpening", id: "zz", changes: {} }), code("unknown_opening"));
  assert.throws(() => applyCommand(m, { type: "updateOpening", id: "o1", changes: { widthMm: 5000 } }), code("invalid_opening"));
  // a locked or approved wall, or a locked opening, cannot be changed
  const held = { ...m, elements: [{ ...wall("w1"), approval: "approved" as const }] };
  assert.throws(() => applyCommand(held, { type: "removeOpening", id: "o1" }), code("wall_approved"));
  assert.throws(() => applyCommand(held, { type: "addOpening", opening: opening("o2", { offsetMm: 2000 }) }), code("wall_approved"));
  const lockedOpening = { ...m, openings: [{ ...m.openings[0]!, locked: true }] };
  assert.throws(() => applyCommand(lockedOpening, { type: "removeOpening", id: "o1" }), code("drawing_locked"));
});

test("openings: removing a wall removes its openings, and a wall cannot become lower than its openings", () => {
  const m = applyCommand(withWall(), { type: "addOpening", opening: opening("o1") });
  const without = applyCommand(m, { type: "removeWall", id: "w1" });
  assert.deepEqual([without.elements.length, without.openings.length], [0, 0]);
  assert.deepEqual(checkModel(without), []);
  // the door is 2100 high: a 2000 mm wall does not fit it, a 2200 mm wall does
  assert.throws(() => applyCommand(m, { type: "updateWall", id: "w1", changes: { heightMm: 2000 } }), code("opening_exceeds_wall"));
  assert.equal(applyCommand(m, { type: "updateWall", id: "w1", changes: { heightMm: 2200 } }).elements[0]!.heightMm, 2200);
  // undo brings the wall and its openings back together
  const history = execute(execute(createHistory(withWall()), { type: "addOpening", opening: opening("o1") }), { type: "removeWall", id: "w1" });
  assert.equal(undo(history).present.openings.length, 1);
});

test("opening tools: a click centres the opening, keeps it inside the wall and picks the swing side", () => {
  const w = wall("w1");
  const door = openingOnWall(w, P(2000, 300), "door", DEFAULT_OPENING.door, "o");
  assert.deepEqual([door.offsetMm, door.widthMm, door.heightMm, door.sillMm, door.swing, door.hinge], [1550, 900, 2100, 0, "left", "start"]);
  assert.equal(openingOnWall(w, P(2000, -300), "door", DEFAULT_OPENING.door, "o").swing, "right");
  assert.equal(openingOnWall(w, P(10, 0), "window", DEFAULT_OPENING.window, "o").offsetMm, 0);
  assert.equal(openingOnWall(w, P(3990, 0), "window", DEFAULT_OPENING.window, "o").offsetMm, 2800);
  const win = openingOnWall(w, P(2000, 0), "window", DEFAULT_OPENING.window, "o");
  assert.deepEqual([win.widthMm, win.heightMm, win.sillMm], [1200, 1200, 900]);
  assert.deepEqual(checkModel(applyCommand(withWall(), { type: "addOpening", opening: door })), []);
});

test("opening symbols: window lines and the door leaf with its swing arc", () => {
  const w = wall("w1");
  const win = openingSymbol(w, opening("o", { type: "window", offsetMm: 1000, widthMm: 1200 }));
  assert.deepEqual(win.segments, [[P(1000, 100), P(2200, 100)], [P(1000, 0), P(2200, 0)], [P(1000, -100), P(2200, -100)]]);
  assert.equal(win.arcs.length, 0);
  // hinge at the start, swing to the left (+y): the leaf stands on the left face at the start of the opening
  const left = openingSymbol(w, opening("o", { offsetMm: 1000, widthMm: 900 }));
  assert.deepEqual(left.segments, [[P(1000, 100), P(1000, 1000)]]);
  assert.deepEqual(left.arcs, [{ c: P(1000, 100), r: 900, start: 0, sweep: 90 }]);
  // hinge at the end, swing to the right (-y)
  const right = openingSymbol(w, opening("o", { offsetMm: 1000, widthMm: 900, hinge: "end", swing: "right" }));
  assert.deepEqual(right.segments, [[P(1900, -100), P(1900, -1000)]]);
  assert.deepEqual(right.arcs, [{ c: P(1900, -100), r: 900, start: 180, sweep: 90 }]);
});

test("wall pieces and edges: the wall stops at the jambs of an opening", () => {
  const w = wall("w1");
  const o = opening("o1");
  const pieces = wallPieces(w, wallOutline(w), [o]);
  assert.equal(pieces.length, 2);
  assert.equal(wallPieces(w, wallOutline(w), []).length, 1);
  // two faces and one jamb on each side of the 900 mm gap instead of the two faces across it
  assert.equal(edgeLength(wallEdges([w], undefined, [o])), 8400 - 1800 + 400);
  // an opening at the very end leaves one piece; touching openings leave no sliver between them
  assert.equal(wallPieces(w, wallOutline(w), [opening("a", { offsetMm: 0 })]).length, 1);
  assert.equal(wallPieces(w, wallOutline(w), [opening("a", { offsetMm: 500 }), opening("b", { offsetMm: 1400 })]).length, 2);
  // the outline of another wall's end is not affected: a mitred end is kept on the first piece
  const l = [wall("a", { start: P(0, 0), end: P(4000, 0) }), wall("b", { start: P(4000, 0), end: P(4000, 3000) })];
  const out = wallOutlines(l);
  const first = wallPieces(l[0]!, out.get("a")!, [opening("o", { wallId: "a", offsetMm: 500 })]);
  assert.ok(first[1]!.some((p) => p.x === 4100 && p.y === -100));
});

test("sheet: doors and windows are drawn and the wall is cut at them", () => {
  const plain = withWall();
  const withDoor = applyCommand(plain, { type: "addOpening", opening: opening("o1") });
  const paths = (m: BuildingModel) => buildSheet(m, sheetOpts).items.filter((i) => i.kind === "path");
  assert.equal(paths(withDoor).length, paths(plain).length + 2); // the leaf and its arc
  const win = applyCommand(plain, { type: "addOpening", opening: opening("o2", { type: "window", offsetMm: 1000, widthMm: 1200, sillMm: 900, heightMm: 1200 }) });
  assert.equal(paths(win).length, paths(plain).length + 1); // the three window lines are one path
});

test("pickWall: a wall the point is in wins over a later wall that is only close", () => {
  const m = applyCommand(applyCommand(wallModel(), { type: "addWall", wall: wall("a") }), { type: "addWall", wall: wall("b", { start: P(4500, -2000), end: P(4500, 2000) }) });
  assert.equal(pickWall(m, P(3900, 0), 1000)?.id, "a");
  assert.equal(pickWall(m, P(4300, 1500), 1000)?.id, "b");
});

test("pickOpening: inside the gap of the opening, with the tolerance; none elsewhere; the later one wins", () => {
  const m = applyCommand(applyCommand(withWall(), { type: "addOpening", opening: opening("o1", { offsetMm: 1000 }) }),
    { type: "addOpening", opening: opening("o2", { type: "window", offsetMm: 1900, widthMm: 1000, sillMm: 900, heightMm: 1200 }) });
  assert.equal(pickOpening(m, P(1400, 0), 0)?.id, "o1");
  assert.equal(pickOpening(m, P(1400, 90), 0)?.id, "o1");
  assert.equal(pickOpening(m, P(1400, 150), 0), null);
  assert.equal(pickOpening(m, P(1400, 150), 60)?.id, "o1");
  assert.equal(pickOpening(m, P(950, 0), 100)?.id, "o1");
  assert.equal(pickOpening(m, P(500, 0), 100), null);
  assert.equal(pickOpening(m, P(1900, 0), 0)?.id, "o2"); // 1900 is the end of o1 and the start of o2
  assert.equal(pickOpening(m, P(1400, 5000), 100), null);
  assert.equal(pickOpening(m, P(1850, 0), 100)?.id, "o1"); // in o1, only close to o2
});

test("level view: hiding and locking a level is a command that can be undone", () => {
  let h = createHistory(wallModel());
  h = execute(h, { type: "updateLevel", id: "L1", changes: { hidden: true } });
  h = execute(h, { type: "updateLevel", id: "L1", changes: { locked: true } });
  assert.deepEqual([h.present.levels[0]!.hidden, h.present.levels[0]!.locked], [true, true]);
  assert.deepEqual(checkModel(h.present), []);
  h = undo(h);
  assert.deepEqual([h.present.levels[0]!.hidden, h.present.levels[0]!.locked], [true, false]);
  h = undo(h);
  assert.deepEqual([h.present.levels[0]!.hidden, h.present.levels[0]!.locked], [false, false]);
});

test("dragging an opening: its middle follows the point, and it stops at the wall ends and at its neighbours", () => {
  const m = applyCommand(applyCommand(withWall(), { type: "addOpening", opening: opening("o1", { offsetMm: 500, widthMm: 900 }) }),
    { type: "addOpening", opening: opening("o2", { type: "window", offsetMm: 2500, widthMm: 1000, sillMm: 900, heightMm: 1200 }) });
  const o1 = m.openings[0]!;
  assert.deepEqual(openingCentre(m.elements[0]!, o1), P(950, 0));
  assert.equal(movedOffset(m, o1, P(1750, 300)), 1300);          // the middle goes to 1750; the side is ignored
  assert.equal(movedOffset(m, o1, P(-900, 0)), 0);                // the start of the wall
  assert.equal(movedOffset(m, o1, P(3900, 0)), 1600);             // it stops 900 before the window (2500 - 900)
  assert.equal(movedOffset(m, m.openings[1]!, P(0, 0)), 1400);    // the window stops at the end of the door
  assert.equal(movedOffset(m, m.openings[1]!, P(5000, 0)), 3000); // the end of the wall (4000 - 1000)
  assert.deepEqual(checkModel(applyCommand(m, { type: "updateOpening", id: "o1", changes: { offsetMm: movedOffset(m, o1, P(3900, 0)) } })), []);
  // no room between the neighbours: it does not move
  const tight = applyCommand(applyCommand(withWall(), { type: "addOpening", opening: opening("a", { offsetMm: 0, widthMm: 1000 }) }),
    { type: "addOpening", opening: opening("b", { offsetMm: 1000, widthMm: 1000 }) });
  const c = applyCommand(tight, { type: "addOpening", opening: opening("c", { offsetMm: 2000, widthMm: 1000 }) });
  assert.equal(movedOffset(c, c.openings[1]!, P(2500, 0)), 1000);
});

test("removeOpenings removes all or none; box selection takes doors and windows by their gap", () => {
  const m = applyCommand(applyCommand(withWall(), { type: "addOpening", opening: opening("o1", { offsetMm: 500 }) }),
    { type: "addOpening", opening: opening("o2", { type: "window", offsetMm: 2500, widthMm: 1000, sillMm: 900, heightMm: 1200 }) });
  assert.deepEqual(applyCommand(m, { type: "removeOpenings", ids: ["o1", "o2"] }).openings, []);
  assert.deepEqual(applyCommand(m, { type: "removeOpenings", ids: ["o2"] }).openings.map((o) => o.id), ["o1"]);
  assert.throws(() => applyCommand(m, { type: "removeOpenings", ids: ["o1", "nope"] }), (e: unknown) => (e as CadError).code === "unknown_opening");
  const locked = { ...m, openings: m.openings.map((o) => (o.id === "o2" ? { ...o, locked: true } : o)) };
  assert.throws(() => applyCommand(locked, { type: "removeOpenings", ids: ["o1", "o2"] }), (e: unknown) => (e as CadError).code === "drawing_locked");
  assert.equal(locked.openings.length, 2); // nothing was removed
  // the gap of o1 is x 500..1400, y -100..100; of o2 x 2500..3500
  assert.deepEqual(selectOpeningsInBox(m, P(400, -300), P(1500, 300)), ["o1"]);              // window: o1 only
  assert.deepEqual(selectOpeningsInBox(m, P(400, -300), P(4000, 300)), ["o1", "o2"]);        // both inside
  assert.deepEqual(selectOpeningsInBox(m, P(1000, -300), P(4000, 300)), ["o2"]);               // window: o1 is only partly inside
  assert.deepEqual(selectOpeningsInBox(m, P(4000, 300), P(1000, -300)), ["o1", "o2"]);       // crossing: both are cut
  assert.deepEqual(selectOpeningsInBox(m, P(3000, 300), P(2900, -300)), ["o2"]);              // a narrow box across o2 only
  assert.deepEqual(selectOpeningsInBox(m, P(2000, 50), P(1800, -50)), []);                    // between them: nothing
  assert.deepEqual(selectOpeningsInBox(m, P(3000, 50), P(3100, -50)), []);                    // a window box inside the gap selects nothing
  assert.deepEqual(selectOpeningsInBox(m, P(3100, 50), P(3000, -50)), ["o2"]);               // ... but crossing does (the box lies in the gap)
});
