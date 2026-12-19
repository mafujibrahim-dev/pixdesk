"use client";

import { Download, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";

const t = messages.pwa;

/** Registers the service worker (production builds only: in development it would cache dev files). */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

/** "Install PixDesk" when the browser offers it; iPhone steps otherwise. */
export function InstallApp() {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    setInstalled(window.matchMedia("(display-mode: standalone)").matches);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  return (
    <div className="flex flex-wrap items-start gap-3 rounded-xl border p-4">
      <Smartphone className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="mr-auto max-w-xl space-y-1">
        <p className="font-medium">{t.title}</p>
        <p className="text-muted-foreground text-sm">
          {installed ? t.installed : ios ? t.ios : event ? t.body : t.notOffered}
        </p>
      </div>
      {!installed && event ? (
        <Button
          size="sm"
          onClick={async () => {
            await event.prompt();
            const { outcome } = await event.userChoice;
            if (outcome === "accepted") setInstalled(true);
            setEvent(null);
          }}
        >
          <Download /> {t.install}
        </Button>
      ) : null}
    </div>
  );
}
