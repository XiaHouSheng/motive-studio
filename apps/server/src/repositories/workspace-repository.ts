import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  Annotation,
  BackupPayload,
  ConversationTurn,
  ConversationView,
  ExplanationStatus,
  ImagePolicy,
  PaperGroup,
  PromptLogEntry,
  Question,
  QuestionAsset,
  QuestionGroup,
  SolutionExplanation,
  SolutionGenerationResult,
  SolutionRevision,
  SolutionRevisionCreator,
  SolutionStep,
  SolutionStepDraft,
  SubConversation,
  TokenUsage,
  TurnGenerationStatus,
  TurnImage,
  TurnStepTag,
  TurnTagStatus,
  WorkspaceData,
  AiRequestRecordInput,
  AiUsageDayModel,
  AiUsageView,
} from "@motive/shared";
import { insertWorkspaceData } from "../db/insert-workspace.js";
import { withTransaction } from "../db/client.js";
import { HttpError } from "../http-error.js";

export interface ImportedQuestionsResult {
  groupId: string;
  groupTitle: string;
  questions: Question[];
}

export interface GroupSummary {
  id: string;
  title: string;
  questionCount: number;
}

interface GroupRow {
  id: string;
  title: string;
  position: number;
  created_at: number;
  updated_at: number;
}

interface PaperGroupRow {
  id: string;
  group_id: string;
  title: string;
  position: number;
  created_at: number;
  updated_at: number;
}

interface QuestionRow {
  id: string;
  group_id: string;
  paper_group_id: string | null;
  content: string;
  position: number;
  image_policy: string;
  created_at: number;
  updated_at: number;
}

