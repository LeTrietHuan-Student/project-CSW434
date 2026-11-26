import { Router } from "express";
import { z } from "zod";
import { db, one } from "../db.js";
import { cityView, placeView } from "../store.js";
import { assert, route } from "../utils.js";
import { key } from "../http/params.js";

/** Cities and places. */
export const catalogueRoutes = Router();
catalogueRoutes.get(
  "/cities",
  route(async (_req, res) =>
    res.json(
      (await db.query("SELECT * FROM cities ORDER BY id")).rows.map(cityView),
    ),
  ),
);
catalogueRoutes.get(
  "/places",
  route(async (req, res) => {
    const q = z
      .object({
        cityId: z.string().optional(),
        q: z.string().max(100).optional(),
        environment: z.enum(["INDOOR", "OUTDOOR"]).optional(),
        category: z.string().max(80).optional(),
      })
      .parse(req.query);
    res.json(
      (
        await db.query(
          `SELECT p.* FROM places p JOIN cities c ON c.id=p.city_id WHERE ($1::text IS NULL OR p.city_id=$1) AND ($2::text IS NULL OR p.name ILIKE '%'||$2||'%' OR p.category ILIKE '%'||$2||'%' OR c.name ILIKE '%'||$2||'%') AND ($3::text IS NULL OR p.environment=$3) AND ($4::text IS NULL OR p.category=$4)
           AND NOT (p.id IN ('dalat-02','dalat-05','dalat-12','dalat-16','dalat-17','dalat-21','dalat-22','dalat-28','dalat-31','dalat-33','dalat-34','dalat-36','dalat-37','dalat-38','dalat-39') AND p.data_quality LIKE 'THAM KHẢO:%') ORDER BY p.id`,
          [
            q.cityId || null,
            q.q || null,
            q.environment || null,
            q.category || null,
          ],
        )
      ).rows.map(placeView),
    );
  }),
);
catalogueRoutes.get(
  "/places/:id",
  route(async (req, res) => {
    const p = await one("SELECT * FROM places WHERE id=$1", [
      key(req.params.id),
    ]);
    assert(p, 404, "Không tìm thấy địa điểm.");
    res.json(placeView(p));
  }),
);
