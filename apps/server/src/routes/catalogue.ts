import { Router } from "express";
import { z } from "zod";
import { catalogue } from "../repositories/index.js";
import { cityView, placeView } from "../store.js";
import { assert, route } from "../utils.js";
import { key } from "../http/params.js";

/** Cities and places. Storage is chosen by the catalogue repository (SQL or Firestore). */
export const catalogueRoutes = Router();
catalogueRoutes.get(
  "/cities",
  route(async (_req, res) =>
    res.json((await catalogue().listCities()).map(cityView)),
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
    res.json((await catalogue().listPlaces(q)).map(placeView));
  }),
);
catalogueRoutes.get(
  "/places/:id",
  route(async (req, res) => {
    const p = await catalogue().getPlace(key(req.params.id));
    assert(p, 404, "Không tìm thấy địa điểm.");
    res.json(placeView(p));
  }),
);
