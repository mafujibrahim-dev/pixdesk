"use server";

import { z } from "zod";
import { IMPORT_KINDS, IMPORT_MAX_ROWS } from "@/lib/import";
import { action } from "../core";
import { previewImport, runImport, undoImport } from "../import";

const rows = z.array(z.record(z.string(), z.string().max(4000))).max(IMPORT_MAX_ROWS);

/** Checks rows without saving anything. */
export async function previewImportAction(input: { kind: string; rows: Record<string, string>[] }) {
  return action(
    z.object({ kind: z.enum(IMPORT_KINDS), rows }),
    input,
    (v, ownerId) => previewImport(ownerId, v.kind, v.rows),
    { revalidate: false },
  );
}

export async function runImportAction(input: {
  kind: string;
  fileName: string;
  rows: Record<string, string>[];
  includeDuplicates: boolean;
}) {
  return action(
    z.object({
      kind: z.enum(IMPORT_KINDS),
      fileName: z.string().trim().max(200),
      rows,
      includeDuplicates: z.boolean(),
    }),
    input,
    (v, ownerId) => runImport(ownerId, v),
  );
}

export async function undoImportAction(id: string) {
  return action(z.uuid(), id, (v, ownerId) => undoImport(ownerId, v));
}
