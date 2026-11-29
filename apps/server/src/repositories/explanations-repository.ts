import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  ConversationTurn,
  ExplanationStatus,
  PromptLogEntry,
  Question,
  SolutionExplanation,
  SolutionStep,
  TokenUsage,
  TurnStepTag,
} from "@motive/shared";
import { withTransaction } from "../db/client.js";
import { HttpError } from "../http-error.js";
import {
  listQuestionAssets,
  requireQuestion,
  toExplanation,
  toQuestion,
  toStep,
  toTag,
  toTurn,
  turnImagesByTurnId,
  type ExplanationRow,
  type StepRow,
  type TagRow,
  type TurnRow,
} from "./workspace-rows.js";

/** 题目级详解（solution_explanations + explanation_turns）的持久化。 */

export interface ExplanationInput {
  content: string;
  summary: string;
  status?: ExplanationStatus;
  turnIds?: string[];
  usage?: TokenUsage;
  promptLog?: PromptLogEntry;
  errorMessage?: string;
}

export interface ExplanationContextData {
  question: Question;
  steps: SolutionStep[];
  turns: ConversationTurn[];
  tags: TurnStepTag[];
}

export class ExplanationsRepository {
  constructor(private readonly db: DatabaseSync) {}

  createExplanation(questionId: string, input: ExplanationInput): SolutionExplanation {
    requireQuestion(this.db, questionId);
    const turnIds = input.turnIds ?? [];

    for (const turnId of turnIds) {
      const exists = this.db
        .prepare("SELECT id FROM conversation_turns WHERE id = ?")
        .get(turnId);
      if (!exists) {
        throw new HttpError(400, "INVALID_TURN", `讨论轮次不存在：${turnId}`);
      }
    }

    const id = randomUUID();
    const createdAt = Date.now();
    const status = input.status ?? "completed";

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO solution_explanations (
             id, question_id, content, summary, status, error_message, created_at,
             input_tokens, output_tokens, prompt_system, prompt_user, prompt_estimated_tokens
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          questionId,
          input.content,
          input.summary,
          status,
          input.errorMessage ?? null,
          createdAt,
          input.usage?.inputTokens ?? null,
          input.usage?.outputTokens ?? null,
          input.promptLog?.system ?? null,
          input.promptLog?.user ?? null,
          input.promptLog?.estimatedTokens ?? null,
        );

      const turnStmt = this.db.prepare(
        "INSERT INTO explanation_turns (explanation_id, turn_id) VALUES (?, ?)",
      );
      for (const turnId of turnIds) turnStmt.run(id, turnId);
    });

    const row = this.db
      .prepare("SELECT * FROM solution_explanations WHERE id = ?")
      .get(id) as unknown as ExplanationRow;
    return toExplanation(row, turnIds);
  }

  deleteExplanation(explanationId: string): void {
    const row = this.db
      .prepare("SELECT id FROM solution_explanations WHERE id = ?")
      .get(explanationId);
    if (!row) throw new HttpError(404, "NOT_FOUND", "题目详解不存在");
    this.db.prepare("DELETE FROM solution_explanations WHERE id = ?").run(explanationId);
  }

  /** 题目级详解上下文：全部已完成讨论轮次及其步骤关联（轮次永不消费） */
  getExplanationContext(questionId: string): ExplanationContextData {
    const questionRow = requireQuestion(this.db, questionId);

    const stepRows = this.db
      .prepare("SELECT * FROM solution_steps WHERE question_id = ? ORDER BY step_order")
      .all(questionId) as unknown as StepRow[];
    const steps = stepRows.map(toStep);

    const turnRows = this.db
      .prepare(
        `SELECT turns.* FROM conversation_turns turns
         JOIN sub_conversations subs ON subs.id = turns.sub_conversation_id
         JOIN solution_steps steps ON steps.id = subs.entry_step_id
         WHERE steps.question_id = ?
           AND turns.generation_status = 'completed'
         ORDER BY turns.created_at, turns.rowid`,
      )
      .all(questionId) as unknown as TurnRow[];

    const turnIds = new Set(turnRows.map((row) => row.id));
    const tagRows = this.db
      .prepare(
        `SELECT tags.* FROM turn_step_tags tags
         JOIN conversation_turns turns ON turns.id = tags.turn_id
         JOIN sub_conversations subs ON subs.id = turns.sub_conversation_id
         JOIN solution_steps steps ON steps.id = subs.entry_step_id
         WHERE steps.question_id = ?
         ORDER BY tags.created_at, tags.rowid`,
      )
      .all(questionId) as unknown as TagRow[];

    return {
      question: toQuestion(
        questionRow,
        steps.map((step) => step.id),
        listQuestionAssets(this.db, questionId),
      ),
      steps,
      turns: turnRows.map((row) =>
        toTurn(row, turnImagesByTurnId(this.db, turnRows.map((item) => item.id)).get(row.id)),
      ),
      tags: tagRows.filter((row) => turnIds.has(row.turn_id)).map(toTag),
    };
  }
}
