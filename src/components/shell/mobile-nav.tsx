"use client";

import { Menu } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { messages } from "@/lib/i18n";
import { Brand } from "./brand";
import { NavLinks } from "./nav-links";

export function MobileNav() {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          aria-label={messages.header.openMenu}
        >
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent className="bg-sidebar">
        <SheetTitle className="sr-only">{messages.header.openMenu}</SheetTitle>
        <div className="flex h-14 items-center border-b">
          <Brand />
        </div>
        <div className="overflow-y-auto">
          <NavLinks onNavigate={() => setOpen(false)} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
