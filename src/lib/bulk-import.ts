import { supabase } from "@/integrations/supabase/client";
import { canonicalCountry } from "@/lib/country-name";
import {
  buildFieldSources,
  rowDataSource,
  diffCorrections,
  mergeFieldSources,
} from "@/lib/field-provenance";
import { compressImage } from "@/lib/image-compress";
import { pasteLabelLater } from "@/lib/label-photo";
import { readPhotoMeta, reverseGeocode } from "@/lib/photo-meta";
import { getSignedPhotoUrl } from "@/lib/wine-photo";
import type { RecognitionData } from "@/lib/recognise.functions";
import {
  findBestMatch,
  findOrCreateVintage,
  fillEmptyWineFields,
  logAlias,
  logDecision,
  type WineCandidate,
  type WineDraft,
} from "@/lib/wine-match";
import { clearBatch, readBatch, writeBatch, type BulkSaveDb } from "@/lib/bulk-save";
import { format } from "date-fns";
import { withTimeout } from "@/lib/with-timeout";
import { checkAgainstReference } from "@/lib/appellation-check";
import { captureClientError } from "@/lib/sentry-browser";
import { errorFields, toError } from "@/lib/to-error";
import type { LabelPairInput } from "./label-similarity";
import { guessedFields } from "@/lib/label-doubt";
import { i18next } from "@/i18n";
import { isQuotaBlock, quotaMessageKey, type QuotaBlockCode } from "@/lib/ai-quota";

export { BULK_STORAGE_KEY } from "@/lib/bulk-save";

