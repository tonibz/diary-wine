import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { wineSubtitle, type DiaryEntry } from "@/lib/diary-entries";
import { captureClientError } from "@/lib/sentry-browser";
import { sharePicture } from "@/lib/share-picture";
import { toError } from "@/lib/to-error";
import { drawWineCard } from "@/lib/year-card";

/** One wine as a picture to send. Only the wine and the glasses: never the notes, the place or the company. */
export function ShareWine({ entry, name }: { entry: DiaryEntry; name: string }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const made = useRef<{ key: string; file: File } | null>(null);

  async function share() {
    setBusy(true);
    try {
      const key = [entry.id, entry.rating, entry.label_photo].join();
      if (made.current?.key !== key) {
        const blob = await drawWineCard(entry, name, wineSubtitle(entry));
        made.current = { key, file: new File([blob], "wine-diary.jpg", { type: "image/jpeg" }) };
      }
      if ((await sharePicture(made.current.file)) === "again") toast(t("entry.book.shareReady"));
    } catch (e) {
      captureClientError(toError(e), { area: "wine-card" });
      toast.error(t("entry.book.notShared"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void share()}
      disabled={busy}
      aria-label={t("entry.book.shareWine", { name })}
      className="-mr-2 h-11 flex-none px-2 font-medium underline underline-offset-4 disabled:opacity-50"
    >
      {t("year.share")}
    </button>
  );
}
