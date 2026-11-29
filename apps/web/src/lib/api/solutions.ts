import type {
  SolutionExplanation,
  SolutionGenerationResult,
  SolutionRevision,
  SolutionStep,
} from "@motive/shared";
import { request } from "./client.js";

/** 题解域：步骤增删改、题解/详解生成、版本历史。 */

export interface StepInput {
  title: string;
  content: string;
  order?: number;
}

export const solutionsApi = {
  createStep: (questionId: string, input: StepInput) =>
    request<SolutionStep>(`/api/questions/${encodeURIComponent(questionId)}/steps`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateStep: (id: string, patch: { title?: string; content?: string; order?: number }) =>
    request<SolutionStep>(`/api/steps/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteStep: (id: string) =>
    request<{ ok: true }>(`/api/steps/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  createExplanation: (
    questionId: string,
    input: { content: string; summary: string; turnIds?: string[] },
  ) =>
    request<SolutionExplanation>(
      `/api/questions/${encodeURIComponent(questionId)}/explanations`,
      { method: "POST", body: JSON.stringify(input) },
    ),
  deleteExplanation: (id: string) =>
    request<{ ok: true }>(`/api/explanations/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  generateExplanation: (questionId: string, extraRequirement?: string) =>
    request<SolutionExplanation>(
      `/api/questions/${encodeURIComponent(questionId)}/explanations/generate`,
      {
        method: "POST",
        body: JSON.stringify(
          extraRequirement ? { extraRequirement } : {},
        ),
      },
    ),

  generateSolution: (questionId: string, extraRequirement?: string) =>
    request<SolutionGenerationResult>(
      `/api/questions/${encodeURIComponent(questionId)}/solution/generate`,
      {
        method: "POST",
        body: JSON.stringify(
          extraRequirement ? { extraRequirement } : {},
        ),
      },
    ),

  getRevisions: (questionId: string) =>
    request<SolutionRevision[]>(
      `/api/questions/${encodeURIComponent(questionId)}/revisions`,
    ),
  restoreRevision: (questionId: string, revisionId: string) =>
    request<SolutionGenerationResult>(
      `/api/questions/${encodeURIComponent(questionId)}/revisions/${encodeURIComponent(revisionId)}/restore`,
      { method: "POST" },
    ),
};
