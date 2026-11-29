/**
 * 图片上传与识别请求的双端契约常量。
 * server（routes/image-input.ts）校验入参，web（预处理）对齐同一套限制；
 * 以本文件为唯一来源，避免双端手写漂移。
 */

/** 单张图片字节上限（base64 解码后） */
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

/** 服务端接受的图片 MIME 白名单；web 预处理的输出必须落在其中 */
export const SUPPORTED_MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type SupportedImageMediaType = (typeof SUPPORTED_MEDIA_TYPES)[number];

/** 讨论消息附图上限：多轮上下文体积考虑，保持较小 */
export const MAX_CHAT_IMAGES = 4;

/** 题目图片导入/解析与原图上传上限：超过 9 张由客户端软提醒识别质量 */
export const MAX_PARSE_IMAGES = 20;

/** 题目识别附加要求长度上限（桌面图片导入与手机拍照导入共用） */
export const MAX_EXTRA_PROMPT_LENGTH = 2000;
