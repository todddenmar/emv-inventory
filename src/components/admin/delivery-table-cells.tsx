"use client";

import { useState, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TableCell } from "@/components/ui/table";

export function DeliveryItemsCell({
  lines,
  extra,
}: {
  lines: string[];
  extra?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const summary = lines.length > 0 ? lines.join(", ") : "—";

  return (
    <TableCell className="w-40 max-w-40 text-sm">
      <div className="flex w-40 max-w-40 items-center gap-1.5">
        {lines.length > 0 ? (
          <button
            type="button"
            className="block min-w-0 flex-1 truncate text-left text-sm text-muted-foreground hover:text-foreground hover:underline"
            title="View all items"
            onClick={() => setOpen(true)}
          >
            {summary}
          </button>
        ) : (
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            —
          </span>
        )}
        {extra}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Items</DialogTitle>
          </DialogHeader>
          <ul className="space-y-1.5 text-sm">
            {lines.map((line, index) => (
              <li key={`${line}-${index}`}>{line}</li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </TableCell>
  );
}

export function DeliveryAddressCell({
  address,
  title = "Address",
}: {
  address?: string | null;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const text = address?.trim() ?? "";

  return (
    <TableCell className="w-40 max-w-40 whitespace-nowrap">
      {text ? (
        <button
          type="button"
          className="block w-40 max-w-40 min-w-0 truncate text-left text-sm text-muted-foreground hover:text-foreground hover:underline"
          title="View full address"
          onClick={() => setOpen(true)}
        >
          {text}
        </button>
      ) : (
        <span className="text-sm text-muted-foreground">—</span>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <p className="text-sm whitespace-pre-wrap">{text || "—"}</p>
        </DialogContent>
      </Dialog>
    </TableCell>
  );
}
