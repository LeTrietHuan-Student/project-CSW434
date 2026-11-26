import type express from "express";
import { z } from "zod";
import { HttpError } from "../utils.js";
export const notFound = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
  next(new HttpError(404, "Không tìm thấy API."));
export const errorHandler = (
    error: any,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (error instanceof z.ZodError)
      return res
        .status(400)
        .json({
          error: "Dữ liệu chưa hợp lệ.",
          code: "VALIDATION_ERROR",
          details: error.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        });
    if (error instanceof HttpError)
      return res
        .status(error.status)
        .json({ error: error.message, code: error.code });
    if (error?.code === "23505")
      return res
        .status(409)
        .json({ error: "Dữ liệu đã tồn tại hoặc vừa được thay đổi." });
    if (error?.type === "entity.parse.failed")
      return res.status(400).json({ error: "Nội dung JSON không hợp lệ." });
    // body-parser and other HTTP-aware middleware mark client errors with an exposed 4xx status.
    if (
      error?.expose === true &&
      Number.isInteger(error?.status) &&
      error.status >= 400 &&
      error.status < 500
    )
      return res.status(error.status).json({
        error:
          error.status === 413
            ? "Nội dung gửi lên quá lớn."
            : error.status === 415
              ? "Định dạng nội dung không được hỗ trợ."
              : "Yêu cầu không hợp lệ.",
        code:
          error.status === 413
            ? "PAYLOAD_TOO_LARGE"
            : error.status === 415
              ? "UNSUPPORTED_MEDIA_TYPE"
              : "BAD_REQUEST",
      });
    console.error(
      "API error:",
      error?.code || error?.name || "UnknownError",
      process.env.NODE_ENV === "production" ? "" : error?.message,
    );
    return res
      .status(500)
      .json({
        error: "Có lỗi xử lý. Hãy thử lại sau.",
        code: "INTERNAL_ERROR",
      });
  };
