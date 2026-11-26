import { Router } from "express";
import { config } from "../config.js";
import { db } from "../db.js";
import { route } from "../utils.js";
import { usesFirestore } from "../repositories/index.js";
import { firestoreReady } from "../firebase/admin.js";

/** Health check (public). Returns 503 when an enabled data store is unreachable. */
export const systemRoutes = Router();
systemRoutes.get(
  "/health",
  route(async (_req, res) => {
    await db.query("SELECT 1");
    const firestore = usesFirestore()
      ? { domains: [...config.firestoreDomains], ready: await firestoreReady() }
      : undefined;
    res.status(firestore && !firestore.ready ? 503 : 200).json({
      status: firestore && !firestore.ready ? "degraded" : "ok",
      database: db.kind,
      ...(firestore ? { firestore } : {}),
      llmConfigured: !!config.openaiKey,
      demoEnabled: config.allowDemo,
    });
  }),
);
