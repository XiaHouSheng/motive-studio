/** 应用身份与更新检查的双端契约：GitHub 地址、应用信息与发行版形态。 */

/** GitHub 仓库地址：服务端更新代理、关于页跳转与更新检查共用 */
export const GITHUB_REPO_URL = "https://github.com/XiaHouSheng/motive-studio";
export const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues`;

/** GET /api/app/info 响应体 */
export interface AppInfo {
  name: string;
  version: string;
  repoUrl: string;
}

/** GitHub latest release（服务端代理后的归一形态） */
export interface LatestRelease {
  tagName: string;
  name: string | null;
  htmlUrl: string;
  publishedAt: string | null;
  body: string;
}

/** GET /api/app/releases/latest 响应体 */
export interface LatestReleaseView {
  release: LatestRelease | null;
}
