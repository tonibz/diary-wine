import { cn } from "@/lib/utils";
import { tilt } from "@/lib/diary-entries";

/** A photo stuck to the page with a white border, or a drawn bottle when there is none. */
export function PastedPhoto({
  id,
  src,
  alt,
  className,
  eager = false,
}: {
  id: string;
  src: string | null;
  alt: string;
  className?: string;
  eager?: boolean;
}) {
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
