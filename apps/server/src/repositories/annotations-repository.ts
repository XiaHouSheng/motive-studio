import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Annotation } from "@motive/shared";
import { withTransaction } from "../db/client.js";
import { HttpError } from "../http-error.js";
import {
  requireAnnotation,
  requireQuestion,
  requireStep,
  toAnnotation,
  type AnnotationRow,
} from "./workspace-rows.js";

/** 用户人工批注（annotations）的持久化：题目级 + 步骤级，支持跨挂载目标移动与排序。 */

/** 批注更新：content 编辑；stepId/position 用于跨挂载目标移动与列表内排序 */
export interface AnnotationPatch {
  content?: string;
  stepId?: string | null;
  position?: number;
}

export class AnnotationsRepository {
  constructor(private readonly db: DatabaseSync) {}

  createAnnotation(questionId: string, content: string, stepId: string | null): Annotation {
    requireQuestion(this.db, questionId);
    this.requireAnnotationParent(questionId, stepId);

    const now = Date.now();
    const id = randomUUID();
    const { next } = this.db
      .prepare(
        `SELECT COALESCE(MAX(position), -1) + 1 AS next FROM annotations
         WHERE question_id = ? AND step_id IS ?`,
      )
      .get(questionId, stepId) as { next: number };

    this.db
      .prepare(
        `INSERT INTO annotations (id, question_id, step_id, position, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, questionId, stepId, next, content, now, now);

    return { id, questionId, stepId, position: next, content, createdAt: now, updatedAt: now };
  }

  updateAnnotation(annotationId: string, patch: AnnotationPatch): Annotation {
    const row = requireAnnotation(this.db, annotationId);
    const content = patch.content !== undefined ? patch.content : row.content;
    // stepId 未提供时保持原挂载目标；提供（含 null）即视为移动
    const targetStepId = patch.stepId !== undefined ? patch.stepId : row.step_id;
    const moving = patch.stepId !== undefined || patch.position !== undefined;
    if (patch.stepId !== undefined) {
      this.requireAnnotationParent(row.question_id, targetStepId);
    }

    const now = Date.now();

    if (!moving) {
      this.db
        .prepare("UPDATE annotations SET content = ?, updated_at = ? WHERE id = ?")
        .run(content, now, annotationId);
      return toAnnotation({ ...row, content, updated_at: now });
    }

    return withTransaction(this.db, () => {
      // 换挂载目标时先压实源列表的 position
      if (targetStepId !== row.step_id) {
        this.renumberAnnotations(row.question_id, row.step_id);
      }

      const others = this.listAnnotationsOfParent(row.question_id, targetStepId).filter(
        (item) => item.id !== annotationId,
      );
      const requested = patch.position ?? row.position;
      // clamp 到 [0, others.length]：越界一律视为追加到末尾
      const insertAt = Math.min(Math.max(requested, 0), others.length);

      this.db
        .prepare("UPDATE annotations SET step_id = ?, position = ?, updated_at = ? WHERE id = ?")
        .run(targetStepId, insertAt, now, annotationId);

      const assign = this.db.prepare("UPDATE annotations SET position = ? WHERE id = ?");
      let offset = 0;
      for (const item of others) {
        if (offset === insertAt) offset += 1;
        assign.run(offset, item.id);
        offset += 1;
      }

      return toAnnotation(requireAnnotation(this.db, annotationId));
    });
  }

  deleteAnnotation(annotationId: string): void {
    const row = requireAnnotation(this.db, annotationId);
    withTransaction(this.db, () => {
      this.db.prepare("DELETE FROM annotations WHERE id = ?").run(annotationId);
      this.renumberAnnotations(row.question_id, row.step_id);
    });
  }

  /** 校验批注挂载目标：stepId 为 null 表示题目级；否则必须是该题目下的步骤 */
  private requireAnnotationParent(questionId: string, stepId: string | null): void {
    if (stepId === null) return;
    const step = requireStep(this.db, stepId);
    if (step.question_id !== questionId) {
      throw new HttpError(400, "INVALID_PARAM", "步骤不属于当前题目");
    }
  }

  private listAnnotationsOfParent(questionId: string, stepId: string | null): AnnotationRow[] {
    return this.db
      .prepare(
        `SELECT * FROM annotations
         WHERE question_id = ? AND step_id IS ?
         ORDER BY position, created_at`,
      )
      .all(questionId, stepId) as unknown as AnnotationRow[];
  }

  /** 把某挂载目标下的批注按现有顺序压实为 0..n-1 */
  private renumberAnnotations(questionId: string, stepId: string | null): void {
    const rows = this.listAnnotationsOfParent(questionId, stepId);
    const assign = this.db.prepare("UPDATE annotations SET position = ? WHERE id = ?");
    rows.forEach((row, index) => {
      if (row.position !== index) assign.run(index, row.id);
    });
  }
}
