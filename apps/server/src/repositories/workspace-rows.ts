import type { DatabaseSync } from "node:sqlite";
import type {
  Annotation,
  ConversationTurn,
  ExplanationStatus,
  ImagePolicy,
  PaperGroup,
  Question,
  QuestionAsset,
  QuestionGroup,
  SolutionExplanation,
  SolutionRevision,
  SolutionStep,
  SolutionStepDraft,
  SubConversation,
  TokenUsage,
  TurnImage,
  TurnStepTag,
  TurnTagStatus,
  TurnGenerationStatus,
} from "@motive/shared";
import { HttpError } from "../http-error.js";

/**
 * 行类型与映射函数：各领域仓库共用的底层读模型。
 * 本文件只做"行 ↔ 领域对象"转换与单表校验，不承载业务规则。
 */

export interface GroupRow {
  id: string;
  title: string;
  position: number;
  created_at: number;
  updated_at: number;
}

export interface PaperGroupRow {
  id: string;
  group_id: string;
  title: string;
  position: number;
  created_at: number;
  updated_at: number;
}

export interface QuestionRow {
  id: string;
  group_id: string;
  paper_group_id: string | null;
  content: string;
  position: number;
  image_policy: string;
  created_at: number;
  updated_at: number;
}

export interface AssetRow {
  id: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  sha256: string;
  width: number | null;
  height: number | null;
  status: string;
  created_at: number;
}

export interface NewAsset {
  storagePath: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
}

export interface StepRow {
  id: string;
  question_id: string;
  step_order: number;
  title: string;
  content: string;
  updated_at: number;
}

export interface SubRow {
  id: string;
  entry_step_id: string;
  created_at: number;
  updated_at: number;
}

export interface TurnRow {
  id: string;
  sub_conversation_id: string;
  user_message: string;
  assistant_message: string;
  created_at: number;
  tag_status: string;
  generation_status: string;
  tag_input_tokens: number | null;
  tag_output_tokens: number | null;
  chat_input_tokens: number | null;
  chat_output_tokens: number | null;
}

export interface TagRow {
  id: string;
  turn_id: string;
  step_id: string;
  relevance: string | null;
  created_at: number;
}

export interface ExplanationRow {
  id: string;
  question_id: string;
  content: string;
  summary: string;
  status: string;
  error_message: string | null;
  created_at: number;
  input_tokens: number | null;
  output_tokens: number | null;
  prompt_system: string | null;
  prompt_user: string | null;
  prompt_estimated_tokens: number | null;
}

export interface RevisionRow {
  id: string;
  question_id: string;
  revision_number: number;
  steps: string;
  created_at: number;
  created_by: string;
}

export interface AnnotationRow {
  id: string;
  question_id: string;
  step_id: string | null;
  position: number;
  content: string;
  created_at: number;
  updated_at: number;
}

export const REORDER_OFFSET = 1_000_000;
export const REORDER_MARK = 2_000_000;

export function usageOf(input: number | null, output: number | null): TokenUsage | undefined {
  if (input === null && output === null) return undefined;
  return { inputTokens: input ?? 0, outputTokens: output ?? 0 };
}

