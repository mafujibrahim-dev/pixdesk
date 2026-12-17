"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/misc";
import { fill, messages } from "@/lib/i18n";

const t = messages.clients;

/** Asks why a client was lost. The reason is required (also enforced by the database). */
export function LostDialog({
  name,
  open,
  onCancel,
  onConfirm,
}: {
  name: string;
  open: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return;
            onConfirm(reason.trim());
            setReason("");
          }}
        >
          <DialogHeader>
            <DialogTitle>{fill(t.lostTitle, { name })}</DialogTitle>
            <DialogDescription>{t.lostHelp}</DialogDescription>
          </DialogHeader>
          <Textarea
            autoFocus
            required
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t.lostReasonPlaceholder}
            aria-label={t.fields.lostReason}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>
              {messages.common.cancel}
            </Button>
            <Button type="submit" disabled={!reason.trim()}>
              {t.markLost}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
