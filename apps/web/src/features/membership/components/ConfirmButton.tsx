"use client";

import { useState } from "react";

interface ConfirmButtonProps {
  label: string;
  confirmLabel: string;
  disabled?: boolean;
  className: string;
  onConfirm: () => void;
}

/** An action that takes a second press, so it isn't triggered by accident. */
export function ConfirmButton({ label, confirmLabel, disabled, className, onConfirm }: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      disabled={disabled}
      onBlur={() => setArmed(false)}
      onClick={() => {
        setArmed(!armed);
        if (armed) onConfirm();
      }}
      className={`${className} ${armed ? "text-danger" : ""}`}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}
