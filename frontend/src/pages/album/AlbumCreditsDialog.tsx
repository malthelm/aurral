import { Fragment, useId, useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { X } from "../../components/icons";
import TooltipButton from "../../components/TooltipButton";
import RouteLink from "../../components/RouteLink";
import { ModalBackdrop } from "../../components/ModalBackdrop";
import { useModalDialog } from "../../hooks/useModalDialog.ts";
import { queryKeys } from "../../queryClient.ts";
import {
  getReleaseGroupCredits,
  type ReleaseGroupCredits,
} from "../../utils/api/endpoints/artists.ts";
import { formatCalendarDate } from "../../utils/dateTime.ts";
import "./AlbumCreditsDialog.css";

type Credits = NonNullable<ReleaseGroupCredits>;
type CreditGroup = Credits["credits"][number];

type CreditTrack = Credits["tracks"][number];

export type AlbumCreditsTarget = {
  track: { recordingMbid: string; discNumber: number; position: number; title: string } | null;
};

const findTrack = (credits: Credits, target: NonNullable<AlbumCreditsTarget["track"]>) =>
  credits.tracks.find((track) => track.recordingMbid === target.recordingMbid) ??
  credits.tracks.find(
    (track) => track.discNumber === target.discNumber && track.position === target.position,
  );

const releaseDate = (date: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) ? formatCalendarDate(date) : date;

function CreditRows({ groups }: { groups: CreditGroup[] }) {
  return (
    <dl className="activity-info-modal__rows">
      {groups.map(({ role, people }) => (
        <div className="activity-info-modal__row" key={role}>
          <dt>{role}</dt>
          <dd>
            {people.map((person, index) => (
              <Fragment key={person.mbid}>
                {index > 0 ? ", " : null}
                <RouteLink to={`/artist/${person.mbid}`} className="album-credits__person">
                  {person.name}
                </RouteLink>
              </Fragment>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

type ReleaseFacts = {
  released: string | null;
  labels: ReadonlyArray<{ name?: string | null; catalogNumber?: string | null }>;
};

function ReleaseRows({ released, labels }: ReleaseFacts) {
  const names = labels.flatMap((label) =>
    label.name ? [label.catalogNumber ? `${label.name} · ${label.catalogNumber}` : label.name] : [],
  );
  if (!released && names.length === 0) return null;
  return (
    <dl className="activity-info-modal__rows">
      {released ? (
        <div className="activity-info-modal__row">
          <dt>Released</dt>
          <dd>{releaseDate(released)}</dd>
        </div>
      ) : null}
      {names.length > 0 ? (
        <div className="activity-info-modal__row">
          <dt>{names.length > 1 ? "Labels" : "Label"}</dt>
          <dd>
            {names.map((name) => (
              <div key={name}>{name}</div>
            ))}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

function CreditsBody({
  credits,
  focus,
  onShowAll,
}: {
  credits: Credits;
  focus: AlbumCreditsTarget["track"];
  onShowAll: () => void;
}) {
  const multiDisc = credits.tracks.some((track) => track.discNumber > 1);
  const tracks = (focus ? [findTrack(credits, focus)] : credits.tracks).filter(
    (track): track is CreditTrack => Boolean(track?.credits.length),
  );
  const albumCredits = focus ? [] : credits.credits;
  return (
    <>
      {albumCredits.length > 0 ? <CreditRows groups={albumCredits} /> : null}
      {tracks.map((track) => (
        <section className="album-credits__track" key={`${track.discNumber}-${track.position}`}>
          {focus ? null : (
            <h3 className="album-credits__track-title">
              <span className="album-credits__track-number">
                {multiDisc ? `${track.discNumber}-${track.position}` : track.position}
              </span>
              {track.title}
            </h3>
          )}
          <CreditRows groups={track.credits} />
        </section>
      ))}
      {tracks.length === 0 && albumCredits.length === 0 ? (
        <p className="album-credits__note">
          MusicBrainz has no credits for this {focus ? "track" : "edition"} yet.{" "}
          <a
            href={`https://musicbrainz.org/release/${credits.releaseMbid}`}
            target="_blank"
            rel="noreferrer"
          >
            Add them on MusicBrainz
          </a>
        </p>
      ) : null}
      {focus ? (
        <button type="button" className="btn btn-secondary album-credits__all" onClick={onShowAll}>
          All album credits
        </button>
      ) : null}
    </>
  );
}

function CreditsContent({
  query,
  focus,
  onShowAll,
}: {
  query: UseQueryResult<ReleaseGroupCredits>;
  focus: AlbumCreditsTarget["track"];
  onShowAll: () => void;
}) {
  if (query.isPending) {
    return (
      <p className="album-credits__note" role="status">
        Loading credits…
      </p>
    );
  }
  if (query.isError) {
    return (
      <p className="album-credits__note" role="alert">
        Could not load credits from MusicBrainz. Try again later.
      </p>
    );
  }
  if (!query.data) {
    return <p className="album-credits__note">MusicBrainz has no credits for this album yet.</p>;
  }
  return <CreditsBody credits={query.data} focus={focus} onShowAll={onShowAll} />;
}

export default function AlbumCreditsDialog({
  releaseGroupMbid,
  release,
  released,
  labels,
  title,
  target,
  onClose,
}: ReleaseFacts & {
  releaseGroupMbid: string;
  release: string | undefined;
  title: string;
  target: AlbumCreditsTarget;
  onClose: () => void;
}) {
  const titleId = useId();
  const [focus, setFocus] = useState(target.track);
  const { dialogRef, handleBackdropClick } = useModalDialog({ open: true, onClose });
  const query = useQuery({
    queryKey: queryKeys.releaseGroupCredits(releaseGroupMbid, release),
    queryFn: ({ signal }) => getReleaseGroupCredits(releaseGroupMbid, { release, signal }),
    staleTime: 60 * 60 * 1000,
  });

  return (
    <ModalBackdrop onClick={handleBackdropClick}>
      <section
        ref={dialogRef}
        className="artist-modal activity-info-modal album-credits"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="artist-modal__header">
          <div>
            <h2 id={titleId} className="artist-modal__title">
              {focus?.title || title}
            </h2>
            <p className="activity-info-modal__subtitle">
              {focus ? `Credits · ${title}` : "Credits"}
            </p>
          </div>
          <TooltipButton
            className="btn btn-ghost btn-icon-square"
            onClick={onClose}
            label="Close credits"
          >
            <X className="artist-icon-md" aria-hidden="true" />
          </TooltipButton>
        </div>
        {focus ? null : <ReleaseRows released={released} labels={labels} />}
        <CreditsContent query={query} focus={focus} onShowAll={() => setFocus(null)} />
      </section>
    </ModalBackdrop>
  );
}
