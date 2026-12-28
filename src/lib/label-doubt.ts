import type { RecognitionData } from "@/lib/recognise.functions";
import { hasValue, TRACKED_FIELDS, type FieldSources } from "@/lib/field-provenance";

/**
 * Up to here a photo counts as hard to read. Kept low on purpose: it was 1 in 80
 * of the first 589 labels, and a warning seen often stops being read.
 */
const HARD = 0.5;

export const isDoubtful = (data: { confidence: number | null | undefined }) => !((data.confidence ?? 0) > HARD);

/** Something worth showing: without a name or a producer there is no wine to confirm. */
export const isUsable = (data: RecognitionData) => hasValue(data.name) || hasValue(data.producer);

/** Kept with the wine, not shown: what the model worked out, or everything when the photo was hard. */
export function guessedFields(data: RecognitionData): string[] {
  if (!isDoubtful(data)) return data.inferred_fields ?? [];
  const values = data as unknown as Record<string, unknown>;
  return TRACKED_FIELDS.filter((f) => hasValue(values[f]));
}

/**
 * Wines are shared. A detail somebody else typed is marked: neither a label nor
 * this diarist says so. What the model works out is nearly always right, so it is not.
 */
export function isTypedByOther(
  wine: { created_by: string | null; field_sources: FieldSources | null } | null | undefined,
  field: string,
  userId: string | null | undefined,
): boolean {
  const source = wine?.field_sources?.[field];
  // The year is always this diarist's own: another year is another row.
  return source === "user" && field !== "vintage" && !!userId && wine?.created_by !== userId;
}
