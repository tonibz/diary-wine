/**
 * Saving a bulk-import batch. No database or browser imports here: the
 * database and the stored batch are passed in, so the screen and the tests run
 * exactly the same code.
 *
 * Two rules hold whatever happens, including the tab closing at any moment:
 *  - a row that fails stays in the batch and can be saved again;
 *  - saving is idempotent: a row's own id is the id of its diary entry, and
 *    newWineId is the id of the catalogue wine it may create, so a second
 *    attempt finds what the first one left instead of writing it again.
 */
import type { BulkItem } from "./bulk-import";
import type { MatchDecision, WineCandidate, WineDraft } from "./wine-match";

/* ---------- the stored batch: one per user ---------- */

export const BULK_STORAGE_KEY = "wine-diary:bulk-import:v1";
export const bulkStorageKey = (uid: string) => `${BULK_STORAGE_KEY}:${uid}`;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Writes the batch for this user. False when the browser refused the write. */
export function writeBatch(storage: StorageLike, uid: string, items: BulkItem[], phase: string): boolean {
  try {
    if (!items.length) {
      storage.removeItem(bulkStorageKey(uid));
      return true;
    }
    const slim = items.map((i) => ({ ...i, thumbUrl: null }));
    storage.setItem(bulkStorageKey(uid), JSON.stringify({ phase, items: slim, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function clearBatch(storage: StorageLike, uid: string): void {
  try {
    storage.removeItem(bulkStorageKey(uid));
  } catch {
    /* nothing to clear */
  }
}

function parseBatch(raw: string | null): { phase: string; items: BulkItem[] } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { phase?: unknown; items?: unknown };
    if (!Array.isArray(parsed.items) || !parsed.items.length) return null;
    const items = (parsed.items as BulkItem[]).filter((i) => i && typeof i.id === "string");
    if (!items.length) return null;
    return { phase: typeof parsed.phase === "string" ? parsed.phase : "review", items };
  } catch {
    return null;
  }
}

/**
 * The batch stored for this user, and only this user. A batch stored by the
 * old version (no user in its key) is taken over only when every photo in it
 * sits in this user's folder; otherwise it is left alone and never shown.
 * Rows without a newWineId get one, stored before anything else happens.
 */
export function readBatch(
  storage: StorageLike,
  uid: string,
  newId: () => string,
): { phase: string; items: BulkItem[]; stored: boolean } | null {
  let batch: { phase: string; items: BulkItem[] } | null = null;
  let changed = false;
  try {
    batch = parseBatch(storage.getItem(bulkStorageKey(uid)));
    if (!batch) {
      const old = parseBatch(storage.getItem(BULK_STORAGE_KEY));
      if (!old) return null;
      const paths = old.items.flatMap((i) => [i.photoPath, i.backPhotoPath]).filter((p): p is string => !!p);
      if (!paths.length || !paths.every((p) => p.startsWith(`${uid}/`))) return null;
      batch = old;
      changed = true;
    }
  } catch {
    return null;
  }
  const items = batch.items.map((i) => {
    if (i.newWineId) return i;
    changed = true;
    return { ...i, newWineId: newId() };
  });
  let stored = true;
  if (changed) {
    stored = writeBatch(storage, uid, items, batch.phase);
    if (stored) {
      try {
        storage.removeItem(BULK_STORAGE_KEY);
      } catch {
        /* the keyed copy is what counts */
      }
    }
  }
  return { phase: batch.phase, items, stored };
}

/* ---------- which rows are what ---------- */

/** A back label that nobody paired: never becomes a wine on its own. */
export function isLooseBack(i: BulkItem): boolean {
  return i.side === "back" && !i.pairedIntoId;
}

export function isSavable(i: BulkItem): boolean {
  return !i.discarded && !i.pairedIntoId && !isLooseBack(i) && i.fields.name.trim().length > 0;
}

/** Rows the user still sees: back labels folded into a bottle are not counted. */
export function rowsLeft(items: BulkItem[]): number {
  return items.filter((i) => !i.discarded && !i.pairedIntoId).length;
}

/** Ids of the other rows the user marked as the same wine as this one, directly or through a chain. */
export function sameWineGroup(items: BulkItem[], id: string): Set<string> {
  const live = new Map(items.filter((i) => !i.discarded).map((i) => [i.id, i]));
  const group = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of live.values()) {
      if (!row.dupOfId || row.dupChoice !== "same" || !live.has(row.dupOfId)) continue;
      if (group.has(row.id) !== group.has(row.dupOfId)) {
        group.add(row.id);
        group.add(row.dupOfId);
        grew = true;
      }
    }
  }
  group.delete(id);
  return group;
}

/* ---------- the database, as the save needs it ---------- */

export type DecisionLog = {
  uid: string;
  draft: WineDraft;
  candidate: { id: string | null; score: number | null };
  decision: MatchDecision;
  visual: BulkItem["visual"] | null | undefined;
  shadow: BulkItem["shadowPair"];
};

export type BulkSaveDb = {
  /** Wine of this user's diary entry with that id; null when there is no such entry. Throws when it cannot tell. */
  findEntryWine(entryId: string, uid: string): Promise<string | null>;
  wineExists(wineId: string): Promise<boolean>;
  findBestMatch(name: string, producer: string | null): Promise<WineCandidate | null>;
  /** Fills empty fields of an existing catalogue wine; never overwrites. */
  mergeIntoWine(wineId: string, draft: WineDraft): Promise<void>;
  insertWine(wineId: string, draft: WineDraft, uid: string): Promise<void>;
  findOrCreateVintage(wineId: string, vintage: number | null, alcoholPercent: number | null): Promise<string>;
  insertEntry(entryId: string, item: BulkItem, uid: string, vintageId: string): Promise<void>;
  logAlias(wineId: string, draft: WineDraft, uid: string): Promise<void>;
  logDecision(log: DecisionLog): Promise<void>;
  linkRecognition(item: BulkItem, draft: WineDraft, entryId: string): Promise<void>;
};

export type BulkSaveEnv = {
  db: BulkSaveDb;
  draftOf: (item: BulkItem) => WineDraft;
  report: (error: unknown, context: Record<string, unknown>) => void;
  rowTimeoutMs?: number;
  lookupTimeoutMs?: number;
};

export const ROW_TIMEOUT_MS = 45_000;
const LOOKUP_TIMEOUT_MS = 15_000;

/** Postgres unique violation: for an id we chose ourselves, an earlier attempt landed. */
function isConflict(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: unknown }).code === "23505";
}

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function decisionForNewWine(candidate: WineCandidate | null, item: BulkItem): MatchDecision {
  if (!candidate || candidate.score < 0.6) return "auto_new";
  // Nothing to compare, so nothing was asked: a new wine is the safe outcome.
  if (item.noPhotoCompare) return "auto_new_no_photo";
  return item.visualResolved ? "auto_new_visual" : "user_rejected";
}

