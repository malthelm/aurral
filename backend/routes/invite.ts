import { Hono } from "hono";
import type { AppEnv } from "../middleware/requestUser.ts";
import { friendInvitePage } from "../services/friendInvites.ts";

// The signup token rides in the URL fragment, so it never reaches this server, a proxy, or a log.
export default new Hono<AppEnv>().get("/invite", (c, next) => {
  const page = friendInvitePage();
  if (!page) return next();
  c.header("Cache-Control", "no-cache");
  return c.html(page);
});
