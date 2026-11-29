import type { WorkspaceRepository } from "../repositories/workspace-repository.js";
import { generateQuestionsFromImages } from "./ai/image-import-generator.js";
import type { ImportImage } from "./ai/image-import-generator.js";
import type { AIProvider } from "./ai/types.js";

/**
 * 图片识别生成 + 双路记账：桌面图片导入（routes/image-import.ts）与
 * 手机拍照导入（routes/mobile.ts）共用同一用例，成功/失败各记一条 ai_requests。
 */
export async function runImageImportGeneration(deps: {
  repository: WorkspaceRepository;
  provider: AIProvider;
  images: ImportImage[];
  systemPrompt: string;
  extraPrompt?: string;
  model: string;
  profileId: string;
}) {
  const { repository, provider, images, systemPrompt, extraPrompt, model, profileId } = deps;
  let result;
  try {
    result = await generateQuestionsFromImages(provider, images, undefined, {
      systemPrompt,
      extraPrompt,
    });
  } catch (error) {
    repository.recordAiRequest({
      taskType: "image_import",
      model,
      profileId,
      ok: false,
    });
    throw error;
  }
  repository.recordAiRequest({
    taskType: "image_import",
    model,
    profileId,
    usage: result.usage,
    ok: true,
  });
  return result;
}
