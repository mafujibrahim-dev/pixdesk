import { en } from "@messages/en";

/** Active message catalogue. Swap by locale once bn.ts exists. */
export const messages = en;

/** Replace {name} placeholders: fill("Try in {seconds}s", { seconds: 30 }). */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? `{${key}}`));
}
