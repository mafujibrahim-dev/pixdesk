/** API key scopes. No Node imports: the Settings page uses these in the browser. */
export const API_RESOURCES = ["clients", "projects", "tasks", "payments", "invoices"] as const;
export type ApiResource = (typeof API_RESOURCES)[number];
export type ApiMode = "read" | "write";
export type ApiScope = `${ApiResource}:${ApiMode}`;

export const API_SCOPES: readonly ApiScope[] = API_RESOURCES.flatMap((r) => [
  `${r}:read` as const,
  `${r}:write` as const,
]);

/** Write implies read. */
export function hasScope(scopes: readonly string[], resource: ApiResource, mode: ApiMode): boolean {
  if (scopes.includes(`${resource}:write`)) return true;
  return mode === "read" && scopes.includes(`${resource}:read`);
}

/** Keeps known scopes only, drops "read" when "write" is there, sorted like API_SCOPES. */
export function normalizeScopes(input: readonly string[]): ApiScope[] {
  const set = new Set(input);
  return API_SCOPES.filter((s) => {
    if (!set.has(s)) return false;
    const [resource, mode] = s.split(":") as [ApiResource, ApiMode];
    return !(mode === "read" && set.has(`${resource}:write`));
  });
}
