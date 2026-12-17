import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { serverEnv } from "@/lib/server-env";
import { ACCESS_ROUTES, getAccess } from "./access";

/**
 * Returns the signed-in owner, or redirects. The middleware already guards pages;
 * this repeats the check in server code so a matcher mistake can't expose data.
 * Use `owner.id` to filter every Drizzle query.
 */
export const requireOwner = cache(async () => {
  const supabase = await createClient();
  const { state, user } = await getAccess(supabase, serverEnv.ALLOWED_EMAIL);
  if (state !== "ok" || !user) redirect(state === "ok" ? "/login" : ACCESS_ROUTES[state]);
  return { id: user.id, email: user.email ?? "" };
});
