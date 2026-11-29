import type {
  AiUsageView,
  ChatModelSetting,
  PromptSettings,
  PromptSettingsView,
  ProviderConfig,
  ProviderProfilesView,
  ProviderSettingsUpdate,
  ProviderSettingsView,
  ProviderTestResult,
  RemoteAccessView,
  UiPreferences,
} from "@motive/shared";
import { request } from "./client.js";

/** 设置域：模型配置与 profiles、讨论模型、提示词、UI 偏好、用量与远程接入。 */

export const settingsApi = {
  getProviderSettings: () =>
    request<ProviderSettingsView>("/api/settings/provider"),
  saveProviderSettings: (input: ProviderSettingsUpdate) =>
    request<ProviderSettingsView>("/api/settings/provider", {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  getProviderProfiles: () =>
    request<ProviderProfilesView>("/api/settings/provider/profiles"),
  saveProviderProfile: (input: {
    name: string;
    provider: ProviderConfig;
    apiKey?: string;
  }) =>
    request<ProviderSettingsView>("/api/settings/provider/profiles", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  importProviderCopies: (input: {
    providers: Array<{ name: string; baseUrl: string; apiKey?: string; model?: string }>;
  }) =>
    request<{ imported: string[]; skipped: string[] }>(
      "/api/settings/provider/profiles/import",
      { method: "POST", body: JSON.stringify(input) },
    ),
  updateProviderProfile: (
    id: string,
    input: { provider: ProviderConfig; clearApiKey?: boolean },
  ) =>
    request<ProviderSettingsView>(
      `/api/settings/provider/profiles/${encodeURIComponent(id)}`,
      { method: "PUT", body: JSON.stringify(input) },
    ),
  clearProviderProfileKey: (id: string) =>
    request<ProviderSettingsView>(
      `/api/settings/provider/profiles/${encodeURIComponent(id)}/key`,
      { method: "DELETE" },
    ),
  switchProviderProfile: (profileId: string) =>
    request<ProviderSettingsView>("/api/settings/provider/profiles/switch", {
      method: "POST",
      body: JSON.stringify({ profileId }),
    }),
  deleteProviderProfile: (profileId: string) =>
    request<ProviderProfilesView>(
      `/api/settings/provider/profiles/${encodeURIComponent(profileId)}`,
      { method: "DELETE" },
    ),
  testProvider: () =>
    request<ProviderTestResult>("/api/settings/provider/test", {
      method: "POST",
    }),

  getChatModelSetting: () =>
    request<ChatModelSetting>("/api/settings/provider/chat-model"),
  saveChatModelSetting: (input: ChatModelSetting) =>
    request<ChatModelSetting>("/api/settings/provider/chat-model", {
      method: "PUT",
      body: JSON.stringify(input),
    }),

  getPromptSettings: () => request<PromptSettingsView>("/api/settings/prompts"),
  savePromptSettings: (settings: PromptSettings) =>
    request<PromptSettingsView>("/api/settings/prompts", {
      method: "PUT",
      body: JSON.stringify({ settings }),
    }),
  getUiPreferences: () => request<UiPreferences>("/api/settings/ui"),
  saveUiPreferences: (input: Partial<UiPreferences>) =>
    request<UiPreferences>("/api/settings/ui", {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  getAiUsage: (days: number) =>
    request<AiUsageView>(`/api/settings/usage?days=${days}`),

  getRemoteAccess: () => request<RemoteAccessView>("/api/settings/remote-access"),
  saveRemoteAccess: (input: { enabled?: boolean; publicOrigin?: string; serverAddr?: string }) =>
    request<RemoteAccessView>("/api/settings/remote-access", {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  setFrpsToken: (token: string) =>
    request<RemoteAccessView>("/api/settings/remote-access/frps-token", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  rotateRemoteAccessToken: () =>
    request<{ token: string; accessUrl: string | null }>("/api/settings/remote-access/rotate", {
      method: "POST",
    }),
  deleteRemoteAccessToken: () =>
    request<{ ok: true }>("/api/settings/remote-access/token", {
      method: "DELETE",
    }),

  getRagStatus: () =>
    request<{ enabled: boolean; stage: string }>("/api/rag/status"),
};
