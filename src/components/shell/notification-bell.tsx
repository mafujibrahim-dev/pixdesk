import { syncNotifications, listNotifications } from "@/server/notifications";
import { BellMenu } from "./bell-menu";

/**
 * Server part of the bell: creates any new reminders (throttled), then lists them.
 * Rendered inside Suspense, so pages never wait for it.
 */
export async function NotificationBell({ ownerId }: { ownerId: string }) {
  try {
    await syncNotifications(ownerId);
  } catch (err) {
    // A failed reminder check must not break the page; the list still shows.
    console.error("[notifications] sync failed", err);
  }
  const { items, unread } = await listNotifications(ownerId);
  return <BellMenu items={items} unread={unread} />;
}
