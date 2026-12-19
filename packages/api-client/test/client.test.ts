import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ApiError, createClient, type ApiClient, type BuildingModel } from "../src/index.js";

const spec = JSON.parse(readFileSync(new URL("../../../../contracts/openapi.json", import.meta.url), "utf8"));

function fake(status: number, body: unknown, token: string | null = null) {
  const calls: { url: string; init: RequestInit }[] = [];
  const client = createClient({
    baseUrl: "http://api.test/",
    getToken: () => token,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(status === 204 ? null : JSON.stringify(body), { status });
    }) as typeof fetch,
  });
  return { client, calls };
}

test("every client call exists in the API contract", async () => {
  const { client, calls } = fake(200, {});
  const invoke: Record<keyof ApiClient, () => Promise<unknown>> = {
    setupStatus: () => client.setupStatus(),
    setup: () => client.setup("user", "p"),
    register: () => client.register("a@b.co", "p", "n"),
    login: () => client.login("a@b.co", "p"),
    logout: () => client.logout(),
    me: () => client.me(),
    requestPasswordReset: () => client.requestPasswordReset("a@b.co"),
    confirmPasswordReset: () => client.confirmPasswordReset("t", "p"),
    listProjects: () => client.listProjects(),
    createProject: () => client.createProject("n"),
    readProject: () => client.readProject("ID"),
    saveVersion: () => client.saveVersion("ID", 1, {} as BuildingModel),
    saveDraft: () => client.saveDraft("ID", 1, {} as BuildingModel),
    readDraft: () => client.readDraft("ID"),
    deleteDraft: () => client.deleteDraft("ID"),
    deleteProject: () => client.deleteProject("ID"),
    undeleteProject: () => client.undeleteProject("ID"),
    exportDxf: () => client.exportDxf("ID"),
    previewDxf: () => client.previewDxf("ID", new Blob(["x"])),
  };
  for (const call of Object.values(invoke)) await call();
  for (const { url, init } of calls) {
    const path = new URL(url).pathname.replace("/ID", "/{project_id}");
    assert.ok(spec.paths[path]?.[init.method!.toLowerCase()], `${init.method} ${path}`);
  }
  assert.equal(calls.length, Object.keys(invoke).length);
});

test("the address may be decided at run time", async () => {
  let base = "http://one.test";
  const urls: string[] = [];
  const client = createClient({
    baseUrl: () => base, getToken: () => null,
    fetch: (async (url: string) => { urls.push(url); return new Response("{}", { status: 200 }); }) as typeof fetch,
  });
  await client.me();
  base = "http://127.0.0.1:5000/";
  await client.me();
  assert.deepEqual(urls, ["http://one.test/api/v1/auth/me", "http://127.0.0.1:5000/api/v1/auth/me"]);
});

test("token is sent only when present", async () => {
  const anonymous = fake(200, {});
  await anonymous.client.me();
  assert.equal((anonymous.calls[0]!.init.headers as Record<string, string>).Authorization, undefined);
  const signed = fake(200, {}, "abc");
  await signed.client.me();
  assert.equal((signed.calls[0]!.init.headers as Record<string, string>).Authorization, "Bearer abc");
});

for (const [body, code] of [
  [{ detail: "invalid_credentials" }, "invalid_credentials"],
  [{ detail: [{ msg: "x" }] }, "invalid_input"],
  [{ detail: { code: "version_conflict" } }, "version_conflict"],
  ["oops", "unknown_error"],
] as const) {
  test(`error code ${code}`, async () => {
    await assert.rejects(fake(400, body).client.me(),
      (e: unknown) => e instanceof ApiError && e.status === 400 && e.code === code);
  });
}

test("network failure and empty response", async () => {
  const offline = createClient({ baseUrl: "http://x", getToken: () => null,
    fetch: (async () => { throw new TypeError("offline"); }) as typeof fetch });
  await assert.rejects(offline.me(), (e: unknown) => e instanceof ApiError && e.code === "network_error");
  assert.equal(await fake(204, null).client.logout(), undefined);
});

test("DXF calls send the file as it is and report error codes", async () => {
  const sent = fake(200, { base_version: 2 }, "tok");
  const file = new Blob(["0\nEOF\n"]);
  await sent.client.previewDxf("a b", file, "cm");
  const call = sent.calls[0]!;
  assert.equal(call.url, "http://api.test/api/v1/projects/a%20b/dxf/preview?units=cm");
  assert.equal(call.init.body, file);
  const headers = call.init.headers as Record<string, string>;
  assert.equal(headers["Content-Type"], "application/dxf");
  assert.equal(headers.Authorization, "Bearer tok");
  await sent.client.previewDxf("a", file);
  assert.ok(!sent.calls[1]!.url.includes("?"));
  await sent.client.previewDxf("a", file, undefined, "l 1");
  assert.equal(sent.calls[2]!.url, "http://api.test/api/v1/projects/a/dxf/preview?level=l%201");
  await sent.client.previewDxf("a", file, "m", "l1");
  assert.equal(sent.calls[3]!.url, "http://api.test/api/v1/projects/a/dxf/preview?units=m&level=l1");
  const download = fake(200, {});
  assert.ok((await download.client.exportDxf("a")) instanceof Blob);
  assert.equal(download.calls[0]!.init.body, undefined);
  assert.equal((download.calls[0]!.init.headers as Record<string, string>)["Content-Type"], undefined);
  await assert.rejects(fake(422, { detail: { code: "units_required" } }).client.previewDxf("a", file),
    (e: unknown) => e instanceof ApiError && e.code === "units_required");
  await assert.rejects(fake(413, { detail: "file_too_large" }).client.previewDxf("a", file),
    (e: unknown) => e instanceof ApiError && e.status === 413 && e.code === "file_too_large");
  const offline = createClient({ baseUrl: "http://x", getToken: () => null,
    fetch: (async () => { throw new TypeError("offline"); }) as typeof fetch });
  await assert.rejects(offline.exportDxf("a"), (e: unknown) => e instanceof ApiError && e.code === "network_error");
});
