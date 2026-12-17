"use server";

import { z } from "zod";
import { action } from "../core";
import { markAllNotificationsRead, markNotificationRead } from "../notifications";
import { search } from "../search";

const searchInput = z.object({ q: z.string().trim().max(100) });

/** Read-only, so it skips the page refresh other actions do. */
export async function searchAction(input: z.input<typeof searchInput>) {
  return action(searchInput, input, ({ q }, ownerId) => search(ownerId, q), {
    revalidate: false,
  });
}

const readInput = z.object({ id: z.uuid().optional() });

export async function markReadAction(input: z.input<typeof readInput>) {
  return action(readInput, input, ({ id }, ownerId) =>
    id ? markNotificationRead(ownerId, id) : markAllNotificationsRead(ownerId),
  );
}
