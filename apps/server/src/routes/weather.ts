import { Router } from "express";
import { z } from "zod";
import { db } from "../db.js";
import { membership } from "../auth.js";
import { alertView } from "../store.js";
import { assert, HttpError, route } from "../utils.js";
import { checkWeather, rainReport, validateMode, verificationStats } from "../services.js";
import { getWeather } from "../weather.js";
import { key } from "../http/params.js";
import { expensiveLimit, modeBody } from "../http/limits.js";

/** Weather, rain checks/reports, alerts, verification and radar. */
export const weatherRoutes = Router();
weatherRoutes.get(
  "/groups/:id/weather",
  expensiveLimit,
  route(async (req, res) => {
    const g = await membership(key(req.params.id), req.userId),
      { mode } = modeBody.parse({ mode: req.query.mode || "live" });
    validateMode(g, mode);
    res.json((await getWeather(g, mode)).summary);
  }),
);
weatherRoutes.post(
  "/groups/:id/weather/check",
  expensiveLimit,
  route(async (req, res) => {
    const { mode } = modeBody.parse(req.body);
    res.json(await checkWeather(key(req.params.id), req.userId, mode));
  }),
);
weatherRoutes.post(
  "/groups/:id/demo/rain",
  expensiveLimit,
  route(async (req, res) =>
    res.json(await checkWeather(key(req.params.id), req.userId, "demo", true)),
  ),
);
weatherRoutes.post(
  "/groups/:id/rain-reports",
  route(async (req, res) => {
    const gid = key(req.params.id),
      g = await membership(gid, req.userId);
    const body = z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracyM: z.number().min(0).max(10000),
        condition: z.enum(["RAIN", "DRY"]),
        observedAt: z.iso.datetime({ offset: true }).optional(),
      })
      .parse(req.body);
    res.status(201).json(await rainReport(g, req.userId, body));
  }),
);
weatherRoutes.get(
  "/groups/:id/alerts",
  route(async (req, res) => {
    const gid = key(req.params.id);
    await membership(gid, req.userId);
    res.json(
      (
        await db.query(
          "SELECT * FROM alerts WHERE group_id=$1 ORDER BY created_at DESC LIMIT 100",
          [gid],
        )
      ).rows.map(alertView),
    );
  }),
);
weatherRoutes.get(
  "/groups/:id/verification",
  route(async (req, res) => {
    const gid = key(req.params.id);
    await membership(gid, req.userId);
    res.json(await verificationStats(gid));
  }),
);

let radarCache: { at: number; value: any } | null = null;
weatherRoutes.get(
  "/radar",
  route(async (_req, res) => {
    if (radarCache && Date.now() - radarCache.at < 5 * 60000)
      return res.json(radarCache.value);
    try {
      const response = await fetch(
        "https://api.rainviewer.com/public/weather-maps.json",
        { signal: AbortSignal.timeout(10000) },
      );
      assert(response.ok, 502, "Không tải được dữ liệu radar.");
      const raw: any = await response.json();
      assert(
        typeof raw.host === "string" &&
          /^https:\/\/([a-z0-9-]+\.)*rainviewer\.com$/.test(raw.host),
        502,
        "Máy chủ radar trả về không hợp lệ.",
      );
      const frames = Array.isArray(raw.radar?.past)
        ? raw.radar.past
            .filter(
              (f: any) =>
                Number.isFinite(f.time) &&
                f.time <= Date.now() / 1000 &&
                typeof f.path === "string" &&
                /^\/v2\/radar\/[a-zA-Z0-9_/-]+$/.test(f.path),
            )
            .map((f: any) => ({ time: f.time, path: f.path }))
            .sort((a: any, b: any) => a.time - b.time)
        : [];
      const value = {
        host: raw.host,
        frames,
        maxZoom: 7,
        attribution:
          "Weather radar data © RainViewer · Chỉ khung quá khứ; độ phủ cần kiểm tra tại vị trí.",
        coverageUrl:
          "https://tilecache.rainviewer.com/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png",
      };
      radarCache = { at: Date.now(), value };
      return res.json(value);
    } catch {
      throw new HttpError(
        502,
        "Chưa tải được RainViewer. Hãy thử lại; bản đồ trống không có nghĩa là không mưa.",
        "RADAR_UNAVAILABLE",
      );
    }
  }),
);
