import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkModel, emptyModel, type ArcDrawing, type BuildingModel, type Drawing, type Point,
} from "@smart-engineer/building-model";
import {
  CadError, applyCommand, applyInput, boundsOf, circumcircle, corner, drawingLength, extend, fieldsFor, finish,
  intersect, liveValues, offset, pick, primitives, snap, toolClick, transformDrawing, trim,
  type Command, type ToolContext, type ToolName, type Values,
} from "../src/index.js";

const P = (x: number, y: number): Point => ({ x, y });
const common = { layerId: "layer-0", levelId: null, locked: false };
const line = (id: string, a: Point, b: Point): Drawing => ({ ...common, id, type: "line", start: a, end: b });
const poly = (id: string, points: Point[], closed = false): Drawing => ({ ...common, id, type: "polyline", points, closed });
const circle = (id: string, c: Point, r: number): Drawing => ({ ...common, id, type: "circle", center: c, radiusMm: r });
const arc = (id: string, c: Point, r: number, startDeg: number, endDeg: number): ArcDrawing =>
  ({ ...common, id, type: "arc", center: c, radiusMm: r, startDeg, endDeg });
const model = (...drawings: Drawing[]): BuildingModel => ({ ...emptyModel(), drawings });
const code = (expected: string) => (e: unknown) => e instanceof CadError && e.code === expected;
function ids() { let n = 0; return () => `n${++n}`; }
function run(m: BuildingModel, c: Command): BuildingModel {
  const next = applyCommand(m, c);
  assert.deepEqual(checkModel(next), []);
  return next;
}
const geometry = (m: BuildingModel) => m.drawings.map(({ layerId, levelId, locked, id, ...rest }) => rest);
const L = (a: Point, b: Point) => ({ type: "line", start: a, end: b });
const PL = (points: Point[], closed = false) => ({ type: "polyline", points, closed });
const A = (center: Point, radiusMm: number, startDeg: number, endDeg: number) =>
  ({ type: "arc", center, radiusMm, startDeg, endDeg });

test("intersections", () => {
  const [s] = primitives(line("a", P(-10, 0), P(10, 0)));
  const [c] = primitives(circle("c", P(0, 0), 5));
  const [half] = primitives(arc("h", P(0, 0), 5, 270, 90));
  assert.equal(intersect(s!, c!).length, 2);
  assert.deepEqual(intersect(s!, half!, 0.001).map((p) => Math.round(p.x)), [5]);
  const [d] = primitives(circle("d", P(8, 0), 5));
  assert.equal(intersect(c!, d!, 0.001).length, 2);
  assert.deepEqual(circumcircle(P(10, 0), P(0, 10), P(-10, 0)), { center: P(0, 0), radius: 10 });
  assert.equal(circumcircle(P(0, 0), P(1, 1), P(2, 2)), null);
});

test("trim a line between two cutting edges, and at one side", () => {
  const m = model(line("a", P(0, 0), P(10000, 0)), line("b", P(3000, -1000), P(3000, 1000)),
    line("c", P(7000, -1000), P(7000, 1000)));
  const middle = run(m, trim(m, "a", P(5000, 0), ids()));
  assert.deepEqual(geometry(middle).slice(2), [L(P(0, 0), P(3000, 0)), L(P(7000, 0), P(10000, 0))]);
  const end = run(m, trim(m, "a", P(9000, 0), ids()));
  assert.deepEqual(geometry(end)[2], L(P(0, 0), P(7000, 0)));
  assert.throws(() => trim(model(m.drawings[0]!), "a", P(1, 0), ids()), code("no_intersection"));
});

test("trim polylines, circles and arcs", () => {
  const square = poly("s", [P(0, 0), P(4000, 0), P(4000, 4000), P(0, 4000)], true);
  const cut = line("k", P(2000, -1000), P(2000, 5000));
  const m = model(square, cut);
  const right = run(m, trim(m, "s", P(4000, 2000), ids()));
  assert.deepEqual(geometry(right)[1], PL([P(2000, 4000), P(0, 4000), P(0, 0), P(2000, 0)]));
  const left = run(m, trim(m, "s", P(0, 2000), ids()));
  assert.deepEqual(geometry(left)[1], PL([P(2000, 0), P(4000, 0), P(4000, 4000), P(2000, 4000)]));

  const open = model(poly("p", [P(0, 0), P(4000, 0), P(4000, 4000)]), line("k", P(3000, -1), P(3000, 1)),
    line("j", P(3000, 2000), P(5000, 2000)));
  assert.deepEqual(geometry(run(open, trim(open, "p", P(4000, 1000), ids()))).slice(2),
    [PL([P(0, 0), P(3000, 0)]), PL([P(4000, 2000), P(4000, 4000)])]);

  const round = model(circle("c", P(0, 0), 1000), line("h", P(-2000, 0), P(2000, 0)));
  const top = run(round, trim(round, "c", P(0, 1000), ids()));
  assert.deepEqual(geometry(top)[1], A(P(0, 0), 1000, 180, 0));
  const bow = model(arc("a", P(0, 0), 1000, 0, 180), line("v", P(0, 0), P(0, 2000)));
  assert.deepEqual(geometry(run(bow, trim(bow, "a", P(-700, 700), ids())))[1], A(P(0, 0), 1000, 0, 90));
});

