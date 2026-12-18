"use server";

import { z } from "zod";
import {
  checklistAddInput,
  linkInput,
  moveProjectInput,
  noteInput,
  projectInput,
  quickTaskInput,
  taskInput,
  updateInput,
  type ProjectInput,
  type TaskInput,
} from "@/lib/validation/project";
import { TASK_STATUSES } from "@/config/stages";
import { action, withReminderCheck } from "../core";
import { addUpdate, moveProject, saveProject } from "../projects";
import { addLink, addNote } from "../related";
import {
  addChecklistItem,
  pinTask,
  quickAddTask,
  reorderTasks,
  saveTask,
  setTaskStatus,
  toggleChecklistItem,
} from "../tasks";

export async function addNoteAction(input: z.input<typeof noteInput>) {
  return action(noteInput, input, (v, ownerId) => addNote(ownerId, v.clientId, v.body));
}

export async function addLinkAction(input: z.input<typeof linkInput>) {
  return action(linkInput, input, (v, ownerId) =>
    addLink(ownerId, {
      clientId: v.clientId || undefined,
      projectId: v.projectId || undefined,
      label: v.label,
      url: v.url,
    }),
  );
}

export async function saveProjectAction(input: ProjectInput) {
  return action(projectInput, input, (v, ownerId) =>
    withReminderCheck(ownerId, saveProject(ownerId, v)),
  );
}

export async function moveProjectAction(input: z.input<typeof moveProjectInput>) {
  return action(moveProjectInput, input, (v, ownerId) =>
    withReminderCheck(ownerId, moveProject(ownerId, v)),
  );
}

export async function addUpdateAction(input: z.input<typeof updateInput>) {
  return action(updateInput, input, (v, ownerId) => addUpdate(ownerId, v));
}

export async function saveTaskAction(input: TaskInput) {
  return action(taskInput, input, (v, ownerId) => withReminderCheck(ownerId, saveTask(ownerId, v)));
}

export async function quickAddTaskAction(input: z.input<typeof quickTaskInput>) {
  return action(quickTaskInput, input, (v, ownerId) =>
    withReminderCheck(ownerId, quickAddTask(ownerId, v)),
  );
}

const statusInput = z.object({ id: z.uuid(), status: z.enum(TASK_STATUSES) });
export async function setTaskStatusAction(input: z.input<typeof statusInput>) {
  return action(statusInput, input, (v, ownerId) =>
    withReminderCheck(ownerId, setTaskStatus(ownerId, v.id, v.status)),
  );
}

const pinInput = z.object({ id: z.uuid(), pinned: z.boolean() });
export async function pinTaskAction(input: z.input<typeof pinInput>) {
  return action(pinInput, input, (v, ownerId) => pinTask(ownerId, v.id, v.pinned));
}

const orderInput = z.object({ orderedIds: z.array(z.uuid()).min(1).max(500) });
export async function reorderTasksAction(input: z.input<typeof orderInput>) {
  return action(orderInput, input, (v, ownerId) => reorderTasks(ownerId, v.orderedIds));
}

export async function addChecklistItemAction(input: z.input<typeof checklistAddInput>) {
  return action(checklistAddInput, input, (v, ownerId) => addChecklistItem(ownerId, v));
}

const toggleInput = z.object({ id: z.uuid(), done: z.boolean() });
export async function toggleChecklistAction(input: z.input<typeof toggleInput>) {
  return action(toggleInput, input, (v, ownerId) => toggleChecklistItem(ownerId, v.id, v.done));
}
