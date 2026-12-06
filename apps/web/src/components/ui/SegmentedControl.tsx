"use client";

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  title?: string;
}

interface SegmentedControlProps<T extends string | number> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  size?: "xs" | "sm";
}

/** Generic accessible segmented pill toggle used across map controls. */
export function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  className = "",
  size = "sm",
}: SegmentedControlProps<T>) {
  const paddingClass = size === "xs" ? "px-1.5 py-1 text-[10px]" : "px-2.5 py-1 text-[11px]";

  return (
    <div
      role="group"
      className={`flex items-center rounded-xl border border-[#1E293B]/80 bg-[#070B14]/85 p-0.5 ${className}`}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            title={option.title}
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`${paddingClass} rounded-lg font-medium transition-all cursor-pointer ${
              active
                ? "border border-[#34D399]/45 bg-[#34D399]/15 font-semibold text-[#F8FAFC] shadow-[0_0_12px_rgba(34,211,238,0.12)]"
                : "border border-transparent text-[#94A3B8] hover:text-[#F8FAFC]"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
