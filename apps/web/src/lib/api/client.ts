import type { ApiErrorBody } from "@motive/shared";

/** API 客户端基础设施：统一的错误类型、JSON 请求与文件下载封装。 */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export async function toResponseError(response: Response): Promise<ApiError> {
  let code = "REQUEST_FAILED";
  let message = `请求失败（${response.status}）`;
  try {
    // 防御式解析：错误响应可能是非 JSON 或缺少字段，用 Partial 收窄
    const body = (await response.json()) as Partial<ApiErrorBody>;
    if (body.code) code = body.code;
    if (body.message) message = body.message;
  } catch {
    // 非 JSON 错误响应，沿用默认文案
  }
  return new ApiError(response.status, code, message);
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "无法连接本地服务，请确认服务已启动");
  }

  if (!response.ok) {
    throw await toResponseError(response);
  }

  return (await response.json()) as T;
}

export interface DownloadedFile {
  blob: Blob;
  filename: string;
}

/** 下载文件并解析服务端 Content-Disposition 中的文件名 */
export async function downloadFile(path: string): Promise<DownloadedFile> {
  let response: Response;
  try {
    response = await fetch(path);
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "无法连接本地服务，请确认服务已启动");
  }

  if (!response.ok) {
    throw await toResponseError(response);
  }

  const disposition = response.headers.get("Content-Disposition") ?? "";
  let filename = "motive-export.md";
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename="?([^";]+)"?/i.exec(disposition)?.[1];
  if (encoded) {
    try {
      filename = decodeURIComponent(encoded);
    } catch {
      // 编码异常时保留默认文件名
    }
  } else if (plain) {
    filename = plain;
  }

  return { blob: await response.blob(), filename };
}