interface AssetRow {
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

interface NewAsset {
  storagePath: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
}

/** 导入备份时已落盘的题目原图，id 保持备份里的资源 id */
export interface BackupAssetFile {
  id: string;
  storagePath: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
}

export interface QuestionAssetContext {
  id: string;
  mimeType: string;
  storagePath: string;
}

export interface QuestionContextSource {
  content: string;
  imagePolicy: ImagePolicy;
  assets: QuestionAssetContext[];
}

export interface ContextSnapshotInput {
  questionId: string;
  taskType: "solution_generation";
  imagePolicy: ImagePolicy;
  includedAssetIds: string[];
  selectionReason: string;
  model: string;
}

interface StepRow {
  id: string;
  question_id: string;
  step_order: number;
  title: string;
  content: string;
  updated_at: number;
}

interface SubRow {
  id: string;
  entry_step_id: string;
  created_at: number;
  updated_at: number;
}

interface TurnRow {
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

interface TagRow {
  id: string;
  turn_id: string;
  step_id: string;
  relevance: string | null;
  created_at: number;
}

interface ExplanationRow {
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

interface RevisionRow {
  id: string;
  question_id: string;
  revision_number: number;
  steps: string;
  created_at: number;
  created_by: string;
}

interface AnnotationRow {
  id: string;
  question_id: string;
  step_id: string | null;
  position: number;
  content: string;
  created_at: number;
  updated_at: number;
}

export interface QuestionPatch {
  content?: string;
  groupId?: string;
}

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

/** 批注更新：content 编辑；stepId/position 用于跨挂载目标移动与列表内排序 */
export interface AnnotationPatch {
  content?: string;
  stepId?: string | null;
  position?: number;
}

export interface ExplanationInput {
  content: string;
  summary: string;
  status?: ExplanationStatus;
  turnIds?: string[];
  usage?: TokenUsage;
  promptLog?: PromptLogEntry;
  errorMessage?: string;
}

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

export interface ExplanationContextData {
  question: Question;
  steps: SolutionStep[];
  turns: ConversationTurn[];
  tags: TurnStepTag[];
}

export interface QuestionExportData {
  groupTitle: string;
  question: Question;
  steps: SolutionStep[];
  explanations: SolutionExplanation[];
  annotations: Annotation[];
}

export interface GroupExportData {
  groupTitle: string;
  questions: QuestionExportData[];
}

const REORDER_OFFSET = 1_000_000;
const REORDER_MARK = 2_000_000;

function usageOf(input: number | null, output: number | null): TokenUsage | undefined {
  if (input === null && output === null) return undefined;
  return { inputTokens: input ?? 0, outputTokens: output ?? 0 };
}

function toGroup(row: GroupRow, questionIds: string[]): QuestionGroup {
  return {
    id: row.id,
    title: row.title,
    questionIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPaperGroup(row: PaperGroupRow): PaperGroup {
  return {
    id: row.id,
    groupId: row.group_id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toQuestion(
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

function toQuestionAsset(row: {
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

function toStep(row: StepRow): SolutionStep {
  return {
    id: row.id,
    questionId: row.question_id,
    order: row.step_order,
    title: row.title,
    content: row.content,
    updatedAt: row.updated_at,
  };
}

function toSub(row: SubRow, turnIds: string[]): SubConversation {
  return {
    id: row.id,
    entryStepId: row.entry_step_id,
    turnIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toTurn(row: TurnRow, images?: TurnImage[]): ConversationTurn {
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

function toTag(row: TagRow): TurnStepTag {
  return {
    id: row.id,
    turnId: row.turn_id,
    stepId: row.step_id,
    relevance: row.relevance ?? undefined,
    createdAt: row.created_at,
  };
}

function toExplanation(row: ExplanationRow, turnIds: string[]): SolutionExplanation {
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

function toRevision(row: RevisionRow): SolutionRevision {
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

function toAnnotation(row: AnnotationRow): Annotation {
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

export class WorkspaceRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  getWorkspace(): WorkspaceData {
    const groupRows = this.db
      .prepare("SELECT * FROM question_groups ORDER BY position, created_at")
      .all() as unknown as GroupRow[];
    const paperGroupRows = this.db
      .prepare("SELECT * FROM paper_groups ORDER BY group_id, position, created_at")
      .all() as unknown as PaperGroupRow[];
    const questionRows = this.db
      .prepare("SELECT * FROM questions ORDER BY group_id, position, created_at")
      .all() as unknown as QuestionRow[];
    const stepRows = this.db
      .prepare("SELECT * FROM solution_steps ORDER BY question_id, step_order")
      .all() as unknown as StepRow[];
    const subRows = this.db
      .prepare("SELECT * FROM sub_conversations ORDER BY created_at")
      .all() as unknown as SubRow[];
    const turnRows = this.db
      .prepare("SELECT * FROM conversation_turns ORDER BY sub_conversation_id, created_at")
      .all() as unknown as TurnRow[];
    const tagRows = this.db
      .prepare("SELECT * FROM turn_step_tags ORDER BY created_at")
      .all() as unknown as TagRow[];
    const explanationRows = this.db
      .prepare("SELECT * FROM solution_explanations ORDER BY created_at DESC")
      .all() as unknown as ExplanationRow[];
    const explanationTurnRows = this.db
      .prepare("SELECT explanation_id, turn_id FROM explanation_turns ORDER BY rowid")
      .all() as unknown as Array<{ explanation_id: string; turn_id: string }>;
    const annotationRows = this.db
      .prepare(
        "SELECT * FROM annotations ORDER BY question_id, step_id, position, created_at",
      )
      .all() as unknown as AnnotationRow[];
    const questionAssetRows = this.db
      .prepare(
        `SELECT links.question_id, assets.id, assets.mime_type, assets.file_size,
                assets.created_at
         FROM question_assets links
         JOIN assets ON assets.id = links.asset_id
         ORDER BY links.question_id, links.position, links.created_at`,
      )
      .all() as unknown as Array<{
      question_id: string;
      id: string;
      mime_type: string;
      file_size: number;
      created_at: number;
    }>;

    const questionIdsByGroup = new Map<string, string[]>();
    for (const row of questionRows) {
      const list = questionIdsByGroup.get(row.group_id) ?? [];
      list.push(row.id);
      questionIdsByGroup.set(row.group_id, list);
    }

    const stepIdsByQuestion = new Map<string, string[]>();
    for (const row of stepRows) {
      const list = stepIdsByQuestion.get(row.question_id) ?? [];
      list.push(row.id);
      stepIdsByQuestion.set(row.question_id, list);
    }

    const turnIdsBySub = new Map<string, string[]>();
    for (const row of turnRows) {
      const list = turnIdsBySub.get(row.sub_conversation_id) ?? [];
      list.push(row.id);
      turnIdsBySub.set(row.sub_conversation_id, list);
    }

    const turnIdsByExplanation = new Map<string, string[]>();
    for (const row of explanationTurnRows) {
      const list = turnIdsByExplanation.get(row.explanation_id) ?? [];
      list.push(row.turn_id);
      turnIdsByExplanation.set(row.explanation_id, list);
    }

    const assetsByQuestion = new Map<string, QuestionAsset[]>();
    for (const row of questionAssetRows) {
      const list = assetsByQuestion.get(row.question_id) ?? [];
      list.push(toQuestionAsset(row));
      assetsByQuestion.set(row.question_id, list);
    }

    const imagesByTurn = this.turnImagesByTurnId(turnRows.map((row) => row.id));

    return {
      groups: groupRows.map((row) => toGroup(row, questionIdsByGroup.get(row.id) ?? [])),
      paperGroups: paperGroupRows.map(toPaperGroup),
      questions: questionRows.map((row) =>
        toQuestion(
          row,
          stepIdsByQuestion.get(row.id) ?? [],
          assetsByQuestion.get(row.id) ?? [],
        ),
      ),
      steps: stepRows.map(toStep),
      subs: subRows.map((row) => toSub(row, turnIdsBySub.get(row.id) ?? [])),
      turns: turnRows.map((row) => toTurn(row, imagesByTurn.get(row.id))),
      tags: tagRows.map(toTag),
      explanations: explanationRows.map((row) =>
        toExplanation(row, turnIdsByExplanation.get(row.id) ?? []),
      ),
      annotations: annotationRows.map(toAnnotation),
    };
  }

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
    this.requireGroup(groupId);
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
    const row = this.requirePaperGroup(paperGroupId);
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
    this.requirePaperGroup(paperGroupId);
    withTransaction(this.db, () => {
      // questions 的外键级联负责清理解题步骤、讨论、讲解等关联数据
      this.db
        .prepare("DELETE FROM questions WHERE paper_group_id = ?")
        .run(paperGroupId);
      this.db.prepare("DELETE FROM paper_groups WHERE id = ?").run(paperGroupId);
    });
  }

  /** 题组的首个试卷分组（题目未显式指定归属时的默认去向）；题组没有试卷分组时自动补建默认试卷 */
  private firstPaperGroupId(groupId: string): string {
    const row = this.db
      .prepare(
        "SELECT id FROM paper_groups WHERE group_id = ? ORDER BY position, created_at LIMIT 1",
      )
      .get(groupId) as { id: string } | undefined;
    if (row) return row.id;
    return this.createPaperGroup(groupId, "默认试卷").id;
  }

  renameGroup(groupId: string, title: string): QuestionGroup {
    this.requireGroup(groupId);
    const updatedAt = Date.now();
    this.db
      .prepare("UPDATE question_groups SET title = ?, updated_at = ? WHERE id = ?")
      .run(title, updatedAt, groupId);
    const row = this.requireGroup(groupId);
    const questionIds = this.db
      .prepare("SELECT id FROM questions WHERE group_id = ? ORDER BY position, created_at")
      .all(groupId) as unknown as Array<{ id: string }>;
    return toGroup(row, questionIds.map((item) => item.id));
  }

  deleteGroup(groupId: string): void {
    this.requireGroup(groupId);
    this.db.prepare("DELETE FROM question_groups WHERE id = ?").run(groupId);
  }

  getQuestion(questionId: string): Question {
    const row = this.requireQuestion(questionId);
    const stepIds = this.db
      .prepare("SELECT id FROM solution_steps WHERE question_id = ? ORDER BY step_order")
      .all(questionId) as unknown as Array<{ id: string }>;
    return toQuestion(
      row,
      stepIds.map((item) => item.id),
      this.listQuestionAssets(questionId),
    );
  }

  createQuestion(groupId: string, content: string, paperGroupId?: string): Question {
    this.requireGroup(groupId);
    // 未指定试卷分组时落入题组首个试卷分组（历史调用方与手机导入走此兜底）
    const resolvedPaperGroupId = paperGroupId ?? this.firstPaperGroupId(groupId);
    if (paperGroupId) {
      const paperRow = this.requirePaperGroup(paperGroupId);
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
        const group = this.requireGroup(target.groupId);
        groupId = group.id;
        groupTitle = group.title;
      } else {
        const now = new Date();
        const pad = (value: number) => String(value).padStart(2, "0");
        const fallback = `拍照导入 ${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const created = this.createGroup(target.groupTitle?.trim() || fallback);
        groupId = created.id;
        groupTitle = created.title;
      }

      const questions = contents.map((content) => this.createQuestion(groupId, content));
      return { groupId, groupTitle, questions };
    });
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

  updateQuestion(questionId: string, patch: QuestionPatch): Question {
    const row = this.requireQuestion(questionId);
    const now = Date.now();
    const content = patch.content ?? row.content;
    let groupId = row.group_id;
    let position = row.position;

    if (patch.groupId && patch.groupId !== row.group_id) {
      this.requireGroup(patch.groupId);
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
      this.listQuestionAssets(questionId),
    );
  }

  deleteQuestion(questionId: string): void {
    this.requireQuestion(questionId);
    this.db.prepare("DELETE FROM questions WHERE id = ?").run(questionId);
  }

  createStep(questionId: string, input: StepInput): SolutionStep {
    this.requireQuestion(questionId);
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
    const row = this.requireStep(stepId);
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

    const updated = this.requireStep(stepId);
    return toStep(updated);
  }

  deleteStep(stepId: string): void {
    this.requireStep(stepId);
    this.db.prepare("DELETE FROM solution_steps WHERE id = ?").run(stepId);
  }

  replaceSteps(
    questionId: string,
    drafts: SolutionStepDraft[],
    createdBy: SolutionRevisionCreator = "ai",
  ): SolutionGenerationResult {
    this.requireQuestion(questionId);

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
    this.requireQuestion(questionId);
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

  getConversationByStep(stepId: string): ConversationView {
    this.requireStep(stepId);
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
        toTurn(row, this.turnImagesByTurnId(turnRows.map((item) => item.id)).get(row.id)),
      ),
      tags: tagRows.map(toTag),
    };
  }

  getChatContext(stepId: string, limit = 10): ChatContextData {
    const entryRow = this.requireStep(stepId);
    const questionRow = this.requireQuestion(entryRow.question_id);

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
      const imagesByTurn = this.turnImagesByTurnId(rows.map((row) => row.id));
      history = rows.reverse().map((row) => toTurn(row, imagesByTurn.get(row.id)));
    }

    return {
      question: toQuestion(
        questionRow,
        steps.map((step) => step.id),
        this.listQuestionAssets(questionRow.id),
      ),
      steps,
      entryStep,
      history,
    };
  }

  /** 题目级详解上下文：全部已完成讨论轮次及其步骤关联（轮次永不消费） */
  getExplanationContext(questionId: string): ExplanationContextData {
    const questionRow = this.requireQuestion(questionId);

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
        this.listQuestionAssets(questionId),
      ),
      steps,
      turns: turnRows.map((row) =>
        toTurn(row, this.turnImagesByTurnId(turnRows.map((item) => item.id)).get(row.id)),
      ),
      tags: tagRows.filter((row) => turnIds.has(row.turn_id)).map(toTag),
    };
  }

  appendTurn(
    stepId: string,
    userMessage: string,
    assistantMessage: string,
    options: AppendTurnOptions = {},
  ): AppendedTurn {
    this.requireStep(stepId);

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
            ? this.turnImagesByTurnId([turnId]).get(turnId)
            : undefined,
        ),
        tags: [toTag(tagRow)],
      };
    });
  }

  createExplanation(questionId: string, input: ExplanationInput): SolutionExplanation {
    this.requireQuestion(questionId);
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

  // ---------- 批注 ----------

  createAnnotation(questionId: string, content: string, stepId: string | null): Annotation {
    this.requireQuestion(questionId);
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
    const row = this.requireAnnotation(annotationId);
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

      return toAnnotation(this.requireAnnotation(annotationId));
    });
  }

  deleteAnnotation(annotationId: string): void {
    const row = this.requireAnnotation(annotationId);
    withTransaction(this.db, () => {
      this.db.prepare("DELETE FROM annotations WHERE id = ?").run(annotationId);
      this.renumberAnnotations(row.question_id, row.step_id);
    });
  }

  getQuestionExport(questionId: string): QuestionExportData {
    const row = this.requireQuestion(questionId);
    const groupRow = this.db
      .prepare("SELECT title FROM question_groups WHERE id = ?")
      .get(row.group_id) as { title: string } | undefined;
    return this.readQuestionExport(row, groupRow?.title ?? "未命名题组");
  }

  getGroupTitle(groupId: string): string {
    return this.requireGroup(groupId).title;
  }

  getGroupExport(groupId: string): GroupExportData {
    const group = this.requireGroup(groupId);
    const rows = this.db
      .prepare("SELECT * FROM questions WHERE group_id = ? ORDER BY position, created_at")
      .all(groupId) as unknown as QuestionRow[];
    return {
      groupTitle: group.title,
      questions: rows.map((row) => this.readQuestionExport(row, group.title)),
    };
  }

  /** 试卷分组导出：仅导出归属于该试卷的题目（heading 用试卷名） */
  getPaperGroupExport(paperGroupId: string): {
    groupTitle: string;
    paperTitle: string;
    questions: QuestionExportData[];
  } {
    const paper = this.requirePaperGroup(paperGroupId);
    const group = this.requireGroup(paper.group_id);
    const rows = this.db
      .prepare(
        "SELECT * FROM questions WHERE paper_group_id = ? ORDER BY position, created_at",
      )
      .all(paperGroupId) as unknown as QuestionRow[];
    return {
      groupTitle: group.title,
      paperTitle: paper.title,
      questions: rows.map((row) => this.readQuestionExport(row, group.title)),
    };
  }

  private readQuestionExport(row: QuestionRow, groupTitle: string): QuestionExportData {
    const stepRows = this.db
      .prepare("SELECT * FROM solution_steps WHERE question_id = ? ORDER BY step_order")
      .all(row.id) as unknown as StepRow[];
    const explanationRows = this.db
      .prepare(
        "SELECT * FROM solution_explanations WHERE question_id = ? ORDER BY created_at",
      )
      .all(row.id) as unknown as ExplanationRow[];
    const turnRows = this.db
      .prepare(
        `SELECT turns.explanation_id AS explanation_id, turns.turn_id AS turn_id
         FROM explanation_turns turns
         JOIN solution_explanations explanations ON explanations.id = turns.explanation_id
         WHERE explanations.question_id = ?
         ORDER BY turns.rowid`,
      )
      .all(row.id) as unknown as Array<{ explanation_id: string; turn_id: string }>;
    const annotationRows = this.db
      .prepare(
        "SELECT * FROM annotations WHERE question_id = ? ORDER BY step_id, position, created_at",
      )
      .all(row.id) as unknown as AnnotationRow[];

    const turnIdsByExplanation = new Map<string, string[]>();
    for (const turnRow of turnRows) {
      const list = turnIdsByExplanation.get(turnRow.explanation_id) ?? [];
      list.push(turnRow.turn_id);
      turnIdsByExplanation.set(turnRow.explanation_id, list);
    }

    return {
      groupTitle,
      question: toQuestion(
        row,
        stepRows.map((step) => step.id),
        this.listQuestionAssets(row.id),
      ),
      steps: stepRows.map(toStep),
      explanations: explanationRows.map((explanation) =>
        toExplanation(explanation, turnIdsByExplanation.get(explanation.id) ?? []),
      ),
      annotations: annotationRows.map(toAnnotation),
    };
  }

  exportBackup(): BackupPayload {
    return { version: 1, exportedAt: Date.now(), data: this.getWorkspace() };
  }

  replaceWorkspace(data: WorkspaceData, images?: BackupAssetFile[]): WorkspaceData {
    withTransaction(this.db, () => {
      this.db.exec(`
        DELETE FROM explanation_turns;
        DELETE FROM turn_step_tags;
        DELETE FROM conversation_turns;
        DELETE FROM sub_conversations;
        DELETE FROM solution_explanations;
        DELETE FROM solution_revisions;
        DELETE FROM solution_steps;
        DELETE FROM annotations;
        DELETE FROM question_assets;
        DELETE FROM assets;
        DELETE FROM questions;
        DELETE FROM paper_groups;
        DELETE FROM question_groups;
      `);
      insertWorkspaceData(this.db, data);

      if (images && images.length > 0) {
        this.insertAssetsFromBackup(data, images);
      }
    });

    return this.getWorkspace();
  }

  /** 备份导入：重建 assets 表并按备份里的题目→图片顺序恢复关联 */
  private insertAssetsFromBackup(data: WorkspaceData, images: BackupAssetFile[]): void {
    const createdAtById = new Map<string, number>();
    for (const question of data.questions) {
      for (const asset of question.assets) {
        if (!createdAtById.has(asset.id)) createdAtById.set(asset.id, asset.createdAt);
      }
    }
    for (const turn of data.turns) {
      for (const image of turn.images ?? []) {
        if (!createdAtById.has(image.assetId)) createdAtById.set(image.assetId, turn.createdAt);
      }
    }
    const fallbackCreatedAt = Date.now();

    const insertAsset = this.db.prepare(
      `INSERT INTO assets (id, storage_path, mime_type, file_size, sha256, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'ready', ?)`,
    );
    const unique = new Map(images.map((image) => [image.id, image]));
    for (const image of unique.values()) {
      insertAsset.run(
        image.id,
        image.storagePath,
        image.mimeType,
        image.fileSize,
        image.sha256,
        createdAtById.get(image.id) ?? fallbackCreatedAt,
      );
    }
    for (const question of data.questions) {
      const assetIds = question.assets.map((asset) => asset.id);
      if (assetIds.length > 0) this.linkAssets(question.id, assetIds);
    }
    const insertTurnLink = this.db.prepare(
      `INSERT OR IGNORE INTO turn_assets (turn_id, asset_id, position, created_at)
       VALUES (?, ?, ?, ?)`,
    );
    for (const turn of data.turns) {
      (turn.images ?? []).forEach((image, index) => {
        insertTurnLink.run(turn.id, image.assetId, index, turn.createdAt);
      });
    }
  }

  /** 批量读取轮次附图：turnId → 图片列表（按附加顺序） */
  private turnImagesByTurnId(turnIds: string[]): Map<string, TurnImage[]> {
    const map = new Map<string, TurnImage[]>();
    if (turnIds.length === 0) return map;
    const placeholders = turnIds.map(() => "?").join(", ");
    const rows = this.db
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

  // ---------- 题目图片资源 ----------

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
    const rows = this.db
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

  linkAssets(questionId: string, assetIds: string[]): void {
    if (assetIds.length === 0) return;
    this.requireQuestion(questionId);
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

  /** 题解生成所需的题目文本、图片策略与原图清单 */
  getQuestionContext(questionId: string): QuestionContextSource {
    const row = this.requireQuestion(questionId);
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

  private requireGroup(groupId: string): GroupRow {
    const row = this.db
      .prepare("SELECT * FROM question_groups WHERE id = ?")
      .get(groupId) as unknown as GroupRow | undefined;
    if (!row) throw new HttpError(404, "NOT_FOUND", "题组不存在");
    return row;
  }

  private requirePaperGroup(paperGroupId: string): PaperGroupRow {
    const row = this.db
      .prepare("SELECT * FROM paper_groups WHERE id = ?")
      .get(paperGroupId) as unknown as PaperGroupRow | undefined;
    if (!row) throw new HttpError(404, "NOT_FOUND", "试卷分组不存在");
    return row;
  }

  private requireQuestion(questionId: string): QuestionRow {
    const row = this.db
      .prepare("SELECT * FROM questions WHERE id = ?")
      .get(questionId) as unknown as QuestionRow | undefined;
    if (!row) throw new HttpError(404, "NOT_FOUND", "题目不存在");
    return row;
  }

  private requireStep(stepId: string): StepRow {
    const row = this.db
      .prepare("SELECT * FROM solution_steps WHERE id = ?")
      .get(stepId) as unknown as StepRow | undefined;
    if (!row) throw new HttpError(404, "NOT_FOUND", "步骤不存在");
    return row;
  }

  private requireAnnotation(annotationId: string): AnnotationRow {
    const row = this.db
      .prepare("SELECT * FROM annotations WHERE id = ?")
      .get(annotationId) as unknown as AnnotationRow | undefined;
    if (!row) throw new HttpError(404, "NOT_FOUND", "批注不存在");
    return row;
  }

  /** 校验批注挂载目标：stepId 为 null 表示题目级；否则必须是该题目下的步骤 */
  private requireAnnotationParent(questionId: string, stepId: string | null): void {
    if (stepId === null) return;
    const step = this.requireStep(stepId);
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
