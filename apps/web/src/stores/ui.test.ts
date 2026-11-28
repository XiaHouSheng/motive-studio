import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * node 测试环境下模拟 window.localStorage。
 * ui store 在模块加载时读取初始状态，因此须先注入 window 再动态 import。
 */
function stubWindow() {
  const storage = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  };
  (globalThis as Record<string, unknown>).window = { localStorage };
  return storage;
}

describe("ui store 浏览位置持久化", () => {
  let storage: Map<string, string>;

  beforeEach(() => {
    vi.resetModules();
    storage = stubWindow();
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
    vi.resetModules();
  });

  it("启动时从 localStorage 恢复上次浏览位置", async () => {
    storage.set("motive.ui.selectedGroupId", "g1");
    storage.set("motive.ui.selectedPaperGroupId", "p1");
    storage.set("motive.ui.selectedQuestionId", "q1");

    const { useUiStore } = await import("./ui.js");

    expect(useUiStore.getState().selectedGroupId).toBe("g1");
    expect(useUiStore.getState().selectedPaperGroupId).toBe("p1");
    expect(useUiStore.getState().selectedQuestionId).toBe("q1");
  });

  it("选择变化时同步写入 localStorage", async () => {
    const { useUiStore } = await import("./ui.js");

    useUiStore.getState().selectGroup("g2");
    expect(storage.get("motive.ui.selectedGroupId")).toBe("g2");

    useUiStore.getState().selectPaperGroup("g2", "p2");
    expect(storage.get("motive.ui.selectedPaperGroupId")).toBe("p2");

    useUiStore.getState().selectQuestion("q9");
    expect(storage.get("motive.ui.selectedQuestionId")).toBe("q9");
  });

  it("resetSelection 清空浏览位置记录", async () => {
    const { useUiStore } = await import("./ui.js");

    useUiStore.getState().selectGroup("g2");
    useUiStore.getState().selectQuestion("q9");
    expect(storage.size).toBe(2);

    useUiStore.getState().resetSelection();

    expect(storage.has("motive.ui.selectedGroupId")).toBe(false);
    expect(storage.has("motive.ui.selectedQuestionId")).toBe(false);
  });
});
