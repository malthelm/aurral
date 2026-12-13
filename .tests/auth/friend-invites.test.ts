import assert from "node:assert/strict";
import { afterAll, afterEach, beforeEach, test, type TestContext } from "vite-plus/test";
import { cleanupIsolatedState, setupIsolatedBackend } from "../helpers/backendTestHarness.ts";
import { signedInAs } from "../helpers/honoApp.ts";
import { json, stubFetch } from "../helpers/stubFetch.ts";
import { testUser } from "../helpers/userFixtures.ts";
import invite from "../../backend/routes/invite.ts";

const [isolatedState, { api }] = await setupIsolatedBackend(
  "friend-invites",
  () => import("../../backend/routes/api.ts"),
);

const API_KEY = "pocket-id-secret-key-value";
const GROUP_ID = "0d6c5e3a-6c1e-4d4b-9d1f-5a28f1e0c001";
const ENV = {
  OIDC_ENABLED: "true",
  OIDC_ISSUER: "https://id.example.test",
  OIDC_CLIENT_ID: "client",
  OIDC_CLIENT_SECRET: "client-secret",
  OIDC_REDIRECT_URI: "https://music.example.test/sso/callback",
  POCKET_ID_INVITE_API_KEY: API_KEY,
  POCKET_ID_INVITE_GROUP_ID: GROUP_ID,
};
const envBefore = Object.fromEntries(Object.keys(ENV).map((key) => [key, process.env[key]]));

beforeEach(() => Object.assign(process.env, ENV));
afterEach(() => {
  for (const [key, value] of Object.entries(envBefore)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});
afterAll(async () => {
  await cleanupIsolatedState(isolatedState);
});

const admin = testUser(1, { role: "admin" });
const create = (user = admin) =>
  signedInAs(user).route("/", api).request("/users/friend-invites", { method: "POST" });

type Call = { url: URL; init?: RequestInit };

function fakePocketId(t: TestContext, groups: string[] = [GROUP_ID], status = 201) {
  const calls: Call[] = [];
  stubFetch(t, (url, init) => {
    calls.push({ url, init });
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    if (status !== 201) return json({ code: "signup_disabled", message: "off" }, status);
    return json(
      {
        id: "token-id",
        token: "AbCdEf0123456789",
        prefix: "AbCd",
        expiresAt: "2026-12-13T12:00:00Z",
        usageLimit: 1,
        usageCount: 0,
        userGroups: groups.map((id) => ({ id, name: "528hz-friends" })),
        createdAt: "2026-12-13T11:00:00Z",
      },
      201,
    );
  });
  return calls;
}

test("an admin gets a single-use signup link for the friends group, and the key stays on the server", async (t) => {
  const calls = fakePocketId(t);
  const response = await create();
  const text = await response.text();

  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(JSON.parse(text), {
    url: "https://music.example.test/invite#AbCdEf0123456789",
    expiresAt: "2026-12-13T12:00:00.000Z",
  });
  assert.ok(!text.includes(API_KEY));
  const [request] = calls;
  assert.ok(request && calls.length === 1);
  assert.equal(request.url.href, "https://id.example.test/api/admin/signup-tokens");
  assert.equal(new Headers(request.init?.headers).get("x-api-key"), API_KEY);
  assert.deepEqual(JSON.parse(String(request.init?.body)), {
    ttl: "1h",
    usageLimit: 1,
    userGroupIds: [GROUP_ID],
  });
});

test("non-admins get 403 and Pocket ID is never called", async (t) => {
  const calls = fakePocketId(t);
  const response = await create(testUser(2));
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("an invite Pocket ID created without the friends group is deleted, not returned", async (t) => {
  const calls = fakePocketId(t, []);
  const response = await create();
  const text = await response.text();
  assert.equal(response.status, 502);
  assert.ok(!text.includes("AbCdEf0123456789") && !text.includes(API_KEY));
  const cleanup = calls[1];
  assert.equal(cleanup?.init?.method, "DELETE");
  assert.equal(cleanup.url.pathname, "/api/admin/signup-tokens/token-id");
});

test("Pocket ID rejections explain the fix without echoing the key", async (t) => {
  fakePocketId(t, [GROUP_ID], 403);
  const response = await create();
  const body = await response.json();
  assert.equal(response.status, 502);
  assert.match(body.message, /Signup with token/);
  assert.ok(!JSON.stringify(body).includes(API_KEY));
});

test("without the invite key the route reports that invites are not set up", async (t) => {
  const calls = fakePocketId(t);
  delete process.env.POCKET_ID_INVITE_API_KEY;
  const response = await create();
  assert.equal(response.status, 503);
  assert.equal(calls.length, 0);
});

test("the invite page previews as 528hz and only ever sends people to the issuer's signup", async () => {
  const response = await invite.request("https://attacker.example/invite", {
    headers: { "user-agent": "facebookexternalhit/1.1 Facebot Twitterbot/1.0" },
  });
  const html = await response.text();
  const attr = (pattern: RegExp) => pattern.exec(html)?.[1];

  assert.equal(response.status, 200);
  assert.equal(attr(/property="og:title" content="([^"]+)"/), "Join 528hz");
  assert.equal(
    attr(/property="og:image" content="([^"]+)"/),
    "https://music.example.test/og/528hz-900-v2.png",
  );
  assert.equal(
    attr(/rel="apple-touch-icon"[^>]*href="([^"]+)"/),
    "https://music.example.test/icons/528hz-touch-v2.png",
  );
  assert.equal(attr(/data-signup="([^"]+)"/), "https://id.example.test/st/");
  assert.ok(!html.includes("attacker") && !html.includes(API_KEY));

  delete process.env.POCKET_ID_INVITE_API_KEY;
  assert.equal((await invite.request("/invite")).status, 404);
});
