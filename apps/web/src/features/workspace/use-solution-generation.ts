import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { useUiStore } from "@/stores/ui";
import type { WorkspaceDataState } from "./use-workspace-data";

/** 方案/详解生成域：题解生成、详解生成与模型视觉能力提示。 */
export function useSolutionGeneration(data: WorkspaceDataState) {
  const { load, toMessage } = data;
  const [generatingSolutionFor, setGeneratingSolutionFor] = useState<string | null>(null);
  const [solutionError, setSolutionError] = useState<{
    message: string;
    code?: string;
  } | null>(null);
  const [generatingExplanation, setGeneratingExplanation] = useState(false);
  const [explanationError, setExplanationError] = useState<string | null>(null);
  const [providerSupportsVision, setProviderSupportsVision] = useState<boolean | null>(null);

  // 图片策略 always 且模型不支持视觉时需要提示用户
  useEffect(() => {
    let cancelled = false;
    void api
      .getProviderSettings()
      .then((view) => {
        if (!cancelled) setProviderSupportsVision(view.provider.supportsVision !== false);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const generateSolution = useCallback(
    async (extraRequirement?: string) => {
      const questionId = useUiStore.getState().selectedQuestionId;
      if (!questionId || generatingSolutionFor) return;

      setGeneratingSolutionFor(questionId);
      setSolutionError(null);

      try {
        await api.generateSolution(questionId, extraRequirement);
        // 旧步骤已被覆盖，清空指向已删除步骤的讨论选择
        useUiStore.getState().selectQuestion(questionId);
        await load();
      } catch (generationError) {
        setSolutionError({
          message: toMessage(generationError),
          code: generationError instanceof ApiError ? generationError.code : undefined,
        });
      } finally {
        setGeneratingSolutionFor(null);
      }
    },
    [generatingSolutionFor, load, toMessage],
  );

  const generateExplanation = useCallback(
    async (extraRequirement?: string) => {
      const questionId = useUiStore.getState().selectedQuestionId;
      if (!questionId || generatingExplanation) return;

      setGeneratingExplanation(true);
      setExplanationError(null);

      try {
        await api.generateExplanation(questionId, extraRequirement);
        await load();
      } catch (generationError) {
        setExplanationError(toMessage(generationError));
      } finally {
        setGeneratingExplanation(false);
      }
    },
    [generatingExplanation, load, toMessage],
  );

  return useMemo(
    () => ({
      generatingSolution: generatingSolutionFor !== null,
      solutionError,
      generateSolution,
      generatingExplanation,
      explanationError,
      generateExplanation,
      providerSupportsVision,
    }),
    [
      generatingSolutionFor,
      solutionError,
      generateSolution,
      generatingExplanation,
      explanationError,
      generateExplanation,
      providerSupportsVision,
    ],
  );
}
