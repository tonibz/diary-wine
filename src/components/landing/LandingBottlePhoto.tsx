import { Wine } from "lucide-react";

// The photo is src/assets/landing-bottle.jpg. Until that file exists the glob
// is empty and the parchment frame below is shown; adding the file is the
// whole swap (this line is the only place that names it).
const photos = import.meta.glob<string>("../../assets/landing-bottle.jpg", {
  eager: true,
  query: "?url",
  import: "default",
});
const photoSrc = Object.values(photos)[0];

export function LandingBottlePhoto({ alt, className }: { alt: string; className?: string }) {
  return (
    <div
      className={`aspect-[4/5] overflow-hidden rounded-2xl border border-border bg-parchment ${className ?? ""}`}
    >
      {photoSrc ? (
        <img
          src={photoSrc}
          alt={alt}
          width={800}
          height={1000}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className="h-full w-full object-cover"
        />
      ) : (
        <div role="img" aria-label={alt} className="flex h-full w-full items-center justify-center text-primary/60">
          <Wine size={56} strokeWidth={1.25} aria-hidden />
        </div>
      )}
    </div>
  );
}
