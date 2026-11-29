import { appInfoApi } from "./app-info.js";
import { chatApi } from "./chat.js";
import { importApi } from "./import.js";
import { settingsApi } from "./settings.js";
import { solutionsApi } from "./solutions.js";
import { workspaceApi } from "./workspace.js";

/**
 * API 客户端按域拆分后的组合入口。
 * 消费方 `import { api, ApiError } from "@/lib/api"` 的用法保持不变。
 */
export const api = {
  ...appInfoApi,
  ...workspaceApi,
  ...solutionsApi,
  ...chatApi,
  ...importApi,
  ...settingsApi,
};

export { ApiError } from "./client.js";
export type { DownloadedFile } from "./client.js";
export type { AppendedTurn, StreamMessageOptions } from "./chat.js";
export type { StepInput } from "./solutions.js";
