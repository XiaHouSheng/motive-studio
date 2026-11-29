import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { ImagePolicy, Question } from "@motive/shared";
import { withTransaction } from "../db/client.js";
import { HttpError } from "../http-error.js";
import type { GroupsRepository } from "./groups-repository.js";
import {
  listQuestionAssets,
  requireGroup,
  requirePaperGroup,
  requireQuestion,
  toQuestion,
} from "./workspace-rows.js";

/** 题目的持久化：CRUD、批量导入与题解生成的上下文读取。 */

export interface ImportedQuestionsResult {
  groupId: string;
  groupTitle: string;
  questions: Question[];
}

export interface QuestionPatch {
  content?: string;
  groupId?: string;
}

export interface QuestionAssetContext {
  id: string;
  mimeType: string;
  storagePath: string;
}

/** 题解生成所需的题目文本、图片策略与原图清单 */
export interface QuestionContextSource {
  content: string;
  imagePolicy: ImagePolicy;
  assets: QuestionAssetContext[];
}

export class QuestionsRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly groups: GroupsRepository,
  ) {}

  getQuestion(questionId: string): Question {
    const row = requireQuestion(this.db, questionId);
    const stepIds = this.db
      .prepare("SELECT id FROM solution_steps WHERE question_id = ? ORDER BY step_order")
      .all(questionId) as unknown as Array<{ id: string }>;
    return toQuestion(
      row,
      stepIds.map((item) => item.id),
      listQuestionAssets(this.db, questionId),
    );
  }

  createQuestion(groupId: string, content: string, paperGroupId?: string): Question {
    requireGroup(this.db, groupId);
    // 未指定试卷分组时落入题组首个试卷分组（历史调用方与手机导入走此兜底）
    const resolvedPaperGroupId = paperGroupId ?? this.groups.firstPaperGroupId(groupId);
    if (paperGroupId) {
      const paperRow = requirePaperGroup(this.db, paperGroupId);
      if (paperRow.group_id !== groupId) {
        throw new HttpError(400, "INVALID_FIELD", "试卷分组不属于该题组");
      }
    }
    const now = Date.now();
    const id = randomUUID();
    const { next } = this.db
      .prepare(
        "SELECT COALESCE(MAX(position), -1) + 1 AS next FROM questions WHERE group_id = ?",
      )
      .get(groupId) as { next: number };

    this.db
      .prepare(
        `INSERT INTO questions (id, group_id, paper_group_id, content, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, groupId, resolvedPaperGroupId, content, next, now, now);
    this.db
      .prepare("UPDATE question_groups SET updated_at = ? WHERE id = ?")
      .run(now, groupId);

    return {
      id,
      groupId,
      paperGroupId: resolvedPaperGroupId,
      content,
      solutionStepIds: [],
      imagePolicy: "auto",
      assets: [],
      createdAt: now,
      updatedAt: now,
    };
  }

  /**
   * 批量导入题目：existing 加入已有题组，否则按 groupTitle（或默认名）新建题组。
   * 事务保证「新建组 + 批量建题」的原子性。
   */
  importQuestions(
    target: { groupId?: string; groupTitle?: string },
    contents: string[],
  ): ImportedQuestionsResult {
    return withTransaction(this.db, () => {
      let groupId: string;
      let groupTitle: string;
      if (target.groupId) {
        const group = requireGroup(this.db, target.groupId);
        groupId = group.id;
        groupTitle = group.title;
      } else {
        const now = new Date();
        const pad = (value: number) => String(value).padStart(2, "0");
        const fallback = `拍照导入 ${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const created = this.groups.createGroup(target.groupTitle?.trim() || fallback);
        groupId = created.id;
        groupTitle = created.title;
      }

      const questions = contents.map((content) => this.createQuestion(groupId, content));
      return { groupId, groupTitle, questions };
    });
  }

  updateQuestion(questionId: string, patch: QuestionPatch): Question {
    const row = requireQuestion(this.db, questionId);
    const now = Date.now();
    const content = patch.content ?? row.content;
    let groupId = row.group_id;
    let position = row.position;

    if (patch.groupId && patch.groupId !== row.group_id) {
      requireGroup(this.db, patch.groupId);
      const { next } = this.db
        .prepare(
          "SELECT COALESCE(MAX(position), -1) + 1 AS next FROM questions WHERE group_id = ?",
        )
        .get(patch.groupId) as { next: number };
      groupId = patch.groupId;
      position = next;
    }

    this.db
      .prepare(
        `UPDATE questions SET group_id = ?, content = ?, position = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(groupId, content, position, now, questionId);

    const stepIds = this.db
      .prepare("SELECT id FROM solution_steps WHERE question_id = ? ORDER BY step_order")
      .all(questionId) as unknown as Array<{ id: string }>;

    return toQuestion(
      {
        ...row,
        group_id: groupId,
        content,
        position,
        updated_at: now,
      },
      stepIds.map((item) => item.id),
      listQuestionAssets(this.db, questionId),
    );
  }

  deleteQuestion(questionId: string): void {
    requireQuestion(this.db, questionId);
    this.db.prepare("DELETE FROM questions WHERE id = ?").run(questionId);
  }

  /** 题解生成所需的题目文本、图片策略与原图清单 */
  getQuestionContext(questionId: string): QuestionContextSource {
    const row = requireQuestion(this.db, questionId);
    const assets = this.db
      .prepare(
        `SELECT assets.id, assets.mime_type, assets.storage_path
         FROM question_assets links
         JOIN assets ON assets.id = links.asset_id
         WHERE links.question_id = ?
         ORDER BY links.position, links.created_at`,
      )
      .all(questionId) as unknown as Array<{
      id: string;
      mime_type: string;
      storage_path: string;
    }>;

    return {
      content: row.content,
      imagePolicy: row.image_policy as ImagePolicy,
      assets: assets.map((asset) => ({
        id: asset.id,
        mimeType: asset.mime_type,
        storagePath: asset.storage_path,
      })),
    };
  }
}
