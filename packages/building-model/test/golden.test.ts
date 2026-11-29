import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GeometryError, checkModel, emptyModel, polygonPerimeterMm, polygonTwiceAreaMm2, upgradeModel } from "../src/index.js";

// compiled to dist/test/, so the repository root is four levels up
const golden = JSON.parse(readFileSync(new URL("../../../../tests/golden/building_model.json", import.meta.url), "utf8"));

for (const c of golden.polygons) {
  test(`polygon ${c.name}`, () => {
    assert.equal(polygonTwiceAreaMm2(c.points).toString(), c.twiceAreaMm2);
    assert.ok(Math.abs(polygonPerimeterMm(c.points) - c.perimeterMm) < 1e-6);
  });
}
for (const c of golden.invalidPolygons) {
  test(`invalid polygon ${c.name}`, () => {
    assert.throws(() => polygonTwiceAreaMm2(c.points),
      (e: unknown) => e instanceof GeometryError && e.code === c.error);
  });
}
for (const c of golden.models) {
  test(`model ${c.name}`, () => assert.deepEqual(checkModel(c.model), c.errors));
}
test("empty model does not invent site data", () => {
  assert.deepEqual(emptyModel(), golden.models[0].model);
});
for (const c of golden.upgrades) {
  test(`upgrade ${c.name}`, () => {
    const before = structuredClone(c.from);
    assert.deepEqual(upgradeModel(c.from), c.to);
    assert.deepEqual(c.from, before);
  });
}
test("current version passes through and unknown versions are refused", () => {
  const m = emptyModel();
  assert.equal(upgradeModel(m), m);
  assert.throws(() => upgradeModel({ schemaVersion: 99 }), /unsupported_schema_version/);
});
