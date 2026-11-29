import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { PaperGroup, QuestionGroup } from "@motive/shared";
import { withTransaction } from "../db/client.js";
import { requireGroup, requirePaperGroup, toGroup, toPaperGroup } from "./workspace-rows.js";

/** 题组与试卷分组的持久化：题组是一级分组，试卷分组是题组之下的二级分组。 */

export interface GroupSummary {
  id: string;
  title: string;
  questionCount: number;
}

export class GroupsRepository {
  constructor(private readonly db: DatabaseSync) {}

  createGroup(title: string): QuestionGroup {
    const now = Date.now();
    const id = randomUUID();
    const { next } = this.db
      .prepare("SELECT COALESCE(MAX(position), -1) + 1 AS next FROM question_groups")
      .get() as { next: number };

    this.db
      .prepare(
        `INSERT INTO question_groups (id, title, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, title, next, now, now);

    // 新建题组时默认带一个试卷分组，题目始终归属在试卷分组下
    this.createPaperGroup(id, "默认试卷");

    return { id, title, questionIds: [], createdAt: now, updatedAt: now };
  }

  // ---------- 试卷分组 ----------

  createPaperGroup(groupId: string, title: string): PaperGroup {
    requireGroup(this.db, groupId);
    const now = Date.now();
    const id = randomUUID();
    const { next } = this.db
      .prepare(
        "SELECT COALESCE(MAX(position), -1) + 1 AS next FROM paper_groups WHERE group_id = ?",
      )
      .get(groupId) as { next: number };

    this.db
      .prepare(
        `INSERT INTO paper_groups (id, group_id, title, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, groupId, title, next, now, now);

    return { id, groupId, title, createdAt: now, updatedAt: now };
  }

  renamePaperGroup(paperGroupId: string, title: string): PaperGroup {
    const row = requirePaperGroup(this.db, paperGroupId);
    const updatedAt = Date.now();
    this.db
      .prepare("UPDATE paper_groups SET title = ?, updated_at = ? WHERE id = ?")
      .run(title, updatedAt, paperGroupId);
    return toPaperGroup({ ...row, title, updated_at: updatedAt });
  }

  /**
   * 删除试卷分组：其中的题目连同解题步骤、讨论等一并级联删除；
   * 题组允许删掉最后一个试卷分组（题组可为空，之后新建题目时自动补建默认试卷）。
   */
  deletePaperGroup(paperGroupId: string): void {
    requirePaperGroup(this.db, paperGroupId);
    withTransaction(this.db, () => {
      // questions 的外键级联负责清理解题步骤、讨论、讲解等关联数据
      this.db
        .prepare("DELETE FROM questions WHERE paper_group_id = ?")
        .run(paperGroupId);
      this.db.prepare("DELETE FROM paper_groups WHERE id = ?").run(paperGroupId);
    });
  }

  /** 题组的首个试卷分组（题目未显式指定归属时的默认去向）；题组没有试卷分组时自动补建默认试卷 */
  firstPaperGroupId(groupId: string): string {
    const row = this.db
      .prepare(
        "SELECT id FROM paper_groups WHERE group_id = ? ORDER BY position, created_at LIMIT 1",
      )
      .get(groupId) as { id: string } | undefined;
    if (row) return row.id;
    return this.createPaperGroup(groupId, "默认试卷").id;
  }

  renameGroup(groupId: string, title: string): QuestionGroup {
    requireGroup(this.db, groupId);
    const updatedAt = Date.now();
    this.db
      .prepare("UPDATE question_groups SET title = ?, updated_at = ? WHERE id = ?")
      .run(title, updatedAt, groupId);
    const row = requireGroup(this.db, groupId);
    const questionIds = this.db
      .prepare("SELECT id FROM questions WHERE group_id = ? ORDER BY position, created_at")
      .all(groupId) as unknown as Array<{ id: string }>;
    return toGroup(row, questionIds.map((item) => item.id));
  }

  deleteGroup(groupId: string): void {
    requireGroup(this.db, groupId);
    this.db.prepare("DELETE FROM question_groups WHERE id = ?").run(groupId);
  }

  listGroupSummaries(): GroupSummary[] {
    const rows = this.db
      .prepare(
        `SELECT g.id, g.title, COUNT(q.id) AS question_count
         FROM question_groups g
         LEFT JOIN questions q ON q.group_id = g.id
         GROUP BY g.id
         ORDER BY g.position, g.created_at`,
      )
      .all() as unknown as Array<{ id: string; title: string; question_count: number }>;
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      questionCount: row.question_count,
    }));
  }

  getGroupTitle(groupId: string): string {
    return requireGroup(this.db, groupId).title;
  }
}