test("extend lines, polylines and arcs to the nearest edge", () => {
  const wall = line("w", P(5000, -2000), P(5000, 2000));
  const far = line("f", P(8000, -2000), P(8000, 2000));
  const m = model(line("a", P(0, 0), P(1000, 0)), wall, far);
  assert.deepEqual(geometry(run(m, extend(m, "a", P(900, 0)))).at(-1), L(P(0, 0), P(5000, 0)));
  assert.throws(() => extend(m, "a", P(0, 0)), code("no_intersection"));
  const p = model(poly("p", [P(1000, 1000), P(1000, 0), P(2000, 0)]), wall);
  assert.deepEqual(geometry(run(p, extend(p, "p", P(2000, 0)))).at(-1),
    PL([P(1000, 1000), P(1000, 0), P(5000, 0)]));
  const a = model(arc("a", P(0, 0), 1000, 0, 45), line("v", P(0, 500), P(0, 2000)));
  assert.deepEqual(geometry(run(a, extend(a, "a", P(700, 700)))).at(-1), A(P(0, 0), 1000, 0, 90));
});

test("offset", () => {
  const m = model(line("l", P(0, 0), P(1000, 0)), circle("c", P(0, 0), 500),
    poly("s", [P(0, 0), P(4000, 0), P(4000, 3000), P(0, 3000)], true), poly("o", [P(0, 0), P(1000, 0), P(1000, 1000)]));
  const added = (c: Command) => geometry(run(m, c)).at(-1);
  assert.deepEqual(added(offset(m, "l", 200, P(500, 900), ids())), L(P(0, 200), P(1000, 200)));
  assert.deepEqual(added(offset(m, "l", 200, P(500, -1), ids())), L(P(0, -200), P(1000, -200)));
  assert.deepEqual(added(offset(m, "c", 100, P(0, 900), ids())), { type: "circle", center: P(0, 0), radiusMm: 600 });
  assert.deepEqual(added(offset(m, "s", 200, P(2000, 1500), ids())),
    PL([P(200, 200), P(3800, 200), P(3800, 2800), P(200, 2800)], true));
  assert.deepEqual(added(offset(m, "s", 200, P(-500, 1500), ids())),
    PL([P(-200, -200), P(4200, -200), P(4200, 3200), P(-200, 3200)], true));
  assert.deepEqual(added(offset(m, "o", 100, P(500, 500), ids())), PL([P(0, 100), P(900, 100), P(900, 1000)]));
  assert.throws(() => offset(m, "s", 1600, P(2000, 1500), ids()), code("offset_too_large"));
  assert.throws(() => offset(m, "c", 500, P(0, 0), ids()), code("offset_too_large"));
  assert.throws(() => offset(m, "l", 0, P(0, 9), ids()), code("invalid_distance"));
});

