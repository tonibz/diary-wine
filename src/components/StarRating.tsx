import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export const BOWL =
  "M1.7 4.6 10.3 4.3C10.2 7.3 8.5 9.1 6 9.2 3.6 9 1.9 7.5 1.7 4.6Z";
export const LINES =
  "M2.2 1.2C1 5.5 2.2 9.1 6 9.3 9.8 9.1 11 5.4 9.7 1.1M6 9.3 5.9 15.5M3 15.7 9.2 15.5";

function Glass({ full, width }: { full: boolean; width: number }) {
  return (
    <svg
      width={width}
      height={Math.round(width * 1.42)}
      viewBox="0 0 12 17"
      fill="none"
      stroke="currentColor"
      strokeWidth={width < 16 ? 1.1 : 0.8}
      strokeLinecap="round"
      aria-hidden="true"
    >
      {full && <path d={BOWL} fill="currentColor" stroke="none" />}
      <path d={LINES} />
    </svg>
  );
}

/**
 * The 1 to 5 rating, drawn as wine glasses. Read-only it is one labelled
 * image; with onChange each glass is a 44px button, and tapping the current
 * rating clears it.
 */
export function StarRating({
  value,
  onChange,
  size = 20,
}: {
  value: number;
  onChange?: (v: number) => void;
  size?: number;
}) {
  const { t } = useTranslation();
  const glasses = [1, 2, 3, 4, 5];
  if (!onChange) {
    return (
      <div
        role="img"
        aria-label={value ? t("entry.ratingOutOf", { count: value }) : t("entry.notRated")}
        className="flex items-center text-primary"
        style={{ gap: size < 16 ? 3 : 6 }}
      >
        {glasses.map((n) => (
          <Glass key={n} full={n <= value} width={size < 16 ? size - 2 : size} />
        ))}
      </div>
    );
  }
  return (
    <div className="-ml-2.5 flex items-center text-primary">
      {glasses.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n === value ? 0 : n)}
          aria-pressed={n === value}
          aria-label={t("entry.starsCount", { count: n })}
          className={cn("grid h-12 w-11 place-items-center transition-transform active:scale-95")}
        >
          <Glass full={n <= value} width={Math.max(size, 22)} />
        </button>
      ))}
    </div>
  );
}
