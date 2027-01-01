"use client";

import { useState } from "react";
import type { Person } from "../types";

/** A participant's photo, or their initial when there is none. Size it with className. */
export function Avatar({ person, className }: { person: Person; className: string }) {
  const [failed, setFailed] = useState(false);
  if (person.avatar_url && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={person.avatar_url}
        alt={person.name}
        title={person.name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`shrink-0 rounded-full object-cover ${className}`}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={person.name}
      title={person.name}
      className={`flex shrink-0 items-center justify-center rounded-full bg-elevated text-sm font-bold text-accent-soft ${className}`}
    >
      {person.name.charAt(0).toUpperCase() || "?"}
    </span>
  );
}
