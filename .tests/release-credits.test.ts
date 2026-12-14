import { test, afterAll, vi } from "vite-plus/test";
import assert from "node:assert/strict";
import { setupIsolatedBackend, cleanupIsolatedState } from "./helpers/backendTestHarness.ts";
import { useFakeClock } from "./helpers/fakeClock.ts";
import { toReleaseCredits } from "../backend/services/providers/releaseCredits.ts";

const [isolatedState, { getReleaseCredits, clearMetadataProviderCaches }, { http, HttpError }] =
  await setupIsolatedBackend(
    "release-credits",
    () => import("../backend/services/providers/metadataProvider.ts"),
    () => import("../lib/http.ts"),
  );

afterAll(async () => {
  await cleanupIsolatedState(isolatedState);
});

useFakeClock();

const RELEASE = "f6758afb-ecff-410e-8979-b131cfa3c6d3";
const person = (id: string, name: string) => ({
  id: `00000000-0000-4000-8000-00000000000${id}`,
  name,
});
const BANGALTER = person("1", "Thomas Bangalter");
const RODGERS = person("2", "Nile Rodgers");
const EAST = person("3", "Nathan East");
const LUDWIG = person("4", "Bob Ludwig");
const DESIGNER = person("5", "Cover Designer");
const SINGER = person("6", "Pharrell Williams");
const rel = (type: string, artist: { id: string; name: string }, extra: object = {}) => ({
  type,
  "target-type": "artist",
  attributes: [],
  "target-credit": "",
  artist,
  ...extra,
});

const musicbrainzRelease = {
  id: RELEASE,
  relations: [rel("mastering", LUDWIG), rel("design", DESIGNER)],
  media: [
    {
      position: 1,
      tracks: [
        {
          position: 1,
          title: "Give Life Back to Music",
          recording: {
            id: "rec-1",
            relations: [
              rel("mix", LUDWIG),
              rel("instrument", EAST, {
                attributes: ["additional", "bass guitar"],
              }),
              rel("instrument", BANGALTER, {
                attributes: ["drums (drum set)", "synthesizer"],
                "attribute-credits": { synthesizer: "modular synth" },
              }),
              rel("producer", BANGALTER),
              rel("producer", RODGERS, { attributes: ["co"] }),
              rel("producer", BANGALTER),
              rel("vocal", SINGER, { "target-credit": "Pharrell" }),
              {
                type: "performance",
                "target-type": "work",
                work: {
                  relations: [
                    rel("writer", RODGERS),
                    rel("writer", BANGALTER),
                    { type: "medley", "target-type": "work" },
                  ],
                },
              },
            ],
          },
        },
        { position: 2, title: "The Game of Love", recording: { id: "rec-2" } },
      ],
    },
  ],
};

test("MusicBrainz relationships become credits grouped by role, in display order", () => {
  const credits = toReleaseCredits(musicbrainzRelease);
  const names = (groups: typeof credits.credits) =>
    groups.map(({ role, people }) => [role, people.map((p) => p.name)]);

  assert.deepEqual(names(credits.credits), [["Mastering engineer", ["Bob Ludwig"]]]);
  assert.deepEqual(names(credits.tracks[0]?.credits ?? []), [
    ["Producer", ["Thomas Bangalter"]],
    ["Co-producer", ["Nile Rodgers"]],
    ["Writer", ["Nile Rodgers", "Thomas Bangalter"]],
    ["Bass guitar", ["Nathan East"]],
    ["Drums", ["Thomas Bangalter"]],
    ["Modular synth", ["Thomas Bangalter"]],
    ["Vocals", ["Pharrell"]],
    ["Mixing engineer", ["Bob Ludwig"]],
  ]);
  assert.equal(credits.tracks[0]?.credits[0]?.people[0]?.mbid, BANGALTER.id);
  assert.deepEqual(credits.tracks[1], {
    recordingMbid: "rec-2",
    discNumber: 1,
    position: 2,
    title: "The Game of Love",
    credits: [],
  });
});

test("credits are fetched once per release and a missing release is remembered", async () => {
  clearMetadataProviderCaches();
  const MISSING = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const requested: string[] = [];
  const get = vi.spyOn(http, "get").mockImplementation(async (url, options) => {
    requested.push(`${new URL(url).pathname}?inc=${String(options?.query?.inc)}`);
    if (url.endsWith(MISSING)) {
      throw new HttpError(
        "Not found",
        { method: "GET", url },
        { response: { status: 404, statusText: "Not Found", headers: {}, data: {} } },
      );
    }
    return { status: 200, statusText: "OK", headers: {}, data: musicbrainzRelease };
  });
  try {
    const [first, shared] = await Promise.all([
      getReleaseCredits(RELEASE.toUpperCase()),
      getReleaseCredits(RELEASE),
    ]);
    assert.equal(first?.tracks[0]?.title, "Give Life Back to Music");
    assert.deepEqual(shared, first);
    assert.deepEqual(await getReleaseCredits(RELEASE), first);

    assert.equal(await getReleaseCredits(MISSING), null);
    assert.equal(await getReleaseCredits(MISSING), null);
    assert.equal(await getReleaseCredits("not-a-release"), null);

    assert.deepEqual(requested, [
      `/ws/2/release/${RELEASE}?inc=recordings+artist-rels+recording-level-rels+work-rels+work-level-rels`,
      `/ws/2/release/${MISSING}?inc=recordings+artist-rels+recording-level-rels+work-rels+work-level-rels`,
    ]);
  } finally {
    get.mockRestore();
    clearMetadataProviderCaches();
  }
});

test("a failed refresh of stale credits waits out the failure cooldown", async () => {
  clearMetadataProviderCaches();
  let failing = false;
  let calls = 0;
  const failed = Promise.withResolvers<void>();
  const get = vi.spyOn(http, "get").mockImplementation(async (url) => {
    calls += 1;
    if (!failing) return { status: 200, statusText: "OK", headers: {}, data: musicbrainzRelease };
    failed.resolve();
    throw new HttpError(
      "Server error",
      { method: "GET", url },
      { response: { status: 500, statusText: "Server Error", headers: {}, data: {} } },
    );
  });
  try {
    const fresh = await getReleaseCredits(RELEASE);
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    failing = true;

    assert.deepEqual(await getReleaseCredits(RELEASE), fresh);
    await failed.promise;
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(await getReleaseCredits(RELEASE), fresh);
    assert.deepEqual(await getReleaseCredits(RELEASE), fresh);
    await vi.advanceTimersByTimeAsync(5_000);
    assert.equal(calls, 2);

    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    assert.deepEqual(await getReleaseCredits(RELEASE), fresh);
    await vi.advanceTimersByTimeAsync(5_000);
    assert.equal(calls, 3);
  } finally {
    get.mockRestore();
    clearMetadataProviderCaches();
  }
});
