import bottlePhoto from "./landing-bottle-vina-bosconia.jpg.asset.json";

export function LandingBottlePhoto({ alt, className }: { alt: string; className?: string }) {
  return (
    <div
      className={`aspect-[4/5] overflow-hidden rounded-2xl border border-border bg-parchment ${className ?? ""}`}
    >
        <img
          src={bottlePhoto.url}
          alt={alt}
          width={500}
          height={750}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className="h-full w-full object-cover"
        />
    </div>
  );
}
