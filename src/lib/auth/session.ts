import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { currentSession, touchSession } from "@/server/auth";
import { ACCESS_ROUTES } from "./access";

/**
 * Returns the signed-in owner, or redirects. The middleware only checks the cookie's signature;
 * this checks the session in the database (so a signed-out device is refused at once).
 * Use `owner.id` to filter every Drizzle query.
 */
export const requireOwner = cache(async () => {
  const cur = await currentSession();
  // A signed cookie the database doesn't know: clear it, or the middleware would send it back.
  if (!cur) redirect("/auth/expired");
  if (cur.session.stage !== "ok") redirect(ACCESS_ROUTES[cur.session.stage]);
  await touchSession(cur.session);
  return { id: cur.user.id, email: cur.user.email, sessionId: cur.session.id };
});
