import { z } from "zod";
import { rateLimit } from "express-rate-limit";
/** Shared limiter: weather reads/checks and plan generation share one per-IP budget. */
export const modeBody = z.object({ mode: z.enum(["demo", "live"]) });
export const expensiveLimit = rateLimit({
  windowMs: 60000,
  limit: 12,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Đang xử lý quá nhiều yêu cầu. Hãy chờ một chút." },
});
