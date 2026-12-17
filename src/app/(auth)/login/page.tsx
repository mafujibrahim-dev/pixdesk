import type { Metadata } from "next";
import { messages } from "@/lib/i18n";
import { AuthCard } from "../auth-card";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <AuthCard title={messages.auth.signInTitle}>
      <LoginForm />
    </AuthCard>
  );
}
