import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  ConversationTurn,
  ConversationView,
  Question,
  SolutionStep,
  SubConversation,
  TokenUsage,
  TurnGenerationStatus,
  TurnStepTag,
} from "@motive/shared";
import { withTransaction } from "../db/client.js";
import {
  listQuestionAssets,
  requireQuestion,
  requireStep,
  toQuestion,
  toStep,
  toSub,
  toTag,
  toTurn,
  turnImagesByTurnId,
  type StepRow,
  type SubRow,
  type TagRow,
  type TurnRow,
} from "./workspace-rows.js";

/** 讨论会话（sub_conversations + conversation_turns + turn_step_tags + turn_assets）的持久化。 */

export interface AppendedTurn {
  subConversation: SubConversation;
  turn: ConversationTurn;
  tags: TurnStepTag[];
}

export interface AppendTurnOptions {
  generationStatus?: TurnGenerationStatus;
  chatUsage?: TokenUsage;
  /** 随本轮用户消息保存的图片资源 id（按附加顺序） */
  assetIds?: string[];
}

export interface ChatContextData {
  question: Question;
  steps: SolutionStep[];
  entryStep: SolutionStep;
  history: ConversationTurn[];
}

export class ConversationRepository {
  constructor(private readonly db: DatabaseSync) {}

  getConversationByStep(stepId: string): ConversationView {
    requireStep(this.db, stepId);
    const subRow = this.db
      .prepare("SELECT * FROM sub_conversations WHERE entry_step_id = ?")
      .get(stepId) as unknown as SubRow | undefined;
    if (!subRow) {
      return { subConversation: null, turns: [], tags: [] };
    }

    const turnRows = this.db
      .prepare(
        "SELECT * FROM conversation_turns WHERE sub_conversation_id = ? ORDER BY created_at",
      )
      .all(subRow.id) as unknown as TurnRow[];
    const tagRows = this.db
      .prepare(
        `SELECT tags.* FROM turn_step_tags tags
         JOIN conversation_turns turns ON turns.id = tags.turn_id
         WHERE turns.sub_conversation_id = ?
         ORDER BY tags.created_at`,
      )
      .all(subRow.id) as unknown as TagRow[];

    return {
      subConversation: toSub(
        subRow,
        turnRows.map((row) => row.id),
      ),
      turns: turnRows.map((row) =>
        toTurn(row, turnImagesByTurnId(this.db, turnRows.map((item) => item.id)).get(row.id)),
      ),
      tags: tagRows.map(toTag),
    };
  }

  getChatContext(stepId: string, limit = 10): ChatContextData {
    const entryRow = requireStep(this.db, stepId);
    const questionRow = requireQuestion(this.db, entryRow.question_id);

    const stepRows = this.db
      .prepare("SELECT * FROM solution_steps WHERE question_id = ? ORDER BY step_order")
      .all(entryRow.question_id) as unknown as StepRow[];
    const steps = stepRows.map(toStep);
    const entryStep = steps.find((step) => step.id === stepId) ?? toStep(entryRow);

    const subRow = this.db
      .prepare("SELECT * FROM sub_conversations WHERE entry_step_id = ?")
      .get(stepId) as unknown as SubRow | undefined;

    let history: ConversationTurn[] = [];
    if (subRow) {
      const rows = this.db
        .prepare(
          `SELECT * FROM conversation_turns
           WHERE sub_conversation_id = ?
           ORDER BY created_at DESC, rowid DESC
           LIMIT ?`,
        )
        .all(subRow.id, limit) as unknown as TurnRow[];
      const imagesByTurn = turnImagesByTurnId(this.db, rows.map((row) => row.id));
      history = rows.reverse().map((row) => toTurn(row, imagesByTurn.get(row.id)));
    }

    return {
      question: toQuestion(
        questionRow,
        steps.map((step) => step.id),
        listQuestionAssets(this.db, questionRow.id),
      ),
      steps,
      entryStep,
      history,
    };
  }

  appendTurn(
    stepId: string,
    userMessage: string,
    assistantMessage: string,
    options: AppendTurnOptions = {},
  ): AppendedTurn {
    requireStep(this.db, stepId);

    return withTransaction(this.db, () => {
      const now = Date.now();
      let subRow = this.db
        .prepare("SELECT * FROM sub_conversations WHERE entry_step_id = ?")
        .get(stepId) as unknown as SubRow | undefined;

      if (!subRow) {
        const subId = randomUUID();
        this.db
          .prepare(
            `INSERT INTO sub_conversations (id, entry_step_id, created_at, updated_at)
             VALUES (?, ?, ?, ?)`,
          )
          .run(subId, stepId, now, now);
        subRow = {
          id: subId,
          entry_step_id: stepId,
          created_at: now,
          updated_at: now,
        };
      }

      const turnId = randomUUID();
      this.db
        .prepare(
          `INSERT INTO conversation_turns (
             id, sub_conversation_id, user_message, assistant_message, created_at,
             tag_status, generation_status,
             chat_input_tokens, chat_output_tokens
           ) VALUES (?, ?, ?, ?, ?, 'tagged', ?, ?, ?)`,
        )
        .run(
          turnId,
          subRow.id,
          userMessage,
          assistantMessage,
          now,
          options.generationStatus ?? "completed",
          options.chatUsage?.inputTokens ?? null,
          options.chatUsage?.outputTokens ?? null,
        );

      const tagId = randomUUID();
      this.db
        .prepare(
          `INSERT INTO turn_step_tags (id, turn_id, step_id, relevance, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(tagId, turnId, stepId, "由入口步骤自动关联", now);

      const assetIds = options.assetIds ?? [];
      if (assetIds.length > 0) {
        const insertLink = this.db.prepare(
          `INSERT OR IGNORE INTO turn_assets (turn_id, asset_id, position, created_at)
           VALUES (?, ?, ?, ?)`,
        );
        assetIds.forEach((assetId, index) => insertLink.run(turnId, assetId, index, now));
      }

      this.db
        .prepare("UPDATE sub_conversations SET updated_at = ? WHERE id = ?")
        .run(now, subRow.id);

      const turnRow = this.db
        .prepare("SELECT * FROM conversation_turns WHERE id = ?")
        .get(turnId) as unknown as TurnRow;
      const tagRow = this.db
        .prepare("SELECT * FROM turn_step_tags WHERE id = ?")
        .get(tagId) as unknown as TagRow;
      const turnIds = this.db
        .prepare("SELECT id FROM conversation_turns WHERE sub_conversation_id = ? ORDER BY created_at")
        .all(subRow.id) as unknown as Array<{ id: string }>;

      return {
        subConversation: toSub(
          { ...subRow, updated_at: now },
          turnIds.map((item) => item.id),
        ),
        turn: toTurn(
          turnRow,
          assetIds.length > 0
            ? turnImagesByTurnId(this.db, [turnId]).get(turnId)
            : undefined,
        ),
        tags: [toTag(tagRow)],
      };
    });
  }
}
