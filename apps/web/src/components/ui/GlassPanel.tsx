import type { ReactNode } from "react";

interface GlassPanelProps {
  children: ReactNode;
  className?: string;
}

/** Frosted dark glass surface matching Viaco's map overlay chrome. */
export function GlassPanel({ children, className = "" }: GlassPanelProps) {
  return <div className={`glass-panel ${className}`}>{children}</div>;
}
