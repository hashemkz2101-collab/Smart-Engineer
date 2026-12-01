import { test } from "node:test";
import assert from "node:assert/strict";
import { checkModel, emptyModel, type BuildingModel, type Drawing, type Point } from "@smart-engineer/building-model";
import {
  CadError, HISTORY_LIMIT, replaceModel, applyCommand, boundsOf, createHistory, execute, finish, fit, gridStep,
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
