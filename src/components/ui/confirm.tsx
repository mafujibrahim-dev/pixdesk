"use client";

import * as A from "@radix-ui/react-alert-dialog";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type ConfirmOptions = {
  title: string;
  body?: string;
  confirmLabel?: string;
  destructive?: boolean;
};

const ConfirmContext = createContext<((o: ConfirmOptions) => Promise<boolean>) | null>(null);

/** `const confirm = useConfirm(); if (await confirm({ title })) …` */
export function useConfirm() {
  const fn = useContext(ConfirmContext);
  if (!fn) throw new Error("useConfirm must be used inside <ConfirmProvider>");
  return fn;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);

  const confirm = useCallback((o: ConfirmOptions) => {
    setOptions(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOptions(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <A.Root open={options !== null} onOpenChange={(open) => !open && close(false)}>
        <A.Portal>
          <A.Overlay className="data-[state=open]:animate-in data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50" />
          <A.Content className="bg-background data-[state=open]:animate-in data-[state=open]:zoom-in-95 fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl border p-6 shadow-lg">
            <A.Title className="text-lg font-semibold">{options?.title}</A.Title>
            {options?.body ? (
              <A.Description className="text-muted-foreground text-sm">
                {options.body}
              </A.Description>
            ) : (
              <A.Description className="sr-only">{options?.title}</A.Description>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <A.Cancel className={buttonVariants({ variant: "outline" })}>
                {messages.common.cancel}
              </A.Cancel>
              <A.Action
                className={cn(
                  buttonVariants({ variant: options?.destructive ? "destructive" : "default" }),
                )}
                onClick={() => close(true)}
              >
                {options?.confirmLabel ?? messages.common.confirm}
              </A.Action>
            </div>
          </A.Content>
        </A.Portal>
      </A.Root>
    </ConfirmContext.Provider>
  );
}
