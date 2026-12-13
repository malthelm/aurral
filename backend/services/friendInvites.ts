import * as v from "valibot";
import { isOidcEnabled } from "./oidcAuth.ts";

const INVITE_TTL = "1h";
const REQUEST_TIMEOUT_MS = 10_000;

const signupToken = v.object({
  id: v.string(),
  token: v.pipe(v.string(), v.regex(/^[A-Za-z0-9]+$/)),
  expiresAt: v.string(),
  usageLimit: v.number(),
  userGroups: v.array(v.object({ id: v.string() })),
});

export class FriendInviteError extends Error {
  readonly status: 502 | 503;
  constructor(status: 502 | 503, message: string) {
    super(message);
    this.name = "FriendInviteError";
    this.status = status;
  }
}

function inviteConfig() {
  const issuer = String(process.env.OIDC_ISSUER || "").trim();
  const apiKey = String(process.env.POCKET_ID_INVITE_API_KEY || "").trim();
  const groupId = String(process.env.POCKET_ID_INVITE_GROUP_ID || "").trim();
  const callback = String(process.env.OIDC_REDIRECT_URI || "").trim();
  if (!isOidcEnabled() || !issuer || !apiKey || !groupId || !callback) return null;
  return {
    origin: new URL(issuer).origin,
    appOrigin: new URL(callback).origin,
    apiKey,
    groupId,
  };
}

export const friendInvitesEnabled = () => inviteConfig() !== null;

async function pocketId(
  config: NonNullable<ReturnType<typeof inviteConfig>>,
  method: "POST" | "DELETE",
  path: string,
  body?: unknown,
) {
  try {
    return await fetch(`${config.origin}/api${path}`, {
      method,
      headers: {
        "X-API-Key": config.apiKey,
        ...(body !== undefined && { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new FriendInviteError(502, "Couldn't reach Pocket ID. Try again.");
  }
}

async function rejection(response: Response) {
  const detail: unknown = await response.json().catch(() => null);
  const code = detail && typeof detail === "object" && "code" in detail ? String(detail.code) : "";
  if (code === "signup_disabled") {
    return 'Pocket ID has sign-ups turned off. Set "Enable user signups" to "Signup with token".';
  }
  if (response.status === 401) return "Pocket ID rejected the invite API key.";
  if (response.status === 403) return "The Pocket ID API key needs the users:invite scope.";
  return `Pocket ID couldn't create the invite (HTTP ${response.status}).`;
}

export async function createFriendInvite() {
  const config = inviteConfig();
  if (!config) throw new FriendInviteError(503, "Friend invites aren't set up on this server.");

  const response = await pocketId(config, "POST", "/admin/signup-tokens", {
    ttl: INVITE_TTL,
    usageLimit: 1,
    userGroupIds: [config.groupId],
  });
  if (!response.ok) throw new FriendInviteError(502, await rejection(response));

  const parsed = v.safeParse(signupToken, await response.json().catch(() => null));
  if (!parsed.success) {
    throw new FriendInviteError(502, "Pocket ID returned an unexpected invite.");
  }
  const token = parsed.output;
  const groups = token.userGroups.map((group) => group.id);
  if (token.usageLimit !== 1 || groups.length !== 1 || groups[0] !== config.groupId) {
    await pocketId(config, "DELETE", `/admin/signup-tokens/${encodeURIComponent(token.id)}`).catch(
      () => undefined,
    );
    throw new FriendInviteError(
      502,
      "Pocket ID didn't apply the friends group to the invite. Check POCKET_ID_INVITE_GROUP_ID.",
    );
  }

  return {
    url: `${config.appOrigin}/invite#${token.token}`,
    expiresAt: new Date(token.expiresAt).toISOString(),
  };
}

const INVITE_TEXT = "You're invited to listen on 528hz. Make your account to get started.";

export function friendInvitePage() {
  const config = inviteConfig();
  if (!config) return null;
  const { appOrigin } = config;
  const image = `${appOrigin}/og/528hz-900-v2.png`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="robots" content="noindex" />
    <title>Join 528hz</title>
    <meta name="description" content="${INVITE_TEXT}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="528hz" />
    <meta property="og:title" content="Join 528hz" />
    <meta property="og:description" content="${INVITE_TEXT}" />
    <meta property="og:url" content="${appOrigin}/invite" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="900" />
    <meta property="og:image:height" content="900" />
    <meta property="og:image:alt" content="The 528hz app icon" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="Join 528hz" />
    <meta name="twitter:description" content="${INVITE_TEXT}" />
    <meta name="twitter:image" content="${image}" />
    <link rel="icon" type="image/png" sizes="192x192" href="/icons/528hz-192-v2.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="${appOrigin}/icons/528hz-touch-v2.png" />
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #111; color: #eee; font: 17px/1.4 system-ui, sans-serif; text-align: center; }
      img { width: 96px; height: 96px; border-radius: 22px; }
    </style>
    <script src="/invite.js" defer></script>
  </head>
  <body data-signup="${config.origin}/st/">
    <main>
      <img src="/icons/528hz-192-v2.png" alt="" />
      <h1>Join 528hz</h1>
      <p id="invite-status">Opening sign-up…</p>
    </main>
  </body>
</html>
`;
}
