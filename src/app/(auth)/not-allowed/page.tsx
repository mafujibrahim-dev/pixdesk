import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { AuthCard } from "../auth-card";

export const metadata: Metadata = { title: "Access denied" };

export default function NotAllowedPage() {
  return (
    <AuthCard title={messages.auth.notAllowedTitle} description={messages.auth.notAllowedBody}>
      {/* Signing out clears the disallowed session and returns to /login. */}
      <form action="/auth/signout" method="post">
        <Button type="submit" variant="outline" className="w-full">
          {messages.auth.backToLogin}
        </Button>
      </form>
    </AuthCard>
  );
}
