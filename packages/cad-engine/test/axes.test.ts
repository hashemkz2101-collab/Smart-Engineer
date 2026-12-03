import { test } from "node:test";
import assert from "node:assert/strict";
import { checkModel, emptyModel, type Axis, type BuildingModel, type Point } from "@smart-engineer/building-model";
import {
  CadError, applyCommand, applyInput, boundsOf, fieldsFor, letterLabel, nextAxisLabel, snap, toolClick,
  type Command, type ToolContext,
} from "../src/index.js";

const P = (x: number, y: number): Point => ({ x, y });
const axis = (id: string, label: string, a: Point, b: Point): Axis => ({ id, label, start: a, end: b });
const withAxes = (...axes: Axis[]): BuildingModel => ({ ...emptyModel(), axes });
const outcome = (m: BuildingModel, c: Command) => {
  try { applyCommand(m, c); return "ok"; } catch (e) { return e instanceof CadError ? e.code : "crash"; }
};
let n = 0;
const context = (extra: Partial<ToolContext> = {}): ToolContext =>
  ({ layerId: "layer-0", selection: [], newId: () => `ax${n++}`, ...extra });

test("labels: letters A..Z, AA.., numbers, and used ones are skipped", () => {
  assert.deepEqual([0, 1, 25, 26, 27, 51, 52, 701, 702].map(letterLabel), ["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
  assert.equal(nextAxisLabel([], "letter"), "A");
  assert.equal(nextAxisLabel(["A", " b ", "C"], "letter"), "D"); // case and spaces do not matter
  assert.equal(nextAxisLabel(["1", "3"], "number"), "2"); // fills the gap
  assert.equal(nextAxisLabel(["A", "1"], "number"), "2");
  assert.equal(nextAxisLabel(Array.from({ length: 26 }, (_, i) => letterLabel(i)), "letter"), "AA");
});

test("the axis tool takes two points and names the axis by its direction", () => {
  assert.deepEqual(toolClick("axis", [], P(0, 0), context()).points, [P(0, 0)]);
  const horizontal = toolClick("axis", [P(0, 0)], P(8000, 300), context({ axisLabels: ["A"] }));
  assert.deepEqual(horizontal.points, []);
  const made = (horizontal.command as { axis: Axis }).axis;
  assert.deepEqual([made.label, made.start, made.end], ["B", P(0, 0), P(8000, 300)]);
  const vertical = toolClick("axis", [P(0, 0)], P(300, 8000), context({ axisLabels: ["A", "1"] }));
  assert.equal((vertical.command as { axis: Axis }).axis.label, "2");
  const typed = toolClick("axis", [P(0, 0)], P(0, 5000), context({ axisLabel: " X1 ", axisLabels: [] }));
  assert.equal((typed.command as { axis: Axis }).axis.label, "X1");
  assert.equal(toolClick("axis", [P(5, 5)], P(5, 5), context()).command, null); // a double click makes nothing
});

test("typed length and angle also place an axis", () => {
  assert.deepEqual(fieldsFor("axis", [P(0, 0)]), ["length", "angle"]);
  const r = applyInput("axis", [P(1000, 1000)], P(0, 0), { length: "6", angle: "90" }, context())!;
  const a = (r.command as { axis: Axis }).axis;
  assert.deepEqual([a.start, a.end, a.label], [P(1000, 1000), P(1000, 7000), "1"]);
});

test("axis commands validate and keep labels unique", () => {
  const m = withAxes(axis("a", "A", P(0, 0), P(9000, 0)));
  const add = (x: Axis): Command => ({ type: "addAxis", axis: x });
  assert.deepEqual(checkModel(applyCommand(m, add(axis("b", " 1 ", P(0, -500), P(0, 9000))))), []);
  assert.equal(applyCommand(m, add(axis("b", " 1 ", P(0, 0), P(0, 9)))).axes[1]!.label, "1"); // stored trimmed
  assert.equal(outcome(m, add(axis("b", "a", P(0, 5), P(9, 5)))), "duplicate_axis_label");
  assert.equal(outcome(m, add(axis("a", "B", P(0, 5), P(9, 5)))), "duplicate_id");
  assert.equal(outcome(m, add(axis("b", "B", P(3, 3), P(3, 3)))), "invalid_axis");
  assert.equal(outcome(m, add(axis("b", " ", P(0, 5), P(9, 5)))), "invalid_axis");
  assert.equal(outcome(m, add(axis("b", "x".repeat(21), P(0, 5), P(9, 5)))), "invalid_axis");
  const two = withAxes(axis("a", "A", P(0, 0), P(9, 0)), axis("b", "B", P(0, 5), P(9, 5)));
  assert.deepEqual(applyCommand(two, { type: "updateAxis", id: "b", label: "C" }).axes.map((x) => x.label), ["A", "C"]);
  assert.equal(outcome(two, { type: "updateAxis", id: "b", label: " a" }), "duplicate_axis_label");
  assert.equal(outcome(two, { type: "updateAxis", id: "b", label: "" }), "invalid_axis");
  assert.equal(outcome(two, { type: "updateAxis", id: "zz", label: "Q" }), "unknown_axis");
  assert.deepEqual(applyCommand(two, { type: "removeAxis", id: "a" }).axes.map((x) => x.id), ["b"]);
  assert.equal(outcome(two, { type: "removeAxis", id: "zz" }), "unknown_axis");
  assert.equal(two.axes.length, 2); // the input is untouched
});

test("the snap finds axis ends, middles and crossings, and the crossing wins", () => {
  const m = withAxes(axis("a", "A", P(0, 0), P(10000, 0)), axis("b", "1", P(4000, -2000), P(4000, 8000)),
    axis("c", "2", P(20000, -2000), P(20000, 8000))); // "c" never meets "a" inside its length
  const options = { toleranceMm: 50, objects: true, gridMm: null };
  assert.deepEqual(snap(m, P(4010, 12), options), { point: P(4000, 0), kind: "intersection" });
  assert.deepEqual(snap(m, P(10000, 20), options), { point: P(10000, 0), kind: "endpoint" });
  assert.deepEqual(snap(m, P(5000, 10), options), { point: P(5000, 0), kind: "midpoint" });
  assert.equal(snap(m, P(20000, 0), options).kind, "free"); // no crossing outside the segments
  assert.equal(snap(m, P(4010, 12), { ...options, objects: false }).kind, "free");
});

test("many axes: only the first 60 are searched for crossings, and it stays fast", () => {
  const rows = Array.from({ length: 100 }, (_, i) => axis(`h${i}`, `H${i}`, P(0, i * 100), P(100000, i * 100)));
  const cols = Array.from({ length: 100 }, (_, i) => axis(`v${i}`, `V${i}`, P(i * 100, 0), P(i * 100, 100000)));
  const m = withAxes(...rows, ...cols);
  const start = Date.now();
  snap(m, P(150, 150), { toleranceMm: 50, objects: true, gridMm: null });
  assert.ok(Date.now() - start < 1000);
  assert.equal(boundsOf([], m.axes.flatMap((a) => [a.start, a.end]))!.maxX, 100000);
});
