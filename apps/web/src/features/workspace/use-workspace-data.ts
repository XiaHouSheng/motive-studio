import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Annotation, Question, SolutionStep, WorkspaceData } from "@motive/shared";
import { replaceStepReferences } from "@motive/shared";
import { useUiStore } from "@/stores/ui";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n/use-i18n";
import { translateApiError } from "@/lib/i18n/errors";
import type { ChatMessage } from "./use-workspace";

const EMPTY_WORKSPACE: WorkspaceData = {
  groups: [],
  paperGroups: [],
  questions: [],
  steps: [],
  subs: [],
  turns: [],
  tags: [],
  explanations: [],
  annotations: [],
};

/** 工作区数据的轻量签名：题组/题目清单与其 updatedAt，数据变化时必然改变 */
function dataSignature(data: WorkspaceData): string {
  const groups = data.groups.map((group) => `${group.id}:${group.updatedAt}`).join("|");
  const questions = data.questions
    .map((question) => `${question.id}:${question.updatedAt}`)
    .join("|");
  return `${data.groups.length}#${groups}#${data.questions.length}#${questions}`;
}

/**
 * 工作区数据域：bootstrap 加载/轮询、全局错误、选择恢复与全部只读派生。
 * 其余领域 Hook（聊天流、生成、版本、弹窗、动作）以本 Hook 的返回值作为依赖。
 */
