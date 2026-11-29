import type { DatabaseSync } from "node:sqlite";
import type {
  AiRequestRecordInput,
  Annotation,
  BackupPayload,
  Question,
  QuestionAsset,
  QuestionGroup,
  SolutionExplanation,
  SolutionGenerationResult,
  SolutionRevision,
  SolutionStep,
  SolutionStepDraft,
  SolutionRevisionCreator,
  WorkspaceData,
  AiUsageView,
} from "@motive/shared";
import { insertWorkspaceData } from "../db/insert-workspace.js";
import { withTransaction } from "../db/client.js";
import { AiUsageRepository, type ContextSnapshotInput } from "./ai-usage-repository.js";
import { AssetsRepository, type BackupAssetFile } from "./assets-repository.js";
import {
  AnnotationsRepository,
  type AnnotationPatch,
} from "./annotations-repository.js";
import {
  ConversationRepository,
  type AppendedTurn,
  type AppendTurnOptions,
  type ChatContextData,
} from "./conversation-repository.js";
import {
  ExplanationsRepository,
  type ExplanationContextData,
  type ExplanationInput,
} from "./explanations-repository.js";
import { ExportsRepository, type GroupExportData, type QuestionExportData } from "./exports-repository.js";
import { GroupsRepository, type GroupSummary } from "./groups-repository.js";
import {
  QuestionsRepository,
  type ImportedQuestionsResult,
  type QuestionPatch,
  type QuestionAssetContext,
  type QuestionContextSource,
} from "./questions-repository.js";
import { StepsRepository, type StepInput, type StepPatch } from "./steps-repository.js";
import {
  toAnnotation,
  toExplanation,
  toGroup,
  toPaperGroup,
  toQuestion,
  toQuestionAsset,
  toStep,
  toSub,
  toTag,
  toTurn,
  turnImagesByTurnId,
  type AnnotationRow,
  type ExplanationRow,
  type GroupRow,
  type NewAsset,
  type PaperGroupRow,
  type QuestionRow,
  type StepRow,
  type SubRow,
  type TagRow,
  type TurnRow,
  type AssetRow,
} from "./workspace-rows.js";

export type {
  GroupSummary,
  ImportedQuestionsResult,
  QuestionPatch,
  QuestionAssetContext,
  QuestionContextSource,
  StepInput,
  StepPatch,
  AnnotationPatch,
  ExplanationInput,
  ExplanationContextData,
  AppendedTurn,
  AppendTurnOptions,
  ChatContextData,
  QuestionExportData,
  GroupExportData,
  BackupAssetFile,
  ContextSnapshotInput,
};

/**
 * 工作区仓库门面：组合各领域仓库并保留原有完整 API。
 * 领域拆分见同目录各 *-repository.ts；本类只承载跨领域的
 * 工作区级操作（getWorkspace / replaceWorkspace / exportBackup）与委托。
 */
