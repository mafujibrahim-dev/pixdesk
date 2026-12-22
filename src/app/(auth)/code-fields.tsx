import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/misc";
import { messages } from "@/lib/i18n";
import { CodeInput } from "./code-input";

const t = messages.auth;

/**
 * The 6-digit code form for the sign-in and the first setup. A plain form posting to /auth/code.
 * With more than one authenticator (your phone and the tests' "e2e"), you pick which one the code
 * comes from; after a wrong code the picker stays on the one you tried.
 */
export function CodeFields({
  step,
  factors,
  selected,
  error,
}: {
  step: "mfa" | "setup";
  factors: { id: string; name: string }[];
  selected: string;
  error?: string;
}) {
  return (
    <form method="post" action="/auth/code" className="space-y-4">
      <input type="hidden" name="step" value={step} />
      {factors.length > 1 ? (
        <div className="space-y-1.5">
          <label htmlFor="factor" className="text-sm font-medium">
            {t.authenticator}
          </label>
          <Select id="factor" name="factorId" defaultValue={selected}>
            {factors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </div>
      ) : (
        <input type="hidden" name="factorId" value={factors[0]?.id ?? ""} />
      )}
      <CodeInput />
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="w-full">
        {t.verify}
      </Button>
    </form>
  );
}
