"use client";

import { useTheme } from "next-themes";
import type { ReactNode } from "react";
import { Toaster } from "sonner";
import { ConfirmProvider } from "@/components/ui/confirm";

/** Client-side providers for the signed-in app: confirm dialogs and toasts. */
export function AppProviders({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme();
  return (
    <ConfirmProvider>
      {children}
      <Toaster
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        position="bottom-right"
        closeButton
        richColors
      />
    </ConfirmProvider>
  );
}
