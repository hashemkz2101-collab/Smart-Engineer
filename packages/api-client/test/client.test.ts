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
    deleteProject: () => client.deleteProject("ID"),
    undeleteProject: () => client.undeleteProject("ID"),
  };
  for (const call of Object.values(invoke)) await call();
  for (const { url, init } of calls) {
    const path = new URL(url).pathname.replace("/ID", "/{project_id}");
    assert.ok(spec.paths[path]?.[init.method!.toLowerCase()], `${init.method} ${path}`);
  }
  assert.equal(calls.length, Object.keys(invoke).length);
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
