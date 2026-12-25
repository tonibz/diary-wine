import { test, expect } from "bun:test";
import { draftOf, newItem } from "./bulk-import";
import { BULK_STORAGE_KEY, bulkStorageKey, readBatch, saveBatch, writeBatch } from "./bulk-save";

/* The real save code (saveBatch, the one the screen calls) against an
 * in-memory database that enforces primary keys, and an in-memory localStorage. */

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const CRASH = { message: "tab closed" };
const tick = () => new Promise((r) => setTimeout(r, 0));
const norm = (s) => (s ?? "").trim().toLowerCase();
let ids = 0;
const newId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;

/** One switch for "the tab closed": from then on nothing reads or writes anything. */
function control() {
  return { step: 0, crashAt: null, dead: false };
}
/** Runs a write with a possible stop before it and after it. */
function guarded(ctl, write) {
  if (ctl.dead) throw CRASH;
  if (ctl.step++ === ctl.crashAt) { ctl.dead = true; throw CRASH; }
  const out = write();
  if (ctl.step++ === ctl.crashAt) { ctl.dead = true; throw CRASH; }
  return out;
}

function memoryStorage(ctl) {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => guarded(ctl, () => { map.set(k, String(v)); }),
    removeItem: (k) => guarded(ctl, () => { map.delete(k); }),
  };
}

function memoryDb(ctl, faults = {}) {
  const t = { entries: new Map(), wines: new Map(), vintages: new Map(), aliases: [], decisions: [], recognitions: [] };
  const conflict = () => ({ code: "23505", message: "duplicate key value violates unique constraint" });
  const read = async (fn) => { await tick(); if (ctl.dead) throw CRASH; return fn(); };
  const write = async (name, key, fn) => {
    await tick();
    const fault = faults[name]?.(key);
    if (fault === "fail") throw { message: "network down" };
    const out = guarded(ctl, fn);
    if (fault === "lost") throw { message: "reply lost" };
    if (fault === "hang") return new Promise(() => {});
    return out;
  };
  const db = {
    findEntryWine: (id, uid) => read(() => {
      const e = t.entries.get(id);
      return e && e.user_id === uid ? t.vintages.get(e.vintageId).wineId : null;
    }),
    wineExists: (id) => read(() => t.wines.has(id)),
    findBestMatch: (name, producer) => read(() => {
      for (const w of t.wines.values()) {
        if (norm(w.name) === norm(name) && norm(w.producer) === norm(producer)) {
          return { id: w.id, name: w.name, producer: w.producer, region: null, country: null, score: 1 };
        }
      }
      return null;
    }),
    mergeIntoWine: (id) => write("mergeIntoWine", id, () => {}),
    insertWine: (id, draft) => write("insertWine", id, () => {
      if (t.wines.has(id)) throw conflict();
      t.wines.set(id, { id, name: draft.name, producer: draft.producer });
    }),
    findOrCreateVintage: (wineId, vintage) => write("findOrCreateVintage", wineId, () => {
      const key = `${wineId}|${vintage ?? -1}`;
      if (!t.vintages.has(key)) t.vintages.set(key, { id: key, wineId });
      return key;
    }),
    insertEntry: (id, item, uid, vintageId) => write("insertEntry", id, () => {
      if (t.entries.has(id)) throw conflict();
      t.entries.set(id, { id, user_id: uid, vintageId, notes: item.notes, rating: item.rating });
    }),
    logAlias: (wineId) => write("logAlias", wineId, () => { t.aliases.push(wineId); }),
    logDecision: (log) => write("logDecision", log.decision, () => { t.decisions.push(log.decision); }),
    linkRecognition: (item) => write("linkRecognition", item.id, () => { t.recognitions.push(item.id); }),
  };
  return { db, t };
}

function row(n, name, extra = {}) {
  const item = newItem(`aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`);
  return {
    ...item,
    status: "done",
    confidence: 0.9,
    photoPath: `${USER}/photo-${n}.jpg`,
    fields: { ...item.fields, name, producer: "Bodega " + n },
    notes: `note ${n}`,
    rating: (n % 5) + 1,
    ...extra,
  };
}

