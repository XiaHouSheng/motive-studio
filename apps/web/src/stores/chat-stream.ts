import { create } from "zustand";
import type { TurnImage } from "@motive/shared";

/**
 * 讨论流式状态：按步骤记录进行中的流式回复与发送失败。
 * 独立于 workspace 数据流——流式期间每个 text-delta 只重渲染
 * 订阅本 store 的讨论面板，不再牵动整棵工作区树。
 */

export interface StreamingState {
  userMessage: string;
  assistantText: string;
  startedAt: number;
  stopping: boolean;
  images?: TurnImage[];
}

export interface FailedSend {
  userMessage: string;
  message: string;
  startedAt: number;
  images?: TurnImage[];
}

interface ChatStreamState {
  streamingByStep: Record<string, StreamingState>;
  failedSendByStep: Record<string, FailedSend>;
  /** 开始一个步骤的流式回复（覆盖旧值） */
  startStreaming: (stepId: string, value: StreamingState) => void;
  /** 追加流式正文；该步骤已不在流式状态时忽略（避免迟到 chunk 复活条目） */
  appendAssistantText: (stepId: string, text: string) => void;
  /** 标记「停止中」；已在停止中时保持原值 */
  markStopping: (stepId: string) => void;
  clearStreaming: (stepId: string) => void;
  setFailedSend: (stepId: string, value: FailedSend) => void;
  clearFailedSend: (stepId: string) => void;
}

export const useChatStreamStore = create<ChatStreamState>((set) => ({
  streamingByStep: {},
  failedSendByStep: {},
  startStreaming: (stepId, value) =>
    set((state) => ({
      streamingByStep: { ...state.streamingByStep, [stepId]: value },
    })),
  appendAssistantText: (stepId, text) =>
    set((state) => {
      const current = state.streamingByStep[stepId];
      if (!current) return state;
      return {
        streamingByStep: {
          ...state.streamingByStep,
          [stepId]: { ...current, assistantText: current.assistantText + text },
        },
      };
    }),
  markStopping: (stepId) =>
    set((state) => {
      const current = state.streamingByStep[stepId];
      if (!current || current.stopping) return state;
      return {
        streamingByStep: {
          ...state.streamingByStep,
          [stepId]: { ...current, stopping: true },
        },
      };
    }),
  clearStreaming: (stepId) =>
    set((state) => {
      if (!(stepId in state.streamingByStep)) return state;
      const next = { ...state.streamingByStep };
      delete next[stepId];
      return { streamingByStep: next };
    }),
  setFailedSend: (stepId, value) =>
    set((state) => ({
      failedSendByStep: { ...state.failedSendByStep, [stepId]: value },
    })),
  clearFailedSend: (stepId) =>
    set((state) => {
      if (!(stepId in state.failedSendByStep)) return state;
      const next = { ...state.failedSendByStep };
      delete next[stepId];
      return { failedSendByStep: next };
    }),
}));
