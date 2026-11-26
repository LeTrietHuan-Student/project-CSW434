import { FieldPath, type Query } from "firebase-admin/firestore";
import { firestore } from "../../firebase/admin.js";
import { cityDocToRow, placeDocToRow } from "./mapping.js";
import { filterPlaces } from "./rules.js";
import type { CatalogueRepository, CityRow, PlaceRow } from "./types.js";

const PAGE = 500;
/** Read every document of a query in pages, so a listing is never silently truncated (C08). */
async function readAll(query: Query) {
  const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  let page = query.orderBy(FieldPath.documentId()).limit(PAGE);
  for (;;) {
    const snap = await page.get();
    docs.push(...snap.docs);
    if (snap.size < PAGE) return docs;
    page = query.orderBy(FieldPath.documentId()).startAfter(snap.docs.at(-1)!.id).limit(PAGE);
  }
}

/**
 * Firestore implementation. Filters run in memory over one city's small catalogue,
 * so no composite index is needed and search semantics match the SQL ILIKE version.
 */
export const firestoreCatalogue: CatalogueRepository = {
  kind: "firestore",
  async listCities() {
    const docs = await readAll(firestore().collection("cities"));
    return docs.map((d) => cityDocToRow(d.id, d.data()));
  },
  async listPlaces(filter) {
    const places = firestore().collection("places");
    const [cities, docs] = await Promise.all([
      this.listCities(),
      readAll(filter.cityId ? places.where("cityId", "==", filter.cityId) : places),
    ]);
    const rows: PlaceRow[] = docs.map((d) => placeDocToRow(d.id, d.data()));
    return filterPlaces(rows, cities as CityRow[], filter);
  },
  async getPlace(id) {
    const snap = await firestore().collection("places").doc(id).get();
    return snap.exists ? placeDocToRow(snap.id, snap.data()!) : undefined;
  },
};