function world(items, faults) {
  const ctl = control();
  const storage = memoryStorage(ctl);
  const { db, t } = memoryDb(ctl, faults);
  if (items) writeBatch(storage, USER, items, "review");
  ctl.step = 0;
  const reports = [];
  /** Loads the batch from storage only, as a reload does, and saves it. */
  const save = async (opts = {}) => {
    const stored = readBatch(storage, USER, newId);
    if (!stored) return { items: [], ok: 0, failed: 0, left: 0, anyTasted: false };
    return saveBatch({
      items: stored.items,
      uid: USER,
      db,
      store: { write: (list) => writeBatch(storage, USER, list, "review") },
      draftOf,
      newId,
      report: (e, context) => reports.push({ e, context }),
      rowTimeoutMs: 200,
      lookupTimeoutMs: 200,
      ...opts,
    });
  };
  const stored = () => readBatch(storage, USER, newId)?.items ?? [];
  const winesOfEntries = () => new Set([...t.entries.values()].map((e) => t.vintages.get(e.vintageId)?.wineId));
  return { ctl, storage, db, t, save, stored, reports, winesOfEntries };
}

test("failure: failed rows stay with what was typed, and a second save completes without duplicates", async () => {
  const rows = [1, 2, 3, 4, 5].map((n) => row(n, `Wine ${n}`));
  const failing = new Set([rows[1].id, rows[3].id]);
  let broken = true;
  const w = world(rows, { insertEntry: (id) => (broken && failing.has(id) ? "fail" : null) });

  const first = await w.save();
  expect([first.ok, first.failed, first.left]).toEqual([3, 2, 2]);
  expect([...w.t.entries.keys()].sort()).toEqual([rows[0].id, rows[2].id, rows[4].id]);
  const left = w.stored();
  expect(left.map((i) => i.id)).toEqual([rows[1].id, rows[3].id]);
  expect(left.map((i) => [i.notes, i.rating, i.fields.name, i.saveFailed])).toEqual([
    ["note 2", 3, "Wine 2", true],
    ["note 4", 5, "Wine 4", true],
  ]);
  expect(w.reports.filter((r) => r.context.area === "bulk.save.row").length).toBe(2);

  broken = false;
  const second = await w.save();
  expect([second.ok, second.failed, second.left]).toEqual([2, 0, 0]);
  expect(w.t.entries.size).toBe(5);
  expect(w.t.wines.size).toBe(5);
  expect(w.t.aliases.length).toBe(5);
  expect(w.t.decisions.length).toBe(5);
  expect(w.storage.map.has(bulkStorageKey(USER))).toBe(false);
});

/** Rows 1 and 2 are different wines; row 3 is marked as the same wine as row 1. */
function batchOfThree() {
  const a = row(1, "Imperial Reserva");
  const b = row(2, "Vina Bosconia");
  const c = row(3, "Imperial Rva", { dupOfId: a.id, dupOfScore: 0.7, dupChoice: "same", recognitionId: "rec-3" });
  return [a, b, c];
}

test("tab closed mid-save: stopping at every step never duplicates or loses anything", async () => {
  const clean = world(batchOfThree());
  await clean.save();
  const steps = clean.ctl.step;
  expect(clean.t.entries.size).toBe(3);
  expect(clean.t.wines.size).toBe(2);
  expect(steps).toBeGreaterThan(20);

  for (let crashAt = 0; crashAt < steps; crashAt++) {
    const rows = batchOfThree();
    const w = world(rows);
    w.ctl.crashAt = crashAt;
    await w.save().catch(() => {});
    // the tab is gone; a new one opens with nothing but storage and the database
    w.ctl.dead = false;
    w.ctl.crashAt = null;
    const again = await w.save();
    const where = `stopped at step ${crashAt}`;
    expect([where, again.failed, again.left]).toEqual([where, 0, 0]);
    expect([where, [...w.t.entries.keys()].sort()]).toEqual([where, rows.map((r) => r.id).sort()]);
    expect([where, w.t.wines.size]).toEqual([where, 2]); // no extra wine
    for (const wineId of w.winesOfEntries()) expect([where, w.t.wines.has(wineId)]).toEqual([where, true]); // none lost
    expect([where, w.winesOfEntries().size]).toEqual([where, 2]);
    const wineOf = (r) => w.t.vintages.get(w.t.entries.get(r.id).vintageId).wineId;
    expect([where, wineOf(rows[2])]).toEqual([where, wineOf(rows[0])]);
    expect([where, w.t.aliases.length <= 3, w.t.decisions.length <= 3, w.t.recognitions.length <= 1])
      .toEqual([where, true, true, true]); // bookkeeping never repeated
    expect([where, w.storage.map.size]).toEqual([where, 0]);
  }
});

