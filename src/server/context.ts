import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Where the current change comes from when it isn't the app itself ("API: n8n", "Telegram",
 * "Lead inbox: Website form"). logActivity stores it on every row written inside `withSource`.
 */
const store = new AsyncLocalStorage<{ source: string }>();

export function withSource<T>(source: string, fn: () => Promise<T>): Promise<T> {
  return store.run({ source }, fn);
}

export function currentSource(): string | null {
  return store.getStore()?.source ?? null;
}
