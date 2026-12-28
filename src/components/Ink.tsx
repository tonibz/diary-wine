import { cn } from "@/lib/utils";

/** Pen marks drawn with strokes, so they take the colour of the text around them. */
const pen = {
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

/** A circle drawn around something. Stretches to the box it is given. */
export function Loop({ className }: { className?: string }) {
  return (
    <svg {...pen} viewBox="0 0 340 96" preserveAspectRatio="none" strokeWidth="2" className={cn("pointer-events-none absolute", className)}>
      <path vectorEffect="non-scaling-stroke" d="M78 16C150 4 262 3 310 24 352 44 332 78 240 88 150 96 54 94 18 70-6 48 12 24 82 12 136 4 192 4 236 8" />
    </svg>
  );
}

/** A box to tick, with the tick when it is done. */
export function TickBox({ done }: { done: boolean }) {
  return (
    <svg {...pen} viewBox="0 0 44 44" width="44" height="44" strokeWidth="2">
      <path d="M11.500 11.500C17 9 27 8.500 33 10 36 11.500 35 17 34 22 35 27 36 31 34 35 29 37 24 33.500 19 35 15 36.500 11 37 10 34 9.500 29 12 24 11 18 11 15 10.500 12 10.500 9" />
      {done && <path className="text-primary" stroke="currentColor" strokeWidth="3.200" d="M13 21C15 25 16.500 28 18.500 31 23 21 30 12 40 4" />}
    </svg>
  );
}

/** A large glass filled to `level`, from 0 to 1. */
export function BigGlass({ level, width = 74 }: { level: number; width?: number }) {
  // The bowl runs from y 134 at the bottom to y 31 at the brim; everything above `top` is cut off.
  const top = 134 - Math.max(0, Math.min(1, level)) * 103;
  return (
    <svg {...pen} viewBox="0 0 160 262" width={width} height={Math.round(width * 1.64)} strokeWidth="2.600" className="max-w-full">
      {level > 0 && (
        <svg y={top} width="160" height={262 - top} viewBox={`0 ${top} 160 ${262 - top}`}>
          <path
            fill="currentColor"
            stroke="none"
            className="text-primary"
            d="M24 30 24 50C22 62 23 82 28 99 35 114 50 128 78 134 105 128 120 113 128 98 134 80 133 60 132 45L130 28Z"
          />
        </svg>
      )}
      <path d="M26 28C50 18 110 18 132 27 112 39 48 40 26 28ZM25 29C19 58 20 84 31 104 43 124 60 134 79 134 104 132 120 118 128 98 137 74 135 48 131 28M79 135C83 165 76 205 79 241M36 246C60 236 104 237 122 246 104 256 58 257 36 246Z" />
    </svg>
  );
}
