/** 应用级常量：GitHub 跳转（顶栏与设置关于页共用）；契约统一来自 @motive/shared */
export { GITHUB_REPO_URL, GITHUB_ISSUES_URL } from "@motive/shared";

export function openExternal(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}
