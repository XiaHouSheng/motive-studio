import type { ImportImage } from "../services/ai/image-import-generator.js";
import { HttpError } from "../http-error.js";

/** 讨论消息附图上限：多轮上下文体积考虑，保持较小 */
export const MAX_CHAT_IMAGES = 4;
/** 题目图片导入/解析与原图上传上限：超过 9 张由客户端提醒识别质量 */
export const MAX_PARSE_IMAGES = 20;
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
export const SUPPORTED_MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const MAX_EXTRA_PROMPT_LENGTH = 2000;

/**
 * 题目识别附加要求（桌面图片导入与手机拍照导入共用）。
 * 缺失/空串/纯空白视为未提供；非字符串或超长按 400 拒绝。
 */
export function readExtraPrompt(body: Record<string, unknown>): string | undefined {
  const value = body.extraPrompt;
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new HttpError(400, "INVALID_FIELD", "附加要求必须是字符串");
  }
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_EXTRA_PROMPT_LENGTH) {
    throw new HttpError(
      400,
      "INVALID_FIELD",
      `附加要求不能超过 ${MAX_EXTRA_PROMPT_LENGTH} 个字符`,
    );
  }
  return trimmed;
}

/**
 * 讨论消息的可选附图：未提供 images 字段返回空数组，提供则按讨论附图上限校验。
 */
export function readOptionalImages(body: Record<string, unknown>): ImportImage[] {
  if (body.images === undefined || body.images === null) return [];
  return readImages(body, MAX_CHAT_IMAGES);
}

export function readImages(
  body: Record<string, unknown>,
  maxImages: number = MAX_PARSE_IMAGES,
): ImportImage[] {
  const rawImages = body.images;
  if (!Array.isArray(rawImages) || rawImages.length === 0) {
    throw new HttpError(400, "INVALID_FIELD", "请至少提供一张图片");
  }
  if (rawImages.length > maxImages) {
    throw new HttpError(400, "INVALID_FIELD", `单次最多上传 ${maxImages} 张图片`);
  }

  return rawImages.map((item, index) => {
    const label = `第 ${index + 1} 张图片`;
    if (typeof item !== "object" || item === null) {
      throw new HttpError(400, "INVALID_FIELD", `${label}格式不正确`);
    }
    const record = item as { mediaType?: unknown; data?: unknown };
    const mediaType = typeof record.mediaType === "string" ? record.mediaType.trim() : "";
    if (!SUPPORTED_MEDIA_TYPES.includes(mediaType)) {
      throw new HttpError(400, "INVALID_FIELD", `${label}格式不支持，仅支持 PNG、JPEG、WebP`);
    }
    const data = typeof record.data === "string" ? record.data.trim() : "";
    if (!data) {
      throw new HttpError(400, "INVALID_FIELD", `${label}缺少图片数据`);
    }
    const bytes = Buffer.byteLength(data, "base64");
    if (bytes === 0) {
      throw new HttpError(400, "INVALID_FIELD", `${label}数据不是有效的 base64`);
    }
    if (bytes > MAX_IMAGE_BYTES) {
      throw new HttpError(400, "INVALID_FIELD", `${label}超过 6MB，请压缩后再试`);
    }
    return { mediaType, data };
  });
}