test("fillet and chamfer between two lines", () => {
  const m = model(line("h", P(0, 0), P(4000, 0)), line("v", P(0, 0), P(0, 3000)));
  const rounded = run(m, corner(m, { kind: "fillet", radiusMm: 500 }, "h", P(2000, 0), "v", P(0, 2000), ids()));
  assert.deepEqual(geometry(rounded), [L(P(500, 0), P(4000, 0)), L(P(0, 500), P(0, 3000)), A(P(500, 500), 500, 180, 270)]);
  const bevel = run(m, corner(m, { kind: "chamfer", first: 300, second: 600 }, "h", P(2000, 0), "v", P(0, 2000), ids()));
  assert.deepEqual(geometry(bevel), [L(P(300, 0), P(4000, 0)), L(P(0, 600), P(0, 3000)), L(P(300, 0), P(0, 600))]);
  const apart = model(line("h", P(1000, 0), P(4000, 0)), line("v", P(0, 1000), P(0, 3000)));
  const joined = run(apart, corner(apart, { kind: "fillet", radiusMm: 0 }, "h", P(2000, 0), "v", P(0, 2000), ids()));
  assert.deepEqual(geometry(joined), [L(P(0, 0), P(4000, 0)), L(P(0, 0), P(0, 3000))]);
  assert.throws(() => corner(m, { kind: "fillet", radiusMm: 3500 }, "h", P(2000, 0), "v", P(0, 2000), ids()),
    code("corner_too_large"));
  const par = model(line("h", P(0, 0), P(1, 0)), line("k", P(0, 5), P(1, 5)));
  assert.throws(() => corner(par, { kind: "fillet", radiusMm: 1 }, "h", P(0, 0), "k", P(0, 5), ids()), code("parallel_lines"));
});

test("fillet and chamfer a polyline corner", () => {
  const square = model(poly("s", [P(0, 0), P(4000, 0), P(4000, 3000), P(0, 3000)], true));
  const bevel = run(square, corner(square, { kind: "chamfer", first: 500, second: 500 },
    "s", P(2000, 0), "s", P(4000, 1500), ids()));
  assert.deepEqual(geometry(bevel), [PL([P(0, 0), P(3500, 0), P(4000, 500), P(4000, 3000), P(0, 3000)], true)]);
  const rounded = run(square, corner(square, { kind: "fillet", radiusMm: 500 },
    "s", P(4000, 1500), "s", P(2000, 0), ids()));
  assert.deepEqual(geometry(rounded), [
    PL([P(4000, 500), P(4000, 3000), P(0, 3000), P(0, 0), P(3500, 0)]), A(P(3500, 500), 500, 270, 0)]);
  // the corner at the closing vertex
  const seam = run(square, corner(square, { kind: "chamfer", first: 100, second: 100 },
    "s", P(0, 1500), "s", P(2000, 0), ids()));
  assert.equal(seam.drawings[0]!.type === "polyline" && seam.drawings[0]!.points.length, 5);
  assert.throws(() => corner(square, { kind: "fillet", radiusMm: 1 }, "s", P(2000, 0), "s", P(2000, 3000), ids()),
    code("parallel_lines"));
});

test("rotate by any angle and scale, including arcs", () => {
  const l = line("a", P(1000, 0), P(2000, 0));
  assert.deepEqual(transformDrawing(l, { kind: "rotate", about: P(0, 0), deg: 30 }),
    line("a", P(866, 500), P(1732, 1000)));
  assert.deepEqual(transformDrawing(l, { kind: "scale", about: P(1000, 0), factor: 2.5 }),
    line("a", P(1000, 0), P(3500, 0)));
  const a = arc("b", P(1000, 0), 500, 0, 90);
  assert.deepEqual(transformDrawing(a, { kind: "rotate", about: P(0, 0), deg: 90 }), arc("b", P(0, 1000), 500, 90, 180));
  assert.deepEqual(transformDrawing(a, { kind: "mirror", axis: "x", at: 0 }), arc("b", P(-1000, 0), 500, 90, 180));
  assert.deepEqual(transformDrawing(a, { kind: "mirror", axis: "y", at: 0 }), arc("b", P(1000, 0), 500, 270, 0));
  assert.deepEqual(transformDrawing(a, { kind: "scale", about: P(0, 0), factor: 2 }), arc("b", P(2000, 0), 1000, 0, 90));
});

function context(selection: string[] = []): ToolContext {
  return { layerId: "layer-0", selection, newId: ids() };
}
function clicks(tool: ToolName, ...list: Point[]) {
  let points: Point[] = [];
  const ctx = context();
  for (const p of list) {
    const r = toolClick(tool, points, p, ctx);
    points = r.points;
    if (r.command) return r.command;
  }
  return null;
}

