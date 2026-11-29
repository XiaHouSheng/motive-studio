import { useCallback, useMemo, useState } from "react";
import type { SolutionRevision } from "@motive/shared";
import { api } from "@/lib/api";
import { useUiStore } from "@/stores/ui";
import type { WorkspaceDataState } from "./use-workspace-data";

/** 题解版本域：历史版本列表的加载与恢复。 */
export function useRevisions(data: WorkspaceDataState) {
  const { load, setError, toMessage } = data;
  const [revisions, setRevisions] = useState<SolutionRevision[]>([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [restoringRevision, setRestoringRevision] = useState(false);

  const loadRevisions = useCallback(async () => {
    const questionId = useUiStore.getState().selectedQuestionId;
    if (!questionId) {
      setRevisions([]);
      return;
    }
    setRevisionsLoading(true);
    try {
      setRevisions(await api.getRevisions(questionId));
    } catch (loadError) {
      setError(toMessage(loadError));
    } finally {
      setRevisionsLoading(false);
    }
  }, [setError, toMessage]);

  const restoreRevision = useCallback(
    async (revisionId: string): Promise<string | null> => {
      const questionId = useUiStore.getState().selectedQuestionId;
      if (!questionId || restoringRevision) return null;
      setRestoringRevision(true);
      try {
        await api.restoreRevision(questionId, revisionId);
        useUiStore.getState().selectQuestion(questionId);
        await load();
        await loadRevisions();
        return null;
      } catch (restoreError) {
        return toMessage(restoreError);
      } finally {
        setRestoringRevision(false);
      }
    },
    [load, loadRevisions, restoringRevision, toMessage],
  );

  return useMemo(
    () => ({ revisions, revisionsLoading, loadRevisions, restoreRevision, restoringRevision }),
    [revisions, revisionsLoading, loadRevisions, restoreRevision, restoringRevision],
  );
}
