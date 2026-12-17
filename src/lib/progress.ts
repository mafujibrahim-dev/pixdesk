/**
 * Project progress = (done tasks + done checklist items) ÷ (all tasks + all checklist items),
 * counting checklist items on the project and on its tasks. No work items → 0%.
 */
export type ProgressCounts = {
  tasksDone: number;
  tasksTotal: number;
  itemsDone: number;
  itemsTotal: number;
};

export function progressPercent(c: ProgressCounts): number {
  const total = c.tasksTotal + c.itemsTotal;
  if (total === 0) return 0;
  return Math.round(((c.tasksDone + c.itemsDone) / total) * 100);
}
