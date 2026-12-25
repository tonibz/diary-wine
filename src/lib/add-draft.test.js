import { test, expect } from "bun:test";
import {
  ADD_DRAFT_MAX_AGE_MS,
  ADD_DRAFT_PREFIX,
  clearAddDraft,
  clearAllAddDrafts,
  draftPhotoPath,
  readAddDraft,
  writeAddDraft,
} from "./add-draft";

function memoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    dump: () => [...map.values()].join("\n"),
  };
}

const draft = (over = {}) => ({
  bottle: { name: "Imperial Reserva", producer: "CVNE", appellation: "Rioja", region: "", country: "Spain", vintage: "2019", wine_type: "red", grapes: ["Tempranillo"], alcohol_percent: "" },
  photoPath: "user-1/front.jpg",
  backPhotoPath: null,
  recognitionId: "rec-1",
  modelData: { name: "Imperial Reserva", confidence: 0.9 },
  inferredFields: ["wine_type"],
  dataSource: "inferred",
  referenceValues: {},
  status: "tasted",
  rating: 4,
  tastedOn: "2026-12-24",
  tastedFromPhoto: false,
  place: "",
  placeFromPhoto: false,
  company: "",
  notes: "Cherry, leather",
  pricePaid: "32",
  priceCurrency: "EUR",
  priceContext: "restaurant",
  ...over,
});

test("the form comes back as it was left, per user", () => {
  const s = memoryStorage();
  writeAddDraft(s, "user-1", draft(), 1000);
  expect(readAddDraft(s, "user-1", 2000)).toEqual(draft());
  expect(readAddDraft(s, "user-2", 2000)).toBeNull();
});

test("drafts older than 7 days are ignored and removed", () => {
  const s = memoryStorage();
  writeAddDraft(s, "user-1", draft(), 0);
  expect(readAddDraft(s, "user-1", ADD_DRAFT_MAX_AGE_MS)).not.toBeNull();
  expect(readAddDraft(s, "user-1", ADD_DRAFT_MAX_AGE_MS + 1)).toBeNull();
  expect(s.getItem(`${ADD_DRAFT_PREFIX}user-1`)).toBeNull();
});

test("signed URLs are never stored, only storage paths", () => {
  const s = memoryStorage();
  const signed = "https://x.supabase.co/storage/v1/object/sign/wine-photos/user-1/front.jpg?token=abc";
  writeAddDraft(s, "user-1", draft({ photoPath: signed, backPhotoPath: "user-1/back.jpg?token=abc" }), 1);
  expect(s.dump()).not.toContain("token=");
  expect(s.dump()).not.toContain("https://");
  const back = readAddDraft(s, "user-1", 2);
  expect(back.photoPath).toBeNull();
  expect(back.backPhotoPath).toBeNull();
  expect(draftPhotoPath("user-1/front.jpg")).toBe("user-1/front.jpg");
  expect(draftPhotoPath("blob:http://localhost/abc")).toBeNull();
});

test("an untouched form is not kept", () => {
  const s = memoryStorage();
  const empty = draft({
    bottle: { name: "", producer: "", appellation: "", region: "", country: "", vintage: "", wine_type: "", grapes: [], alcohol_percent: "" },
    photoPath: null, rating: 0, notes: "", pricePaid: "",
  });
  writeAddDraft(s, "user-1", empty, 1);
  expect(s.length).toBe(0);
});

test("cleared on save, and for every user on sign-out", () => {
  const s = memoryStorage();
  writeAddDraft(s, "user-1", draft(), 1);
  writeAddDraft(s, "user-2", draft(), 1);
  s.setItem("wine-diary-language", "es");
  clearAddDraft(s, "user-1");
  expect(readAddDraft(s, "user-1", 2)).toBeNull();
  expect(readAddDraft(s, "user-2", 2)).not.toBeNull();
  clearAllAddDrafts(s);
  expect(readAddDraft(s, "user-2", 2)).toBeNull();
  expect(s.getItem("wine-diary-language")).toBe("es");
});

test("a corrupted draft is dropped, not thrown", () => {
  const s = memoryStorage();
  s.setItem(`${ADD_DRAFT_PREFIX}user-1`, "{not json");
  expect(readAddDraft(s, "user-1", 1)).toBeNull();
  expect(s.length).toBe(0);
});
