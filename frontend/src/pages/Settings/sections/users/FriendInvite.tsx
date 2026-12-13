import { useId, useRef, useState } from "react";
import { parseResponse } from "hono/client";
import { usersClient } from "../../../../utils/api/clients/users.ts";
import { getApiErrorMessage } from "../../../../utils/api/errors.ts";
import { copyText, shareLink } from "../../../../utils/shareLink.ts";
import { SettingsInput } from "../../components/SettingsField";
import { SettingsActions, SettingsGroup, SettingsRow } from "../../SettingsLayout";
import "./friendInvite.css";

type Invite = { url: string; expires: Date };
type Status = { tone: "success" | "error"; message: string } | null;

export function FriendInvite() {
  const fieldId = useId();
  const createButton = useRef<HTMLButtonElement>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [creating, setCreating] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function createLink() {
    if (creating) return;
    setCreating(true);
    setStatus(null);
    try {
      const created = await parseResponse(usersClient["friend-invites"].$post());
      setInvite({ url: created.url, expires: new Date(created.expiresAt) });
      setStatus({ tone: "success", message: "Invite link created." });
      requestAnimationFrame(() => copyButton.current?.focus());
    } catch (error) {
      setStatus({ tone: "error", message: getApiErrorMessage(error, "Couldn't create invite.") });
    } finally {
      setCreating(false);
    }
  }

  function liveInvite() {
    if (invite && Date.now() < invite.expires.getTime()) return invite;
    setInvite(null);
    setStatus({ tone: "error", message: "This link expired. Create a new invite link." });
    requestAnimationFrame(() => createButton.current?.focus());
    return null;
  }

  function showCopyError() {
    setStatus({ tone: "error", message: "Couldn't copy. Select and copy the link below." });
    field.current?.focus();
    field.current?.select();
  }

  async function copyInvite() {
    const current = liveInvite();
    if (!current) return;
    if (await copyText(current.url)) {
      setStatus({ tone: "success", message: "Invite link copied." });
    } else {
      showCopyError();
    }
  }

  async function shareInvite() {
    const current = liveInvite();
    if (!current) return;
    setStatus(null);
    try {
      const result = await shareLink(current.url, "Join me on 528hz");
      if (result === "shared") setStatus({ tone: "success", message: "Invite link shared." });
      if (result === "copied") setStatus({ tone: "success", message: "Invite link copied." });
    } catch {
      showCopyError();
    }
  }

  return (
    <SettingsGroup
      title="Invite a friend"
      note="Your friend sets up their own account with access to 528hz Friends only."
    >
      <SettingsRow
        stack
        label={invite ? "Single-use link" : undefined}
        help={
          invite ? (
            <>
              Expires{" "}
              <time dateTime={invite.expires.toISOString()}>
                {invite.expires.toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </time>
              {" (local time)."}
            </>
          ) : (
            "One use. Expires after 1 hour."
          )
        }
      >
        <div className="friend-invite">
          <SettingsActions status={status}>
            {invite ? (
              <>
                <button
                  ref={copyButton}
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void copyInvite()}
                >
                  Copy invite link
                </button>
                {typeof navigator.share === "function" ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void shareInvite()}
                  >
                    Share invite link
                  </button>
                ) : null}
              </>
            ) : (
              <button
                ref={createButton}
                type="button"
                className="btn btn-primary btn-sm"
                aria-busy={creating}
                disabled={creating}
                onClick={() => void createLink()}
              >
                Create invite link
              </button>
            )}
          </SettingsActions>
        </div>
      </SettingsRow>
      {invite ? (
        <SettingsRow stack label="Invite link" htmlFor={fieldId}>
          <SettingsInput id={fieldId} ref={field} type="url" readOnly value={invite.url} />
        </SettingsRow>
      ) : null}
    </SettingsGroup>
  );
}
