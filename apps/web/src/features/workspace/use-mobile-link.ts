import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { WorkspaceDataState } from "./use-workspace-data";

/** 手机拍照导入域：配对链接获取与弹窗打开期间的轮询刷新。 */
export function useMobileLink(data: WorkspaceDataState) {
  const { load, refreshIfChanged, toMessage } = data;
  const [mobileLinkOpen, setMobileLinkOpen] = useState(false);
  const [mobileLinkLoading, setMobileLinkLoading] = useState(false);
  const [mobileLinkError, setMobileLinkError] = useState<string | null>(null);
  const [mobileLinkUrls, setMobileLinkUrls] = useState<string[]>([]);

  // 手机导入弹窗打开期间：每 4 秒轮询一次，
  // 手机提交后无需手动刷新即可看到新题目（内容未变化时静默跳过）
  useEffect(() => {
    if (!mobileLinkOpen) return;
    const pollId = window.setInterval(() => refreshIfChanged(), 4000);
    return () => window.clearInterval(pollId);
  }, [mobileLinkOpen, refreshIfChanged]);

  const openMobileLink = useCallback(async () => {
    setMobileLinkOpen(true);
    setMobileLinkLoading(true);
    setMobileLinkError(null);
    try {
      const link = await api.getMobileLink(crypto.randomUUID());
      setMobileLinkUrls(link.urls);
    } catch (linkError) {
      setMobileLinkUrls([]);
      setMobileLinkError(toMessage(linkError));
    } finally {
      setMobileLinkLoading(false);
    }
  }, [toMessage]);

  const closeMobileLink = useCallback(() => {
    setMobileLinkOpen(false);
    setMobileLinkUrls([]);
    setMobileLinkError(null);
    // 关闭弹窗时补一次静默刷新，兜住「先关弹窗、再在手机上提交」的情况
    void load(false, true).catch(() => undefined);
  }, [load]);

  return useMemo(
    () => ({
      mobileLinkOpen,
      mobileLinkLoading,
      mobileLinkError,
      mobileLinkUrls,
      openMobileLink,
      closeMobileLink,
    }),
    [mobileLinkOpen, mobileLinkLoading, mobileLinkError, mobileLinkUrls, openMobileLink, closeMobileLink],
  );
}
