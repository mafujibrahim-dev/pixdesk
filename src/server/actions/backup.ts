"use server";

import { z } from "zod";
import { takeBackup } from "../backup";
import { action } from "../core";

export async function backupNowAction() {
  return action(z.object({}), {}, (_v, ownerId) => takeBackup(ownerId, "manual"));
}
