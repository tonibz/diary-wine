import { useBlocker, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PastedPhoto } from "@/components/diary/PastedPhoto";
import { ErrorState } from "@/components/ErrorState";
import { StarRating } from "@/components/StarRating";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { canonicalCountry, countryName } from "@/lib/country-name";
import { CURRENCY_OPTIONS, localeCurrency } from "@/lib/currency";
import { dropFromDiary, refreshInDiary } from "@/lib/diary-entries";
import { markFieldsAsUser } from "@/lib/field-provenance";
import { compressImage } from "@/lib/image-compress";
import { hiddenLabel, readLabel, shownLabel } from "@/lib/label-ref";
import { captureClientError } from "@/lib/sentry-browser";
import { recomputeTasteProfileSafely } from "@/lib/taste-profile";
import { errorFields, toError } from "@/lib/to-error";
import { useAsyncData } from "@/lib/use-async-data";
import { cn } from "@/lib/utils";
import { getSignedPhotoUrl } from "@/lib/wine-photo";
import { wineTypeLabel, wineTypeOptions } from "@/lib/wine-type";

const WINE_KEYS = ["name", "producer", "appellation", "region", "country", "wine_type", "grapes"] as const;
type WineKey = (typeof WINE_KEYS)[number];

type Row = {
  id: string;
  photo_url: string | null;
  label_photo: string | null;
  back_photo_url: string | null;
  rating: number | null;
  tasted_on: string;
  place: string | null;
  company: string | null;
  notes: string | null;
  status: "tasted" | "interested";
  price_paid: number | null;
  price_currency: string | null;
  price_context: string | null;
  vintage_row: {
    id: string;
    vintage: number | null;
    alcohol_percent: number | null;
    wine: (Record<Exclude<WineKey, "grapes">, string | null> & { id: string; grapes: string[] | null; created_by: string | null }) | null;
  } | null;
};

const SELECT =
  "id, photo_url, label_photo, back_photo_url, rating, tasted_on, place, company, notes, status, price_paid, price_currency, price_context, vintage_row:wine_vintages(id, vintage, alcohol_percent, wine:wines(id, name, producer, appellation, region, country, wine_type, grapes, created_by))";

const text = (v: string | number | null | undefined) => (v == null ? "" : String(v));

function toForm(row: Row) {
  const wine = row.vintage_row?.wine;
  return {
    rating: row.rating ?? 0,
    tasted_on: row.tasted_on,
    place: text(row.place),
    company: text(row.company),
    notes: text(row.notes),
    price: text(row.price_paid),
    currency: row.price_currency ?? localeCurrency(),
    context: text(row.price_context),
    name: text(wine?.name),
    producer: text(wine?.producer),
    appellation: text(wine?.appellation),
    region: text(wine?.region),
    country: text(wine?.country),
    wine_type: text(wine?.wine_type),
    grapes: wine?.grapes?.join(", ") ?? "",
    vintage: text(row.vintage_row?.vintage),
    alcohol: text(row.vintage_row?.alcohol_percent),
  };
}
type Form = ReturnType<typeof toForm>;

/** Everything about one wine in one form, saved together. */
export function EditWine({ id }: { id: string }) {
  const { t } = useTranslation();
  const { data, error, loading, reload } = useAsyncData(
    "/entry/$id",
    async () => {
      const { data: row, error: readError } = await supabase.from("entries").select(SELECT).eq("id", id).single();
      if (readError) throw readError;
      const entry = row as unknown as Row;
      const [front, back, label] = await Promise.all([
        getSignedPhotoUrl(entry.photo_url),
        getSignedPhotoUrl(entry.back_photo_url),
        getSignedPhotoUrl(entry.label_photo && shownLabel(entry.label_photo)),
      ]);
      return { entry, front, back, label };
    },
    [id],
  );
  if (loading) return <p className="late p-6 text-center text-muted-foreground">{t("common.loading")}</p>;
  if (error || !data) return <ErrorState onRetry={reload} />;
  return <EditForm key={data.entry.id} entry={data.entry} front={data.front} back={data.back} label={data.label} />;
}

