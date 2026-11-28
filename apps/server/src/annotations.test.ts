import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Annotation, BackupPayload, WorkspaceData } from "@motive/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

interface RunningApp {
  baseUrl: string;
  db: DatabaseSync;
  repository: {
    replaceSteps: (questionId: string, drafts: Array<{ title: string; content: string }>) => unknown;
  };
  close: () => Promise<void>;
}

interface ApiResult<T> {
  status: number;
  body: T;
}

async function start(dbPath: string): Promise<RunningApp> {
  const app = createApp({ dbPath, uploadsDir: path.join(path.dirname(dbPath), "uploads") });
  const server: Server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("测试服务器未获得端口");
  }

  let closed = false;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    db: app.locals.db as DatabaseSync,
    repository: app.locals.repository as RunningApp["repository"],
    close: async () => {
      if (closed) return;
      closed = true;
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      (app.locals.db as DatabaseSync).close();
    },
  };
}

async function call<T>(
  running: RunningApp,
  method: string,
  route: string,
  body?: unknown,
): Promise<ApiResult<T>> {
  const response = await fetch(`${running.baseUrl}${route}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : undefined) as T,
  };
}

/** 种子题目 q-quad 的步骤（s-quad-1..5）中取前两步，避免测试依赖硬编码全部步骤 */
async function firstTwoStepIds(running: RunningApp): Promise<[string, string]> {
  const workspace = (await call<WorkspaceData>(running, "GET", "/api/bootstrap")).body;
  const stepIds = workspace.steps
    .filter((step) => step.questionId === "q-quad")
    .sort((a, b) => a.order - b.order)
    .map((step) => step.id);
  return [stepIds[0], stepIds[1]];
}

describe("批注", () => {
  let dir: string;
  let dbPath: string;
  let running: RunningApp;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "motive-annotations-test-"));
    dbPath = path.join(dir, "motive.db");
    running = await start(dbPath);
  });

  afterEach(async () => {
    await running.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("创建题目级与步骤级批注，position 按目标内递增", async () => {
    const [stepA] = await firstTwoStepIds(running);

    const questionLevel = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "这道题考察配方法",
    });
    expect(questionLevel.status).toBe(201);
    expect(questionLevel.body.stepId).toBeNull();
    expect(questionLevel.body.position).toBe(0);

    const questionLevel2 = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "注意判别式符号",
    });
    expect(questionLevel2.body.position).toBe(1);

    const stepLevel = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "这一步容易漏掉负根",
      stepId: stepA,
    });
    expect(stepLevel.status).toBe(201);
    expect(stepLevel.body.stepId).toBe(stepA);
    expect(stepLevel.body.position).toBe(0);

    const workspace = (await call<WorkspaceData>(running, "GET", "/api/bootstrap")).body;
    expect(workspace.annotations).toHaveLength(3);
  });

  it("PATCH 编辑内容与同列表排序（0 号移到末尾）", async () => {
    const first = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "第一条",
    });
    const second = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "第二条",
    });
    const third = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "第三条",
    });

    const moved = await call<Annotation>(running, "PATCH", `/api/annotations/${first.body.id}`, {
      position: 2,
    });
    expect(moved.status).toBe(200);
    expect(moved.body.position).toBe(2);

    const workspace = (await call<WorkspaceData>(running, "GET", "/api/bootstrap")).body;
    const ordered = (workspace.annotations ?? [])
      .sort((a, b) => a.position - b.position)
      .map((annotation) => annotation.id);
    expect(ordered).toEqual([second.body.id, third.body.id, first.body.id]);

    const edited = await call<Annotation>(running, "PATCH", `/api/annotations/${first.body.id}`, {
      content: "改过的内容",
    });
    expect(edited.body.content).toBe("改过的内容");
    expect(edited.body.position).toBe(2);
  });

  it("PATCH 跨挂载目标移动并重编号两侧列表", async () => {
    const [stepA, stepB] = await firstTwoStepIds(running);

    const stepA1 = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "步骤A-1",
      stepId: stepA,
    });
    const stepA2 = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "步骤A-2",
      stepId: stepA,
    });
    const questionLevel = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "题目级",
    });

    // 步骤A-2 移到题目级批注的末尾
    const moved = await call<Annotation>(running, "PATCH", `/api/annotations/${stepA2.body.id}`, {
      stepId: null,
      position: 1,
    });
    expect(moved.body.stepId).toBeNull();
    expect(moved.body.position).toBe(1);

    const workspace = (await call<WorkspaceData>(running, "GET", "/api/bootstrap")).body;
    const byId = new Map((workspace.annotations ?? []).map((item) => [item.id, item]));
    expect(byId.get(stepA1.body.id)?.position).toBe(0);
    expect(byId.get(questionLevel.body.id)?.position).toBe(0);
    expect(byId.get(stepA2.body.id)?.position).toBe(1);

    // 移回指定步骤的中间位置
    const back = await call<Annotation>(running, "PATCH", `/api/annotations/${stepA2.body.id}`, {
      stepId: stepB,
    });
    expect(back.body.stepId).toBe(stepB);
    expect(back.body.position).toBe(0);
  });

  it("显式 stepId null 创建题目级批注（前端固定发送 null）", async () => {
    const created = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "题目级",
      stepId: null,
    });
    expect(created.status).toBe(201);
    expect(created.body.stepId).toBeNull();
    expect(created.body.position).toBe(0);
  });

  it("非法输入返回 400", async () => {
    const missingContent = await call(running, "POST", "/api/questions/q-quad/annotations", {});
    expect(missingContent.status).toBe(400);

    const wrongQuestionStep = await call(running, "POST", "/api/questions/q-quad/annotations", {
      content: "内容",
      stepId: "step-not-exist",
    });
    expect(wrongQuestionStep.status).toBe(404);

    await call(running, "POST", "/api/questions/q-quad/annotations", { content: "合法" });
    const list = (await call<WorkspaceData>(running, "GET", "/api/bootstrap")).body.annotations ?? [];
    const annotation = list[0];

    const crossQuestionStep = await call(running, "PATCH", `/api/annotations/${annotation.id}`, {
      stepId: "step-not-exist",
    });
    expect(crossQuestionStep.status).toBe(404);

    const removeMissing = await call(running, "DELETE", "/api/annotations/not-exist");
    expect(removeMissing.status).toBe(404);
  });

  it("删除步骤与重新生成题解时级联清空步骤批注，题目级保留", async () => {
    const [stepA] = await firstTwoStepIds(running);

    await call(running, "POST", "/api/questions/q-quad/annotations", { content: "题目级保留" });
    await call(running, "POST", "/api/questions/q-quad/annotations", {
      content: "步骤级将消失",
      stepId: stepA,
    });

    // 模拟重新生成：replaceSteps 与生成路由一样先清空该题全部步骤
    running.repository.replaceSteps("q-quad", [
      { title: "新步骤", content: "新的解题主线" },
    ]);

    const workspace = (await call<WorkspaceData>(running, "GET", "/api/bootstrap")).body;
    const annotations = workspace.annotations ?? [];
    expect(annotations).toHaveLength(1);
    expect(annotations[0].stepId).toBeNull();
    expect(annotations[0].content).toBe("题目级保留");
  });

  it("删除题目级联删除全部批注", async () => {
    const [stepA] = await firstTwoStepIds(running);
    await call(running, "POST", "/api/questions/q-tangent/annotations", { content: "题目级" });
    await call(running, "POST", "/api/questions/q-tangent/annotations", {
      content: "步骤级",
      stepId: stepA,
    });

    const removed = await call(running, "DELETE", "/api/questions/q-tangent");
    expect(removed.status).toBe(200);

    const rows = running.db.prepare("SELECT COUNT(*) AS count FROM annotations").get() as {
      count: number;
    };
    expect(rows.count).toBe(0);
  });

  it("备份导出导入往返保留批注；旧备份无批注字段可导入", async () => {
    const [stepA] = await firstTwoStepIds(running);
    const created = await call<Annotation>(running, "POST", "/api/questions/q-quad/annotations", {
      content: "往返保留",
      stepId: stepA,
    });

    const backup = (await call<BackupPayload>(running, "GET", "/api/backup")).body;
    expect(backup.data.annotations).toHaveLength(1);

    // 清空工作区后再导入
    await call(running, "POST", "/api/question-groups", { title: "干扰项" });
    const imported = await call<WorkspaceData>(running, "POST", "/api/backup/import", {
      version: 1,
      data: backup.data,
    });
    expect(imported.status).toBe(200);

    const workspace = (await call<WorkspaceData>(running, "GET", "/api/bootstrap")).body;
    expect(workspace.annotations).toHaveLength(1);
    expect(workspace.annotations?.[0]).toMatchObject({
      id: created.body.id,
      stepId: stepA,
      content: "往返保留",
    });

    // 旧备份（无 annotations 字段）导入不报错
    const dataWithoutAnnotations: WorkspaceData = { ...backup.data, annotations: undefined };
    const legacy = await call(running, "POST", "/api/backup/import", {
      version: 1,
      data: dataWithoutAnnotations,
    });
    expect(legacy.status).toBe(200);
    const afterLegacy = (await call<WorkspaceData>(running, "GET", "/api/bootstrap")).body;
    expect(afterLegacy.annotations ?? []).toHaveLength(0);
  });

  it("导出 Markdown 包含题目级与步骤级批注", async () => {
    const [stepA] = await firstTwoStepIds(running);
    await call(running, "POST", "/api/questions/q-quad/annotations", {
      content: "题目级批注第一行\n第二行",
    });
    await call(running, "POST", "/api/questions/q-quad/annotations", {
      content: "步骤批注",
      stepId: stepA,
    });

    const response = await fetch(`${running.baseUrl}/api/exports/questions/q-quad`);
    const text = await response.text();
    expect(text).toContain("> 批注：题目级批注第一行");
    expect(text).toContain("> 第二行");
    expect(text).toContain("> 批注：步骤批注");
  });
});
