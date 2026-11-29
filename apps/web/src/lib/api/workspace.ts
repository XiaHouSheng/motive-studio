import type {
  Annotation,
  BackupPayload,
  PaperGroup,
  Question,
  QuestionAsset,
  QuestionGroup,
  WorkspaceData,
} from "@motive/shared";
import { downloadFile, request } from "./client.js";

/** 工作区数据域：bootstrap、题组/试卷分组、题目与原图资源、备份与导出。 */

export const workspaceApi = {
  bootstrap: () => request<WorkspaceData>("/api/bootstrap"),

  createGroup: (title: string) =>
    request<QuestionGroup>("/api/question-groups", {
      method: "POST",
      body: JSON.stringify({ title }),
    }),
  renameGroup: (id: string, title: string) =>
    request<QuestionGroup>(`/api/question-groups/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),
  deleteGroup: (id: string) =>
    request<{ ok: true }>(`/api/question-groups/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  createPaperGroup: (groupId: string, title: string) =>
    request<PaperGroup>(`/api/question-groups/${encodeURIComponent(groupId)}/paper-groups`, {
      method: "POST",
      body: JSON.stringify({ title }),
    }),
  renamePaperGroup: (paperGroupId: string, title: string) =>
    request<PaperGroup>(`/api/paper-groups/${encodeURIComponent(paperGroupId)}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),
  deletePaperGroup: (paperGroupId: string) =>
    request<{ ok: true }>(`/api/paper-groups/${encodeURIComponent(paperGroupId)}`, {
      method: "DELETE",
    }),

  createQuestion: (groupId: string, content: string, paperGroupId?: string) =>
    request<Question>("/api/questions", {
      method: "POST",
      body: JSON.stringify(
        paperGroupId ? { groupId, content, paperGroupId } : { groupId, content },
      ),
    }),
  updateQuestion: (id: string, patch: { content?: string; groupId?: string }) =>
    request<Question>(`/api/questions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteQuestion: (id: string) =>
    request<{ ok: true }>(`/api/questions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  listQuestionAssets: (questionId: string) =>
    request<{ assets: QuestionAsset[] }>(
      `/api/questions/${encodeURIComponent(questionId)}/assets`,
    ),
  uploadQuestionAssets: (
    questionId: string,
    images: Array<{ mediaType: string; data: string }>,
  ) =>
    request<{ assets: QuestionAsset[] }>(
      `/api/questions/${encodeURIComponent(questionId)}/assets`,
      { method: "POST", body: JSON.stringify({ images }) },
    ),
  deleteQuestionAsset: (questionId: string, assetId: string) =>
    request<{ ok: true }>(
      `/api/questions/${encodeURIComponent(questionId)}/assets/${encodeURIComponent(assetId)}`,
      { method: "DELETE" },
    ),

  createAnnotation: (questionId: string, input: { content: string; stepId?: string | null }) =>
    request<Annotation>(
      `/api/questions/${encodeURIComponent(questionId)}/annotations`,
      { method: "POST", body: JSON.stringify(input) },
    ),
  updateAnnotation: (
    id: string,
    patch: { content?: string; stepId?: string | null; position?: number },
  ) =>
    request<Annotation>(`/api/annotations/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteAnnotation: (id: string) =>
    request<{ ok: true }>(`/api/annotations/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  exportBackup: (options?: { includeImages?: boolean }) =>
    request<BackupPayload>(options?.includeImages ? "/api/backup?images=1" : "/api/backup"),
  exportQuestionMarkdown: (questionId: string) =>
    downloadFile(`/api/exports/questions/${encodeURIComponent(questionId)}`),
  exportPaperMarkdown: (paperGroupId: string) =>
    downloadFile(`/api/exports/papers/${encodeURIComponent(paperGroupId)}`),
  importBackup: (payload: unknown) =>
    request<WorkspaceData>("/api/backup/import", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
