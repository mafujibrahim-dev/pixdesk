"use server";

import { z } from "zod";
import { templateInput, type TemplateInput } from "@/lib/validation/templates";
import { action } from "../core";
import { listTemplates, saveProjectAsTemplate, saveTemplate } from "../templates";

export async function saveTemplateAction(input: TemplateInput) {
  return action(templateInput, input, (v, ownerId) => saveTemplate(ownerId, v));
}

export async function saveProjectAsTemplateAction(input: { projectId: string }) {
  return action(z.object({ projectId: z.uuid() }), input, (v, ownerId) =>
    saveProjectAsTemplate(ownerId, v.projectId),
  );
}

/** Templates for the new-project picker (read-only). */
export async function listTemplatesAction() {
  return action(z.object({}), {}, (_v, ownerId) => listTemplates(ownerId), { revalidate: false });
}
