import type { RecognitionData } from "@/lib/recognise.functions";
import { hasValue, TRACKED_FIELDS, type FieldSources } from "@/lib/field-provenance";

/** Below this the model itself doubts what it read: everything it gave is a guess. */
const SURE = 0.6;

export const isDoubtful = (data: Pick<RecognitionData, "confidence">) => !((data.confidence ?? 0) >= SURE);

/** Something worth showing: without a name or a producer there is no wine to confirm. */
export const isUsable = (data: RecognitionData) => hasValue(data.name) || hasValue(data.producer);

/** Fields to flag: the ones the model worked out, or all of them when it doubts the photo. */
export function guessedFields(data: RecognitionData): string[] {
  if (!isDoubtful(data)) return data.inferred_fields ?? [];
  const values = data as unknown as Record<string, unknown>;
  return TRACKED_FIELDS.filter((f) => hasValue(values[f]));
}

/**
 * Wines are shared. A detail counts as a guess when it was worked out, and also
 * when somebody else typed it: this diarist never saw it on a label.
 */
export function isUnconfirmed(
  wine: { created_by: string | null; field_sources: FieldSources | null } | null | undefined,
  field: string,
  userId: string | null | undefined,
): boolean {
  const source = wine?.field_sources?.[field];
  if (source === "inferred" || source === "reference") return true;
  // The year is always this diarist's own: another year is another row.
  return source === "user" && field !== "vintage" && !!userId && wine?.created_by !== userId;
}
