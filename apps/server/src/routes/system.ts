import { Router } from "express";
import { config } from "../config.js";
import { db } from "../db.js";
import { route } from "../utils.js";

/** Health check (public). */
export const systemRoutes = Router();
systemRoutes.get(
  "/health",
  route(async (_req, res) => {
    await db.query("SELECT 1");
    res.json({
      status: "ok",
      database: db.kind,
      llmConfigured: !!config.openaiKey,
      demoEnabled: config.allowDemo,
    });
  }),
);
