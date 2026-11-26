import { Router } from "express";
import { z } from "zod";
import { db, one } from "../db.js";
import { membership } from "../auth.js";
import { commentSelect, commentView, notificationView, placeView, wishlistRows } from "../store.js";
import { assert, id, iso, route } from "../utils.js";
import { emitGroup } from "../events.js";
import { key } from "../http/params.js";

/** Wishlist, comments, activity log and notifications. */
export const collaborationRoutes = Router();
collaborationRoutes.get(
  "/groups/:id/wishlist",
  route(async (req, res) => {
    const gid = key(req.params.id);
    await membership(gid, req.userId);
    res.json((await wishlistRows(gid)).map(placeView));
  }),
);

collaborationRoutes.post(
  "/groups/:id/wishlist",
  route(async (req, res) => {
    const gid = key(req.params.id),
      g = await membership(gid, req.userId),
      { placeId } = z.object({ placeId: z.string() }).parse(req.body);
    const p = await one<any>("SELECT * FROM places WHERE id=$1", [placeId]);
    assert(
      p && p.city_id === g.city_id,
      400,
      "Địa điểm phải thuộc thành phố của nhóm.",
    );
    await db.query(
      "INSERT INTO wishlist_items(id,group_id,place_id,added_by) VALUES($1,$2,$3,$4) ON CONFLICT(group_id,place_id) DO NOTHING",
      [id(), gid, placeId, req.userId],
    );
    const wishlist = (await wishlistRows(gid)).map(placeView);
    emitGroup(gid, "wishlist:updated", { wishlist });
    res.json(wishlist);
  }),
);
collaborationRoutes.delete(
  "/groups/:id/wishlist/:placeId",
  route(async (req, res) => {
    const gid = key(req.params.id);
    await membership(gid, req.userId);
    await db.query(
      "DELETE FROM wishlist_items WHERE group_id=$1 AND place_id=$2",
      [gid, key(req.params.placeId)],
    );
    const wishlist = (await wishlistRows(gid)).map(placeView);
    emitGroup(gid, "wishlist:updated", { wishlist });
    res.json(wishlist);
  }),
);

export async function validateCommentTarget(
  groupId: string,
  userId: string,
  target: { placeId?: string; planId?: string },
) {
  const g = await membership(groupId, userId);
  assert(
    Number(!!target.placeId) + Number(!!target.planId) === 1,
    400,
    "Bình luận phải gắn với đúng một địa điểm hoặc phương án.",
  );
  if (target.placeId) {
    const p = await one<any>(
      `SELECT p.id FROM places p WHERE p.id=$1 AND p.city_id=$2 AND
  (EXISTS(SELECT 1 FROM wishlist_items w WHERE w.group_id=$3 AND w.place_id=p.id) OR EXISTS(SELECT 1 FROM plan_items i JOIN plans l ON l.id=i.plan_id WHERE l.group_id=$3 AND i.place_id=p.id))`,
      [target.placeId, g.city_id, groupId],
    );
    assert(p, 404, "Địa điểm chưa thuộc danh sách hoặc lịch của nhóm.");
  }
  if (target.planId)
    assert(
      await one("SELECT id FROM plans WHERE id=$1 AND group_id=$2", [
        target.planId,
        groupId,
      ]),
      404,
      "Phương án không thuộc nhóm.",
    );
  return g;
}
const commentTarget = z.object({
  placeId: z.string().min(1).optional(),
  planId: z.string().min(1).optional(),
});
const content = z.string().trim().min(1).max(2000);
collaborationRoutes.get(
  "/groups/:id/comments",
  route(async (req, res) => {
    const gid = key(req.params.id),
      target = commentTarget.parse(req.query);
    await validateCommentTarget(gid, req.userId, target);
    res.json(
      (
        await db.query(
          `${commentSelect} WHERE c.group_id=$1 AND c.deleted_at IS NULL AND (($2::text IS NOT NULL AND c.place_id=$2) OR ($3::text IS NOT NULL AND c.proposal_plan_id=$3)) ORDER BY c.created_at LIMIT 300`,
          [gid, target.placeId || null, target.planId || null],
        )
      ).rows.map(commentView),
    );
  }),
);
collaborationRoutes.post(
  "/groups/:id/comments",
  route(async (req, res) => {
    const gid = key(req.params.id),
      body = commentTarget.extend({ content }).parse(req.body);
    await validateCommentTarget(gid, req.userId, body);
    const cid = id();
    await db.query(
      "INSERT INTO comments(id,group_id,author_id,place_id,proposal_plan_id,content) VALUES($1,$2,$3,$4,$5,$6)",
      [
        cid,
        gid,
        req.userId,
        body.placeId || null,
        body.planId || null,
        body.content,
      ],
    );
    const item = commentView(
      await one(`${commentSelect} WHERE c.id=$1`, [cid]),
    );
    emitGroup(gid, "comment:created", item);
    res.status(201).json(item);
  }),
);
collaborationRoutes.patch(
  "/comments/:id",
  route(async (req, res) => {
    const cid = key(req.params.id),
      c = await one<any>(
        "SELECT * FROM comments WHERE id=$1 AND deleted_at IS NULL",
        [cid],
      );
    assert(c, 404, "Bình luận không tồn tại.");
    await membership(c.group_id, req.userId);
    assert(c.author_id === req.userId, 403, "Chỉ tác giả được sửa bình luận.");
    const body = z.object({ content }).parse(req.body);
    await db.query(
      "UPDATE comments SET content=$1,edited_at=now() WHERE id=$2",
      [body.content, cid],
    );
    const item = commentView(
      await one(`${commentSelect} WHERE c.id=$1`, [cid]),
    );
    emitGroup(c.group_id, "comment:updated", item);
    res.json(item);
  }),
);
collaborationRoutes.delete(
  "/comments/:id",
  route(async (req, res) => {
    const cid = key(req.params.id),
      c = await one<any>(
        "SELECT * FROM comments WHERE id=$1 AND deleted_at IS NULL",
        [cid],
      );
    assert(c, 404, "Bình luận không tồn tại.");
    await membership(c.group_id, req.userId);
    assert(c.author_id === req.userId, 403, "Chỉ tác giả được xóa bình luận.");
    await db.query("UPDATE comments SET deleted_at=now() WHERE id=$1", [cid]);
    emitGroup(c.group_id, "comment:deleted", { id: cid });
    res.json({ ok: true });
  }),
);

collaborationRoutes.get(
  "/groups/:id/activity",
  route(async (req, res) => {
    const gid = key(req.params.id);
    await membership(gid, req.userId);
    res.json(
      (
        await db.query(
          "SELECT * FROM activity_logs WHERE group_id=$1 ORDER BY created_at DESC LIMIT 100",
          [gid],
        )
      ).rows.map((a) => ({
        id: a.id,
        action: a.action,
        message: a.message,
        createdAt: iso(a.created_at),
      })),
    );
  }),
);
collaborationRoutes.get(
  "/notifications",
  route(async (req, res) =>
    res.json(
      (
        await db.query(
          "SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 200",
          [req.userId],
        )
      ).rows.map(notificationView),
    ),
  ),
);
collaborationRoutes.patch(
  "/notifications/:id/read",
  route(async (req, res) => {
    const row = (
      await db.query(
        "UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND user_id=$2 RETURNING *",
        [key(req.params.id), req.userId],
      )
    ).rows[0];
    assert(row, 404, "Không tìm thấy thông báo.");
    res.json(notificationView(row));
  }),
);
