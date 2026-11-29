import { useCallback, useMemo } from "react";
import { api } from "@/lib/api";
import { useUiStore } from "@/stores/ui";
import type { WorkspaceDataState } from "./use-workspace-data";

/**
 * 工作区写操作域：题组/试卷/题目的增删改、步骤编辑、批注 CRUD 与备份导入导出。
 * 统一经由 data.run 包装——失败写全局错误横幅，成功清除。
 */
export function useWorkspaceActions(data: WorkspaceDataState) {
  const { load, run, t, toMessage, setError } = data;

  const createGroup = useCallback(
    (title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      void run(async () => {
        const group = await api.createGroup(trimmed);
        await load();
        // 选中题组后试卷分组自动回落到首个（新建题组默认带一个「默认试卷」）
        useUiStore.getState().selectGroup(group.id);
      });
    },
    [load, run],
  );

  const createPaperGroup = useCallback(
    (groupId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      void run(async () => {
        const paper = await api.createPaperGroup(groupId, trimmed);
        await load();
        useUiStore.getState().selectPaperGroup(groupId, paper.id);
      });
    },
    [load, run],
  );

  const renameGroup = useCallback(
    (groupId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      void run(async () => {
        await api.renameGroup(groupId, trimmed);
        await load();
      });
    },
    [load, run],
  );

  const renamePaperGroup = useCallback(
    (paperGroupId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      void run(async () => {
        await api.renamePaperGroup(paperGroupId, trimmed);
        await load();
      });
    },
    [load, run],
  );

  const deletePaperGroup = useCallback(
    (paperGroupId: string) => {
      void run(async () => {
        await api.deletePaperGroup(paperGroupId);
        const ui = useUiStore.getState();
        if (ui.selectedPaperGroupId === paperGroupId) ui.selectGroup(ui.selectedGroupId ?? "");
        await load();
      });
    },
    [load, run],
  );

  const deleteQuestion = useCallback(
    (id: string) => {
      void run(async () => {
        await api.deleteQuestion(id);
        const ui = useUiStore.getState();
        if (ui.selectedQuestionId === id) {
          if (ui.selectedGroupId) ui.selectGroup(ui.selectedGroupId);
          else ui.resetSelection();
        }
        await load();
      });
    },
    [load, run],
  );

  const deleteGroup = useCallback(
    (id: string) => {
      void run(async () => {
        await api.deleteGroup(id);
        const ui = useUiStore.getState();
        if (ui.selectedGroupId === id) ui.resetSelection();
        await load();
      });
    },
    [load, run],
  );

  const uploadQuestionAssets = useCallback(
    async (
      questionId: string,
      images: Array<{ mediaType: string; data: string }>,
    ): Promise<string | null> => {
      try {
        await api.uploadQuestionAssets(questionId, images);
        await load();
        return null;
      } catch (uploadError) {
        return toMessage(uploadError);
      }
    },
    [load, toMessage],
  );

  const deleteQuestionAsset = useCallback(
    (questionId: string, assetId: string) => {
      void run(async () => {
        await api.deleteQuestionAsset(questionId, assetId);
        await load();
      });
    },
    [load, run],
  );

  // 手动编辑步骤：保存成功后刷新数据（后端在同一事务内写 manual 版本快照）
  const updateStep = useCallback(
    async (stepId: string, patch: { title?: string; content?: string }): Promise<string | null> => {
      try {
        await api.updateStep(stepId, patch);
        await load();
        return null;
      } catch (updateError) {
        return toMessage(updateError);
      }
    },
    [load, toMessage],
  );

  // 批注：新增/编辑/移动/删除，成功后全量刷新；失败返回错误串供内联展示
  const createAnnotation = useCallback(
    async (input: { content: string; stepId?: string | null }): Promise<string | null> => {
      const questionId = useUiStore.getState().selectedQuestionId;
      if (!questionId) return t("workspace.selectGroupFirst");
      try {
        await api.createAnnotation(questionId, input);
        await load();
        return null;
      } catch (createError) {
        return toMessage(createError);
      }
    },
    [load, t, toMessage],
  );

  const updateAnnotation = useCallback(
    async (
      id: string,
      patch: { content?: string; stepId?: string | null; position?: number },
    ): Promise<string | null> => {
      try {
        await api.updateAnnotation(id, patch);
        await load();
        return null;
      } catch (updateError) {
        return toMessage(updateError);
      }
    },
    [load, toMessage],
  );

  const deleteAnnotation = useCallback(
    async (id: string): Promise<string | null> => {
      try {
        await api.deleteAnnotation(id);
        await load();
        return null;
      } catch (deleteError) {
        return toMessage(deleteError);
      }
    },
    [load, toMessage],
  );

  const exportBackup = useCallback(
    (includeImages: boolean) => {
      void run(async () => {
        const payload = await api.exportBackup({ includeImages });
        saveFile(
          new Blob([JSON.stringify(payload, null, 2)], {
            type: "application/json",
          }),
          `motive-studio-backup-${new Date().toISOString().slice(0, 10)}${
            includeImages ? "-with-images" : ""
          }.json`,
        );
      });
    },
    [run],
  );

  const exportQuestionMarkdown = useCallback(
    (questionId: string) => {
      void run(async () => {
        const file = await api.exportQuestionMarkdown(questionId);
        saveFile(file.blob, file.filename);
      });
    },
    [run],
  );

  /** 导出试卷分组（题组之下的二级分组）的题目详解为 Markdown */
  const exportPaperMarkdown = useCallback(
    (paperGroupId: string) => {
      void run(async () => {
        const file = await api.exportPaperMarkdown(paperGroupId);
        saveFile(file.blob, file.filename);
      });
    },
    [run],
  );

  const importBackup = useCallback(
    (file: File) => {
      void (async () => {
        let payload: unknown;
        try {
          payload = JSON.parse(await file.text());
        } catch {
          setError(t("workspace.backupInvalidJson"));
          return;
        }

        try {
          await api.importBackup(payload);
          useUiStore.getState().resetSelection();
          await load();
          setError(null);
        } catch (importError) {
          setError(toMessage(importError));
        }
      })();
    },
    [load, t, toMessage, setError],
  );

  return useMemo(
    () => ({
      createGroup,
      createPaperGroup,
      renameGroup,
      renamePaperGroup,
      deletePaperGroup,
      deleteGroup,
      deleteQuestion,
      deleteQuestionAsset,
      uploadQuestionAssets,
      updateStep,
      createAnnotation,
      updateAnnotation,
      deleteAnnotation,
      exportBackup,
      exportQuestionMarkdown,
      exportPaperMarkdown,
      importBackup,
    }),
    [
      createGroup,
      createPaperGroup,
      renameGroup,
      renamePaperGroup,
      deletePaperGroup,
      deleteGroup,
      deleteQuestion,
      deleteQuestionAsset,
      uploadQuestionAssets,
      updateStep,
      createAnnotation,
      updateAnnotation,
      deleteAnnotation,
      exportBackup,
      exportQuestionMarkdown,
      exportPaperMarkdown,
      importBackup,
    ],
  );
}

/** Blob 下载保存：备份导出与 Markdown 导出共用（消除原 hook 内的两份重复实现） */
function saveFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
