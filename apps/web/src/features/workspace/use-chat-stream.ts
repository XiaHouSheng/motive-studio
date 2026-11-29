import { useCallback, useEffect, useMemo, useRef } from "react";
import { ApiError, api } from "@/lib/api";
import { useUiStore } from "@/stores/ui";
import { useChatStreamStore } from "@/stores/chat-stream";
import type { WorkspaceDataState } from "./use-workspace-data";
import type { StreamImage } from "./use-workspace";

/**
 * 讨论聊天域：流式发送、停止、失败重试。
 * 流式进行态存于 chat-stream store（订阅方只有讨论面板），
 * 本 Hook 不订阅流式状态，回调引用在流式期间保持稳定。
 */
export function useChatStream(data: WorkspaceDataState) {
  const { load, toMessage } = data;
  const controllers = useRef<Map<string, AbortController>>(new Map());

  useEffect(() => {
    const active = controllers.current;
    return () => {
      for (const controller of active.values()) controller.abort();
      active.clear();
    };
  }, []);

  const runStream = useCallback(
    async (stepId: string, text: string, images?: StreamImage[]) => {
      const store = useChatStreamStore.getState();
      store.clearFailedSend(stepId);

      const controller = new AbortController();
      controllers.current.set(stepId, controller);

      const startedAt = Date.now();
      store.startStreaming(stepId, {
        userMessage: text,
        assistantText: "",
        startedAt,
        stopping: false,
        images: images?.map((image) => ({
          assetId: "",
          mimeType: image.mediaType,
          url: `data:${image.mediaType};base64,${image.data}`,
        })),
      });

      const outcome: { error?: string; receivedEvent: boolean; receivedText: boolean } = {
        receivedEvent: false,
        receivedText: false,
      };
      let failure: string | null = null;

      try {
        await api.streamMessage(stepId, text, {
          images,
          signal: controller.signal,
          onEvent: (event) => {
            outcome.receivedEvent = true;
            if (event.type === "text-delta") {
              outcome.receivedText = true;
              useChatStreamStore.getState().appendAssistantText(stepId, event.text);
            } else if (event.type === "error") {
              outcome.error = event.message;
            }
          },
        });
      } catch (streamError) {
        const cancelled =
          controller.signal.aborted ||
          (streamError instanceof ApiError && streamError.code === "CANCELLED");

        if (!cancelled) {
          if (outcome.receivedEvent) {
            outcome.error = toMessage(streamError);
          } else {
            failure = toMessage(streamError);
          }
        }
      } finally {
        controllers.current.delete(stepId);
      }

      if (failure) {
        const failedStore = useChatStreamStore.getState();
        failedStore.setFailedSend(stepId, {
          userMessage: text,
          message: failure as string,
          startedAt,
          images: images?.map((image) => ({
            assetId: "",
            mimeType: image.mediaType,
            url: `data:${image.mediaType};base64,${image.data}`,
          })),
        });
        failedStore.clearStreaming(stepId);
        return;
      }

      // 取消时服务端 close 落库与客户端 reject 存在时序差，稍等再刷新
      if (controller.signal.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 180));
      }

      try {
        await load();
      } catch {
        // 刷新失败时保留现有数据，不覆盖错误提示
      }

      useChatStreamStore.getState().clearStreaming(stepId);

      if (outcome.error) data.setError(outcome.error);
    },
    [data, load, toMessage],
  );

  const sendMessage = useCallback(
    (rawText: string, images?: StreamImage[]) => {
      const text = rawText.trim();
      const stepId = useUiStore.getState().activeStepId;
      if (
        (!text && (!images || images.length === 0)) ||
        !stepId ||
        useChatStreamStore.getState().streamingByStep[stepId]
      ) {
        return;
      }
      void runStream(stepId, text, images);
    },
    [runStream],
  );

  const stopGeneration = useCallback((stepId?: string) => {
    const target = stepId ?? useUiStore.getState().activeStepId;
    if (!target) return;

    const controller = controllers.current.get(target);
    if (!controller) return;

    useChatStreamStore.getState().markStopping(target);
    controller.abort();
  }, []);

  const retryFailedSend = useCallback(
    (stepId?: string) => {
      const target = stepId ?? useUiStore.getState().activeStepId;
      if (!target) return;
      const failed = useChatStreamStore.getState().failedSendByStep[target];
      if (!failed) return;
      void runStream(
        target,
        failed.userMessage,
        failed.images
          ?.filter((image) => image.url.startsWith("data:"))
          .map((image) => ({
            mediaType: image.mimeType,
            data: image.url.slice(image.url.indexOf(",") + 1),
          })),
      );
    },
    [runStream],
  );

  return useMemo(
    () => ({ sendMessage, stopGeneration, retryFailedSend }),
    [sendMessage, stopGeneration, retryFailedSend],
  );
}
