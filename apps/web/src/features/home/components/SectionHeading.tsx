interface SectionHeadingProps {
  id: string;
  eyebrow: string;
  title: string;
  description?: string;
  align?: "left" | "center";
  eyebrowClassName?: string;
}

export function SectionHeading({
  id,
  eyebrow,
  title,
  description,
  align = "left",
  eyebrowClassName = "text-accent",
}: SectionHeadingProps) {
  const centered = align === "center";
  return (
    <div className={centered ? "mx-auto max-w-2xl text-center" : undefined}>
      <p className={`text-xs font-semibold uppercase tracking-widest ${eyebrowClassName}`}>{eyebrow}</p>
      <h2 id={id} className="mt-2 font-display text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">
        {title}
      </h2>
      {description ? <p className="mt-2 text-sm text-fg-muted sm:text-base">{description}</p> : null}
    </div>
  );
}
