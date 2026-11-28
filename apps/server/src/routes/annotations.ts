import { Router } from "express";
import type { Request, Response } from "express";
import type { AnnotationPatch, WorkspaceRepository } from "../repositories/workspace-repository.js";
import { HttpError } from "../http-error.js";
import { readBody, readOptionalInteger, readOptionalString, readParam, readString } from "./validation.js";

/**
 * 批注路由：题目级（stepId 缺省/null）与步骤级（stepId 指定）人工笔记。
 * 列表数据随 bootstrap 全量下发，这里只提供写操作；position 为 0 起始的同目标内序号。
 */
export function createAnnotationsRouter(repository: WorkspaceRepository): Router {
  const router = Router();

  router.post("/questions/:id/annotations", (req: Request, res: Response) => {
    const questionId = readParam(req.params, "id");
    const body = readBody(req.body);
    const content = readString(body, "content", { label: "批注内容" });
    // stepId 缺省或 null 均为题目级；仅接受非空字符串作为步骤挂载目标
    const rawStepId = body.stepId;
    let stepId: string | null = null;
    if (rawStepId !== undefined && rawStepId !== null) {
      if (typeof rawStepId !== "string" || rawStepId.length === 0 || rawStepId.length > 100) {
        throw new HttpError(400, "INVALID_FIELD", "步骤 ID 必须是不超过 100 字符的字符串");
      }
      stepId = rawStepId;
    }
    res.status(201).json(repository.createAnnotation(questionId, content, stepId));
  });

  router.patch("/annotations/:id", (req: Request, res: Response) => {
    const annotationId = readParam(req.params, "id");
    const body = readBody(req.body);
    const patch: AnnotationPatch = {};

    const content = readOptionalString(body, "content", { label: "批注内容" });
    if (content !== undefined) patch.content = content;

    // stepId 显式区分「未提供」与「移回题目级（null）」
    if (body.stepId !== undefined) {
      if (body.stepId !== null && typeof body.stepId !== "string") {
        throw new HttpError(400, "INVALID_FIELD", "stepId 必须是字符串或 null");
      }
      patch.stepId = body.stepId === null ? null : body.stepId;
    }

    const position = readOptionalInteger(body, "position", { min: 0, label: "位置" });
    if (position !== undefined) patch.position = position;

    res.json(repository.updateAnnotation(annotationId, patch));
  });

  router.delete("/annotations/:id", (req: Request, res: Response) => {
    repository.deleteAnnotation(readParam(req.params, "id"));
    res.json({ ok: true });
  });

  return router;
}
