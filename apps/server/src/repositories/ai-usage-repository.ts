import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { AiRequestRecordInput, AiUsageDayModel, AiUsageView, ImagePolicy } from "@motive/shared";

/** AI 旁路记录（ai_requests 用量统计 + ai_context_snapshots 上下文快照）的持久化。 */

export interface ContextSnapshotInput {
  questionId: string;
  taskType: "solution_generation";
  imagePolicy: ImagePolicy;
  includedAssetIds: string[];
  selectionReason: string;
  model: string;
}

export class AiUsageRepository {
  constructor(private readonly db: DatabaseSync) {}

  recordContextSnapshot(input: ContextSnapshotInput): void {
    this.db
      .prepare(
        `INSERT INTO ai_context_snapshots (
           id, question_id, task_type, image_policy, included_asset_ids,
           selection_reason, model, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        input.questionId,
        input.taskType,
        input.imagePolicy,
        JSON.stringify(input.includedAssetIds),
        input.selectionReason,
        input.model,
        Date.now(),
      );
  }

  /**
   * 记录一次 AI 请求（设置页用量统计的数据源）。
   * 写入失败仅告警不影响主流程——统计是尽力而为的旁路数据。
   */
  recordAiRequest(input: AiRequestRecordInput): void {
    try {
      this.db
        .prepare(
          `INSERT INTO ai_requests (
             id, task_type, model, profile_id, input_tokens, output_tokens, ok, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          randomUUID(),
          input.taskType,
          input.model,
          input.profileId ?? null,
          input.usage?.inputTokens ?? null,
          input.usage?.outputTokens ?? null,
          input.ok === false ? 0 : 1,
          Date.now(),
        );
    } catch (error) {
      console.warn("[usage] 记录 AI 请求失败", error);
    }
  }

  /** 按天 × 模型 × 任务类型聚合最近 N 天（本地时区自然日）的请求数与 token 用量 */
  getAiUsage(rangeDays: number): AiUsageView {
    const since = Date.now() - rangeDays * 86_400_000;
    const rows = this.db
      .prepare(
        `SELECT date(created_at / 1000, 'unixepoch', 'localtime') AS date,
                model,
                task_type,
                COUNT(*) AS requests,
                COALESCE(SUM(input_tokens), 0) AS input_tokens,
                COALESCE(SUM(output_tokens), 0) AS output_tokens,
                SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failures
         FROM ai_requests
         WHERE created_at >= ?
         GROUP BY date, model, task_type
         ORDER BY date, model, task_type`,
      )
      .all(since) as unknown as Array<{
      date: string;
      model: string;
      task_type: string;
      requests: number;
      input_tokens: number;
      output_tokens: number;
      failures: number;
    }>;

    return {
      rangeDays,
      days: rows.map((row) => ({
        date: row.date,
        model: row.model,
        taskType: row.task_type as AiUsageDayModel["taskType"],
        requests: row.requests,
        inputTokens: row.input_tokens,
        outputTokens: row.output_tokens,
        failures: row.failures,
      })),
    };
  }
}
