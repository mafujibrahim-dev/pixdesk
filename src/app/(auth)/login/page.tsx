import type { Metadata } from "next";
import { fill, messages } from "@/lib/i18n";
import { AuthCard } from "../auth-card";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const t = messages.auth;

/** Errors come back in the address from /auth/login and /auth/code. */
function errorText(e: string | undefined, seconds: string | undefined) {
  if (e === "invalid") return t.invalid;
  if (e === "locked") return t.locked;
  if (e === "wait") return fill(t.tooMany, { seconds: Number(seconds) || 60 });
  return undefined;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; s?: string }>;
}) {
  const { e, s } = await searchParams;
  return (
    <AuthCard title={t.signInTitle}>
      <LoginForm error={errorText(e, s)} />
    </AuthCard>
  );
}
