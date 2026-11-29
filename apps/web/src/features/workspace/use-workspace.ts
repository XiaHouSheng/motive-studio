import { useMemo } from "react";
import type {
  TurnGenerationStatus,
  TurnImage,
  TurnTagStatus,
} from "@motive/shared";
import { useChatStream } from "./use-chat-stream";
import { useImageImportDialog } from "./use-image-import-dialog";
import { useMobileLink } from "./use-mobile-link";
import { useRevisions } from "./use-revisions";
import { useSolutionGeneration } from "./use-solution-generation";
import { useWorkspaceActions } from "./use-workspace-actions";
import { useWorkspaceData } from "./use-workspace-data";

/** 发送讨论消息时携带的附图（前端已缩放的 base64） */
export interface StreamImage {
  mediaType: string;
  data: string;
}

export interface ChatTag {
  stepId: string;
  title: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  tagStatus?: TurnTagStatus;
  generationStatus?: TurnGenerationStatus;
  tags: ChatTag[];
  streaming?: boolean;
  failed?: boolean;
  /** 用户消息附图：已落库轮次用服务端 URL，流式/发送失败时用本地 data URL */
  images?: TurnImage[];
}

/**
 * 工作区组合根：按领域拆分的数据/聊天流/生成/版本/弹窗/动作 Hook 在此组装，
 * 对外仍暴露完整的 WorkspaceApi 形状（App → Shell → 各面板单对象透传）。
 * 流式进行态在 chat-stream store 中，不参与本对象的引用变化——
 * 流式期间每个 token 只重渲染订阅 store 的讨论面板。
 */
export function useWorkspace() {
  const data = useWorkspaceData();
  const chat = useChatStream(data);
  const generation = useSolutionGeneration(data);
  const revisions = useRevisions(data);
  const imageImport = useImageImportDialog(data);
  const mobileLink = useMobileLink(data);
  const actions = useWorkspaceActions(data);

  return useMemo(
    () => ({
      ...data,
      ...chat,
      ...generation,
      ...revisions,
      ...imageImport,
      ...mobileLink,
      ...actions,
    }),
    [data, chat, generation, revisions, imageImport, mobileLink, actions],
  );
}

export type WorkspaceApi = ReturnType<typeof useWorkspace>;
