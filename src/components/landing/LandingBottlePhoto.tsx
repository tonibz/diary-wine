import illustration from "./field-journal-bottle.asset.json";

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
      className={`aspect-[4/5] overflow-hidden rounded-sm border border-border bg-parchment ${className ?? ""}`}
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
        <img
          src={illustration.url}
          alt=""
          aria-hidden="true"
          width={1152}
          height={1440}
          loading="eager"
          fetchPriority="high"
          className="h-full w-full object-cover"
        />
      )}
    </div>
  );
}