export class WorkspaceRepository {
  private readonly db: DatabaseSync;
  private readonly groups: GroupsRepository;
  private readonly questions: QuestionsRepository;
  private readonly steps: StepsRepository;
  private readonly conversations: ConversationRepository;
  private readonly explanations: ExplanationsRepository;
  private readonly annotations: AnnotationsRepository;
  private readonly assets: AssetsRepository;
  private readonly exports: ExportsRepository;
  private readonly aiUsage: AiUsageRepository;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.groups = new GroupsRepository(db);
    this.questions = new QuestionsRepository(db, this.groups);
    this.steps = new StepsRepository(db);
    this.conversations = new ConversationRepository(db);
    this.explanations = new ExplanationsRepository(db);
    this.annotations = new AnnotationsRepository(db);
    this.assets = new AssetsRepository(db);
    this.exports = new ExportsRepository(db);
    this.aiUsage = new AiUsageRepository(db);
  }

  // ---------- 工作区整体 ----------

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

    const imagesByTurn = turnImagesByTurnId(this.db, turnRows.map((row) => row.id));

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
      if (assetIds.length > 0) this.assets.linkAssets(question.id, assetIds);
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

  // ---------- 题组 / 试卷分组 ----------

  createGroup(title: string): QuestionGroup {
    return this.groups.createGroup(title);
  }

  renameGroup(groupId: string, title: string): QuestionGroup {
    return this.groups.renameGroup(groupId, title);
  }

  deleteGroup(groupId: string): void {
    this.groups.deleteGroup(groupId);
  }

  listGroupSummaries(): GroupSummary[] {
    return this.groups.listGroupSummaries();
  }

  createPaperGroup(groupId: string, title: string) {
    return this.groups.createPaperGroup(groupId, title);
  }

  renamePaperGroup(paperGroupId: string, title: string) {
    return this.groups.renamePaperGroup(paperGroupId, title);
  }

  deletePaperGroup(paperGroupId: string): void {
    this.groups.deletePaperGroup(paperGroupId);
  }

  getGroupTitle(groupId: string): string {
    return this.groups.getGroupTitle(groupId);
  }

  // ---------- 题目 ----------

  getQuestion(questionId: string): Question {
    return this.questions.getQuestion(questionId);
  }

  createQuestion(groupId: string, content: string, paperGroupId?: string): Question {
    return this.questions.createQuestion(groupId, content, paperGroupId);
  }

  importQuestions(
    target: { groupId?: string; groupTitle?: string },
    contents: string[],
  ): ImportedQuestionsResult {
    return this.questions.importQuestions(target, contents);
  }

  updateQuestion(questionId: string, patch: QuestionPatch): Question {
    return this.questions.updateQuestion(questionId, patch);
  }

  deleteQuestion(questionId: string): void {
    this.questions.deleteQuestion(questionId);
  }

  getQuestionContext(questionId: string): QuestionContextSource {
    return this.questions.getQuestionContext(questionId);
  }

  // ---------- 解题步骤与修订 ----------

  createStep(questionId: string, input: StepInput): SolutionStep {
    return this.steps.createStep(questionId, input);
  }

  updateStep(stepId: string, patch: StepPatch): SolutionStep {
    return this.steps.updateStep(stepId, patch);
  }

  deleteStep(stepId: string): void {
    this.steps.deleteStep(stepId);
  }

  replaceSteps(
    questionId: string,
    drafts: SolutionStepDraft[],
    createdBy: SolutionRevisionCreator = "ai",
  ): SolutionGenerationResult {
    return this.steps.replaceSteps(questionId, drafts, createdBy);
  }

  listRevisions(questionId: string): SolutionRevision[] {
    return this.steps.listRevisions(questionId);
  }

  getRevision(questionId: string, revisionId: string): SolutionRevision {
    return this.steps.getRevision(questionId, revisionId);
  }

  // ---------- 讨论 ----------

  getConversationByStep(stepId: string) {
    return this.conversations.getConversationByStep(stepId);
  }

  getChatContext(stepId: string, limit?: number): ChatContextData {
    return this.conversations.getChatContext(stepId, limit);
  }

  appendTurn(
    stepId: string,
    userMessage: string,
    assistantMessage: string,
    options?: AppendTurnOptions,
  ): AppendedTurn {
    return this.conversations.appendTurn(stepId, userMessage, assistantMessage, options);
  }

  // ---------- 详解 ----------

  getExplanationContext(questionId: string): ExplanationContextData {
    return this.explanations.getExplanationContext(questionId);
  }

  createExplanation(questionId: string, input: ExplanationInput): SolutionExplanation {
    return this.explanations.createExplanation(questionId, input);
  }

  deleteExplanation(explanationId: string): void {
    this.explanations.deleteExplanation(explanationId);
  }

  // ---------- 批注 ----------

  createAnnotation(questionId: string, content: string, stepId: string | null): Annotation {
    return this.annotations.createAnnotation(questionId, content, stepId);
  }

  updateAnnotation(annotationId: string, patch: AnnotationPatch): Annotation {
    return this.annotations.updateAnnotation(annotationId, patch);
  }

  deleteAnnotation(annotationId: string): void {
    this.annotations.deleteAnnotation(annotationId);
  }

  // ---------- 导出 ----------

  getQuestionExport(questionId: string): QuestionExportData {
    return this.exports.getQuestionExport(questionId);
  }

  getGroupExport(groupId: string): GroupExportData {
    return this.exports.getGroupExport(groupId);
  }

  getPaperGroupExport(paperGroupId: string) {
    return this.exports.getPaperGroupExport(paperGroupId);
  }

  // ---------- 题目图片资源 ----------

  findAssetBySha256(sha256: string): AssetRow | undefined {
    return this.assets.findAssetBySha256(sha256);
  }

  listLinkedAssetRows(): AssetRow[] {
    return this.assets.listLinkedAssetRows();
  }

  getAsset(assetId: string): AssetRow | undefined {
    return this.assets.getAsset(assetId);
  }

  createAsset(input: NewAsset): AssetRow {
    return this.assets.createAsset(input);
  }

  deleteAssetRecord(assetId: string): void {
    this.assets.deleteAssetRecord(assetId);
  }

  listQuestionAssets(questionId: string): QuestionAsset[] {
    return this.assets.listQuestionAssets(questionId);
  }

  linkAssets(questionId: string, assetIds: string[]): void {
    this.assets.linkAssets(questionId, assetIds);
  }

  unlinkQuestionAsset(questionId: string, assetId: string): number {
    return this.assets.unlinkQuestionAsset(questionId, assetId);
  }

  // ---------- AI 上下文快照与用量 ----------

  recordContextSnapshot(input: ContextSnapshotInput): void {
    this.aiUsage.recordContextSnapshot(input);
  }

  recordAiRequest(input: AiRequestRecordInput): void {
    this.aiUsage.recordAiRequest(input);
  }

  getAiUsage(rangeDays: number): AiUsageView {
    return this.aiUsage.getAiUsage(rangeDays);
  }
}
