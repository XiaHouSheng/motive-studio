import type { ApiErrorCode } from "@motive/shared";
import type { DictionaryKey } from "./zh-CN";

/**
 * API 错误码 → 词条映射：显示层优先按 code 取词条；
 * 未映射的错误码保留服务端原始消息（未知错误不强行翻译）。
 * key 以 shared 的 ApiErrorCode 为准（外加客户端本地构造的 REQUEST_FAILED），
 * 服务端错误码不在本表时按原样回退，不强行补齐。
 */
const ERROR_KEYS: Partial<Record<ApiErrorCode | "REQUEST_FAILED", DictionaryKey>> = {
  REQUEST_FAILED: "error.REQUEST_FAILED",
  NETWORK_ERROR: "error.NETWORK_ERROR",
  CANCELLED: "error.CANCELLED",
  INVALID_CONFIG: "error.INVALID_CONFIG",
  INVALID_FIELD: "error.INVALID_FIELD",
  INVALID_PARAM: "error.INVALID_PARAM",
  INVALID_BODY: "error.INVALID_BODY",
  NOT_FOUND: "error.NOT_FOUND",
  UNAUTHORIZED: "error.UNAUTHORIZED",
  AUTH_FAILED: "error.AUTH_FAILED",
  RATE_LIMITED: "error.RATE_LIMITED",
  PROVIDER_ERROR: "error.PROVIDER_ERROR",
  MODEL_NOT_FOUND: "error.MODEL_NOT_FOUND",
  INVALID_RESPONSE: "error.INVALID_RESPONSE",
  SCHEMA_VALIDATION_FAILED: "error.SCHEMA_VALIDATION_FAILED",
  NO_STEPS: "error.NO_STEPS",
  VISION_UNSUPPORTED: "error.VISION_UNSUPPORTED",
  CREDENTIAL_STORE_FAILED: "error.CREDENTIAL_STORE_FAILED",
};

export function errorCodeToKey(code: string): DictionaryKey | undefined {
  // 未知错误码（不在 shared 联合类型内的）返回 undefined，调用方保留原始消息
  return ERROR_KEYS[code as ApiErrorCode | "REQUEST_FAILED"];
}
