import type { Firestore } from "firebase-admin/firestore";
import { cityRowToDoc, placeRowToDoc } from "../repositories/catalogue/mapping.js";
import type { CityRow, PlaceRow } from "../repositories/catalogue/types.js";

/** Seed-owned records may be refreshed; anything else is operator data and is never overwritten. */
export const isSeedOwned = (dataQuality: unknown) =>
  typeof dataQuality === "string" &&
  (dataQuality.startsWith("THAM KHẢO:") || dataQuality.startsWith("OSM:"));

export type SeedReport = {
  cities: number;
  places: { written: number; skippedOperatorOwned: string[] };
  visibleByCity: Record<string, number>;
  totalByCity: Record<string, number>;
};

/**
 * Idempotent catalogue seed: same IDs, same visibility rule and same fields on every run.
 * createdAt of existing cities is preserved. Writes go in batches below the 500-op limit.
 */
export async function seedCatalogue(
  db: Firestore,
  cities: CityRow[],
  places: PlaceRow[],
  now = new Date(),
): Promise<SeedReport> {
  const report: SeedReport = {
    cities: 0,
    places: { written: 0, skippedOperatorOwned: [] },
    visibleByCity: {},
    totalByCity: {},
  };
  const writes: [FirebaseFirestore.DocumentReference, object][] = [];
  const cityRefs = cities.map((c) => db.collection("cities").doc(c.id));
  const citySnaps = cityRefs.length ? await db.getAll(...cityRefs) : [];
  cities.forEach((c, i) => {
    const doc = cityRowToDoc(c, now);
    const existing = citySnaps[i];
    writes.push([cityRefs[i], existing.exists ? { ...doc, createdAt: existing.get("createdAt") ?? doc.createdAt } : doc]);
    report.cities++;
  });
  const placeRefs = places.map((p) => db.collection("places").doc(p.id));
  const placeSnaps: FirebaseFirestore.DocumentSnapshot[] = [];
  for (let i = 0; i < placeRefs.length; i += 300)
    placeSnaps.push(...(await db.getAll(...placeRefs.slice(i, i + 300))));
  places.forEach((p, i) => {
    const existing = placeSnaps[i];
    if (existing.exists && !isSeedOwned(existing.get("dataQuality"))) {
      report.places.skippedOperatorOwned.push(p.id);
      return;
    }
    const doc = placeRowToDoc(p, now);
    writes.push([placeRefs[i], doc]);
    report.places.written++;
    report.totalByCity[p.city_id] = (report.totalByCity[p.city_id] || 0) + 1;
    if (doc.catalogVisible)
      report.visibleByCity[p.city_id] = (report.visibleByCity[p.city_id] || 0) + 1;
  });
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const [ref, data] of writes.slice(i, i + 400)) batch.set(ref, data);
    await batch.commit();
  }
  return report;
}