function EditForm({ entry, front, back, label }: { entry: Row; front: string | null; back: string | null; label: string | null }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [start, setStart] = useState(() => toForm(entry));
  const [form, setForm] = useState(start);
  const [vintageId, setVintageId] = useState(entry.vintage_row?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [labelRef, setLabelRef] = useState(entry.label_photo);
  const leaving = useRef(false);

  const wine = entry.vintage_row?.wine ?? null;
  const wish = entry.status === "interested";
  const set = (key: keyof Form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const changed = (key: keyof Form) => text(form[key]).trim() !== text(start[key]).trim();
  const dirty = (Object.keys(form) as Array<keyof Form>).some(changed);
  // The catalogue is shared: whoever added a wine may correct it, others can only fill its gaps.
  const mine = !!user && wine?.created_by === user.id;
  const fixed = (key: WineKey | "alcohol") => !mine && start[key] !== "";
  const anyFixed = [...WINE_KEYS, "alcohol" as const].some(fixed);

  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !leaving.current,
    enableBeforeUnload: () => dirty && !leaving.current,
    withResolver: true,
  });

  function goBack() {
    const fromPage = (window.history.state as { fromBook?: boolean } | null)?.fromBook;
    if (fromPage) window.history.back();
    else void navigate({ to: "/entry/$id", params: { id: entry.id }, search: {}, replace: true });
  }

  function failed(e: unknown) {
    captureClientError(toError(e), { route: "/entry/$id", ...errorFields(e) });
    toast.error(t("entry.book.notSaved"));
  }

  /** Name, producer, place, colour and grapes. Only what changed is sent. */
  async function saveWine() {
    if (!wine) return;
    const keys = WINE_KEYS.filter((k) => changed(k) && !fixed(k));
    if (!keys.length) return;
    const patch: Record<string, unknown> = {};
    for (const k of keys) {
      const value = form[k].trim();
      if (k === "grapes") patch[k] = value.split(",").map((g) => g.trim()).filter(Boolean);
      else patch[k] = k === "country" ? canonicalCountry(value) : value || null;
    }
    const { error } = await supabase.from("wines").update(patch as never).eq("id", wine.id);
    if (error) throw error;
    await markFieldsAsUser(wine.id, keys);
  }

  /** Year and alcohol. Another year of the same wine is another row, so the tasting moves to it. */
  async function saveVintage(): Promise<string | null> {
    const row = entry.vintage_row;
    if (!row || !wine) return vintageId;
    const year = form.vintage ? Number(form.vintage) : null;
    const alcohol = form.alcohol ? Number(form.alcohol) : null;
    const newAlcohol = changed("alcohol") && !fixed("alcohol");
    let target = vintageId;
    let created = false;
    if (changed("vintage")) {
      let query = supabase.from("wine_vintages").select("id").eq("wine_id", wine.id);
      query = year == null ? query.is("vintage", null) : query.eq("vintage", year);
      const { data: found, error } = await query.maybeSingle();
      if (error) throw error;
      target = found?.id ?? null;
      if (!target) {
        const { data: made, error: insertError } = await supabase
          .from("wine_vintages")
          .insert({ wine_id: wine.id, vintage: year, alcohol_percent: alcohol })
          .select("id")
          .single();
        if (insertError) throw insertError;
        target = made.id;
        created = true;
      }
    }
    if (newAlcohol && !created && target) {
      const { error } = await supabase.from("wine_vintages").update({ alcohol_percent: alcohol }).eq("id", target);
      if (error) throw error;
    }
    const sources = [changed("vintage") && "vintage", newAlcohol && "alcohol_percent"].filter(Boolean) as string[];
    if (sources.length) await markFieldsAsUser(wine.id, sources);
    return target;
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!dirty) return goBack();
    setBusy(true);
    try {
      await saveWine();
      const target = await saveVintage();
      const { error } = await supabase
        .from("entries")
        .update({
          ...(wish ? {} : { rating: form.rating || null }),
          tasted_on: form.tasted_on,
          place: form.place.trim() || null,
          company: form.company.trim() || null,
          notes: form.notes.trim() || null,
          price_paid: form.price ? Number(form.price) : null,
          price_currency: form.price ? form.currency : null,
          price_context: (form.context || null) as never,
          ...(target ? { wine_vintage_id: target } : {}),
        })
        .eq("id", entry.id);
      if (error) throw error;
      setStart(form);
      setVintageId(target);
      if (user) recomputeTasteProfileSafely(user.id, "/entry/$id");
      if (!wish) await refreshInDiary(entry.id);
      leaving.current = true;
      toast.success(t("entry.toast.updated"));
      goBack();
    } catch (err) {
      // Everything typed stays in the form, so saving again is safe.
      failed(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      const { error } = await supabase.from("entries").delete().eq("id", entry.id);
      if (error) throw error;
      dropFromDiary(entry.id);
      if (user) recomputeTasteProfileSafely(user.id, "/entry/$id");
      leaving.current = true;
      void navigate({ to: wish ? "/wishlist" : "/diary", replace: true });
    } catch (err) {
      failed(err);
      setBusy(false);
    }
  }

  /** The cut-out label or the whole photo on this page. Kept as soon as it is chosen. */
  async function swapPicture() {
    if (!labelRef) return;
    const next = readLabel(labelRef) ? hiddenLabel(labelRef) : shownLabel(labelRef);
    setLabelRef(next);
    const { error } = await supabase.from("entries").update({ label_photo: next }).eq("id", entry.id);
    if (error) {
      setLabelRef(labelRef);
      failed(error);
      return;
    }
    if (!wish) await refreshInDiary(entry.id);
  }
  const cutOut = readLabel(labelRef);

  const wineField = (key: Exclude<WineKey, "wine_type">, props?: { required?: boolean }, hint?: string) =>
    fixed(key) ? (
      <Printed label={t(`add.field.${key}`)}>{key === "country" ? countryName(start.country, t) : start[key]}</Printed>
    ) : (
      <TextField label={t(`add.field.${key}`)} value={form[key]} onChange={set(key)} hint={hint} {...props} />
    );

  return (
    <form onSubmit={(e) => void save(e)} className="px-6 pb-10 pt-2">
      <div className="-mx-3 flex items-center justify-between">
        <button type="button" onClick={goBack} className="h-11 px-3 text-muted-foreground">
          {t("common.cancel")}
        </button>
        <button type="submit" disabled={busy} className="h-11 px-3 font-semibold text-primary disabled:opacity-50">
          {busy ? t("common.saving") : t("common.save")}
        </button>
      </div>

      <div className="mt-3 flex items-center gap-5">
        <div className="w-[92px] flex-none">
          <PastedPhoto id={entry.id} src={front} label={cutOut && label ? { src: label, ratio: cutOut.ratio } : null} alt="" eager />
        </div>
        <div className="min-w-0">
          <h1 className="hand hand-md text-balance text-primary">{t("entry.edit.title")}</h1>
          {label && front && (
            <button type="button" onClick={() => void swapPicture()} className="mt-1 h-11 text-muted-foreground underline underline-offset-4">
              {t(cutOut ? "entry.edit.showPhoto" : "entry.edit.showLabel")}
            </button>
          )}
        </div>
      </div>

      <section className="mt-7 space-y-5">
        {!wish && (
          <div>
            <p className="text-sm text-muted-foreground">{t("add.field.rating")}</p>
            <StarRating value={form.rating} size={24} onChange={(v) => setForm((f) => ({ ...f, rating: v }))} />
          </div>
        )}
        <TextArea label={t(wish ? "add.field.noteWishlist" : "add.field.notes")} value={form.notes} onChange={set("notes")} />
        {!wish && (
          <TextField label={t("add.field.date")} type="date" required value={form.tasted_on} onChange={set("tasted_on")} />
        )}
        <TextField label={t("add.field.place")} value={form.place} onChange={set("place")} />
        {!wish && <TextField label={t("add.field.company")} value={form.company} onChange={set("company")} />}
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <TextField label={t("add.field.price")} type="number" step="any" min="0" inputMode="decimal" value={form.price} onChange={set("price")} />
          <Choice label={t("add.field.currency")} value={form.currency} onChange={set("currency")}>
            {CURRENCY_OPTIONS.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </Choice>
        </div>
        {(form.price !== "" || form.context !== "") && (
          <Choice label={t("entry.edit.boughtAt")} value={form.context} onChange={set("context")}>
            <option value="">{t("entry.edit.notSaid")}</option>
            {["restaurant", "shop", "online", "other"].map((c) => (
              <option key={c} value={c}>{t(`entry.price.${c}`)}</option>
            ))}
          </Choice>
        )}
      </section>

      <section className="mt-10 space-y-5">
        <h2 className="text-lg font-semibold">{t("entry.bottle.title")}</h2>
        {anyFixed && <p className="!mt-1.5 text-sm text-muted-foreground">{t("entry.edit.shared")}</p>}
        {wineField("name", { required: true })}
        {wineField("producer")}
        {wineField("appellation")}
        {wineField("region")}
        {wineField("country")}
        {fixed("wine_type") ? (
          <Printed label={t("add.field.type")}>{wineTypeLabel(start.wine_type)}</Printed>
        ) : (
          <Choice label={t("add.field.type")} value={form.wine_type} onChange={set("wine_type")}>
            <option value="">{t("entry.edit.notSaid")}</option>
            {wineTypeOptions().map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Choice>
        )}
        {wineField("grapes", undefined, t("entry.edit.commas"))}
        <div className="grid grid-cols-2 items-start gap-3">
          <TextField label={t("add.field.vintage")} type="number" inputMode="numeric" min="1700" max={new Date().getFullYear() + 1} value={form.vintage} onChange={set("vintage")} />
          {fixed("alcohol") ? (
            <Printed label={t("add.field.alcohol")}>{start.alcohol}</Printed>
          ) : (
            <TextField label={t("add.field.alcohol")} type="number" step="any" min="0" max="100" inputMode="decimal" value={form.alcohol} onChange={set("alcohol")} />
          )}
        </div>
      </section>

      <BackLabel entryId={entry.id} initial={back} />

      <button type="submit" disabled={busy} className="btn-ink mt-10 w-full disabled:opacity-50">
        {busy ? t("common.saving") : t("common.save")}
      </button>
      <button type="button" disabled={busy} onClick={() => setAskDelete(true)} className="mt-3 h-11 w-full text-destructive">
        {t("entry.edit.delete")}
      </button>

      <Ask
        open={askDelete}
        title={t("entry.edit.deleteTitle")}
        body={t("entry.edit.deleteBody")}
        yes={t("common.delete")}
        no={t("entry.edit.deleteNo")}
        onYes={() => void remove()}
        onNo={() => setAskDelete(false)}
      />
      <Ask
        open={blocker.status === "blocked"}
        title={t("entry.edit.leaveTitle")}
        body={t("entry.edit.leaveBody")}
        yes={t("entry.edit.leaveYes")}
        no={t("entry.edit.leaveNo")}
        onYes={() => blocker.proceed?.()}
        onNo={() => blocker.reset?.()}
      />
    </form>
  );
}

/** The back label is kept as soon as it is chosen, like any other photo. */
function BackLabel({ entryId, initial }: { entryId: string; initial: string | null }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setSrc(initial), [initial]);

  async function run(job: () => Promise<void>, message: string) {
    setBusy(true);
    try {
      await job();
    } catch (e) {
      captureClientError(toError(e), { route: "/entry/$id", ...errorFields(e) });
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  const add = (file: File) =>
    run(async () => {
      if (!user) throw new Error("Not signed in");
      const path = `${user.id}/${crypto.randomUUID()}.jpg`;
      const up = await supabase.storage
        .from("wine-photos")
        .upload(path, await compressImage(file), { contentType: "image/jpeg" });
      if (up.error) throw up.error;
      const { error } = await supabase.from("entries").update({ back_photo_url: path }).eq("id", entryId);
      if (error) throw error;
      setSrc(await getSignedPhotoUrl(path));
      toast.success(t("entry.backLabel.added"));
    }, t("entry.toast.uploadFailed"));

  const clear = () =>
    run(async () => {
      const { error } = await supabase.from("entries").update({ back_photo_url: null }).eq("id", entryId);
      if (error) throw error;
      setSrc(null);
    }, t("entry.book.notSaved"));

  const picker = (ref: typeof camera, capture?: "environment") => (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      capture={capture}
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void add(file);
      }}
    />
  );

  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">{t("entry.backLabel.title")}</h2>
      {src ? (
        <>
          <img src={src} alt={t("entry.backLabel.alt")} className="mt-3 w-full border-[7px] border-white shadow-pasted" />
          <button type="button" disabled={busy} onClick={() => void clear()} className="mt-2 h-11 text-muted-foreground underline underline-offset-4">
            {t("entry.edit.removeBack")}
          </button>
        </>
      ) : busy ? (
        <p className="mt-3 text-muted-foreground">{t("common.oneMoment")}</p>
      ) : (
        <div className="mt-1 flex flex-wrap gap-x-6">
          <button type="button" onClick={() => camera.current?.click()} className="h-11 font-medium underline underline-offset-4">
            {t("entry.backLabel.takePhoto")}
          </button>
          <button type="button" onClick={() => library.current?.click()} className="h-11 font-medium underline underline-offset-4">
            {t("entry.backLabel.chooseFromLibrary")}
          </button>
        </div>
      )}
      {picker(camera, "environment")}
      {picker(library)}
    </section>
  );
}

