import type { ProviderConfig } from "@motive/shared";
import { HttpError } from "../../http-error.js";
import { OpenAIProvider } from "./openai-provider.js";
import type { ProviderSettingsStore } from "./provider-settings-store.js";

/**
 * 模型 provider 统一构造入口：路由层不再直接 new OpenAIProvider，
 * "取 key→判空→取配置→构造"只在工厂出现一次。
 */

/** 一次模型调用的完整凭据：配置 + 密钥 + 就绪的 provider */
export interface ResolvedProvider {
  provider: OpenAIProvider;
  config: ProviderConfig;
  apiKey: string;
}

/** 显式配置构造：讨论模型覆盖、连通性测试等不走激活密钥缓存的场景 */
export function createResolvedProvider(
  config: ProviderConfig,
  apiKey: string,
): ResolvedProvider {
  return { provider: new OpenAIProvider(config, apiKey), config, apiKey };
}

/** 激活配置构造：密钥未配置时抛 400 INVALID_CONFIG（文案按场景可覆盖） */
export function resolveActiveProvider(
  settingsStore: ProviderSettingsStore,
  options?: { missingKeyMessage?: string },
): ResolvedProvider {
  const apiKey = settingsStore.getApiKey();
  if (!apiKey) {
    throw new HttpError(
      400,
      "INVALID_CONFIG",
      options?.missingKeyMessage ?? "请先在模型设置中配置 API Key",
    );
  }
  return createResolvedProvider(settingsStore.getConfig(), apiKey);
}
