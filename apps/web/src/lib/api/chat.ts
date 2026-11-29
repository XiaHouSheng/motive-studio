import type {
  ChatStreamEvent,
  ConversationTurn,
  ConversationView,
  SubConversation,
  TurnStepTag,
} from "@motive/shared";
import { createSseParser } from "@motive/shared";
import { ApiError, request, toResponseError } from "./client.js";

/** 讨论域：轮次读取、落库发送与 SSE 流式对话。 */

export interface AppendedTurn {
  subConversation: SubConversation;
  turn: ConversationTurn;
  tags: TurnStepTag[];
}

export interface StreamMessageOptions {
  signal?: AbortSignal;
  onEvent: (event: ChatStreamEvent) => void;
  /** 随消息发送的附图（已在前端缩放的 base64） */
  images?: Array<{ mediaType: string; data: string }>;
}

export const chatApi = {
  getConversation: (stepId: string) =>
    request<ConversationView>(`/api/steps/${encodeURIComponent(stepId)}/conversation`),
  sendMessage: (stepId: string, userMessage: string, assistantMessage: string) =>
    request<AppendedTurn>(`/api/steps/${encodeURIComponent(stepId)}/messages`, {
      method: "POST",
      body: JSON.stringify({ userMessage, assistantMessage }),
    }),

  streamMessage: async (
    stepId: string,
    userMessage: string,
    options: StreamMessageOptions,
  ): Promise<void> => {
    let response: Response;
    try {
      response = await fetch(
        `/api/steps/${encodeURIComponent(stepId)}/messages/stream`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            options.images && options.images.length > 0
              ? { userMessage, images: options.images }
              : { userMessage },
          ),
          signal: options.signal,
        },
      );
    } catch (error) {
      if (options.signal?.aborted) {
        throw new ApiError(0, "CANCELLED", "生成已取消");
      }
      throw new ApiError(0, "NETWORK_ERROR", "无法连接本地服务，请确认服务已启动");
    }

    if (!response.ok) throw await toResponseError(response);
    if (!response.body) {
      throw new ApiError(502, "INVALID_RESPONSE", "服务未返回流式响应");
    }

    const parser = createSseParser();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    const dispatch = (payload: string) => {
      const trimmed = payload.trim();
      if (!trimmed) return;

      let event: ChatStreamEvent;
      try {
        event = JSON.parse(trimmed) as ChatStreamEvent;
      } catch {
        throw new ApiError(502, "INVALID_RESPONSE", "收到无法解析的流式数据");
      }
      options.onEvent(event);
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const payload of parser.push(decoder.decode(value, { stream: true }))) {
          dispatch(payload);
        }
      }
      for (const payload of parser.flush()) dispatch(payload);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (options.signal?.aborted) {
        throw new ApiError(0, "CANCELLED", "生成已取消");
      }
      throw new ApiError(0, "NETWORK_ERROR", "读取回复时连接中断");
    } finally {
      reader.releaseLock();
    }
  },
};
