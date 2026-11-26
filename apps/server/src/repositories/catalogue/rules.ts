import type { CityRow, PlaceFilter, PlaceRow } from "./types.js";

/**
 * Legacy Đà Lạt seed records without a confident OSM match (docs/TRAVEL-MAP.md, C12).
 * They stay in the database for history but are hidden from listings while they still
 * carry the seed label. An operator-edited record (other label) becomes visible again.
 */
export const RETIRED_DALAT_IDS = [
  "dalat-02", "dalat-05", "dalat-12", "dalat-16", "dalat-17",
  "dalat-21", "dalat-22", "dalat-28", "dalat-31", "dalat-33",
  "dalat-34", "dalat-36", "dalat-37", "dalat-38", "dalat-39",
] as const;
const retired = new Set<string>(RETIRED_DALAT_IDS);
export const isCatalogVisible = (row: Pick<PlaceRow, "id" | "data_quality">) =>
  !(retired.has(row.id) && row.data_quality.startsWith("THAM KHẢO:"));

/** Case-insensitive substring, the same semantics as the SQL ILIKE '%q%' search. */
const contains = (value: string, q: string) =>
  value.toLocaleLowerCase("vi").includes(q.toLocaleLowerCase("vi"));

/** In-memory filter used by the Firestore repository over one city's small catalogue. */
export function filterPlaces(
  rows: PlaceRow[],
  cities: Pick<CityRow, "id" | "name">[],
  filter: PlaceFilter,
) {
  const cityName = new Map(cities.map((c) => [c.id, c.name]));
  return rows
    .filter((p) => isCatalogVisible(p))
    .filter((p) => !filter.cityId || p.city_id === filter.cityId)
    .filter(
      (p) =>
        !filter.q ||
        contains(p.name, filter.q) ||
        contains(p.category, filter.q) ||
        contains(cityName.get(p.city_id) || "", filter.q),
    )
    .filter((p) => !filter.environment || p.environment === filter.environment)
    .filter((p) => !filter.category || p.category === filter.category)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
