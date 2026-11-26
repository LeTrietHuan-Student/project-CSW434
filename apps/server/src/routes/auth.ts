import { Router } from "express";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { config } from "../config.js";
import { db, one } from "../db.js";
import { signToken, userView } from "../auth.js";
import { assert, hashPassword, id, route, verifyPassword } from "../utils.js";

/** Account routes. Public routes are mounted before the auth middleware. */
export const publicAuthRoutes = Router();
export const authRoutes = Router();
const credentials = z.object({
  email: z
    .email()
    .max(200)
    .transform((v) => v.toLowerCase().trim()),
  password: z.string().min(8).max(128),
});
const loginLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: 40,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Quá nhiều lần đăng nhập; vui lòng chờ." },
});

publicAuthRoutes.post(
  "/auth/demo",
  loginLimit,
  route(async (req, res) => {
    assert(config.allowDemo, 403, "Đăng nhập DEMO đã tắt.");
    const body = z
      .object({ persona: z.enum(["leader", "member", "third"]).optional() })
      .parse(req.body || {});
    const uid = `demo-${body.persona || "leader"}`;
    const user = await one<any>("SELECT * FROM users WHERE id=$1", [uid]);
    assert(user, 404, "Chưa nạp dữ liệu DEMO.");
    res.json({ token: signToken(user.id), user: userView(user) });
  }),
);
publicAuthRoutes.post(
  "/auth/register",
  loginLimit,
  route(async (req, res) => {
    const data = credentials
      .extend({ name: z.string().trim().min(2).max(80) })
      .parse(req.body);
    assert(
      !data.email.endsWith("@dichung.demo"),
      400,
      "Địa chỉ này dành cho tài khoản DEMO.",
    );
    assert(
      !(await one("SELECT id FROM users WHERE email=$1", [data.email])),
      409,
      "Email đã được sử dụng.",
    );
    const hash = await hashPassword(data.password);
    const user = (
      await db.query(
        "INSERT INTO users(id,name,email,password_hash) VALUES($1,$2,$3,$4) RETURNING *",
        [id(), data.name, data.email, hash],
      )
    ).rows[0];
    res.status(201).json({ token: signToken(user.id), user: userView(user) });
  }),
);
publicAuthRoutes.post(
  "/auth/login",
  loginLimit,
  route(async (req, res) => {
    const data = credentials.parse(req.body);
    const user = await one<any>("SELECT * FROM users WHERE email=$1", [
      data.email,
    ]);
    assert(
      user &&
        !user.email.endsWith("@dichung.demo") &&
        (await verifyPassword(data.password, user.password_hash)),
      401,
      "Email hoặc mật khẩu không đúng.",
    );
    res.json({ token: signToken(user.id), user: userView(user) });
  }),
);

authRoutes.get(
  "/auth/me",
  route(async (req, res) => {
    const u = await one<any>("SELECT * FROM users WHERE id=$1", [req.userId]);
    assert(u, 401, "Tài khoản không còn tồn tại.");
    res.json(userView(u));
  }),
);
authRoutes.patch(
  "/auth/me",
  route(async (req, res) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(80),
        avatarColor: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
      })
      .parse(req.body);
    const row = (
      await db.query(
        "UPDATE users SET name=$1,avatar_color=COALESCE($2,avatar_color),updated_at=now() WHERE id=$3 RETURNING *",
        [body.name, body.avatarColor || null, req.userId],
      )
    ).rows[0];
    assert(row, 404, "Không tìm thấy tài khoản.");
    res.json(userView(row));
  }),
);
