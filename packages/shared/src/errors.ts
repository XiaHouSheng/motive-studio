import type { AIErrorCode } from "./ai";

/**
 * 服务端错误响应体的错误码全集。
 * HttpError 的 code、error-handler 兜底响应、access-gate 门卫响应都从这里取值，
 * web 端的词条映射以本类型约束 key 的合法性。
 */
export type ApiErrorCode =
  // 通用传输层（error-handler 兜底 + access-gate 门卫 + 404）
  | "NOT_FOUND"
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "INVALID_JSON"
  | "PAYLOAD_TOO_LARGE"
  | "TOO_LARGE"
  | "INTERNAL_ERROR"
  // 领域校验
  | "INVALID_FIELD"
  | "INVALID_PARAM"
  | "INVALID_BODY"
  | "INVALID_CONFIG"
  | "INVALID_BACKUP"
  | "INVALID_TURN"
  | "STEP_ORDER_CONFLICT"
  | "PDF_PARSE_FAILED"
  | "NO_STEPS"
  | "VISION_UNSUPPORTED"
  | "CREDENTIAL_STORE_FAILED"
  | "LAN_LISTENER_UNAVAILABLE"
  // AI 上游错误（完整清单见 ai.ts 的 AIErrorCode）
  | AIErrorCode;

/**
 * 错误响应体：HttpError / 门卫 / 兜底响应统一输出 `{ code, message }`。
 * web 端解析服务端错误时以此为本体；实际解析需防御非 JSON 响应，
 * 用 Partial<ApiErrorBody> 收窄。
 */
export interface ApiErrorBody {
  code: ApiErrorCode;
  message: string;
}
