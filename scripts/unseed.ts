/**
 * Removes all demo data created by `pnpm db:seed`. Real clients, projects and tasks are untouched.
 *
 *   pnpm db:unseed
 */
import { removeDemoData } from "./demo";
import { connect, findUserId, requireEnv } from "./lib";

async function main() {
  const ownerId = await findUserId(requireEnv("ALLOWED_EMAIL"));
  if (!ownerId) throw new Error("Owner account not found.");
  const { sql, db } = connect();
  try {
    const removed = await db.transaction((tx) => removeDemoData(tx, ownerId));
    console.log(
      `✓ Removed demo data: ${removed.clients} clients, ${removed.projects} projects, ${removed.tasks} tasks, ${removed.payments} payments`,
    );
  } finally {
    await sql.end();
  }
}

main().catch((err: unknown) => {
  console.error("✗", err instanceof Error ? err.message : err);
  process.exit(1);
});
