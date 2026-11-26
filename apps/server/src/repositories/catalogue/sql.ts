import { db, one } from "../../db.js";
import { RETIRED_DALAT_IDS } from "./rules.js";
import type { CatalogueRepository, CityRow, PlaceRow } from "./types.js";

/** Legacy PostgreSQL/PGlite implementation; queries unchanged from the original handlers. */
export const sqlCatalogue: CatalogueRepository = {
  kind: "sql",
  async listCities() {
    return (await db.query<CityRow>("SELECT * FROM cities ORDER BY id")).rows;
  },
  async listPlaces(filter) {
    return (
      await db.query<PlaceRow>(
        `SELECT p.* FROM places p JOIN cities c ON c.id=p.city_id WHERE ($1::text IS NULL OR p.city_id=$1) AND ($2::text IS NULL OR p.name ILIKE '%'||$2||'%' OR p.category ILIKE '%'||$2||'%' OR c.name ILIKE '%'||$2||'%') AND ($3::text IS NULL OR p.environment=$3) AND ($4::text IS NULL OR p.category=$4)
         AND NOT (p.id = ANY($5::text[]) AND p.data_quality LIKE 'THAM KHẢO:%') ORDER BY p.id`,
        [
          filter.cityId || null,
          filter.q || null,
          filter.environment || null,
          filter.category || null,
          [...RETIRED_DALAT_IDS],
        ],
      )
    ).rows;
  },
  async getPlace(id) {
    return one<PlaceRow>("SELECT * FROM places WHERE id=$1", [id]);
  },
};