async function saveRowOnce(
  item: BulkItem,
  uid: string,
  groupWineIds: string[],
  env: BulkSaveEnv,
  live: () => void,
): Promise<string> {
  const { db } = env;

  // Already in the diary: an earlier attempt, or another tab, saved this row.
  const landed = await db.findEntryWine(item.id, uid);
  if (landed) return landed;

  const draft = env.draftOf(item);
  let wineId: string;
  let decision: MatchDecision;
  let candidate: WineCandidate | null = null;

  // "Same wine" rows share one wine: the one a saved row used, or one that an
  // unfinished attempt of another row of the group already created.
  let reuse = item.sharedWineId ?? null;
  if (!reuse) {
    for (const id of groupWineIds) {
      if (await db.wineExists(id)) {
        reuse = id;
        break;
      }
    }
  }

  if (reuse) {
    wineId = reuse;
    decision = "user_merge";
  } else {
    const [own, found] = await Promise.all([
      db.wineExists(item.newWineId),
      db.findBestMatch(draft.name, draft.producer),
    ]);
    if (own) {
      // An earlier attempt created this row's wine and stopped before the entry.
      wineId = item.newWineId;
      candidate =
        found && found.id !== item.newWineId
          ? found
          : item.candidate
            ? { ...item.candidate, score: item.candidateScore ?? item.candidate.score }
            : null;
      decision = decisionForNewWine(candidate, item);
    } else {
      candidate = found;
      const ambiguous = !!candidate && candidate.score >= 0.6 && candidate.score < 0.85;
      if (candidate && candidate.score >= 0.85) {
        live();
        await db.mergeIntoWine(candidate.id, draft);
        wineId = candidate.id;
        decision = "auto_merge";
      } else if (candidate && ambiguous && !item.noPhotoCompare && item.mergeChoice === "same") {
        live();
        await db.mergeIntoWine(candidate.id, draft);
        wineId = candidate.id;
        decision = item.visualResolved ? "auto_merge_visual" : "user_merge";
      } else {
        live();
        try {
          await db.insertWine(item.newWineId, draft, uid);
        } catch (e) {
          if (!isConflict(e) || !(await db.wineExists(item.newWineId))) throw e;
        }
        wineId = item.newWineId;
        decision = decisionForNewWine(candidate, item);
      }
    }
  }

  live();
  const vintageId = await db.findOrCreateVintage(wineId, draft.vintage, draft.alcohol_percent);

  live();
  try {
    await db.insertEntry(item.id, item, uid, vintageId);
  } catch (e) {
    if (!isConflict(e)) throw e;
    // Our own id is taken: an earlier attempt landed. It did the bookkeeping, or lost it; never twice.
    const existing = await db.findEntryWine(item.id, uid);
    if (!existing) throw e;
    return existing;
  }

  // Bookkeeping only after the entry exists, so a retry never repeats it.
  // None of it can turn a saved wine into a failure.
  const quiet = async (area: string, run: () => Promise<void>) => {
    try {
      live();
      await run();
    } catch (e) {
      env.report(e, { area });
    }
  };
  await Promise.all([
    quiet("bulk.save.alias", () => db.logAlias(wineId, draft, uid)),
    quiet("bulk.save.decision", () =>
      db.logDecision({
        uid,
        draft,
        candidate: {
          id: candidate?.id ?? (reuse ? wineId : null),
          score: candidate?.score ?? (reuse ? item.dupOfScore ?? null : null),
        },
        decision,
        visual: reuse ? item.dupVisual ?? null : item.visual,
        shadow: reuse ? item.dupShadowPair : candidate && candidate.id === item.candidate?.id ? item.shadowPair : null,
      }),
    ),
    quiet("bulk.save.recognition", () =>
      item.recognitionId ? db.linkRecognition(item, draft, item.id) : Promise.resolve(),
    ),
  ]);
  return wineId;
}