export function useWorkspaceData() {
  const t = useT();
  const [data, setData] = useState<WorkspaceData>(EMPTY_WORKSPACE);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastLoadAt = useRef(0);

  const selectedGroupId = useUiStore((state) => state.selectedGroupId);
  const selectedPaperGroupId = useUiStore((state) => state.selectedPaperGroupId);
  const selectedQuestionId = useUiStore((state) => state.selectedQuestionId);
  const activeStepId = useUiStore((state) => state.activeStepId);
  const initializeSelection = useUiStore((state) => state.initializeSelection);
  const resetSelection = useUiStore((state) => state.resetSelection);

  // 错误 → 用户提示：已知 ApiError 错误码走词典翻译，未知错误保留原始消息
  const toMessage = useCallback(
    (error: unknown): string => {
      if (error instanceof Error) return translateApiError(t, error);
      return t("workspace.operationFailed");
    },
    [t],
  );

  const load = useCallback(async (initial = false, onlyIfChanged = false) => {
    if (initial) {
      setLoading(true);
      setFatalError(null);
    }
    try {
      const next = await api.bootstrap();
      setData((current) => {
        // 轮询场景下内容未变化时不重渲染，避免打断当前操作
        if (onlyIfChanged && dataSignature(current) === dataSignature(next)) return current;
        return next;
      });
      lastLoadAt.current = Date.now();
      setFatalError(null);
    } catch (loadError) {
      const message = toMessage(loadError);
      if (initial) setFatalError(message);
      throw loadError;
    } finally {
      if (initial) setLoading(false);
    }
  }, [toMessage]);

  useEffect(() => {
    void load(true).catch(() => undefined);
  }, [load]);

  /** 节流的静默刷新（窗口聚焦等场景）；3 秒内已加载过则跳过 */
  const refresh = useCallback(() => {
    if (Date.now() - lastLoadAt.current < 3000) return;
    lastLoadAt.current = Date.now();
    void load(false).catch(() => undefined);
  }, [load]);

  /** 节流的静默刷新：内容未变化时跳过 setData，轮询场景专用 */
  const refreshIfChanged = useCallback(() => {
    if (Date.now() - lastLoadAt.current < 3000) return;
    lastLoadAt.current = Date.now();
    void load(false, true).catch(() => undefined);
  }, [load]);

  // 窗口聚焦/切回标签页时静默刷新（内容未变化时跳过）
  useEffect(() => {
    let disposed = false;
    const handleFocus = () => {
      if (disposed) return;
      refresh();
    };
    const handleVisibility = () => {
      if (disposed) return;
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      disposed = true;
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [refresh]);

  const run = useCallback(async (action: () => Promise<void>) => {
    try {
      await action();
      setError(null);
    } catch (actionError) {
      setError(toMessage(actionError));
    }
  }, [toMessage]);

  const retry = useCallback(() => {
    void load(true).catch(() => undefined);
  }, [load]);

  const dismissError = useCallback(() => setError(null), []);

  const groups = data.groups;
  const paperGroups = data.paperGroups ?? [];

  /** 当前题组下的试卷分组列表 */
  const paperGroupsInSelectedGroup = useMemo(
    () => paperGroups.filter((paper) => paper.groupId === selectedGroupId),
    [paperGroups, selectedGroupId],
  );

  /**
   * 生效的试卷分组：显式选中且属于当前题组时用选中项，
   * 否则回落到题组首个试卷分组（未选择/旧数据场景）。
   */
  const selectedPaperGroup = useMemo(() => {
    const list = paperGroupsInSelectedGroup;
    if (list.length === 0) return null;
    const explicit = list.find((paper) => paper.id === selectedPaperGroupId);
    return explicit ?? list[0];
  }, [paperGroupsInSelectedGroup, selectedPaperGroupId]);

  const questionsInGroup = useMemo(() => {
    if (!selectedGroupId) return [];
    const group = data.groups.find((item) => item.id === selectedGroupId);
    if (!group) return [];
    // 题目展示范围跟随生效的试卷分组；历史数据 paperGroupId 为空时按首个试卷分组兜底；
    // 题组没有试卷分组时（题组允许为空）不再按试卷过滤，直接展示全部题目
    const fallbackPaperId = paperGroupsInSelectedGroup[0]?.id ?? null;
    return group.questionIds
      .map((id) => data.questions.find((question) => question.id === id))
      .filter((question): question is Question => {
        if (!question) return false;
        if (!selectedPaperGroup) return true;
        const paperId = question.paperGroupId ?? fallbackPaperId;
        return paperId === selectedPaperGroup.id;
      });
  }, [data.groups, data.questions, selectedGroupId, paperGroupsInSelectedGroup, selectedPaperGroup]);

  // 数据变化后恢复选择：题组/题目被删除或导入后自动落到可用项。
  // 题组未切换时不打扰试卷分组选择——新建试卷分组后的显式选中不会被此 effect 覆盖。
  const prevGroupIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (loading || fatalError) return;

    const currentGroup = groups.find((group) => group.id === selectedGroupId);
    const groupChanged = prevGroupIdRef.current !== selectedGroupId;
    prevGroupIdRef.current = selectedGroupId;

    if (!currentGroup) {
      const firstGroup = groups[0];
      if (!firstGroup) {
        if (selectedGroupId || selectedQuestionId || activeStepId) resetSelection();
        return;
      }
      initializeSelection(firstGroup.id, firstGroup.questionIds[0] ?? null);
      return;
    }

    // 选中题目已不存在（被删除/移动）：回落到当前题组第一题
    if (selectedQuestionId && !currentGroup.questionIds.includes(selectedQuestionId)) {
      useUiStore.getState().selectQuestion(currentGroup.questionIds[0] ?? null);
      return;
    }
    // 刚切换题组且未选题目：自动选中第一题（保留试卷分组选择）
    if (!selectedQuestionId && groupChanged) {
      useUiStore.getState().selectQuestion(currentGroup.questionIds[0] ?? null);
    }
  }, [
    loading,
    fatalError,
    groups,
    selectedGroupId,
    selectedQuestionId,
    activeStepId,
    initializeSelection,
    resetSelection,
  ]);

  const selectedGroup = useMemo(
    () => data.groups.find((group) => group.id === selectedGroupId),
    [data.groups, selectedGroupId],
  );

  const question = useMemo(
    () => data.questions.find((item) => item.id === selectedQuestionId),
    [data.questions, selectedQuestionId],
  );

  const steps = useMemo(() => {
    if (!question) return [];
    return question.solutionStepIds
      .map((id) => data.steps.find((step) => step.id === id))
      .filter((step): step is SolutionStep => Boolean(step))
      .sort((a, b) => a.order - b.order);
  }, [data.steps, question]);

  const explanations = useMemo(() => {
    if (!question) return [];
    return data.explanations
      .filter((explanation) => explanation.questionId === question.id)
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [data.explanations, question]);

  /** 当前题目的题目级批注（stepId 为空），按 position 排序 */
  const questionAnnotations = useMemo(() => {
    if (!question) return [];
    return (data.annotations ?? [])
      .filter((annotation) => annotation.questionId === question.id && annotation.stepId === null)
      .sort((a, b) => a.position - b.position);
  }, [data.annotations, question]);

  /** 当前题目的步骤级批注，按步骤分桶、桶内按 position 排序 */
  const annotationsByStep = useMemo(() => {
    const byStep: Record<string, Annotation[]> = {};
    if (!question) return byStep;
    for (const annotation of data.annotations ?? []) {
      if (annotation.questionId !== question.id || annotation.stepId === null) continue;
      (byStep[annotation.stepId] ??= []).push(annotation);
    }
    for (const list of Object.values(byStep)) {
      list.sort((a, b) => a.position - b.position);
    }
    return byStep;
  }, [data.annotations, question]);

  /** 当前题目挂在步骤上的批注总数（重新生成前提醒用） */
  const stepAnnotationCount = useMemo(() => {
    if (!question) return 0;
    return (data.annotations ?? []).filter(
      (annotation) => annotation.questionId === question.id && annotation.stepId !== null,
    ).length;
  }, [data.annotations, question]);

  /** 当前题目的全部批注（题目级 + 步骤级），中栏 minimap 签名等场景使用 */
  const annotations = useMemo(() => {
    if (!question) return [];
    return (data.annotations ?? []).filter((item) => item.questionId === question.id);
  }, [data.annotations, question]);

  const activeStep = useMemo(
    () => steps.find((step) => step.id === activeStepId),
    [steps, activeStepId],
  );

  const activeSub = useMemo(
    () => (activeStep ? data.subs.find((sub) => sub.entryStepId === activeStep.id) : undefined),
    [data.subs, activeStep],
  );

  const stepTitles = useMemo(() => {
    const map = new Map<string, string>();
    for (const step of data.steps) map.set(step.id, step.title);
    return map;
  }, [data.steps]);

  /** 已落库轮次的讨论消息；流式/发送失败气泡由讨论面板叠加 chat-stream store */
  const messages = useMemo<ChatMessage[]>(() => {
    if (!activeStep) return [];

    const pairs: ChatMessage[] = [];
    if (activeSub) {
      for (const turnId of activeSub.turnIds) {
        const turn = data.turns.find((item) => item.id === turnId);
        if (!turn) continue;

        const tags = data.tags
          .filter((tag) => tag.turnId === turn.id && stepTitles.has(tag.stepId))
          .map((tag) => ({ stepId: tag.stepId, title: stepTitles.get(tag.stepId) ?? "" }));

        pairs.push({
          id: `${turn.id}-user`,
          role: "user",
          content: turn.userMessage,
          createdAt: turn.createdAt,
          tags: [],
          images: turn.images,
        });
        pairs.push({
          id: `${turn.id}-assistant`,
          role: "assistant",
          // 兜底清洗：存量消息正文可能含模型输出的步骤 UUID，渲染为「步骤 N（标题）」
          content: replaceStepReferences(turn.assistantMessage, data.steps),
          createdAt: turn.createdAt,
          tagStatus: turn.tagStatus,
          generationStatus: turn.generationStatus,
          tags,
        });
      }
    }

    return pairs.sort((a, b) => a.createdAt - b.createdAt);
  }, [activeSub, activeStep, data.tags, data.turns, data.steps, stepTitles]);

  const tagCountByStep = useMemo(() => {
    const counts: Record<string, number> = {};
    const seen = new Set<string>();
    for (const tag of data.tags) {
      const key = `${tag.turnId}:${tag.stepId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      counts[tag.stepId] = (counts[tag.stepId] ?? 0) + 1;
    }
    return counts;
  }, [data.tags]);

  return useMemo(
    () => ({
      loading,
      error,
      fatalError,
      retry,
      dismissError,
      groups,
      paperGroups,
      paperGroupsInSelectedGroup,
      selectedPaperGroup,
      questionsInGroup,
      /** 全量题目：题目搜索等跨试卷分组场景使用 */
      questions: data.questions,
      selectedGroup,
      question,
      steps,
      explanations,
      activeStep,
      activeSubId: activeSub?.id,
      messages,
      turns: data.turns,
      tagCountByStep,
      questionAnnotations,
      annotationsByStep,
      stepAnnotationCount,
      annotations,
      load,
      refresh,
      refreshIfChanged,
      run,
      t,
      toMessage,
      setError,
    }),
    [
      loading,
      error,
      fatalError,
      retry,
      dismissError,
      groups,
      paperGroups,
      paperGroupsInSelectedGroup,
      selectedPaperGroup,
      questionsInGroup,
      data.questions,
      selectedGroup,
      question,
      steps,
      explanations,
      activeStep,
      activeSub,
      messages,
      data.turns,
      tagCountByStep,
      questionAnnotations,
      annotationsByStep,
      stepAnnotationCount,
      annotations,
      load,
      refresh,
      refreshIfChanged,
      run,
      t,
      toMessage,
    ],
  );
}

export type WorkspaceDataState = ReturnType<typeof useWorkspaceData>;
