import { Router } from "express";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { config } from "../config.js";
import { db, one } from "../db.js";
import { membership } from "../auth.js";
import { activity, groupView, membersView, placeView, plansView, planView, wishlistRows, recordActivity } from "../store.js";
import { assert, dateOnly, id, route } from "../utils.js";
import { emitGroup } from "../events.js";
import { TRAVEL_STYLES } from "../travel-facts.js";
import { key } from "../http/params.js";

/** Groups, membership, invite join and member preferences. */
export const groupRoutes = Router();
groupRoutes.get(
  "/groups",
  route(async (req, res) => {
    const groups = (
      await db.query(
        `SELECT g.*,c.name AS city_name FROM groups g JOIN cities c ON c.id=g.city_id JOIN group_members m ON m.group_id=g.id WHERE m.user_id=$1 AND m.status='ACTIVE' ORDER BY g.created_at DESC`,
        [req.userId],
      )
    ).rows;
    res.json(await Promise.all(groups.map((g) => groupView(g, req.userId))));
  }),
);
const groupInput = z.object({
  name: z.string().trim().min(2).max(100),
  cityId: z.enum(["dalat", "vungtau"]),
  tripDate: z.iso.date(),
  startHour: z.number().int().min(0).max(23),
  endHour: z.number().int().min(1).max(24),
  budgetPerPersonVnd: z.number().int().min(0).max(100000000),
  mode: z.enum(["DEMO", "LIVE"]).optional(),
});
groupRoutes.post(
  "/groups",
  route(async (req, res) => {
    const body = groupInput.parse(req.body);
    assert(
      body.startHour < body.endHour,
      400,
      "Giờ kết thúc phải sau giờ bắt đầu.",
    );
    assert(
      body.mode !== "DEMO" || config.allowDemo,
      403,
      "Chế độ DEMO đã tắt.",
    );
    const gid = id(),
      code = randomBytes(4).toString("hex").toUpperCase();
    await db.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO groups(id,name,city_id,trip_date,start_hour,end_hour,budget_per_person_vnd,invite_code,invite_expires_at,mode) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          gid,
          body.name,
          body.cityId,
          body.tripDate,
          body.startHour,
          body.endHour,
          body.budgetPerPersonVnd,
          code,
          new Date(Date.now() + 30 * 86400000).toISOString(),
          body.mode || "LIVE",
        ],
      );
      await tx.query(
        "INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'LEADER')",
        [gid, req.userId],
      );
    });
    res
      .status(201)
      .json(
        await groupView(
          await one("SELECT * FROM groups WHERE id=$1", [gid]),
          req.userId,
        ),
      );
  }),
);
groupRoutes.post(
  "/groups/join",
  route(async (req, res) => {
    const { code } = z
      .object({
        code: z
          .string()
          .trim()
          .min(4)
          .max(16)
          .transform((v) => v.toUpperCase()),
      })
      .parse(req.body);
    const g = await one<any>(
      "SELECT * FROM groups WHERE invite_code=$1 AND invite_expires_at>now()",
      [code],
    );
    assert(g, 404, "Mã mời không đúng hoặc đã hết hạn.");
    // Only a new or returning member changes membership; re-entering the code is idempotent.
    const joined = (
      await db.query(
        `INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'MEMBER') ON CONFLICT(group_id,user_id) DO UPDATE SET status='ACTIVE' WHERE group_members.status<>'ACTIVE' RETURNING user_id`,
        [g.id, req.userId],
      )
    ).rows.length > 0;
    if (joined) {
      await activity(
        g.id,
        req.userId,
        "MEMBER_JOINED",
        "Một thành viên đã tham gia nhóm.",
      );
      emitGroup(g.id, "group:updated", {});
    }
    res.json(await groupView(g, req.userId));
  }),
);
groupRoutes.get(
  "/groups/:id",
  route(async (req, res) => {
    const gid = key(req.params.id),
      g = await membership(gid, req.userId);
    const [group, members, wishlist, plans, currentPlan] = await Promise.all([
      groupView(g, req.userId),
      membersView(gid),
      wishlistRows(gid).then((rows) => rows.map(placeView)),
      plansView(gid, req.userId),
      g.current_plan_id
        ? planView(g.current_plan_id, req.userId)
        : Promise.resolve(null),
    ]);
    res.json({ group, members, wishlist, plans, currentPlan });
  }),
);
groupRoutes.patch(
  "/groups/:id",
  route(async (req, res) => {
    const gid = key(req.params.id);
    await membership(gid, req.userId, true);
    const body = z
      .object({
        name: z.string().trim().min(2).max(100).optional(),
        budgetPerPersonVnd: z.number().int().min(0).max(100000000).optional(),
        mode: z.enum(["DEMO", "LIVE"]).optional(),
        tripDate: z.iso.date().optional(),
        startHour: z.number().int().min(0).max(23).optional(),
        endHour: z.number().int().min(1).max(24).optional(),
        expectedRevision: z.number().int().positive().optional(),
      })
      .strict()
      .parse(req.body);
    assert(
      body.mode !== "DEMO" || config.allowDemo,
      403,
      "Chế độ DEMO đã tắt.",
    );
    const result = await db.transaction(async (tx) => {
      const before = await one<any>(
        "SELECT * FROM groups WHERE id=$1 FOR UPDATE",
        [gid],
        tx,
      );
      assert((body.startHour ?? before.start_hour) < (body.endHour ?? before.end_hour), 422, 'Giờ kết thúc phải sau giờ bắt đầu.');
      if (
        (body.mode && body.mode !== before.mode) ||
        (body.budgetPerPersonVnd !== undefined &&
          body.budgetPerPersonVnd !== before.budget_per_person_vnd) ||
        (body.tripDate !== undefined && body.tripDate !== dateOnly(before.trip_date)) ||
        (body.startHour !== undefined && body.startHour !== before.start_hour) ||
        (body.endHour !== undefined && body.endHour !== before.end_hour)
      ) {
        // Do not let a demo-approved plan silently become the basis of a live itinerary.
        await tx.query(
          "UPDATE plans SET status='STALE' WHERE group_id=$1 AND status='VOTING'",
          [gid],
        );
      }
      const row = (
        await tx.query(
          `UPDATE groups SET name=COALESCE($1,name),budget_per_person_vnd=COALESCE($2,budget_per_person_vnd),mode=COALESCE($3,mode),
    current_plan_id=CASE WHEN $3::text IS NOT NULL AND $3<>mode THEN NULL ELSE current_plan_id END,trip_date=COALESCE($5::date,trip_date),start_hour=COALESCE($6,start_hour),end_hour=COALESCE($7,end_hour),revision=revision+1,updated_at=now() WHERE id=$4 RETURNING *`,
          [
            body.name || null,
            body.budgetPerPersonVnd ?? null,
            body.mode || null,
            gid,
            body.tripDate ?? null,
            body.startHour ?? null,
            body.endHour ?? null,
          ],
        )
      ).rows[0];
      const overwrite =
        body.expectedRevision !== undefined &&
        body.expectedRevision !== before.revision;
      const log = await recordEdit(gid, req.userId, overwrite, before, row, tx);
      return { row, log };
    });
    emitGroup(gid, "group:updated", {});
    emitGroup(gid, "activity:created", result.log);
    res.json(await groupView(result.row, req.userId));
  }),
);
async function recordEdit(
  gid: string,
  uid: string,
  overwrite: boolean,
  before: any,
  after: any,
  tx: any,
) {
  return recordActivity(
    gid,
    uid,
    "GROUP_EDITED",
    overwrite
      ? "Dữ liệu nhóm đã được ghi đè bởi chỉnh sửa đến sau."
      : "Thông tin nhóm đã được cập nhật.",
    before,
    after,
    tx,
  );
}