/**
 * Saves one row and returns the wine it ended up on. Throws only when the row
 * is certainly not in the diary as far as we can tell.
 */
export async function saveRow(
  item: BulkItem,
  uid: string,
  groupWineIds: string[],
  env: BulkSaveEnv,
): Promise<string> {
  let abandoned = false;
  const live = () => {
    if (abandoned) throw new Error("Save abandoned");
  };
  try {
    return await within(saveRowOnce(item, uid, groupWineIds, env, live), env.rowTimeoutMs ?? ROW_TIMEOUT_MS);
  } catch (e) {
    // Stop whatever is left of this attempt, then ask once more: a write whose
    // reply was lost, or that outlived the timeout, has still saved the wine.
    abandoned = true;
    try {
      const landed = await within(env.db.findEntryWine(item.id, uid), env.lookupTimeoutMs ?? LOOKUP_TIMEOUT_MS);
      if (landed) return landed;
    } catch {
      /* cannot tell, so it stays in the batch */
    }
    throw e;
  }
}

/* ---------- the whole batch ---------- */

export type BatchResult = {
  /** what is still in the batch: failed rows, rows with no name, loose back labels */
  items: BulkItem[];
  ok: number;
  failed: number;
  left: number;
  anyTasted: boolean;
};

export async function saveBatch(args: BulkSaveEnv & {
  items: BulkItem[];
  uid: string;
  /** writes the batch for this user; false when it could not be written */
  store: { write: (items: BulkItem[]) => boolean };
  newId: () => string;
  onChange?: (items: BulkItem[]) => void;
  onProgress?: (done: number) => void;
}): Promise<BatchResult> {
  const { uid, store } = args;
  let storeReported = false;
  let working: BulkItem[] = [];
  const persist = () => {
    let written = false;
    try {
      written = store.write(working);
    } catch {
      written = false;
    }
    if (!written && !storeReported) {
      storeReported = true;
      args.report(new Error("The bulk import batch could not be stored on this device"), {
        area: "bulk.save.storage",
      });
    }
    args.onChange?.(working);
  };

  // Discarded rows go, with the back label folded into them. Every row has both
  // of its ids in storage before the first write to the database.
  const gone = new Set(args.items.filter((i) => i.discarded).map((i) => i.id));
  working = args.items
    .filter((i) => !gone.has(i.id) && !(i.pairedIntoId && gone.has(i.pairedIntoId)))
    .map((i) => (i.newWineId ? i : { ...i, newWineId: args.newId() }));
  persist();

  let ok = 0;
  let failed = 0;
  let anyTasted = false;
  const queue = working.filter(isSavable).map((i) => i.id);

  for (const id of queue) {
    const item = working.find((i) => i.id === id);
    if (!item) continue;
    const group = sameWineGroup(working, id);
    const groupWineIds = working.filter((i) => group.has(i.id) && i.newWineId).map((i) => i.newWineId);
    try {
      const wineId = await saveRow(item, uid, groupWineIds, args);
      // Confirmed saved: it leaves the batch now, with its back label, and the
      // rows marked as the same wine learn which wine that is, in one write.
      working = working
        .filter((r) => r.id !== id && r.pairedIntoId !== id)
        .map((r) => (group.has(r.id) ? { ...r, sharedWineId: wineId } : r));
      ok++;
      if (item.entryStatus === "tasted") anyTasted = true;
    } catch (e) {
      failed++;
      working = working.map((r) => (r.id === id ? { ...r, saveFailed: true } : r));
      args.report(e, { area: "bulk.save.row" });
    }
    persist();
    args.onProgress?.(ok + failed);
  }

  return { items: working, ok, failed, left: rowsLeft(working), anyTasted };
}
