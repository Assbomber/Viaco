"use client";

import { GlassPanel } from "./GlassPanel";

interface ToastBannerProps {
  message: string | null;
}

/** Non-blocking top-center status pill that fades smoothly in and out. */
export function ToastBanner({ message }: ToastBannerProps) {
  const visible = Boolean(message);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-20 left-1/2 z-50 -translate-x-1/2 pointer-events-none transition-all duration-300 ${
        visible ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"
      }`}
    >
      <GlassPanel className="flex items-center gap-2.5 rounded-full border-[#34D399]/35 px-4 py-2">
        <span className="h-2 w-2 rounded-full bg-[#34D399] shadow-[0_0_8px_#34D399]" />
        <span className="text-xs font-medium tracking-wide text-[#F8FAFC]">
          {message ?? ""}
        </span>
      </GlassPanel>
    </div>
  );
}
