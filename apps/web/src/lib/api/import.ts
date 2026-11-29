import { request } from "./client.js";

/** 导入域：图片识别建题、PDF 导入与手机拍照配对链接。 */

export const importApi = {
  importQuestionsFromImages: (
    groupId: string,
    images: Array<{ mediaType: string; data: string }>,
    extraPrompt?: string,
  ) => {
    const payload: Record<string, unknown> = { images };
    if (extraPrompt) payload.extraPrompt = extraPrompt;
    return request<{ questions: string[] }>(
      `/api/question-groups/${encodeURIComponent(groupId)}/image-import`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },
  importQuestionsFromPdf: (
    groupId: string,
    paperGroupId: string | null,
    data: string,
    filename: string,
  ) =>
    request<{ pages: number; blocks: string[] }>("/api/pdf-import", {
      method: "POST",
      body: JSON.stringify({
        groupId,
        ...(paperGroupId ? { paperGroupId } : {}),
        data,
        filename,
      }),
    }),
  getMobileLink: (key: string) =>
    request<{ token: string; urls: string[]; preferred: string | null }>(
      "/api/mobile/link",
      { method: "POST", body: JSON.stringify({ key }) },
    ),
};
