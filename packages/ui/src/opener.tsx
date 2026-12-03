"use client";

import { type ReactNode, type RefObject, useState } from "react";
import { Button } from "./button";

/**
 * A button that opens a dialog, mounted only while open: its fields and its error start fresh every
 * time. `children` gets the close and the button, for the dialog's focus on close.
 */
export function Opener({
  label,
  ariaLabel,
  variant = "secondary",
  size = "sm",
  children,
}: {
  label: string;
  ariaLabel?: string;
  variant?: "primary" | "secondary" | "ghost";
  size?: "xs" | "sm" | "md" | "lg";
  children: (close: () => void, opener: RefObject<HTMLButtonElement | null>) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // The button as state, not a ref: the dialog reads it on close, and a render may hand it on.
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <Button
        ref={setButton}
        size={size}
        variant={variant}
        aria-label={ariaLabel}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {open && children(() => setOpen(false), { current: button })}
    </>
  );
}