test("a write that lands but whose reply is lost does not duplicate", async () => {
  for (const lostOn of ["insertEntry", "insertWine"]) {
    let once = true;
    const w = world([row(1, "Wine 1")], { [lostOn]: () => (once ? ((once = false), "lost") : null) });
    const first = await w.save();
    if (lostOn === "insertEntry") {
      // the entry is there: counted as saved, and gone from the batch
      expect([first.ok, first.failed, first.left]).toEqual([1, 0, 0]);
    } else {
      expect([first.ok, first.failed, first.left]).toEqual([0, 1, 1]);
      const second = await w.save();
      expect([second.ok, second.failed, second.left]).toEqual([1, 0, 0]);
    }
    expect(w.t.entries.size).toBe(1);
    expect(w.t.wines.size).toBe(1);
    expect(w.stored()).toEqual([]);
  }
});

test("a write that lands but never answers times out without a duplicate", async () => {
  let once = true;
  const w = world([row(1, "Wine 1"), row(2, "Wine 2")], { insertEntry: () => (once ? ((once = false), "hang") : null) });
  const first = await w.save({ rowTimeoutMs: 30 });
  expect([first.ok, first.failed, first.left]).toEqual([2, 0, 0]);
  expect(w.t.entries.size).toBe(2);
  expect(w.t.wines.size).toBe(2);
  await w.save();
  expect(w.t.entries.size).toBe(2);
});

test("two tabs saving the same stored batch: no duplicate entries or wines", async () => {
  const rows = batchOfThree();
  const w = world(rows);
  const [one, two] = await Promise.all([w.save(), w.save()]);
  expect(one.failed + two.failed).toBe(0);
  expect([...w.t.entries.keys()].sort()).toEqual(rows.map((r) => r.id).sort());
  expect(w.t.wines.size).toBe(2);
  expect(w.winesOfEntries().size).toBe(2);
});

test("'same wine' rows interrupted between the two still share one wine", async () => {
  const rows = batchOfThree();
  let broken = true;
  const w = world(rows, { findOrCreateVintage: () => (broken && w.t.entries.size >= 2 ? "fail" : null) });
  const first = await w.save();
  expect([first.ok, first.failed]).toEqual([2, 1]);
  const [left] = w.stored();
  const wineOfFirst = w.t.vintages.get(w.t.entries.get(rows[0].id).vintageId).wineId;
  expect(left.id).toBe(rows[2].id);
  expect(left.sharedWineId).toBe(wineOfFirst); // stored when row 1 left the batch
  broken = false;
  await w.save();
  expect(w.t.entries.size).toBe(3);
  expect(w.t.wines.size).toBe(2);
  expect(w.t.vintages.get(w.t.entries.get(rows[2].id).vintageId).wineId).toBe(wineOfFirst);

  // the other way round: the first row fails, the second saves, the first is retried
  const rows2 = batchOfThree();
  let broken2 = true;
  const w2 = world(rows2, { insertEntry: (id) => (broken2 && id === rows2[0].id ? "fail" : null) });
  await w2.save();
  broken2 = false;
  await w2.save();
  expect(w2.t.entries.size).toBe(3);
  expect(w2.t.wines.size).toBe(2);
  expect(w2.winesOfEntries().size).toBe(2);
});

