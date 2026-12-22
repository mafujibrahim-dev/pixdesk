"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { messages } from "@/lib/i18n";

/**
 * 6-digit TOTP field with mobile numeric keyboard and OTP autofill. A plain form field (no React
 * state), so a code typed before the page has loaded its JavaScript still counts.
 */
export function CodeInput() {
  return (
    <div className="space-y-2">
      <Label htmlFor="code">{messages.auth.code}</Label>
      <Input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        autoFocus
        className="text-center font-mono text-lg tracking-[0.5em]"
        onInput={(e) => {
          e.currentTarget.value = e.currentTarget.value.replace(/\D/g, "").slice(0, 6);
        }}
      />
    </div>
  );
}
