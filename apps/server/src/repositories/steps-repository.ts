import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  SolutionGenerationResult,
  SolutionRevision,
  SolutionRevisionCreator,
  SolutionStep,
  SolutionStepDraft,
} from "@motive/shared";
import { withTransaction } from "../db/client.js";
import { HttpError } from "../http-error.js";
import {
  REORDER_MARK,
  REORDER_OFFSET,
  requireQuestion,
  requireStep,
  toRevision,
  toStep,
  type RevisionRow,
  type StepRow,
} from "./workspace-rows.js";

/** 解题步骤与修订版本（solution_steps + solution_revisions）的持久化。 */

export interface StepInput {
  title: string;
  content: string;
  order?: number;
}

export interface StepPatch {
  title?: string;
  content?: string;
  order?: number;
}

export class StepsRepository {
  constructor(private readonly db: DatabaseSync) {}

  createStep(questionId: string, input: StepInput): SolutionStep {
    requireQuestion(this.db, questionId);
    const now = Date.now();
    const id = randomUUID();

    let order = input.order;
    if (order === undefined) {
      const { next } = this.db
        .prepare(
          "SELECT COALESCE(MAX(step_order), 0) + 1 AS next FROM solution_steps WHERE question_id = ?",
        )
        .get(questionId) as { next: number };
      order = next;
    } else {
      const { maxOrder } = this.db
        .prepare(
          "SELECT COALESCE(MAX(step_order), 0) AS maxOrder FROM solution_steps WHERE question_id = ?",
        )
        .get(questionId) as { maxOrder: number };
      if (order > maxOrder + 1) {
        throw new HttpError(400, "INVALID_FIELD", `步骤序号不能超过 ${maxOrder + 1}`);
      }
      const existing = this.db
        .prepare("SELECT id FROM solution_steps WHERE question_id = ? AND step_order = ?")
        .get(questionId, order);
      if (existing) {
        throw new HttpError(409, "STEP_ORDER_CONFLICT", "该步骤序号已被占用");
      }
    }

    this.db
      .prepare(
        `INSERT INTO solution_steps (id, question_id, step_order, title, content, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, questionId, order, input.title, input.content, now);
    this.db
      .prepare("UPDATE questions SET updated_at = ? WHERE id = ?")
      .run(now, questionId);

    return {
      id,
      questionId,
      order,
      title: input.title,
      content: input.content,
      updatedAt: now,
    };
  }

  updateStep(stepId: string, patch: StepPatch): SolutionStep {
    const row = requireStep(this.db, stepId);
    const now = Date.now();
    const title = patch.title ?? row.title;
    const content = patch.content ?? row.content;
    let order = row.step_order;

    if (patch.order !== undefined && patch.order !== row.step_order) {
      order = patch.order;
      const oldOrder = row.step_order;
      const { maxOrder } = this.db
        .prepare(
          "SELECT COALESCE(MAX(step_order), 0) AS maxOrder FROM solution_steps WHERE question_id = ?",
        )
        .get(row.question_id) as { maxOrder: number };

      if (order > maxOrder) {
        throw new HttpError(400, "INVALID_FIELD", `步骤序号不能超过 ${maxOrder}`);
      }

      const movingBackward = order < oldOrder;
      const rangeStart = movingBackward ? order : oldOrder + 1;
      const rangeEnd = movingBackward ? oldOrder - 1 : order;

      withTransaction(this.db, () => {
        // 先把目标步骤挪到临时序号，再整体平移区间，最后落回目标序号
        this.db
          .prepare("UPDATE solution_steps SET step_order = ? WHERE id = ?")
          .run(REORDER_MARK, stepId);

        if (rangeStart <= rangeEnd) {
          this.db
            .prepare(
              `UPDATE solution_steps SET step_order = step_order + ${REORDER_OFFSET}
               WHERE question_id = ? AND step_order BETWEEN ? AND ?`,
            )
            .run(row.question_id, rangeStart, rangeEnd);
          this.db
            .prepare(
              `UPDATE solution_steps SET step_order = step_order - ${
                REORDER_OFFSET + (movingBackward ? -1 : 1)
              }
               WHERE question_id = ? AND step_order BETWEEN ? AND ?`,
            )
            .run(
              row.question_id,
              rangeStart + REORDER_OFFSET,
              rangeEnd + REORDER_OFFSET,
            );
        }

        this.db
          .prepare("UPDATE solution_steps SET step_order = ?, updated_at = ? WHERE id = ?")
          .run(order, now, stepId);
      });
    } else {
      withTransaction(this.db, () => {
        this.db
          .prepare("UPDATE solution_steps SET title = ?, content = ?, updated_at = ? WHERE id = ?")
          .run(title, content, now, stepId);

        // 内容实际变化时在同一事务内写入手动编辑快照，保证步骤与版本原子一致
        if (title !== row.title || content !== row.content) {
          const stepRows = this.db
            .prepare("SELECT * FROM solution_steps WHERE question_id = ? ORDER BY step_order")
            .all(row.question_id) as unknown as StepRow[];
          const drafts = stepRows.map((step) => ({
            title: step.title,
            content: step.content,
          }));
          this.writeRevision(row.question_id, drafts, "manual", now);
          this.db
            .prepare("UPDATE questions SET updated_at = ? WHERE id = ?")
            .run(now, row.question_id);
        }
      });
    }

    const updated = requireStep(this.db, stepId);
    return toStep(updated);
  }

  deleteStep(stepId: string): void {
    requireStep(this.db, stepId);
    this.db.prepare("DELETE FROM solution_steps WHERE id = ?").run(stepId);
  }

  replaceSteps(
    questionId: string,
    drafts: SolutionStepDraft[],
    createdBy: SolutionRevisionCreator = "ai",
  ): SolutionGenerationResult {
    requireQuestion(this.db, questionId);

    return withTransaction(this.db, () => {
      const now = Date.now();
      this.db
        .prepare("DELETE FROM solution_steps WHERE question_id = ?")
        .run(questionId);

      const insert = this.db.prepare(
        `INSERT INTO solution_steps (id, question_id, step_order, title, content, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      const steps: SolutionStep[] = drafts.map((draft, index) => {
        const id = randomUUID();
        const order = index + 1;
        insert.run(id, questionId, order, draft.title, draft.content, now);
        return {
          id,
          questionId,
          order,
          title: draft.title,
          content: draft.content,
          updatedAt: now,
        };
      });

      const revision = this.writeRevision(questionId, drafts, createdBy, now);
      this.db
        .prepare("UPDATE questions SET updated_at = ? WHERE id = ?")
        .run(now, questionId);

      return { steps, revision };
    });
  }