groupRoutes.get(
  "/groups/:id/preferences",
  route(async (req, res) => {
    const gid = key(req.params.id);
    await membership(gid, req.userId);
    const row = await one<any>(
      "SELECT preferences FROM group_members WHERE group_id=$1 AND user_id=$2",
      [gid, req.userId],
    );
    res.json({
      categories: Array.isArray(row.preferences?.categories)
        ? row.preferences.categories
        : [],
      environmentPreference: row.preferences?.environmentPreference || 'ANY',
      travelStyles: row.preferences?.travelStyles || [],
    });
  }),
);
groupRoutes.patch(
  "/groups/:id/preferences",
  route(async (req, res) => {
    const gid = key(req.params.id),
      group = await membership(gid, req.userId),
      body = z
        .object({ categories: z.array(z.string().min(1).max(80)).max(10), environmentPreference: z.enum(['ANY', 'INDOOR', 'OUTDOOR']).optional(), travelStyles: z.array(z.enum(TRAVEL_STYLES)).max(7).optional() })
        .strict()
        .parse(req.body);
    const allowed = (
      await db.query("SELECT DISTINCT category FROM places WHERE city_id=$1", [
        group.city_id,
      ])
    ).rows.map((p) => p.category);
    assert(
      body.categories.every((c) => allowed.includes(c)),
      400,
      "Sở thích phải là loại địa điểm có trong thành phố.",
    );
    const categories = [...new Set(body.categories)];
    const updated = await db.query(
      "UPDATE group_members SET preferences=preferences || $1::jsonb WHERE group_id=$2 AND user_id=$3 RETURNING preferences",
      [JSON.stringify({ categories, ...(body.environmentPreference === undefined ? {} : { environmentPreference: body.environmentPreference }), ...(body.travelStyles === undefined ? {} : { travelStyles: body.travelStyles }) }), gid, req.userId],
    );
    await activity(
      gid,
      req.userId,
      "PREFERENCES_UPDATED",
      "Một thành viên đã cập nhật sở thích cho chuyến đi.",
    );
    emitGroup(gid, "group:updated", {});
    res.json({ categories, environmentPreference: updated.rows[0].preferences.environmentPreference || 'ANY', travelStyles: updated.rows[0].preferences.travelStyles || [] });
  }),
);
