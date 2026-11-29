import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { QuestionAsset } from "@motive/shared";
import { HttpError } from "../http-error.js";
import {
  listQuestionAssets,
  requireQuestion,
  type AssetRow,
  type NewAsset,
} from "./workspace-rows.js";

/** 图片资源（assets）与题目关联（question_assets）的持久化。 */

/** 导入备份时已落盘的题目原图，id 保持备份里的资源 id */
export interface BackupAssetFile {
  id: string;
  storagePath: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
}

export class AssetsRepository {
  constructor(private readonly db: DatabaseSync) {}

  findAssetBySha256(sha256: string): AssetRow | undefined {
    return this.db
      .prepare("SELECT * FROM assets WHERE sha256 = ? LIMIT 1")
      .get(sha256) as unknown as AssetRow | undefined;
  }

  /** 备份导出用：所有被题目或讨论轮次引用的原图资源行（含落盘路径与哈希） */
  listLinkedAssetRows(): AssetRow[] {
    return this.db
      .prepare(
        `SELECT assets.*
         FROM assets
         JOIN (
           SELECT DISTINCT asset_id FROM question_assets
           UNION
           SELECT DISTINCT asset_id FROM turn_assets
         ) links ON links.asset_id = assets.id
         GROUP BY assets.id
         ORDER BY assets.created_at`,
      )
      .all() as unknown as AssetRow[];
  }

  getAsset(assetId: string): AssetRow | undefined {
    return this.db
      .prepare("SELECT * FROM assets WHERE id = ?")
      .get(assetId) as unknown as AssetRow | undefined;
  }

  createAsset(input: NewAsset): AssetRow {
    const id = randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO assets (
           id, storage_path, mime_type, file_size, sha256, status, created_at
         ) VALUES (?, ?, ?, ?, ?, 'ready', ?)`,
      )
      .run(id, input.storagePath, input.mimeType, input.fileSize, input.sha256, now);
    return this.getAsset(id) as AssetRow;
  }

  deleteAssetRecord(assetId: string): void {
    this.db.prepare("DELETE FROM assets WHERE id = ?").run(assetId);
  }

  listQuestionAssets(questionId: string): QuestionAsset[] {
    return listQuestionAssets(this.db, questionId);
  }

  linkAssets(questionId: string, assetIds: string[]): void {
    if (assetIds.length === 0) return;
    requireQuestion(this.db, questionId);
    const now = Date.now();
    const { next } = this.db
      .prepare(
        "SELECT COALESCE(MAX(position), -1) + 1 AS next FROM question_assets WHERE question_id = ?",
      )
      .get(questionId) as { next: number };
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO question_assets (question_id, asset_id, position, role, created_at)
       VALUES (?, ?, ?, 'original', ?)`,
    );
    assetIds.forEach((assetId, index) => {
      insert.run(questionId, assetId, next + index, now);
    });
  }

  /** 解除关联并返回该资源剩余被引用的次数 */
  unlinkQuestionAsset(questionId: string, assetId: string): number {
    const result = this.db
      .prepare("DELETE FROM question_assets WHERE question_id = ? AND asset_id = ?")
      .run(questionId, assetId);
    if (Number(result.changes) === 0) {
      throw new HttpError(404, "NOT_FOUND", "题目图片不存在");
    }
    const { count } = this.db
      .prepare("SELECT COUNT(*) AS count FROM question_assets WHERE asset_id = ?")
      .get(assetId) as { count: number };
    return count;
  }
}
