import type { DatabaseSync } from "node:sqlite";
import type {
  Annotation,
  Question,
  SolutionExplanation,
  SolutionStep,
} from "@motive/shared";
import {
  listQuestionAssets,
  requireGroup,
  requirePaperGroup,
  requireQuestion,
  toAnnotation,
  toExplanation,
  toQuestion,
  toStep,
  type AnnotationRow,
  type ExplanationRow,
  type QuestionRow,
  type StepRow,
} from "./workspace-rows.js";

/** 导出（题目/题组/试卷分组）的读取装配，不含备份全量导出（在门面工作区方法里）。 */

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

export class ExportsRepository {
  constructor(private readonly db: DatabaseSync) {}

  getQuestionExport(questionId: string): QuestionExportData {
    const row = requireQuestion(this.db, questionId);
    const groupRow = this.db
      .prepare("SELECT title FROM question_groups WHERE id = ?")
      .get(row.group_id) as { title: string } | undefined;
    return this.readQuestionExport(row, groupRow?.title ?? "未命名题组");
  }

  getGroupExport(groupId: string): GroupExportData {
    const group = requireGroup(this.db, groupId);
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
    const paper = requirePaperGroup(this.db, paperGroupId);
    const group = requireGroup(this.db, paper.group_id);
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
        listQuestionAssets(this.db, row.id),
      ),
      steps: stepRows.map(toStep),
      explanations: explanationRows.map((explanation) =>
        toExplanation(explanation, turnIdsByExplanation.get(explanation.id) ?? []),
      ),
      annotations: annotationRows.map(toAnnotation),
    };
  }
}