test("an unnamed row, a loose back label and a paired back label: what stays and what goes", async () => {
  const front = row(1, "Wine 1");
  const back = row(2, "", { side: "back", pairedIntoId: front.id });
  const unnamed = row(3, "", { notes: "smoky" });
  const loose = row(4, "", { side: "back" });
  const binned = row(5, "Wine 5", { discarded: true });
  const w = world([{ ...front, pairedBackId: back.id, backPhotoPath: back.photoPath }, back, unnamed, loose, binned]);
  const result = await w.save();
  expect([result.ok, result.failed, result.left]).toEqual([1, 0, 2]);
  expect(w.t.entries.size).toBe(1);
  expect(w.stored().map((i) => [i.id, i.notes])).toEqual([[unnamed.id, "smoky"], [loose.id, "note 4"]]);
});

test("one batch per user: another user's batch is never shown", () => {
  const ctl = control();
  const storage = memoryStorage(ctl);
  writeBatch(storage, USER, [row(1, "Wine 1")], "review");
  expect(readBatch(storage, OTHER, newId)).toBeNull();
  expect(readBatch(storage, USER, newId).items.length).toBe(1);

  // a batch stored by the old version, with no user in its key
  const old = [row(1, "Wine 1"), row(2, "Wine 2")].map(({ newWineId: _drop, ...rest }) => rest);
  const legacy = memoryStorage(control());
  legacy.map.set(BULK_STORAGE_KEY, JSON.stringify({ phase: "review", items: old }));
  expect(readBatch(legacy, OTHER, newId)).toBeNull();
  expect(legacy.map.has(BULK_STORAGE_KEY)).toBe(true); // left alone
  expect(legacy.map.has(bulkStorageKey(OTHER))).toBe(false);

  const mine = readBatch(legacy, USER, newId);
  expect(mine.items.map((i) => i.id)).toEqual(old.map((i) => i.id));
  expect(mine.items.every((i) => typeof i.newWineId === "string" && i.newWineId.length > 0)).toBe(true);
  expect(legacy.map.has(BULK_STORAGE_KEY)).toBe(false); // taken over, old key deleted
  // the new ids were stored at once: a second load returns the same ones
  expect(readBatch(legacy, USER, newId).items.map((i) => i.newWineId)).toEqual(mine.items.map((i) => i.newWineId));

  // one photo from somebody else's folder: not taken over
  const mixed = memoryStorage(control());
  mixed.map.set(BULK_STORAGE_KEY, JSON.stringify({ phase: "review", items: [old[0], { ...old[1], photoPath: `${OTHER}/x.jpg` }] }));
  expect(readBatch(mixed, USER, newId)).toBeNull();
  expect(mixed.map.has(BULK_STORAGE_KEY)).toBe(true);
});

test("storage that cannot be written is reported once per save and does not stop the save", async () => {
  const w = world([row(1, "Wine 1"), row(2, "Wine 2")]);
  const result = await w.save({ store: { write: () => false } });
  expect([result.ok, result.failed]).toEqual([2, 0]);
  expect(w.reports.filter((r) => r.context.area === "bulk.save.storage").length).toBe(1);
});

test("a row that is already in the diary is not inserted, matched or logged again", async () => {
  const w = world([row(1, "Wine 1")]);
  // the save lands, but the batch cannot be updated on this device
  await w.save({ store: { write: () => false } });
  expect(w.stored().length).toBe(1);
  const calls = [];
  const spied = Object.fromEntries(
    Object.entries(w.db).map(([name, fn]) => [name, (...a) => { calls.push(name); return fn(...a); }]),
  );
  const again = await w.save({ db: spied });
  expect([again.ok, again.failed, again.left]).toEqual([1, 0, 0]);
  expect(calls).toEqual(["findEntryWine"]);
  expect([w.t.entries.size, w.t.wines.size, w.t.aliases.length, w.t.decisions.length]).toEqual([1, 1, 1, 1]);
  expect(w.stored()).toEqual([]);
});
