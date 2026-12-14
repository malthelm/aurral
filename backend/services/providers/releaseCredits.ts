import * as v from "valibot";

const musicbrainzArtistRelationSchema = v.looseObject({
  type: v.optional(v.string()),
  "target-type": v.optional(v.string()),
  attributes: v.optional(v.array(v.string())),
  "attribute-credits": v.optional(v.record(v.string(), v.string())),
  "target-credit": v.nullish(v.string()),
  artist: v.optional(v.looseObject({ id: v.string(), name: v.optional(v.string()) })),
});

const musicbrainzRecordingRelationSchema = v.looseObject({
  ...musicbrainzArtistRelationSchema.entries,
  work: v.optional(
    v.looseObject({ relations: v.optional(v.array(musicbrainzArtistRelationSchema)) }),
  ),
});

export const musicbrainzReleaseCreditsSchema = v.looseObject({
  id: v.string(),
  relations: v.optional(v.array(musicbrainzArtistRelationSchema)),
  media: v.optional(
    v.array(
      v.looseObject({
        position: v.optional(v.number()),
        tracks: v.optional(
          v.array(
            v.looseObject({
              position: v.optional(v.number()),
              title: v.optional(v.string()),
              recording: v.optional(
                v.looseObject({
                  id: v.string(),
                  title: v.optional(v.string()),
                  relations: v.optional(v.array(musicbrainzRecordingRelationSchema)),
                }),
              ),
            }),
          ),
        ),
      }),
    ),
  ),
});

const creditGroupSchema = v.object({
  role: v.string(),
  people: v.array(v.object({ name: v.string(), mbid: v.string() })),
});

export const releaseCreditsSchema = v.object({
  releaseMbid: v.string(),
  credits: v.array(creditGroupSchema),
  tracks: v.array(
    v.object({
      recordingMbid: v.string(),
      discNumber: v.number(),
      position: v.number(),
      title: v.string(),
      credits: v.array(creditGroupSchema),
    }),
  ),
});

export type ReleaseCredits = v.InferOutput<typeof releaseCreditsSchema>;
type CreditGroup = v.InferOutput<typeof creditGroupSchema>;
type ArtistRelation = v.InferOutput<typeof musicbrainzArtistRelationSchema>;

// Roles are listed in the order they show: production, writing, performance,
// engineering. Relations not listed here (artwork, design, liner notes) are
// left out on purpose.
const ROLES: Record<string, string> = {
  producer: "Producer",
  composer: "Composer",
  lyricist: "Lyricist",
  writer: "Writer",
  librettist: "Librettist",
  arranger: "Arranger",
  "instrument arranger": "Arranger",
  "vocal arranger": "Vocal arranger",
  orchestrator: "Orchestrator",
  instrument: "Instruments",
  vocal: "Vocals",
  performer: "Performer",
  "performing orchestra": "Orchestra",
  conductor: "Conductor",
  "chorus master": "Chorus master",
  concertmaster: "Concertmaster",
  programming: "Programming",
  recording: "Recording engineer",
  engineer: "Engineer",
  audio: "Audio engineer",
  sound: "Sound engineer",
  balance: "Balance engineer",
  editor: "Editor",
  mix: "Mixing engineer",
  remixer: "Remixer",
  mastering: "Mastering engineer",
};
const ROLE_ORDER = new Map(Object.keys(ROLES).map((type, index) => [type, index]));
const MODIFIERS = new Set([
  "additional",
  "assistant",
  "associate",
  "co",
  "executive",
  "guest",
  "solo",
]);

const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function rolesFor(relation: ArtistRelation) {
  const type = relation.type ?? "";
  const role = ROLES[type];
  if (!role) return [];
  const attributes = relation.attributes ?? [];
  if (type === "producer") {
    if (attributes.includes("executive")) return ["Executive producer"];
    if (attributes.includes("co")) return ["Co-producer"];
    return [role];
  }
  if (type !== "instrument" && type !== "vocal") return [role];
  const named = attributes
    .filter((attribute) => !MODIFIERS.has(attribute))
    .map((attribute) =>
      sentenceCase(
        (relation["attribute-credits"]?.[attribute] || attribute).replace(/\s*\(.*\)$/, ""),
      ),
    );
  return named.length > 0 ? named : [role];
}

function groupCredits(relations: ArtistRelation[]): CreditGroup[] {
  const groups = new Map<string, { rank: number; people: Map<string, string> }>();
  for (const relation of relations) {
    const artist = relation.artist;
    if (relation["target-type"] !== "artist" || !artist) continue;
    const name = (relation["target-credit"] || artist.name || "").trim();
    if (!name) continue;
    for (const role of rolesFor(relation)) {
      let group = groups.get(role);
      if (!group) {
        group = { rank: ROLE_ORDER.get(relation.type ?? "") ?? 0, people: new Map() };
        groups.set(role, group);
      }
      if (!group.people.has(artist.id)) group.people.set(artist.id, name);
    }
  }
  return [...groups]
    .sort(([, left], [, right]) => left.rank - right.rank)
    .map(([role, { people }]) => ({
      role,
      people: [...people].map(([mbid, name]) => ({ name, mbid })),
    }));
}

export function toReleaseCredits(
  raw: v.InferOutput<typeof musicbrainzReleaseCreditsSchema>,
): ReleaseCredits {
  return {
    releaseMbid: raw.id,
    credits: groupCredits(raw.relations ?? []),
    tracks: (raw.media ?? []).flatMap((medium, mediumIndex) =>
      (medium.tracks ?? []).flatMap((track, trackIndex) => {
        const recording = track.recording;
        if (!recording) return [];
        const relations = recording.relations ?? [];
        return [
          {
            recordingMbid: recording.id,
            discNumber: medium.position ?? mediumIndex + 1,
            position: track.position ?? trackIndex + 1,
            title: (track.title || recording.title || "").trim(),
            credits: groupCredits([
              ...relations,
              ...relations.flatMap((relation) => relation.work?.relations ?? []),
            ]),
          },
        ];
      }),
    ),
  };
}
