import { useCallback, useMemo, useState } from "react";
import type { Question } from "@motive/shared";
import { api } from "@/lib/api";
import { useUiStore } from "@/stores/ui";
import type { WorkspaceDataState } from "./use-workspace-data";

/** 统一添加题目弹窗域：文字添加 / 图片解析建题 / 目标分组记忆。 */
export function useImageImportDialog(data: WorkspaceDataState) {
  const { load, run, t, toMessage } = data;
  const [imageImportGroupId, setImageImportGroupId] = useState<string | null>(null);
  /** 统一添加题目弹窗的目标试卷分组（题组之下的二级分组） */
  const [imageImportPaperGroupId, setImageImportPaperGroupId] = useState<string | null>(null);
  /** 统一添加题目弹窗的初始页签：文字添加 / 图片导入 */
  const [imageImportTab, setImageImportTab] = useState<"text" | "image">("text");
  const [imageImportAnalyzing, setImageImportAnalyzing] = useState(false);
  const [imageImportCreating, setImageImportCreating] = useState(false);
  const [imageImportError, setImageImportError] = useState<string | null>(null);
  const [imageImportQuestions, setImageImportQuestions] = useState<string[]>([]);

  const openImageImport = useCallback(
    (groupId: string, paperGroupId: string | null = null, tab: "text" | "image" = "text") => {
      setImageImportGroupId(groupId);
      setImageImportPaperGroupId(paperGroupId);
      setImageImportTab(tab);
      setImageImportQuestions([]);
      setImageImportError(null);
    },
    [],
  );

  const closeImageImport = useCallback(() => {
    setImageImportGroupId(null);
    setImageImportPaperGroupId(null);
    setImageImportTab("text");
    setImageImportQuestions([]);
    setImageImportError(null);
  }, []);

  /** 在指定题组 + 试卷分组下以文字新建题目；成功后关闭添加弹窗并选中新题目 */
  const createQuestionIn = useCallback(
    (groupId: string, content: string) => {
      const trimmed = content.trim();
      if (!trimmed || !groupId) return;
      void run(async () => {
        const created = await api.createQuestion(groupId, trimmed, imageImportPaperGroupId ?? undefined);
        setImageImportGroupId(null);
        setImageImportPaperGroupId(null);
        if (created.paperGroupId) {
          useUiStore.getState().selectPaperGroup(groupId, created.paperGroupId);
        } else {
          useUiStore.getState().selectGroup(groupId);
        }
        useUiStore.getState().selectQuestion(created.id);
        await load();
      });
    },
    [imageImportPaperGroupId, load, run],
  );

  const analyzeImages = useCallback(
    async (images: Array<{ mediaType: string; data: string }>, extraPrompt?: string) => {
      const groupId = imageImportGroupId;
      if (!groupId) return t("workspace.selectGroupFirst");
      setImageImportAnalyzing(true);
      setImageImportError(null);
      try {
        const result = await api.importQuestionsFromImages(groupId, images, extraPrompt);
        setImageImportQuestions(result.questions);
        return null;
      } catch (analyzeError) {
        const message = toMessage(analyzeError);
        setImageImportError(message);
        return message;
      } finally {
        setImageImportAnalyzing(false);
      }
    },
    [imageImportGroupId, t, toMessage],
  );

  const createQuestionsFromImages = useCallback(
    async (
      contents: string[],
      images: Array<{ mediaType: string; data: string }> = [],
    ) => {
      const groupId = imageImportGroupId;
      if (!groupId) return t("workspace.selectGroupFirst");
      const cleaned = contents.map((content) => content.trim()).filter(Boolean);
      if (cleaned.length === 0) return t("workspace.keepAtLeastOneQuestion");

      setImageImportCreating(true);
      setImageImportError(null);
      try {
        const created: Question[] = [];
        for (const content of cleaned) {
          const question = await api.createQuestion(
            groupId,
            content,
            imageImportPaperGroupId ?? undefined,
          );
          // 截图随题目入库，后续解题与讨论可按题目图片策略进入 AI 上下文
          if (images.length > 0) {
            await api.uploadQuestionAssets(question.id, images);
          }
          created.push(question);
        }
        // 先刷新数据再切换选择，避免选择恢复逻辑把焦点落回第一题
        await load();
        const ui = useUiStore.getState();
        if (created[0].paperGroupId) {
          ui.selectPaperGroup(groupId, created[0].paperGroupId);
        } else {
          ui.selectGroup(groupId);
        }
        ui.selectQuestion(created[0].id);
        setImageImportGroupId(null);
        setImageImportPaperGroupId(null);
        setImageImportQuestions([]);
        return null;
      } catch (createError) {
        const message = toMessage(createError);
        setImageImportError(message);
        return message;
      } finally {
        setImageImportCreating(false);
      }
    },
    [imageImportGroupId, imageImportPaperGroupId, load, t, toMessage],
  );

  return useMemo(
    () => ({
      imageImportGroupId,
      imageImportPaperGroupId,
      imageImportTab,
      imageImportAnalyzing,
      imageImportCreating,
      imageImportError,
      imageImportQuestions,
      openImageImport,
      closeImageImport,
      createQuestionIn,
      analyzeImages,
      createQuestionsFromImages,
    }),
    [
      imageImportGroupId,
      imageImportPaperGroupId,
      imageImportTab,
      imageImportAnalyzing,
      imageImportCreating,
      imageImportError,
      imageImportQuestions,
      openImageImport,
      closeImageImport,
      createQuestionIn,
      analyzeImages,
      createQuestionsFromImages,
    ],
  );
}
