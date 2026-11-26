import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { config } from "./config.js";
import { auth } from "./auth.js";
import { HttpError } from "./utils.js";
import { errorHandler, notFound } from "./http/errors.js";
import { systemRoutes } from "./routes/system.js";
import { authRoutes, publicAuthRoutes } from "./routes/auth.js";
import { catalogueRoutes } from "./routes/catalogue.js";
import { groupRoutes } from "./routes/groups.js";
import { collaborationRoutes } from "./routes/collaboration.js";
import { planRoutes } from "./routes/plans.js";
import { weatherRoutes } from "./routes/weather.js";
export { validateCommentTarget } from "./routes/collaboration.js";

export const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || config.corsOrigins.includes(origin)) cb(null, true);
      else cb(new HttpError(403, "Nguồn truy cập chưa được cho phép."));
    },
  }),
);
app.use(express.json({ limit: "128kb" }));
app.use(
  "/api",
  rateLimit({
    windowMs: 60000,
    limit: 300,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Thao tác quá nhanh. Hãy thử lại sau." },
  }),
);

const api = express.Router();
app.use("/api", api);
// Public routes first: everything mounted after `auth` requires a valid Bearer token.
api.use(systemRoutes);
api.use(publicAuthRoutes);
api.use(auth);
api.use(authRoutes);
api.use(catalogueRoutes);
api.use(groupRoutes);
api.use(collaborationRoutes);
api.use(planRoutes);
api.use(weatherRoutes);

app.use(notFound);
app.use(errorHandler);
