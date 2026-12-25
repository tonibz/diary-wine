/**
 * The unsaved "Add a wine" form, kept in the browser per user so a phone call
 * or a closed tab does not lose it. Only storage paths are kept for photos:
 * signed URLs expire and must never be stored, they are signed again on return.
 */
export const ADD_DRAFT_PREFIX = "wine-diary:add-draft:v1:";
export const ADD_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type AddDraftBottle = {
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

export type AddDraft = {
  bottle: AddDraftBottle;
  photoPath: string | null;
  backPhotoPath: string | null;
  recognitionId: string | null;
  /** the model's reading, as returned (no URLs in it) */
  modelData: unknown;
  inferredFields: string[];
  dataSource: "label" | "inferred" | "user";
  referenceValues: Record<string, unknown>;
  status: "tasted" | "interested";
  rating: number;
  tastedOn: string;
  tastedFromPhoto: boolean;
  place: string;
  placeFromPhoto: boolean;
  company: string;
  notes: string;
  pricePaid: string;
  priceCurrency: string;
  priceContext: string;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const keyFor = (userId: string) => `${ADD_DRAFT_PREFIX}${userId}`;

/** A bare storage path, never a URL (signed or otherwise). */
export function draftPhotoPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//") || /[?#]/.test(value)) return null;
  return value;
}

/** An untouched form is not worth keeping, or announcing on return. */
export function draftHasContent(d: AddDraft): boolean {
  const b = d.bottle;
  return Boolean(
    d.photoPath || d.backPhotoPath ||
      b.name.trim() || b.producer.trim() || b.appellation.trim() || b.region.trim() ||
      b.country.trim() || b.vintage || b.wine_type || b.grapes.length || b.alcohol_percent ||
      d.rating || d.place.trim() || d.company.trim() || d.notes.trim() || d.pricePaid,
  );
}

export function writeAddDraft(
  storage: StorageLike,
  userId: string,
  draft: AddDraft,
  now: number = Date.now(),
): void {
  try {
    if (!draftHasContent(draft)) {
      storage.removeItem(keyFor(userId));
      return;
    }
    const safe: AddDraft = {
      ...draft,
      photoPath: draftPhotoPath(draft.photoPath),
      backPhotoPath: draftPhotoPath(draft.backPhotoPath),
    };
    storage.setItem(keyFor(userId), JSON.stringify({ savedAt: now, draft: safe }));
  } catch {
    /* storage full or unavailable: the form still works, it just is not kept */
  }
}

/** The kept form, or null. Drafts older than 7 days and unreadable ones are removed. */
export function readAddDraft(
  storage: StorageLike,
  userId: string,
  now: number = Date.now(),
): AddDraft | null {
  try {
    const raw = storage.getItem(keyFor(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: unknown; draft?: unknown };
    const savedAt = typeof parsed.savedAt === "number" ? parsed.savedAt : 0;
    const draft = parsed.draft as AddDraft | undefined;
    if (!draft || typeof draft !== "object" || !draft.bottle || now - savedAt > ADD_DRAFT_MAX_AGE_MS) {
      storage.removeItem(keyFor(userId));
      return null;
    }
    const safe: AddDraft = {
      ...draft,
      photoPath: draftPhotoPath(draft.photoPath),
      backPhotoPath: draftPhotoPath(draft.backPhotoPath),
    };
    if (!draftHasContent(safe)) {
      storage.removeItem(keyFor(userId));
      return null;
    }
    return safe;
  } catch {
    try {
      storage.removeItem(keyFor(userId));
    } catch {
      /* nothing to do */
    }
    return null;
  }
}

export function clearAddDraft(storage: StorageLike, userId: string): void {
  try {
    storage.removeItem(keyFor(userId));
  } catch {
    /* nothing to do */
  }
}

/** On sign-out: no unsaved wine may be left behind on a shared device. */
export function clearAllAddDrafts(storage: Storage): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(ADD_DRAFT_PREFIX)) keys.push(k);
    }
    for (const k of keys) storage.removeItem(k);
  } catch {
    /* nothing to do */
  }
}
