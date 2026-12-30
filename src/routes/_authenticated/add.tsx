import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { canonicalCountry, countryName } from "@/lib/country-name";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { recogniseLabel, type RecognitionData } from "@/lib/recognise.functions";
import { compareLabels } from "@/lib/compare-labels.functions";
import {
  candidateLabelPath,
  compareLabelsVisually,
  type CompareFn,
  type VisualVerdict,
} from "@/lib/label-compare";
import { getSignedPhotoUrls, isStoragePath } from "@/lib/wine-photo";
import { compressImage } from "@/lib/image-compress";
import { readPhotoMeta, reverseGeocode } from "@/lib/photo-meta";
import { recomputeTasteProfileSafely } from "@/lib/taste-profile";
import { getSignedPhotoUrl } from "@/lib/wine-photo";
import { localeCurrency, CURRENCY_OPTIONS } from "@/lib/currency";
import {
  findBestMatch,
  findOrCreateVintage,
  fillEmptyWineFields,
  hasTastedWine,
  logAlias,
  logDecision,
  type MatchDecision,
  type WineCandidate,
  type WineDraft,
} from "@/lib/wine-match";
import {
  buildFieldSources,
  rowDataSource,
  diffCorrections,
  valuesEquivalent,
  mergeFieldSources,
} from "@/lib/field-provenance";
import {
  checkAgainstReference,
  recordUserResolution,
  type ReferenceOutcome,
} from "@/lib/appellation-check";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { StarRating } from "@/components/StarRating";
import { InkChoice } from "@/components/PageTabs";
import { PastedPhoto } from "@/components/diary/PastedPhoto";
import { formatDate } from "@/lib/format";
import { toast } from "sonner";
import { Camera, X, Loader2, Info, ImagePlus, Images } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { withTimeout } from "@/lib/with-timeout";
import { useTranslation } from "react-i18next";
import { wineTypeLabel, wineTypeOptions } from "@/lib/wine-type";
import { i18next } from "@/i18n";
import type { LabelPairInput } from "@/lib/label-similarity";
import { guessedFields, isDoubtful, isUsable } from "@/lib/label-doubt";
import { isPossibleYear } from "@/lib/wine-year";
import { takeHeldPhoto } from "@/lib/held-photo";
import { pasteLabelLater } from "@/lib/label-photo";
import { lastTasting, type LastTasting } from "@/lib/last-tasting";
import { useAuth } from "@/lib/auth-context";
import { isQuotaBlock, quotaMessageKey } from "@/lib/ai-quota";
import { clearAddDraft, readAddDraft, writeAddDraft, type AddDraft } from "@/lib/add-draft";
import { captureClientError } from "@/lib/sentry-browser";
import { errorFields, toError } from "@/lib/to-error";

export const Route = createFileRoute("/_authenticated/add")({
  head: () => ({ meta: [{ title: `${i18next.t("add.title")} — Wine Diary` }, { name: "description", content: i18next.t("add.title") }] }),
  // "Add a wine to try" opens with that choice already made.
  validateSearch: (s: Record<string, unknown>): { later?: true } => (s.later ? { later: true } : {}),
  component: AddPage,
});

type BottleForm = {
  name: string;
  producer: string;
  appellation: string;
  region: string;
  country: string;
  vintage: string;
  wine_type: string;
  grapes: string[];
  alcohol_percent: string;
};

const emptyBottle: BottleForm = {
  name: "", producer: "", appellation: "", region: "", country: "",
  vintage: "", wine_type: "", grapes: [], alcohol_percent: "",
};

function AddPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { later } = Route.useSearch();
  const recognise = useServerFn(recogniseLabel);
  const compare = useServerFn(compareLabels) as unknown as CompareFn;
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const backCameraRef = useRef<HTMLInputElement>(null);
  const backLibraryRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const [nameInvalid, setNameInvalid] = useState(false);

  const [photoDisplayUrl, setPhotoDisplayUrl] = useState<string | null>(null);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [backPhotoDisplayUrl, setBackPhotoDisplayUrl] = useState<string | null>(null);
  const [backPhotoPath, setBackPhotoPath] = useState<string | null>(null);
  const [recognising, setRecognising] = useState(false);
  const [bottle, setBottle] = useState<BottleForm>(emptyBottle);
  const [dataSource, setDataSource] = useState<"label" | "inferred" | "user">("user");
  const [inferredFields, setInferredFields] = useState<string[]>([]);
  const [recognitionId, setRecognitionId] = useState<string | null>(null);
  const [modelData, setModelData] = useState<RecognitionData | null>(null);
  const [status, setStatus] = useState<"tasted" | "interested">(later ? "interested" : "tasted");
  // The full form: opened by hand, or when a label could not be read.
  const [formOpen, setFormOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [tastedOn, setTastedOn] = useState(format(new Date(), "yyyy-MM-dd"));
  const [tastedFromPhoto, setTastedFromPhoto] = useState(false);
  const [place, setPlace] = useState("");
  const [placeFromPhoto, setPlaceFromPhoto] = useState(false);
  const [company, setCompany] = useState("");
  const [notes, setNotes] = useState("");
  const [pricePaid, setPricePaid] = useState("");
  const [priceCurrency, setPriceCurrency] = useState(localeCurrency());
  const [priceContext, setPriceContext] = useState("");
  const [grapeInput, setGrapeInput] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [refCheck, setRefCheck] = useState<ReferenceOutcome | null>(null);
  const [referenceValues, setReferenceValues] = useState<Record<string, unknown>>({});
  const [mergePrompt, setMergePrompt] = useState<{
    candidate: WineCandidate;
    draft: WineDraft;
    /** the visual check's verdict, when it ran but was not confident enough */
    visual: VisualVerdict | null;
    candidatePhotoUrl: string | null;
    newPhotoUrl: string | null;
    shadow: LabelPairInput | null;
  } | null>(null);

  const tasted = status === "tasted";

  /* ---- unsaved form, kept in this browser per user ---- */
  const currentDraft = (): AddDraft => ({
    bottle,
    photoPath,
    backPhotoPath,
    recognitionId,
    modelData,
    inferredFields,
    dataSource,
    referenceValues,
    status,
    rating,
    tastedOn,
    tastedFromPhoto,
    place,
    placeFromPhoto,
    company,
    notes,
    pricePaid,
    priceCurrency,
    priceContext,
  });
  const latestDraft = useRef<AddDraft | null>(null);
  latestDraft.current = currentDraft();
  const draftReady = useRef(false);
  /** true once the wine is saved: nothing may write the draft back after that */
  const draftClosed = useRef(false);
  const [draftLoaded, setDraftLoaded] = useState(false);

  function startOver() {
    if (uid) clearAddDraft(window.localStorage, uid);
    setPhotoDisplayUrl(null);
    setPhotoPath(null);
    setBackPhotoDisplayUrl(null);
    setBackPhotoPath(null);
    setBottle(emptyBottle);
    setDataSource("user");
    setInferredFields([]);
    setRecognitionId(null);
    setModelData(null);
    setStatus("tasted");
    setRating(0);
    setTastedOn(format(new Date(), "yyyy-MM-dd"));
    setTastedFromPhoto(false);
    setPlace("");
    setPlaceFromPhoto(false);
    setCompany("");
    setNotes("");
    setPricePaid("");
    setPriceCurrency(localeCurrency());
    setPriceContext("");
    setGrapeInput("");
    setRefCheck(null);
    setReferenceValues({});
    setNameInvalid(false);
    setFormOpen(false);
  }

  // Restore on return. Photos are signed again from their paths: a signed URL
  // is never stored.
  useEffect(() => {
    if (!uid || draftReady.current) return;
    draftReady.current = true;
    let alive = true;
    const kept = readAddDraft(window.localStorage, uid);
    if (kept) {
      setBottle({ ...emptyBottle, ...kept.bottle });
      setPhotoPath(kept.photoPath);
      setBackPhotoPath(kept.backPhotoPath);
      setRecognitionId(kept.recognitionId);
      setModelData((kept.modelData as RecognitionData | null) ?? null);
      setInferredFields(kept.inferredFields ?? []);
      setDataSource(kept.dataSource ?? "user");
      setReferenceValues(kept.referenceValues ?? {});
      setStatus(kept.status === "interested" ? "interested" : "tasted");
      setRating(kept.rating ?? 0);
      if (kept.tastedOn) setTastedOn(kept.tastedOn);
      setTastedFromPhoto(!!kept.tastedFromPhoto);
      setPlace(kept.place ?? "");
      setPlaceFromPhoto(!!kept.placeFromPhoto);
      setCompany(kept.company ?? "");
      setNotes(kept.notes ?? "");
      setPricePaid(kept.pricePaid ?? "");
      if (kept.priceCurrency) setPriceCurrency(kept.priceCurrency);
      setPriceContext(kept.priceContext ?? "");
      toast(t("add.draft.restored"), {
        duration: 10_000,
        action: { label: t("add.draft.startOver"), onClick: startOver },
      });
      if (kept.photoPath || kept.backPhotoPath) {
        withTimeout(getSignedPhotoUrls([kept.photoPath, kept.backPhotoPath]), 15_000)
          .then(([front, back]) => {
            if (!alive) return;
            setPhotoDisplayUrl(front ?? null);
            setBackPhotoDisplayUrl(back ?? null);
          })
          .catch((e: unknown) => {
            // The wine is still restored; only the preview is missing.
            captureClientError(toError(e), { area: "add.draft.sign", ...errorFields(e) });
          });
      }
    }
    setDraftLoaded(true);
    return () => {
      alive = false;
    };
  }, [uid]);

  // Taken on the diary's first page: read it straight away.
  useEffect(() => {
    if (!uid || !draftLoaded) return;
    const photo = takeHeldPhoto();
    if (photo) void onPhoto(photo);
  }, [uid, draftLoaded]);

  // Keep it, debounced, on every change.
  useEffect(() => {
    if (!uid || !draftLoaded || draftClosed.current) return;
    const id = window.setTimeout(() => {
      if (!draftClosed.current && latestDraft.current) {
        writeAddDraft(window.localStorage, uid, latestDraft.current);
      }
    }, 500);
    return () => window.clearTimeout(id);
  }, [
    uid, draftLoaded, bottle, photoPath, backPhotoPath, recognitionId, modelData, inferredFields,
    dataSource, referenceValues, status, rating, tastedOn, tastedFromPhoto, place, placeFromPhoto,
    company, notes, pricePaid, priceCurrency, priceContext,
  ]);

  // Leaving inside the debounce window must not lose the last keystrokes.
  useEffect(() => {
    if (!uid) return;
    return () => {
      if (draftReady.current && !draftClosed.current && latestDraft.current) {
        writeAddDraft(window.localStorage, uid, latestDraft.current);
      }
    };
  }, [uid]);

  function focusName() {
    const el = nameRef.current;
    if (!el) {
      // The form is closed: open it, then come back once the field exists.
      setFormOpen(true);
      window.setTimeout(() => nameRef.current?.focus(), 60);
      return;
    }
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
  }

  const disagreement = (field: "wine_type" | "country") =>
    refCheck?.disagreements.find((d) => d.field === field) ?? null;

  /** Check the model's inferences against the appellations reference table. */
  async function runReferenceCheck(recId: string | null, data: RecognitionData) {
    try {
      const outcome = await checkAgainstReference(
        recId,
        {
          country: data.country,
          region: data.region,
          wine_type: data.wine_type,
          grapes: data.grapes ?? [],
        },
        data.appellation,
      );
      if (!outcome) return;
      setRefCheck(outcome);
      if (Object.keys(outcome.fills).length) {
        setReferenceValues((prev) => ({ ...prev, ...outcome.fills }));
        // Fill gaps only — never override what the model or the user provided.
        setBottle((b) => ({
          ...b,
          country: b.country || outcome.fills.country || "",
          region: b.region || outcome.fills.region || "",
          wine_type: b.wine_type || outcome.fills.wine_type || "",
        }));
      }
    } catch (e) {
      console.error("appellation reference check failed", e);
    }
  }


  const bottleFieldsFilled = [
    bottle.name, bottle.producer, bottle.appellation, bottle.region, bottle.country,
    bottle.vintage, bottle.wine_type, bottle.grapes.length ? "g" : "", bottle.alcohol_percent,
  ].filter(Boolean).length;

  async function prefillFromMeta(file: File) {
    // CRITICAL: read EXIF from the ORIGINAL file, before compression re-encodes it.
    const meta = await readPhotoMeta(file);
    if (meta.takenAt) {
      setTastedOn(format(meta.takenAt, "yyyy-MM-dd"));
      setTastedFromPhoto(true);
    }
    if (meta.gps) {
      // Only reverse-geocode if the user opted in.
      const { data: userRes } = await supabase.auth.getUser();
      if (userRes.user) {
        const { data: p } = await supabase
          .from("profiles")
          .select("gps_lookup_enabled")
          .eq("id", userRes.user.id)
          .maybeSingle();
        if (p?.gps_lookup_enabled) {
          const name = await reverseGeocode(meta.gps.lat, meta.gps.lon);
          if (name) {
            setPlace(name);
            setPlaceFromPhoto(true);
          }
        }
      }
    }
  }

  async function onPhoto(file: File) {
    try {
      setFormOpen(false);
      setRecognising(true);
      // 1. EXIF first, on the original file
      prefillFromMeta(file).catch(() => {});
      // 2. Then compress + upload
      const compressed = await compressImage(file);
      const { data: userRes } = await supabase.auth.getUser();
      const uid = userRes.user!.id;
      const path = `${uid}/${crypto.randomUUID()}.jpg`;
      const up = await withTimeout(
        supabase.storage.from("wine-photos").upload(path, compressed, { contentType: "image/jpeg" }),
        60_000,
        t("add.toast.uploadFailed"),
      );
      if (up.error) throw up.error;
      setPhotoPath(path);
      setPhotoDisplayUrl(await getSignedPhotoUrl(path));

      const result = await withTimeout(
        recognise({ data: { photoPath: path, backPhotoPath: backPhotoPath } }),
        120_000,
        t("add.toast.readTimeout"),
      );
      if (result.recognition_id) setRecognitionId(result.recognition_id);
      // Over today's limit: say so plainly. The photo is kept and the form works by hand.
      if (!result.ok && isQuotaBlock(result.code)) {
        toast.error(t(quotaMessageKey(result.code, "label") ?? "quota.global"));
        setDataSource("user");
        return;
      }
      if (result.ok && isUsable(result.data)) {
        setModelData(result.data);
        setBottle({
          name: result.data.name ?? "",
          producer: result.data.producer ?? "",
          appellation: result.data.appellation ?? "",
          region: result.data.region ?? "",
          country: result.data.country ?? "",
          vintage: result.data.vintage ? String(result.data.vintage) : "",
          wine_type: result.data.wine_type ?? "",
          grapes: result.data.grapes ?? [],
          alcohol_percent: result.data.alcohol_percent ? String(result.data.alcohol_percent) : "",
        });
        setInferredFields(guessedFields(result.data));
        setDataSource(guessedFields(result.data).length ? "inferred" : "label");
        await runReferenceCheck(result.recognition_id ?? null, result.data);
      } else {
        toast(t("add.toast.couldntRead"));
        setDataSource("user");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("add.toast.uploadFailed"));
    } finally {
      setRecognising(false);
    }
  }

  async function onBackPhoto(file: File) {
    try {
      setRecognising(true);
      const compressed = await compressImage(file);
      const { data: userRes } = await supabase.auth.getUser();
      const uid = userRes.user!.id;
      const path = `${uid}/${crypto.randomUUID()}.jpg`;
      const up = await withTimeout(
        supabase.storage.from("wine-photos").upload(path, compressed, { contentType: "image/jpeg" }),
        60_000,
        t("add.toast.uploadFailed"),
      );
      if (up.error) throw up.error;
      setBackPhotoPath(path);
      setBackPhotoDisplayUrl(await getSignedPhotoUrl(path));

      // If we already have a front photo, re-run recognition with both.
      if (photoPath) {
        const result = await withTimeout(
          recognise({ data: { photoPath, backPhotoPath: path } }),
          120_000,
          t("add.toast.readTimeout"),
        );
        if (result.recognition_id) setRecognitionId(result.recognition_id);
        if (!result.ok && isQuotaBlock(result.code)) {
          toast.error(t(quotaMessageKey(result.code, "label") ?? "quota.global"));
          return;
        }
        if (result.ok && isUsable(result.data)) {
          setModelData(result.data);
          setBottle((b) => ({
            name: b.name || result.data.name || "",
            producer: b.producer || result.data.producer || "",
            appellation: b.appellation || result.data.appellation || "",
            region: b.region || result.data.region || "",
            country: b.country || result.data.country || "",
            vintage: b.vintage || (result.data.vintage ? String(result.data.vintage) : ""),
            wine_type: b.wine_type || result.data.wine_type || "",
            grapes: b.grapes.length ? b.grapes : (result.data.grapes ?? []),
            alcohol_percent:
              b.alcohol_percent ||
              (result.data.alcohol_percent ? String(result.data.alcohol_percent) : ""),
          }));
          setInferredFields(guessedFields(result.data));
          setDataSource(guessedFields(result.data).length ? "inferred" : "label");
          await runReferenceCheck(result.recognition_id ?? null, result.data);
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("add.toast.uploadFailed"));
    } finally {
      setRecognising(false);
    }
  }


  function addGrape() {
    const g = grapeInput.trim();
    if (!g) return;
    if (!bottle.grapes.includes(g)) setBottle({ ...bottle, grapes: [...bottle.grapes, g] });
    setGrapeInput("");
  }

  function buildDraft(): WineDraft {
    const userValues: Record<string, unknown> = {
      name: bottle.name.trim(),
      producer: bottle.producer.trim(),
      appellation: bottle.appellation.trim(),
      region: bottle.region.trim(),
      country: canonicalCountry(bottle.country) ?? "",
      vintage: bottle.vintage ? Number(bottle.vintage) : null,
      wine_type: bottle.wine_type,
      grapes: bottle.grapes,
      alcohol_percent: bottle.alcohol_percent ? Number(bottle.alcohol_percent) : null,
    };
    const sources = buildFieldSources(
      modelData as unknown as Record<string, unknown> | null,
      userValues,
      inferredFields,
      referenceValues,
    );
    return {
      name: bottle.name.trim(),
      producer: bottle.producer.trim() || null,
      appellation: bottle.appellation.trim() || null,
      classification: (modelData?.classification ?? null) || null,
      region: bottle.region.trim() || null,
      country: canonicalCountry(bottle.country),
      wine_type: bottle.wine_type || null,
      grapes: bottle.grapes,
      // The label photo identifies the wine, so it goes on the catalogue row.
      // It is only ever displayed where a duplicate has to be decided.
      label_image_url: isStoragePath(photoPath) ? photoPath : null,
      data_source: rowDataSource(sources),
      field_sources: sources,
      vintage: bottle.vintage ? Number(bottle.vintage) : null,
      alcohol_percent: bottle.alcohol_percent ? Number(bottle.alcohol_percent) : null,
    };
  }

  async function insertNewWine(draft: WineDraft, uid: string): Promise<string> {
    const { data: wine, error } = await supabase
      .from("wines")
      .insert({
        name: draft.name,
        producer: draft.producer,
        appellation: draft.appellation,
        classification: draft.classification,
        region: draft.region,
        country: draft.country,
        wine_type: draft.wine_type as never,
        grapes: draft.grapes,
        label_image_url: draft.label_image_url,
        data_source: draft.data_source as never,
        field_sources: draft.field_sources as never,
        created_by: uid,
      })
      .select("id")
      .single();
    if (error) throw error;
    return wine.id;
  }

  /** Joined to a wine somebody else added, whose page will not say what this person just confirmed. */
  async function showsOthersDetails(wineId: string, draft: WineDraft, uid: string): Promise<boolean> {
    const { data, error } = await supabase
      .from("wines")
      .select("name, producer, appellation, region, country, wine_type, grapes, created_by")
      .eq("id", wineId)
      .single();
    if (error) throw error;
    if (data.created_by === uid) return false;
    return (["name", "producer", "appellation", "region", "country", "wine_type", "grapes"] as const).some(
      (f) => !valuesEquivalent(data[f], draft[f]),
    );
  }

  async function finalizeSave(
    wineId: string,
    draft: WineDraft,
    uid: string,
    decision: MatchDecision,
    candidate: WineCandidate | null,
    visual?: VisualVerdict | null,
    shadow?: LabelPairInput | null,
  ) {
    // The alias log, the decision log and the vintage row do not depend on each
    // other, so they run together. A failed log goes to Sentry and never blocks
    // the save; a failed vintage does, because the entry hangs from it.
    const quietly = (area: string) => (e: unknown) => {
      captureClientError(toError(e), { area, ...errorFields(e) });
      return null;
    };
    // Matched to a wine this user has already tasted? Only changes the wording
    // of the success message, so a failed check just means the usual message.
    const mergedIntoExisting = !!candidate && candidate.id === wineId;
    const [, , vintageId, hadBefore, fromOthers] = await Promise.all([
      logAlias(wineId, draft.name, draft.producer, draft.data_source, uid).catch(
        quietly("add.logAlias"),
      ),
      logDecision(
        uid,
        draft.name,
        draft.producer,
        draft.vintage,
        { id: candidate?.id ?? null, score: candidate?.score ?? null },
        decision,
        visual
          ? {
              same_wine: visual.comparison.same_wine,
              confidence: visual.comparison.confidence,
              reason: visual.comparison.reason,
            }
          : null,
        shadow,
      ).catch(quietly("add.logDecision")),
      findOrCreateVintage(wineId, draft.vintage, draft.alcohol_percent),
      tasted && mergedIntoExisting
        ? withTimeout(hasTastedWine(wineId, uid), 10_000).catch(quietly("add.hadBefore"))
        : Promise.resolve(false),
      mergedIntoExisting
        ? withTimeout(showsOthersDetails(wineId, draft, uid), 10_000).catch(quietly("add.fromOthers"))
        : Promise.resolve(false),
    ]);

    // Create entry
    const { data: entry, error: entryErr } = await supabase.from("entries").insert({
      user_id: uid,
      wine_vintage_id: vintageId,
      status,
      photo_url: photoPath, // storage path
      back_photo_url: backPhotoPath,
      rating: tasted ? rating || null : null,
      tasted_on: tasted ? tastedOn : format(new Date(), "yyyy-MM-dd"),
      place: tasted ? place.trim() || null : null,
      company: tasted ? company.trim() || null : null,
      notes: notes.trim() || null,
      price_paid: pricePaid ? Number(pricePaid) : null,
      price_currency: pricePaid ? priceCurrency : null,
      price_context: (priceContext || null) as never,
    }).select("id").single();
    if (entryErr) throw entryErr;

    // Saved: the kept form has done its job.
    draftClosed.current = true;
    clearAddDraft(window.localStorage, uid);
    pasteLabelLater(entry.id, photoPath, modelData?.label_outline);

    if (recognitionId && modelData) {
      const m = modelData as unknown as Record<string, unknown>;
      // Only genuine differences count: a model null against an empty array is not a correction.
      const diffs = diffCorrections([
        ["name", m.name, draft.name],
        ["producer", m.producer, draft.producer],
        ["appellation", m.appellation, draft.appellation],
        ["region", m.region, draft.region],
        ["country", m.country, draft.country],
        ["vintage", m.vintage, draft.vintage],
        ["wine_type", m.wine_type, draft.wine_type],
        ["grapes", m.grapes, draft.grapes],
        ["alcohol_percent", m.alcohol_percent, draft.alcohol_percent],
      ]);
      await supabase.from("recognitions")
        .update({
          entry_id: entry.id,
          corrected_fields: diffs as never,
        })
        .eq("id", recognitionId);
    }

    // The user's own choice on a disputed field is the most valuable signal we have.
    if (recognitionId && refCheck?.disagreements.length) {
      for (const d of refCheck.disagreements) {
        const value = d.field === "wine_type" ? draft.wine_type : draft.country;
        await recordUserResolution(recognitionId, d.field, value ?? null);
      }
    }



    // The wine is saved: the message is success, whatever the profile recompute does.
    toast.success(
      !tasted
        ? t("add.toast.savedWishlist")
        : hadBefore
          ? t("add.toast.hadBefore")
          : t("add.toast.savedDiary"),
      fromOthers ? { description: t("add.toast.fromOthers"), duration: 9_000 } : undefined,
    );
    if (tasted) recomputeTasteProfileSafely(uid, "/add");
    navigate({ to: "/entry/$id", params: { id: entry.id } });
  }

  async function onSave() {
    if (draftClosed.current || savingRef.current) return;
    if (!bottle.name.trim()) {
      toast.error(t("add.toast.nameRequired"));
      setNameInvalid(true);
      focusName();
      return;
    }
    if (!isPossibleYear(bottle.vintage)) {
      toast.error(t("add.toast.oddYear", { year: bottle.vintage }));
      setFormOpen(true);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const { data: userRes } = await supabase.auth.getUser();
      const uid = userRes.user!.id;
      const draft = buildDraft();

      // Matching is wine-level now: the year no longer splits a wine in two.
      const candidate = await findBestMatch(draft.name, draft.producer);

      if (candidate && candidate.score >= 0.85) {
        await fillEmptyWineFields(candidate.id, draft);
        await mergeFieldSources(candidate.id, draft.field_sources, { onlyMissing: true });
        await finalizeSave(candidate.id, draft, uid, "auto_merge", candidate);
        return;
      }
      if (candidate && candidate.score >= 0.6) {
        // Ambiguous band only: let the labels themselves settle it before asking.
        const candPath = await candidateLabelPath(candidate.id);
        const visual = await compareLabelsVisually(compare, candPath, photoPath);
        const shadow = candPath && isStoragePath(photoPath) ? {
          newPath: photoPath, candidatePath: candPath,
          newName: draft.name, newProducer: draft.producer,
          candName: candidate.name, candProducer: candidate.producer,
        } : null;

        if (visual?.outcome === "merge") {
          await fillEmptyWineFields(candidate.id, draft);
          await mergeFieldSources(candidate.id, draft.field_sources, { onlyMissing: true });
          await finalizeSave(candidate.id, draft, uid, "auto_merge_visual", candidate, visual, shadow);
          return;
        }
        if (visual?.outcome === "new") {
          const newId = await insertNewWine(draft, uid);
          await finalizeSave(newId, draft, uid, "auto_new_visual", candidate, visual, shadow);
          return;
        }

        // Without both labels there is nothing to compare: asking blind risks
        // merging two different wines, which is far worse than a duplicate.
        if (!candPath || !isStoragePath(photoPath)) {
          const newId = await insertNewWine(draft, uid);
          await finalizeSave(newId, draft, uid, "auto_new_no_photo", candidate, visual, shadow);
          return;
        }

        // Still unclear — ask, but show both labels.
        const [candidatePhotoUrl, newPhotoUrl] = await getSignedPhotoUrls([candPath, photoPath]);
        if (!candidatePhotoUrl || !newPhotoUrl) {
          const newId = await insertNewWine(draft, uid);
          await finalizeSave(newId, draft, uid, "auto_new_no_photo", candidate, visual, shadow);
          return;
        }
        setMergePrompt({ candidate, draft, visual, candidatePhotoUrl, newPhotoUrl, shadow });
        return;
      }
      // Below 0.6 or no candidate → new row
      const wineId = await insertNewWine(draft, uid);
      await finalizeSave(wineId, draft, uid, "auto_new", candidate);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("add.toast.saveFailed"));
    } finally {
      // Also when the "same wine?" dialog opens: it is modal and saves on its own.
      // After a successful save, stay disabled until navigation replaces this screen.
      if (!draftClosed.current) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }

  async function confirmMerge(sameWine: boolean) {
    if (draftClosed.current || savingRef.current || !mergePrompt) return;
    const { candidate, draft, visual, shadow } = mergePrompt;
    savingRef.current = true;
    setMergePrompt(null);
    setSaving(true);
    try {
      const { data: userRes } = await supabase.auth.getUser();
      const uid = userRes.user!.id;
      if (sameWine) {
        await fillEmptyWineFields(candidate.id, draft);
        await mergeFieldSources(candidate.id, draft.field_sources, { onlyMissing: true });
        await finalizeSave(candidate.id, draft, uid, "user_merge", candidate, visual, shadow);
      } else {
        const wineId = await insertNewWine(draft, uid);
        await finalizeSave(wineId, draft, uid, "user_rejected", candidate, visual, shadow);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("add.toast.saveFailed"));
    } finally {
      if (!draftClosed.current) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }

  // The bottle in their hand may already be in the diary: say so now, not after saving it again.
  const [hadIt, setHadIt] = useState<LastTasting | null>(null);
  const readName = modelData?.name ?? "";
  const readProducer = modelData?.producer ?? null;
  useEffect(() => {
    setHadIt(null);
    if (!uid || !readName) return;
    let gone = false;
    lastTasting(readName, readProducer, uid)
      .then((last) => {
        if (!gone) setHadIt(last);
      })
      .catch((e) => captureClientError(toError(e), { area: "add.lastTasting", ...errorFields(e) }));
    return () => {
      gone = true;
    };
  }, [uid, readName, readProducer]);

  // Four moments of one screen: nothing yet, reading, "is this the one?", and the full form.
  const reading = recognising && !formOpen;
  const reviewing = !!modelData && !recognising && !formOpen;
  const form = !reading && !reviewing && (formOpen || !!photoPath || !!bottle.name.trim());
  const starting = !reading && !reviewing && !form;

  const from = [...new Set([bottle.appellation, bottle.region, countryName(bottle.country, t)])].filter(Boolean).join(", ");
  const facts = [
    { label: t("add.field.name"), text: bottle.name },
    { label: t("add.field.producer"), text: bottle.producer },
    { label: t("add.field.type"), text: wineTypeLabel(bottle.wine_type) },
    { label: t("add.review.from"), text: from },
    { label: t("add.field.vintage"), text: bottle.vintage },
    { label: t("add.field.grapes"), text: bottle.grapes.join(", ") },
    ...(tasted
      ? [
          { label: t("add.field.date"), text: tastedFromPhoto ? formatDate(tastedOn) : "" },
          { label: t("add.field.place"), text: place },
        ]
      : []),
  ].filter((f) => f.text);

  const statusChoice = (
    <InkChoice
      label={t("add.title")}
      value={status}
      onChange={setStatus}
      options={[
        { value: "tasted", label: t("add.status.tasted") },
        { value: "interested", label: t("add.status.interested") },
      ]}
    />
  );
  const saveLabel = saving ? t("common.saving") : tasted ? t("add.save.diary") : t("add.save.wishlist");

  return (
    <div className="px-6 pb-8 pt-14">
      <h1 className="hand hand-lg text-primary">{reviewing ? t("add.review.title") : t("add.title")}</h1>

      {starting && (
        <>
          <div className="mt-6">{statusChoice}</div>
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="mx-auto mt-7 grid h-[250px] w-[196px] -rotate-2 place-items-center border-[1.5px] border-dashed border-ink-line"
          >
            <img src="/ink/bottle-line.svg" alt="" className="h-[170px]" />
            <span className="sr-only">{t("add.photo.take")}</span>
          </button>
          <button type="button" onClick={() => cameraRef.current?.click()} className="btn-ink mt-8 w-full">
            {t("add.photo.take")}
          </button>
          <button type="button" onClick={() => libraryRef.current?.click()} className="mt-1 h-11 w-full font-medium">
            {t("add.photo.library")}
          </button>
          <div className="mt-5 flex justify-between border-t border-border pt-2 text-sm text-muted-foreground">
            <button type="button" onClick={() => void navigate({ to: "/bulk" })} className="h-11">
              {t("add.bulk.title")}
            </button>
            <button type="button" onClick={() => setFormOpen(true)} className="h-11">
              {t("add.review.byHand")}
            </button>
          </div>
        </>
      )}

      {reading && (
        <div className="mt-8" aria-live="polite">
          <div className="mx-auto w-[196px]">
            <PastedPhoto id={photoPath ?? "new"} src={photoDisplayUrl} alt={t("add.photo.labelAlt")} eager />
          </div>
          <p className="hand hand-sm mt-9 text-center">{t("add.photo.reading")}</p>
        </div>
      )}

      {reviewing && (
        <>
          <div className="mx-auto mt-7 w-[186px]">
            <PastedPhoto id={photoPath ?? "new"} src={photoDisplayUrl} alt={t("add.photo.labelAlt")} eager />
          </div>
          {hadIt && (
            <div className="late mt-7" role="status">
              <p className="hand hand-sm text-balance text-primary">
                {hadIt.vintage && String(hadIt.vintage) !== bottle.vintage
                  ? t("add.review.hadYear", { year: hadIt.vintage, date: formatDate(hadIt.tasted_on) })
                  : t("add.review.hadThis", { date: formatDate(hadIt.tasted_on) })}
              </p>
              {!!hadIt.rating && (
                <span className="mt-2 block">
                  <StarRating value={hadIt.rating} size={21} />
                </span>
              )}
            </div>
          )}
          <dl className={hadIt ? "mt-4" : "mt-7"}>
            {facts.map((f, i) => (
              <div
                key={f.label}
                className="write-in flex min-h-[38px] items-baseline gap-3 border-b border-border pb-1.5 pt-2"
                style={{ "--write-delay": `${150 + i * 160}ms` } as React.CSSProperties}
              >
                <dt className="w-[78px] flex-none text-[13px] text-muted-foreground">{f.label}</dt>
                <dd className="min-w-0 flex-1 break-words font-medium">{f.text}</dd>
              </div>
            ))}
          </dl>
          {modelData && isDoubtful(modelData) && (
            <p className="mt-3 text-[13px] text-muted-foreground">{t("add.review.unsureNote")}</p>
          )}
          <div className="mt-3 space-y-3">
            {disagreement("country") && (
              <Conflict
                note={disagreement("country")!.note}
                options={[disagreement("country")!.modelValue, disagreement("country")!.referenceValue]}
                current={bottle.country}
                onPick={(v) => setBottle({ ...bottle, country: v })}
              />
            )}
            {disagreement("wine_type") && (
              <Conflict
                note={disagreement("wine_type")!.note}
                options={[disagreement("wine_type")!.modelValue, disagreement("wine_type")!.referenceValue]}
                current={bottle.wine_type}
                onPick={(v) => setBottle({ ...bottle, wine_type: v })}
              />
            )}
          </div>
          <button type="button" onClick={() => setFormOpen(true)} className="mt-1 h-11 font-medium underline underline-offset-4">
            {t("add.review.change")}
          </button>
          <div className="mt-4">{statusChoice}</div>
          {tasted && (
            <div className="mt-3">
              <p className="font-medium">{t("add.field.rating")}</p>
              <StarRating value={rating} onChange={setRating} size={28} />
            </div>
          )}
          <button type="button" onClick={() => void onSave()} disabled={saving} className="btn-ink mt-5 w-full disabled:opacity-50">
            {saving ? t("common.saving") : tasted ? t("add.review.paste") : t("add.save.wishlist")}
          </button>
          <button type="button" onClick={startOver} disabled={saving} className="mt-1 h-11 w-full font-medium">
            {t("add.review.notThis")}
          </button>
        </>
      )}

      {/* The file pickers stay mounted, whichever moment the screen is in. */}
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ""; }}
        />
        <input
          ref={libraryRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ""; }}
        />

      {form && (
      <>
      <div className="mt-6">{statusChoice}</div>
      <div className="mb-8 mt-4">
        {photoDisplayUrl ? (
          <div className="relative">
            <img src={photoDisplayUrl} alt={t("add.photo.labelAlt")} className="w-full max-h-96 object-contain rounded-lg bg-parchment" />
            <button
              onClick={() => {
                // What was read belongs to this photo, so it goes with it.
                if (modelData) startOver();
                else { setPhotoDisplayUrl(null); setPhotoPath(null); }
                setFormOpen(true);
              }}
              aria-label={t("add.photo.remove")}
              className="absolute right-2 top-2 grid h-11 w-11 place-items-center rounded-full bg-background/90"
            >
              <X size={18} />
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="outline"
              className="h-28 flex-col gap-2"
              onClick={() => cameraRef.current?.click()}
            >
              <Camera size={24} />
              <span className="text-sm">{t("add.photo.take")}</span>
            </Button>
            <Button
              variant="outline"
              className="h-28 flex-col gap-2"
              onClick={() => libraryRef.current?.click()}
            >
              <Images size={24} />
              <span className="text-sm">{t("add.photo.library")}</span>
            </Button>
          </div>
        )}
        {/* Back label — optional, does not block saving */}
        <div className="mt-3">
          {backPhotoDisplayUrl ? (
            <div className="relative">
              <img src={backPhotoDisplayUrl} alt={t("add.photo.backAlt")} className="w-full max-h-72 object-contain rounded-lg bg-parchment" />
              <button
                onClick={() => { setBackPhotoDisplayUrl(null); setBackPhotoPath(null); }}
                aria-label={t("add.photo.remove")}
                className="absolute right-2 top-2 grid h-11 w-11 place-items-center rounded-full bg-background/90"
              >
                <X size={16} />
              </button>
              <span className="absolute bottom-2 left-2 bg-background/90 px-1.5 py-0.5 text-[13px]">
                {t("add.photo.backLabel")}
              </span>
            </div>
          ) : (
            <>
              <p className="mb-2 text-xs text-muted-foreground">
                {t("add.photo.backHint")}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="sm" onClick={() => backCameraRef.current?.click()}>
                  <Camera size={14} /> {t("add.photo.take")}
                </Button>
                <Button variant="outline" size="sm" onClick={() => backLibraryRef.current?.click()}>
                  <ImagePlus size={14} /> {t("add.photo.library")}
                </Button>
              </div>
            </>
          )}
          <input
            ref={backCameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onBackPhoto(f); e.target.value = ""; }}
          />
          <input
            ref={backLibraryRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onBackPhoto(f); e.target.value = ""; }}
          />
        </div>


        {recognising && (
          <p className="mt-3 flex items-center gap-2 text-sm text-primary">
            <Loader2 size={16} className="animate-spin" /> {t("add.photo.reading")}
          </p>
        )}
        {modelData && isDoubtful(modelData) && !recognising && (
          <p className="mt-3 text-xs text-muted-foreground">{t("add.review.unsureNote")}</p>
        )}
      </div>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{t("add.section.bottle")}</h2>
          <span className="text-xs text-muted-foreground">{t("add.section.filledCount", { count: bottleFieldsFilled, total: 9 })}</span>
        </div>
        <p className="!mt-1 text-xs text-muted-foreground">{t("add.section.requiredHint")}</p>

        <Field label={t("add.field.name")} required htmlFor="add-name">
          <Input
            id="add-name"
            ref={nameRef}
            required
            aria-required="true"
            aria-invalid={nameInvalid ? true : undefined}
            className={nameInvalid ? "border-destructive focus-visible:ring-destructive" : undefined}
            value={bottle.name}
            onChange={(e) => {
              if (e.target.value.trim()) setNameInvalid(false);
              setBottle({ ...bottle, name: e.target.value });
            }}
          />
        </Field>
        <Field label={t("add.field.producer")}><Input value={bottle.producer} onChange={(e) => setBottle({ ...bottle, producer: e.target.value })} /></Field>
        <Field label={t("add.field.appellation")}><Input value={bottle.appellation} onChange={(e) => setBottle({ ...bottle, appellation: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("add.field.region")}><Input value={bottle.region} onChange={(e) => setBottle({ ...bottle, region: e.target.value })} /></Field>
          <Field label={t("add.field.country")}><Input value={bottle.country} onChange={(e) => setBottle({ ...bottle, country: e.target.value })} /></Field>
        </div>
        {disagreement("country") && (
          <Conflict
            note={disagreement("country")!.note}
            options={[disagreement("country")!.modelValue, disagreement("country")!.referenceValue]}
            current={bottle.country}
            onPick={(v) => setBottle({ ...bottle, country: v })}
          />
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("add.field.vintage")}><Input type="number" inputMode="numeric" value={bottle.vintage} onChange={(e) => setBottle({ ...bottle, vintage: e.target.value })} /></Field>
          <Field label={t("add.field.type")}>
            <Select value={bottle.wine_type} onValueChange={(v) => setBottle({ ...bottle, wine_type: v })}>
              <SelectTrigger><SelectValue placeholder={t("add.select.placeholder")} /></SelectTrigger>
              <SelectContent>
                {wineTypeOptions().map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        {disagreement("wine_type") && (
          <Conflict
            note={disagreement("wine_type")!.note}
            options={[disagreement("wine_type")!.modelValue, disagreement("wine_type")!.referenceValue]}
            current={bottle.wine_type}
            onPick={(v) => setBottle({ ...bottle, wine_type: v })}
          />
        )}
        <Field label={t("add.field.grapes")}>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {bottle.grapes.map((g) => (
              <span key={g} className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2.5 py-1 text-xs">
                {g}
                <button onClick={() => setBottle({ ...bottle, grapes: bottle.grapes.filter((x) => x !== g) })}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              placeholder={t("add.grape.placeholder")}
              value={grapeInput}
              onChange={(e) => setGrapeInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addGrape(); } }}
            />
            <Button type="button" variant="secondary" onClick={addGrape}>{t("add.grape.addButton")}</Button>
          </div>
          {refCheck && refCheck.grapeSuggestions.length > 0 && bottle.grapes.length === 0 && (
            <div className="mt-2 rounded-xl border border-border bg-parchment p-3">
              <p className="text-xs text-muted-foreground">
                {t("add.grape.suggestionsHint", { name: refCheck.ref.name })}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {refCheck.grapeSuggestions.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() =>
                      setBottle((b) => (b.grapes.includes(g) ? b : { ...b, grapes: [...b.grapes, g] }))
                    }
                    className="rounded-full border border-primary/30 px-2.5 py-1 text-xs text-primary hover:bg-primary/10"
                  >
                    + {g}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Field>
        <Field label={t("add.field.alcohol")}><Input type="number" step="0.1" inputMode="decimal" value={bottle.alcohol_percent} onChange={(e) => setBottle({ ...bottle, alcohol_percent: e.target.value })} /></Field>
      </section>

      {tasted ? (
        <section className="space-y-4 mt-8">
          <h2 className="font-semibold">{t("add.section.tasting")}</h2>
          <Field label={t("add.field.rating")}>
            <StarRating value={rating} onChange={setRating} size={28} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("add.field.date")} hint={tastedFromPhoto ? t("add.hint.fromPhoto") : undefined}>
              <Input type="date" value={tastedOn} onChange={(e) => { setTastedOn(e.target.value); setTastedFromPhoto(false); }} />
            </Field>
            <Field label={t("add.field.place")} hint={placeFromPhoto ? t("add.hint.fromPhoto") : undefined}>
              <Input value={place} onChange={(e) => { setPlace(e.target.value); setPlaceFromPhoto(false); }} placeholder={t("add.field.placePlaceholder")} />
            </Field>
          </div>
          <Field label={t("add.field.company")}><Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder={t("add.optional")} /></Field>
          <Field label={t("add.field.notes")}><Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("add.field.notesPlaceholder")} /></Field>
        </section>
      ) : (
        <section className="space-y-4 mt-8">
          <h2 className="font-semibold">{t("add.section.note")}</h2>
          <p className="text-xs text-muted-foreground">
            {t("add.wishlistNote.hint")}
          </p>
          <Field label={t("add.field.noteWishlist")}><Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("add.field.noteWishlistPlaceholder")} /></Field>
        </section>
      )}

      <PriceSection
        pricePaid={pricePaid}
        setPricePaid={setPricePaid}
        priceCurrency={priceCurrency}
        setPriceCurrency={setPriceCurrency}
        priceContext={priceContext}
        setPriceContext={setPriceContext}
      />

      <button type="button" onClick={() => void onSave()} disabled={saving} className="btn-ink mt-8 w-full disabled:opacity-50">
        {saveLabel}
      </button>
      </>
      )}

      <AlertDialog open={!!mergePrompt}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="hand hand-sm text-primary">{t("add.merge.title")}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  {t("add.merge.description")}
                </p>
                {mergePrompt && (mergePrompt.candidatePhotoUrl || mergePrompt.newPhotoUrl) && (
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { label: t("add.merge.existing"), url: mergePrompt.candidatePhotoUrl },
                      { label: t("add.merge.thisBottle"), url: mergePrompt.newPhotoUrl },
                    ].map((p) => (
                      <div key={p.label} className="space-y-1">
                        <p className="text-[13px] leading-tight text-muted-foreground">
                          {p.label}
                        </p>
                        {p.url ? (
                          <img
                            src={p.url}
                            alt={t("add.merge.labelAlt", { label: p.label })}
                            className="h-56 w-full border-[6px] border-white bg-parchment object-cover shadow-pasted"
                          />
                        ) : (
                          <div className="w-full h-56 rounded-lg border border-dashed border-border bg-parchment flex items-center justify-center text-xs text-muted-foreground px-2 text-center">
                            {t("add.merge.noPhoto")}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {mergePrompt && (mergePrompt.candidatePhotoUrl || mergePrompt.newPhotoUrl) && (
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    {t("add.merge.photoNote")}
                  </p>
                )}
                {mergePrompt?.visual?.comparison.reason && (
                  <p className="text-xs text-foreground rounded-lg bg-primary/5 border border-primary/20 p-2">
                    {mergePrompt.visual.comparison.reason}
                  </p>
                )}
                {mergePrompt && (
                  <div className="rounded-lg border border-border bg-parchment p-3 space-y-0.5">
                    <p className="font-semibold text-foreground">{mergePrompt.candidate.name}</p>
                    {mergePrompt.candidate.producer && (
                      <p className="text-muted-foreground">{mergePrompt.candidate.producer}</p>
                    )}
                    {(mergePrompt.candidate.region || mergePrompt.candidate.country) && (
                      <p className="text-xs text-muted-foreground">
                        {[mergePrompt.candidate.region, mergePrompt.candidate.country].filter(Boolean).join(", ")}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground pt-1">
                      {t("add.merge.confidence", { pct: Math.round(mergePrompt.candidate.score * 100) })}
                    </p>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => confirmMerge(false)}>{t("add.merge.no")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirmMerge(true)}>{t("add.merge.yes")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function PriceSection({
  pricePaid, setPricePaid, priceCurrency, setPriceCurrency, priceContext, setPriceContext,
}: {
  pricePaid: string;
  setPricePaid: (v: string) => void;
  priceCurrency: string;
  setPriceCurrency: (v: string) => void;
  priceContext: string;
  setPriceContext: (v: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="mt-8 space-y-3">
      <div>
        <h2 className="font-semibold">{t("add.price.title")}</h2>
        <p className="text-xs text-muted-foreground mt-0.5">{t("add.price.hint")}</p>
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <Field label={t("add.field.price")}>
          <Input
            type="number"
            step="0.01"
            inputMode="decimal"
            value={pricePaid}
            onChange={(e) => setPricePaid(e.target.value)}
            placeholder={t("add.optional")}
          />
        </Field>
        <Field label={t("add.field.currency")}>
          <Select value={priceCurrency} onValueChange={setPriceCurrency}>
            <SelectTrigger className="w-24"><SelectValue /></SelectTrigger>
            <SelectContent>
              {CURRENCY_OPTIONS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field label={t("add.field.where")}>
        <Select value={priceContext} onValueChange={setPriceContext}>
          <SelectTrigger><SelectValue placeholder={t("add.select.placeholder")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="restaurant">{t("add.priceContext.restaurant")}</SelectItem>
            <SelectItem value="shop">{t("add.priceContext.shop")}</SelectItem>
            <SelectItem value="online">{t("add.priceContext.online")}</SelectItem>
            <SelectItem value="other">{t("add.priceContext.other")}</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </section>
  );
}

function Field({
  label,
  hint,
  required,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={htmlFor} className="text-sm text-muted-foreground">
          {label}
          {required && (
            <span aria-hidden="true" className="text-primary">
              {" "}
              *
            </span>
          )}
        </Label>
        {hint && <span className="text-[13px] text-primary">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

/** Model vs. reference disagreement — the user picks, and we record their choice. */
function Conflict({
  note,
  options,
  current,
  onPick,
}: {
  note: string;
  options: string[];
  current: string;
  onPick: (v: string) => void;
}) {
  const choices = Array.from(new Set(options.filter(Boolean)));
  return (
    <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
      <p className="flex items-start gap-2 text-xs text-foreground">
        <Info size={14} className="mt-0.5 shrink-0 text-primary" />
        <span>{note}</span>
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {choices.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onPick(c)}
            className={cn(
              "rounded-full px-3 py-1 text-xs border",
              current === c
                ? "bg-primary text-primary-foreground border-primary"
                : "border-primary/30 text-primary hover:bg-primary/10",
            )}
          >
            {c}
          </button>
        ))}
      </div>
    </div>
  );
}
