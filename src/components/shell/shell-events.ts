/** Tiny window events so the header, shortcuts and palette don't need shared state. */
export const OPEN_SEARCH = "pixdesk:open-search";
export const OPEN_SHORTCUTS = "pixdesk:open-shortcuts";
/** Starts the timer dialog, or stops the running timer (header timer listens). */
export const TOGGLE_TIMER = "pixdesk:toggle-timer";

export function toggleTimer() {
  window.dispatchEvent(new Event(TOGGLE_TIMER));
}

export function openSearch() {
  window.dispatchEvent(new Event(OPEN_SEARCH));
}

export function openShortcuts() {
  window.dispatchEvent(new Event(OPEN_SHORTCUTS));
}

/** True when the key press is meant for a text field, so single-key shortcuts stay out of the way. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** Quick actions shared by the palette, the header menu and the shortcuts. */
export const QUICK_LINKS = {
  newClient: "/clients?new=1",
  newProject: "/projects?new=1",
  newTask: "/my-day?add=1",
  logPayment: "/payments?new=1",
  newInvoice: "/invoices/new",
  newExpense: "/expenses?new=1",
  logTime: "/time?new=1",
} as const;
