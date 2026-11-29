import type { AppInfo, LatestReleaseView } from "@motive/shared";
import { request } from "./client.js";

/** 应用信息域：版本信息与更新检查代理。 */

export const appInfoApi = {
  getAppInfo: () => request<AppInfo>("/api/app/info"),
  getLatestRelease: () => request<LatestReleaseView>("/api/app/releases/latest"),
};