const box = "h-11 w-full rounded-[3px] border border-input bg-background px-3 text-base";

function Labelled({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm text-muted-foreground">{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="mt-1 text-[13px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function TextField({ label, hint, value, onChange, ...props }: { label: string; hint?: string; value: string; onChange: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const id = useId();
  return (
    <Labelled id={id} label={label} hint={hint}>
      <Input id={id} aria-describedby={hint ? `${id}-hint` : undefined} value={value} onChange={(e) => onChange(e.target.value)} className={box} {...props} />
    </Labelled>
  );
}

function TextArea({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Labelled id={id} label={label}>
      <Textarea id={id} rows={4} value={value} onChange={(e) => onChange(e.target.value)} className={cn(box, "h-auto py-2")} />
    </Labelled>
  );
}

function Choice({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  const id = useId();
  return (
    <Labelled id={id} label={label}>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={box}>{children}</select>
    </Labelled>
  );
}

/** A detail that can be read here but not changed. */
function Printed({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-0.5 break-words font-medium">{children}</p>
    </div>
  );
}

function Ask({ open, title, body, yes, no, onYes, onNo }: { open: boolean; title: string; body: string; yes: string; no: string; onYes: () => void; onNo: () => void }) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o) onNo(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="hand hand-sm text-primary">{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{no}</AlertDialogCancel>
          <AlertDialogAction onClick={onYes}>{yes}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
