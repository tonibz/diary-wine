import { cn } from "@/lib/utils";
import { tilt, type PastedLabel } from "@/lib/diary-entries";

/** The wine's label in its own shape, or its photo with a white border, or a drawn bottle when there is neither. */
export function PastedPhoto({
  id,
  src,
  label,
  alt,
  className,
  eager = false,
}: {
  id: string;
  src: string | null;
  label?: PastedLabel | null;
  alt: string;
  className?: string;
  eager?: boolean;
}) {
  if (label) {
    return (
      <img
        src={label.src}
        alt={alt}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        draggable={false}
        className={cn("block w-full bg-muted shadow-pasted", className)}
        style={{ aspectRatio: label.ratio, transform: `rotate(${tilt(id)}deg)` }}
      />
    );
  }
  if (!src) {
    return (
      <div className={cn("grid aspect-[4/5] w-full place-items-center border border-dashed border-ink-line", className)}>
        <img src="/ink/bottle-line.svg" alt="" className="h-3/5" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      draggable={false}
      className={cn("block aspect-[4/5] w-full border-[7px] border-white bg-muted object-cover shadow-pasted", className)}
      style={{ transform: `rotate(${tilt(id)}deg)` }}
    />
  );
}
