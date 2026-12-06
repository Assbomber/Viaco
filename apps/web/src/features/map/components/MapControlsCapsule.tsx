"use client";

import { GlassPanel } from "@/components/ui/GlassPanel";
import { ZoomLadder } from "./ZoomLadder";
import { BASE_REFERENCE_ZOOM } from "../lib/geospatial";
import { useMapStore } from "../store/useMapStore";

interface MapControlsCapsuleProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
}

/** Bottom-right map controls: privacy zoom ladder, zoom in/out and reset view. */
export function MapControlsCapsule({ onZoomIn, onZoomOut }: MapControlsCapsuleProps) {
  const zoomLevel = useMapStore((s) => s.zoomLevel);
  const zoomTier = useMapStore((s) => s.zoomTier);
  const zoomCapPulsing = useMapStore((s) => s.zoomCapPulsing);
  const resetCamera = useMapStore((s) => s.resetCamera);

  const zoomMultiplier = Math.pow(2, zoomLevel - BASE_REFERENCE_ZOOM);
  const formattedZoom =
    zoomMultiplier < 10 ? `${zoomMultiplier.toFixed(1)}x` : `${Math.round(zoomMultiplier)}x`;

  return (
    <GlassPanel className="fixed right-4 bottom-5 z-30 flex w-12 select-none flex-col items-center gap-1 rounded-2xl p-1.5">
      <ZoomLadder activeTier={zoomTier} capPulsing={zoomCapPulsing} />

      <button
        type="button"
        onClick={onZoomIn}
        aria-label="Zoom In"
        title="Zoom In"
        className="flex h-8 w-9 items-center justify-center rounded-xl text-base font-medium text-[#F8FAFC] transition-colors hover:bg-[#182235] hover:text-[#34D399] cursor-pointer"
      >
        +
      </button>

      <div
        title="Zoom Multiplier"
        className="py-0.5 font-mono-num text-[10px] font-semibold tracking-tight text-[#34D399]"
      >
        {formattedZoom}
      </div>

      <button
        type="button"
        onClick={onZoomOut}
        aria-label="Zoom Out"
        title="Zoom Out"
        className="flex h-8 w-9 items-center justify-center rounded-xl text-base font-medium text-[#F8FAFC] transition-colors hover:bg-[#182235] hover:text-[#34D399] cursor-pointer"
      >
        &minus;
      </button>

      <div className="my-0.5 h-px w-6 bg-[#1E293B]" />

      <button
        type="button"
        onClick={resetCamera}
        aria-label="Reset view"
        title="Reset view"
        className="flex h-9 w-9 items-center justify-center rounded-xl text-[#94A3B8] transition-colors hover:bg-[#182235] hover:text-[#34D399] cursor-pointer"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8"
          />
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 3v5h5" />
        </svg>
      </button>
    </GlassPanel>
  );
}