export function toGroup(row: GroupRow, questionIds: string[]): QuestionGroup {
  return {
    id: row.id,
    title: row.title,
    questionIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPaperGroup(row: PaperGroupRow): PaperGroup {
  return {
    id: row.id,
    groupId: row.group_id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toQuestion(
  row: QuestionRow,
  solutionStepIds: string[],
  assets: QuestionAsset[] = [],
): Question {
  return {
    id: row.id,
    groupId: row.group_id,
    paperGroupId: row.paper_group_id,
    content: row.content,
    solutionStepIds,
    imagePolicy: row.image_policy as ImagePolicy,
    assets,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toQuestionAsset(row: {
  id: string;
  mime_type: string;
  file_size: number;
  created_at: number;
}): QuestionAsset {
  return {
    id: row.id,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    createdAt: row.created_at,
    url: `/api/assets/${row.id}`,
  };
}

export function toStep(row: StepRow): SolutionStep {
  return {
    id: row.id,
    questionId: row.question_id,
    order: row.step_order,
    title: row.title,
    content: row.content,
    updatedAt: row.updated_at,
  };
}

export function toSub(row: SubRow, turnIds: string[]): SubConversation {
  return {
    id: row.id,
    entryStepId: row.entry_step_id,
    turnIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toTurn(row: TurnRow, images?: TurnImage[]): ConversationTurn {
  return {
    id: row.id,
    subConversationId: row.sub_conversation_id,
    userMessage: row.user_message,
    assistantMessage: row.assistant_message,
    createdAt: row.created_at,
    tagStatus: row.tag_status as TurnTagStatus,
    generationStatus: row.generation_status as TurnGenerationStatus,
    tagUsage: usageOf(row.tag_input_tokens, row.tag_output_tokens),
    chatUsage: usageOf(row.chat_input_tokens, row.chat_output_tokens),
    ...(images && images.length > 0 ? { images } : {}),
  };
}

export function toTag(row: TagRow): TurnStepTag {
  return {
    id: row.id,
    turnId: row.turn_id,
    stepId: row.step_id,
    relevance: row.relevance ?? undefined,
    createdAt: row.created_at,
  };
}

export function toExplanation(row: ExplanationRow, turnIds: string[]): SolutionExplanation {
  const promptLog =
    row.prompt_system === null && row.prompt_user === null
      ? undefined
      : {
          system: row.prompt_system ?? "",
          user: row.prompt_user ?? "",
          estimatedTokens: row.prompt_estimated_tokens ?? 0,
        };

  return {
    id: row.id,
    questionId: row.question_id,
    content: row.content,
    summary: row.summary,
    status: row.status as ExplanationStatus,
    turnIds,
    errorMessage: row.error_message ?? undefined,
    createdAt: row.created_at,
    usage: usageOf(row.input_tokens, row.output_tokens),
    promptLog,
  };
}

export function toRevision(row: RevisionRow): SolutionRevision {
  return {
    id: row.id,
    questionId: row.question_id,
    revisionNumber: row.revision_number,
    steps: JSON.parse(row.steps) as SolutionStepDraft[],
    createdAt: row.created_at,
    // "archive" 为已移除的归档功能遗留值，仅保证存量快照显示正确
    createdBy:
      row.created_by === "manual"
        ? "manual"
        : row.created_by === "archive"
          ? "archive"
          : "ai",
  };
}

export function toAnnotation(row: AnnotationRow): Annotation {
  return {
    id: row.id,
    questionId: row.question_id,
    stepId: row.step_id,
    position: row.position,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ---------- 存在性校验（单表查询，供各领域仓库共用） ----------

export function requireGroup(db: DatabaseSync, groupId: string): GroupRow {
  const row = db
    .prepare("SELECT * FROM question_groups WHERE id = ?")
    .get(groupId) as unknown as GroupRow | undefined;
  if (!row) throw new HttpError(404, "NOT_FOUND", "题组不存在");
  return row;
}

export function requirePaperGroup(db: DatabaseSync, paperGroupId: string): PaperGroupRow {
  const row = db
    .prepare("SELECT * FROM paper_groups WHERE id = ?")
    .get(paperGroupId) as unknown as PaperGroupRow | undefined;
  if (!row) throw new HttpError(404, "NOT_FOUND", "试卷分组不存在");
  return row;
}

export function requireQuestion(db: DatabaseSync, questionId: string): QuestionRow {
  const row = db
    .prepare("SELECT * FROM questions WHERE id = ?")
    .get(questionId) as unknown as QuestionRow | undefined;
  if (!row) throw new HttpError(404, "NOT_FOUND", "题目不存在");
  return row;
}

export function requireStep(db: DatabaseSync, stepId: string): StepRow {
  const row = db
    .prepare("SELECT * FROM solution_steps WHERE id = ?")
    .get(stepId) as unknown as StepRow | undefined;
  if (!row) throw new HttpError(404, "NOT_FOUND", "步骤不存在");
  return row;
}

export function requireAnnotation(db: DatabaseSync, annotationId: string): AnnotationRow {
  const row = db
    .prepare("SELECT * FROM annotations WHERE id = ?")
    .get(annotationId) as unknown as AnnotationRow | undefined;
  if (!row) throw new HttpError(404, "NOT_FOUND", "批注不存在");
  return row;
}

// ---------- 跨领域只读查询 ----------

export function listQuestionAssets(db: DatabaseSync, questionId: string): QuestionAsset[] {
  const rows = db
    .prepare(
      `SELECT assets.id, assets.mime_type, assets.file_size, assets.created_at
       FROM question_assets links
       JOIN assets ON assets.id = links.asset_id
       WHERE links.question_id = ?
       ORDER BY links.position, links.created_at`,
    )
    .all(questionId) as unknown as Array<{
    id: string;
    mime_type: string;
    file_size: number;
    created_at: number;
  }>;
  return rows.map(toQuestionAsset);
}

/** 批量读取轮次附图：turnId → 图片列表（按附加顺序） */
export function turnImagesByTurnId(db: DatabaseSync, turnIds: string[]): Map<string, TurnImage[]> {
  const map = new Map<string, TurnImage[]>();
  if (turnIds.length === 0) return map;
  const placeholders = turnIds.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT links.turn_id, links.asset_id, assets.mime_type
       FROM turn_assets links
       JOIN assets ON assets.id = links.asset_id
       WHERE links.turn_id IN (${placeholders})
       ORDER BY links.position, links.created_at`,
    )
    .all(...turnIds) as unknown as Array<{
    turn_id: string;
    asset_id: string;
    mime_type: string;
  }>;
  for (const row of rows) {
    const list = map.get(row.turn_id) ?? [];
    list.push({
      assetId: row.asset_id,
      mimeType: row.mime_type,
      url: `/api/assets/${row.asset_id}`,
    });
    map.set(row.turn_id, list);
  }
  return map;
}