export type BulkFields = {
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

export const emptyFields: BulkFields = {
  name: "", producer: "", appellation: "", region: "", country: "",
  vintage: "", wine_type: "", grapes: [], alcohol_percent: "",
};

export type BulkItem = {
  /** stable id of this row; it is also the id of the diary entry it becomes */
  id: string;
  /** stable id of the catalogue wine this row creates, if it creates one */
  newWineId: string;
  /** wine already used by a saved row the user marked as the same wine */
  sharedWineId?: string | null;
  /** the last save did not get this row into the diary */
  saveFailed?: boolean;
  photoPath: string | null;
  thumbUrl: string | null;
  status: "pending" | "processing" | "done" | "failed";
  error: string | null;
  confidence: number | null;
  fields: BulkFields;
  inferredFields: string[];
  dataSource: "label" | "inferred" | "user";
  recognitionId: string | null;
  modelData: RecognitionData | null;
  /** values filled from the appellations reference table, per field */
  referenceValues: Record<string, unknown>;
  tastedOn: string;
  dateFromPhoto: boolean;
  place: string;
  placeFromPhoto: boolean;
  notes: string;
  rating: number;
  entryStatus: "tasted" | "interested";
  discarded: boolean;
  /** EXIF capture time in ms, used to find front/back pairs */
  takenAtMs: number | null;
  /** classifier verdict for this photo */
  side: "front" | "back";
  sideReason: string | null;
  /** back label attached to this bottle */
  backPhotoPath: string | null;
  backThumbUrl: string | null;
  /** the item whose photo became this bottle's back label */
  pairedBackId: string | null;
  /** set on a back-label item that has been folded into another row */
  pairedIntoId: string | null;
  /** existing catalogue candidate in the ambiguous 0.6–0.85 band */
  candidate: (WineCandidate & { vintage?: number | null }) | null;
  candidateScore: number | null;
  /** user's answer to the inline "might be the same" prompt; default different */
  mergeChoice: "same" | "different";
  /** label-photo comparison verdict for the ambiguous band, when it ran */
  visual: { same_wine: boolean | null; confidence: number | null; reason: string | null } | null;
  /** true when the photo comparison was confident enough to decide without asking */
  visualResolved: boolean;
  /** signed URL of the candidate wine's label, shown when we still have to ask */
  candidatePhotoUrl: string | null;
  /** true when one of the two labels has no photo: never ask blind, create a new wine */
  noPhotoCompare: boolean;
  /** another item earlier in this same batch that looks like the same wine */
  dupOfId: string | null;
  dupOfScore: number | null;
  dupChoice: "same" | "different";
  shadowPair?: LabelPairInput | null;
  dupShadowPair?: LabelPairInput | null;
  dupVisual?: BulkItem["visual"];
};

export function newItem(id: string): BulkItem {
  return {
    id,
    newWineId: crypto.randomUUID(),
    photoPath: null,
    thumbUrl: null,
    status: "pending",
    error: null,
    confidence: null,
    referenceValues: {},
    fields: { ...emptyFields, grapes: [] },
    inferredFields: [],
    dataSource: "user",
    recognitionId: null,
    modelData: null,
    tastedOn: format(new Date(), "yyyy-MM-dd"),
    dateFromPhoto: false,
    place: "",
    placeFromPhoto: false,
    notes: "",
    rating: 0,
    entryStatus: "tasted",
    discarded: false,
    takenAtMs: null,
    side: "front",
    sideReason: null,
    backPhotoPath: null,
    backThumbUrl: null,
    pairedBackId: null,
    pairedIntoId: null,
    candidate: null,
    candidateScore: null,
    mergeChoice: "different",
    visual: null,
    visualResolved: false,
    candidatePhotoUrl: null,
    noPhotoCompare: false,
    dupOfId: null,
    dupOfScore: null,
    dupChoice: "different",
  };
}


/* ---------- persistence: survives leaving the screen, one batch per user ---------- */

let storageFailureReported = false;

/** A new save may report a storage failure again: once per save, never silently. */
export function resetStorageReport() {
  storageFailureReported = false;
}

export function saveProgress(uid: string, items: BulkItem[], phase: string): boolean {
  const written = writeBatch(localStorage, uid, items, phase);
  if (!written && !storageFailureReported) {
    storageFailureReported = true;
    captureClientError(new Error("The bulk import batch could not be stored on this device"), {
      area: "bulk-import.saveProgress",
    });
  }
  return written;
}

export function clearProgress(uid: string) {
  clearBatch(localStorage, uid);
}

export async function loadProgress(uid: string): Promise<{ phase: string; items: BulkItem[] } | null> {
  try {
    const batch = readBatch(localStorage, uid, () => crypto.randomUUID());
    if (!batch) return null;
    if (!batch.stored) {
      captureClientError(new Error("The bulk import batch could not be stored on this device"), {
        area: "bulk-import.loadProgress",
      });
    }
    const items = await Promise.all(
      batch.items.map(async (i) => ({ ...i, thumbUrl: await getSignedPhotoUrl(i.photoPath) })),
    );
    return { phase: batch.phase, items };
  } catch {
    return null;
  }
}

/* ---------- local similarity, for within-batch duplicates ---------- */

const NOISE = [
  "domaine", "chateau", "château", "bodega", "bodegas", "celler", "cellar", "cellier",
  "tenuta", "weingut", "quintal", "pere et fils", "père et fils", "e figli", "grand vin",
  "mis en bouteille", "produce of france", "produit de france",
];

export function normalise(s: string | null | undefined): string {
  if (!s) return "";
  let t = s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  t = t.replace(/[^a-z0-9\s]/g, " ");
  for (const n of NOISE) t = t.replace(new RegExp(`\\b${n}\\b`, "g"), " ");
  return t.replace(/\s+/g, " ").trim();
}

function trigrams(s: string): Set<string> {
  const padded = `  ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) out.add(padded.slice(i, i + 3));
  return out;
}

/** Trigram similarity, close enough to pg_trgm for in-batch comparison. */
export function similarity(a: string, b: string): number {
  const A = trigrams(normalise(a));
  const B = trigrams(normalise(b));
  if (!A.size || !B.size) return 0;
  let shared = 0;
  A.forEach((t) => { if (B.has(t)) shared++; });
  return shared / (A.size + B.size - shared);
}

export function batchScore(
  aName: string, aProducer: string,
  bName: string, bProducer: string,
): number {
  const nameSim = similarity(aName, bName);
  if (!aProducer.trim() || !bProducer.trim()) return nameSim;
  return 0.7 * nameSim + 0.3 * similarity(aProducer, bProducer);
}

/* ---------- per-photo processing (mirrors the single-photo flow) ---------- */

export type RecogniseFn = (args: {
  data: { photoPath: string; backPhotoPath?: string | null };
}) => Promise<Awaited<ReturnType<typeof import("@/lib/recognise.functions").recogniseLabel>>>;

/**
 * Step 1: EXIF, compress, upload. No API call — pairing is decided from these
 * results before any label is read.
 */
export async function uploadPhoto(
  file: File,
  uid: string,
  gpsEnabled: boolean,
): Promise<Partial<BulkItem>> {
  // EXIF first — compression re-encodes and destroys metadata.
  const meta = await readPhotoMeta(file);
  let tastedOn: string | null = null;
  let place: string | null = null;
  if (meta.takenAt) tastedOn = format(meta.takenAt, "yyyy-MM-dd");
  if (meta.gps && gpsEnabled) {
    place = await reverseGeocode(meta.gps.lat, meta.gps.lon);
  }

  const compressed = await compressImage(file);
  const path = `${uid}/${crypto.randomUUID()}.jpg`;
  const up = await supabase.storage.from("wine-photos").upload(path, compressed, {
    contentType: "image/jpeg",
  });
  if (up.error) throw up.error;

  return {
    photoPath: path,
    thumbUrl: await getSignedPhotoUrl(path),
    takenAtMs: meta.takenAt ? meta.takenAt.getTime() : null,
    ...(tastedOn ? { tastedOn, dateFromPhoto: true } : {}),
    ...(place ? { place, placeFromPhoto: true } : {}),
  };
}

/** Step 2: read the label. Sends the back photo too when the bottle is paired. */
export async function recogniseItem(
  item: BulkItem,
  recognise: RecogniseFn,
): Promise<Partial<BulkItem> & { quotaCode?: QuotaBlockCode }> {
  if (!item.photoPath) return { status: "failed", error: "Photo is no longer available" };
  const result = await withTimeout(
    recognise({ data: { photoPath: item.photoPath, backPhotoPath: item.backPhotoPath } }),
    120_000,
    "Reading that photo took too long",
  );

  const base: Partial<BulkItem> = { recognitionId: result.recognition_id ?? null };

  if (!result.ok) {
    // Over the daily limit: its own message, and the caller stops reading more.
    if (isQuotaBlock(result.code)) {
      return {
        ...base,
        status: "failed",
        error: i18next.t(quotaMessageKey(result.code, "label") ?? "quota.global"),
        confidence: null,
        quotaCode: result.code,
      };
    }
    // The limit could not be checked, so the label was not read: an ordinary retry.
    if (result.code === "quota_check_failed") {
      return { ...base, status: "failed", error: i18next.t("bulk.errors.readFailed"), confidence: null };
    }
    return { ...base, status: "failed", error: result.error, confidence: null };
  }

  const d = result.data;
  // Check the model's inferences against the appellations reference table.
  let referenceValues: Record<string, unknown> = {};
  try {
    const outcome = await checkAgainstReference(
      result.recognition_id ?? null,
      { country: d.country, region: d.region, wine_type: d.wine_type, grapes: d.grapes ?? [] },
      d.appellation,
    );
    if (outcome) referenceValues = { ...outcome.fills };
  } catch (e) {
    console.error("appellation reference check failed", e);
    captureClientError(toError(e), { area: "bulk-import", ...errorFields(e) });
  }
  return {
    ...base,
    status: "done",
    referenceValues,
    error: null,
    confidence: d.confidence,
    modelData: d,
    inferredFields: guessedFields(d),
    dataSource: guessedFields(d).length ? "inferred" : "label",
    fields: {
      name: d.name ?? "",
      producer: d.producer ?? "",
      appellation: d.appellation ?? "",
      region: d.region ?? (referenceValues.region as string | undefined) ?? "",
      country: d.country ?? (referenceValues.country as string | undefined) ?? "",
      vintage: d.vintage ? String(d.vintage) : "",
      wine_type: d.wine_type ?? (referenceValues.wine_type as string | undefined) ?? "",
      grapes: d.grapes ?? [],
      alcohol_percent: d.alcohol_percent ? String(d.alcohol_percent) : "",
    },
  };
}

/** Photos taken within this window are candidates for being one bottle. */
export const PAIR_WINDOW_MS = 2 * 60 * 1000;

/**
 * Pairs each back label with the nearest front label taken within two minutes.
 * Returns a patch map; nothing is paired silently — the review screen shows it.
 */
export function pairFrontsAndBacks(items: BulkItem[]): Map<string, Partial<BulkItem>> {
  const patches = new Map<string, Partial<BulkItem>>();
  const takenBack = new Set<string>();

  const backs = items.filter((i) => i.side === "back" && i.takenAtMs != null);
  for (const back of backs) {
    const fronts = items
      .filter(
        (i) =>
          i.side === "front" &&
          i.takenAtMs != null &&
          !patches.get(i.id)?.pairedBackId &&
          !i.pairedBackId &&
          Math.abs((i.takenAtMs as number) - (back.takenAtMs as number)) <= PAIR_WINDOW_MS,
      )
      .sort(
        (a, b) =>
          Math.abs((a.takenAtMs as number) - (back.takenAtMs as number)) -
          Math.abs((b.takenAtMs as number) - (back.takenAtMs as number)),
      );
    const front = fronts.find((f) => !takenBack.has(f.id));
    if (!front) continue;
    takenBack.add(front.id);
    patches.set(front.id, {
      ...(patches.get(front.id) ?? {}),
      pairedBackId: back.id,
      backPhotoPath: back.photoPath,
      backThumbUrl: back.thumbUrl,
    });
    patches.set(back.id, { ...(patches.get(back.id) ?? {}), pairedIntoId: front.id });
  }
  return patches;
}


/* ---------- saving ---------- */

export function draftOf(item: BulkItem): WineDraft {
  const f = item.fields;
  const userValues: Record<string, unknown> = {
    name: f.name.trim(),
    producer: f.producer.trim(),
    appellation: f.appellation.trim(),
    region: f.region.trim(),
    country: canonicalCountry(f.country) ?? "",
    vintage: f.vintage ? Number(f.vintage) : null,
    wine_type: f.wine_type,
    grapes: f.grapes,
    alcohol_percent: f.alcohol_percent ? Number(f.alcohol_percent) : null,
  };
  const sources = buildFieldSources(
    (item.modelData as unknown as Record<string, unknown> | null) ?? null,
    userValues,
    item.inferredFields ?? [],
    item.referenceValues ?? {},
  );
  return {
    name: f.name.trim(),
    producer: f.producer.trim() || null,
    appellation: f.appellation.trim() || null,
    classification: (item.modelData?.classification ?? null) || null,
    region: f.region.trim() || null,
    country: canonicalCountry(f.country),
    wine_type: f.wine_type || null,
    grapes: f.grapes,
    // The label photo identifies the wine; shown only where a duplicate is decided.
    label_image_url: item.photoPath && !/^https?:\/\//i.test(item.photoPath) ? item.photoPath : null,
    data_source: rowDataSource(sources),
    field_sources: sources,
    vintage: f.vintage ? Number(f.vintage) : null,
    alcohol_percent: f.alcohol_percent ? Number(f.alcohol_percent) : null,
  };
}

/** The real database behind saveBatch (src/lib/bulk-save.ts). Every call throws on failure. */
export function supabaseBulkDb(): BulkSaveDb {
  return {
    async findEntryWine(entryId, uid) {
      const { data, error } = await supabase
        .from("entries")
        .select("id, vintage_row:wine_vintages!inner(wine_id)")
        .eq("id", entryId)
        .eq("user_id", uid)
        .maybeSingle();
      if (error) throw error;
      const row = data as unknown as { vintage_row: { wine_id: string } | null } | null;
      return row?.vintage_row?.wine_id ?? null;
    },

    async wineExists(wineId) {
      const { data, error } = await supabase.from("wines").select("id").eq("id", wineId).maybeSingle();
      if (error) throw error;
      return !!data;
    },

    findBestMatch,

    async mergeIntoWine(wineId, draft) {
      await fillEmptyWineFields(wineId, draft);
      await mergeFieldSources(wineId, draft.field_sources, { onlyMissing: true });
    },

    async insertWine(wineId, draft, uid) {
      const { error } = await supabase.from("wines").insert({
        id: wineId,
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
      });
      if (error) throw error;
    },

    async findOrCreateVintage(wineId, vintage, alcoholPercent) {
      try {
        return await findOrCreateVintage(wineId, vintage, alcoholPercent);
      } catch (e) {
        // Another tab created the same vintage in between: it is there now.
        if ((e as { code?: string } | null)?.code !== "23505") throw e;
        return await findOrCreateVintage(wineId, vintage, alcoholPercent);
      }
    },

    async insertEntry(entryId, item, uid, vintageId) {
      const tasted = item.entryStatus === "tasted";
      const { error } = await supabase.from("entries").insert({
        id: entryId,
        user_id: uid,
        wine_vintage_id: vintageId,
        status: item.entryStatus,
        photo_url: item.photoPath,
        back_photo_url: item.backPhotoPath,
        rating: tasted && item.rating > 0 ? item.rating : null,
        tasted_on: tasted ? item.tastedOn : format(new Date(), "yyyy-MM-dd"),
        place: tasted ? item.place.trim() || null : null,
        company: null,
        notes: item.notes.trim() || null,
      });
      if (error) throw error;
      pasteLabelLater(entryId, item.photoPath, item.modelData?.label_outline);
    },

    async logAlias(wineId, draft, uid) {
      await logAlias(wineId, draft.name, draft.producer, draft.data_source, uid);
    },

    async logDecision(log) {
      await logDecision(
        log.uid,
        log.draft.name,
        log.draft.producer,
        log.draft.vintage,
        log.candidate,
        log.decision,
        log.visual ?? null,
        log.shadow ?? null,
      );
    },

    async linkRecognition(item, draft, entryId) {
      if (!item.recognitionId) return;
      const m = (item.modelData as unknown as Record<string, unknown> | null) ?? null;
      const diffs = m
        ? diffCorrections([
            ["name", m.name, draft.name],
            ["producer", m.producer, draft.producer],
            ["appellation", m.appellation, draft.appellation],
            ["region", m.region, draft.region],
            ["country", m.country, draft.country],
            ["vintage", m.vintage, draft.vintage],
            ["wine_type", m.wine_type, draft.wine_type],
            ["grapes", m.grapes, draft.grapes],
            ["alcohol_percent", m.alcohol_percent, draft.alcohol_percent],
          ])
        : null;
      const { error } = await supabase
        .from("recognitions")
        .update({ entry_id: entryId, corrected_fields: diffs as never })
        .eq("id", item.recognitionId);
      if (error) throw error;
    },
  };
}