test("arc and curve tools", () => {
  const three = run(emptyModel(), clicks("arc", P(1000, 0), P(0, 1000), P(-1000, 0))!);
  assert.deepEqual(geometry(three), [A(P(0, 0), 1000, 0, 180)]);
  const clockwise = run(emptyModel(), clicks("arc", P(-1000, 0), P(0, 1000), P(1000, 0))!);
  assert.deepEqual(geometry(clockwise), [A(P(0, 0), 1000, 0, 180)]);
  assert.equal(clicks("arc", P(0, 0), P(1, 1), P(2, 2)), null);
  const centred = run(emptyModel(), clicks("arcCenter", P(0, 0), P(500, 0), P(0, 900))!);
  assert.deepEqual(geometry(centred), [A(P(0, 0), 500, 0, 90)]);
  const curve = run(emptyModel(), finish("curve", [P(0, 0), P(1000, 1000), P(2000, 0)], context()).command!);
  const d = curve.drawings[0]!;
  assert.equal(d.type, "curve");
  assert.ok(drawingLength(d) > 2828 && drawingLength(d) < 3400);
  assert.equal(pick(curve, P(1000, 1000), 5)!.id, d.id);
  assert.ok(boundsOf([d])!.maxY >= 1000);
  assert.deepEqual(boundsOf([arc("a", P(0, 0), 10, 45, 135)])!.maxY, 10);
  assert.equal(snap(centred, P(505, 3), { toleranceMm: 20, objects: true, gridMm: null }).kind, "endpoint");
});

test("dynamic input fields follow the tool stage", () => {
  assert.deepEqual(fieldsFor("line", []), ["x", "y"]);
  assert.deepEqual(fieldsFor("line", [P(0, 0)]), ["length", "angle"]);
  assert.deepEqual(fieldsFor("rectangle", [P(0, 0)]), ["width", "height"]);
  assert.deepEqual(fieldsFor("circle", [P(0, 0)]), ["radius", "diameter"]);
  assert.deepEqual(fieldsFor("arcCenter", [P(0, 0), P(1, 0)]), ["sweep"]);
  assert.deepEqual(fieldsFor("trim", []), []);
  assert.equal(liveValues("line", [P(0, 0)], P(0, 2000)).angle, 90);
  assert.equal(liveValues("rectangle", [P(0, 0)], P(-3000, 2000)).width, 3);
});

test("typed values give exact geometry", () => {
  const input = (tool: ToolName, points: Point[], cursor: Point, values: Values, selection: string[] = []) =>
    applyInput(tool, points, cursor, values, context(selection));
  const make = (tool: ToolName, points: Point[], cursor: Point, values: Values) =>
    geometry(run(emptyModel(), input(tool, points, cursor, values)!.command!))[0];
  // length only: direction follows the cursor
  assert.deepEqual(make("line", [P(0, 0)], P(0, 17), { length: "۳٫۵" }), L(P(0, 0), P(0, 3500)));
  assert.deepEqual(make("line", [P(0, 0)], P(5, 5), { length: "2", angle: "180" }), L(P(0, 0), P(-2000, 0)));
  assert.deepEqual(input("line", [P(0, 0)], P(300, 400), { angle: "0" })!.command,
    { type: "add", drawings: [{ ...common, id: "n1", type: "line", start: P(0, 0), end: P(500, 0) }] });
  assert.deepEqual(make("rectangle", [P(0, 0)], P(-1, 1), { width: "4", height: "3" }),
    PL([P(0, 0), P(-4000, 0), P(-4000, 3000), P(0, 3000)], true));
  assert.deepEqual(make("circle", [P(0, 0)], P(1, 1), { diameter: "3" }), { type: "circle", center: P(0, 0), radiusMm: 1500 });
  assert.deepEqual(input("arcCenter", [P(0, 0)], P(9, 9), { radius: "1", angle: "90" })!.points, [P(0, 0), P(0, 1000)]);
  assert.deepEqual(make("arcCenter", [P(0, 0), P(1000, 0)], P(1, 1), { sweep: "-90" }), A(P(0, 0), 1000, 270, 0));
  assert.deepEqual(input("line", [], P(7, 8), { x: "2" })!.points, [P(2000, 8)]);
  assert.deepEqual(input("rotate", [P(0, 0)], P(1, 1), { angle: "37.5" }, ["a"])!.command,
    { type: "transform", ids: ["a"], transform: { kind: "rotate", about: P(0, 0), deg: 37.5 } });
  assert.deepEqual(input("scale", [P(0, 0)], P(1, 1), { factor: "0.5" }, ["a"])!.command,
    { type: "transform", ids: ["a"], transform: { kind: "scale", about: P(0, 0), factor: 0.5 } });
  for (const bad of [{ length: "abc" }, { length: "0" }, { length: "-2" }]) {
    assert.equal(input("line", [P(0, 0)], P(1, 0), bad), null);
  }
  assert.equal(input("scale", [P(0, 0)], P(1, 0), { factor: "0" }, ["a"]), null);
});