  private writeRevision(
    questionId: string,
    drafts: SolutionStepDraft[],
    createdBy: SolutionRevisionCreator,
    now: number,
  ): SolutionRevision {
    const { next } = this.db
      .prepare(
        "SELECT COALESCE(MAX(revision_number), 0) + 1 AS next FROM solution_revisions WHERE question_id = ?",
      )
      .get(questionId) as { next: number };

    const revisionId = randomUUID();
    const snapshot = drafts.map((draft) => ({
      title: draft.title,
      content: draft.content,
    }));
    this.db
      .prepare(
        `INSERT INTO solution_revisions (
           id, question_id, revision_number, steps, created_at, created_by
         ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(revisionId, questionId, next, JSON.stringify(snapshot), now, createdBy);

    return {
      id: revisionId,
      questionId,
      revisionNumber: next,
      steps: snapshot,
      createdAt: now,
      createdBy,
    };
  }

  listRevisions(questionId: string): SolutionRevision[] {
    requireQuestion(this.db, questionId);
    const rows = this.db
      .prepare(
        "SELECT * FROM solution_revisions WHERE question_id = ? ORDER BY revision_number DESC",
      )
      .all(questionId) as unknown as RevisionRow[];
    return rows.map(toRevision);
  }

  getRevision(questionId: string, revisionId: string): SolutionRevision {
    const row = this.db
      .prepare(
        "SELECT * FROM solution_revisions WHERE id = ? AND question_id = ?",
      )
      .get(revisionId, questionId) as unknown as RevisionRow | undefined;
    if (!row) throw new HttpError(404, "NOT_FOUND", "题解版本不存在");
    return toRevision(row);
  }
}
