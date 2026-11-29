import express from "express";
import type { Express, Request, Response } from "express";
import type { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import path from "node:path";
import { DB_FILE, UPLOADS_DIR, WEB_DIST, isProduction } from "./config.js";
import { openDatabase } from "./db/client.js";
import { errorHandler } from "./middleware/error-handler.js";
import { WorkspaceRepository } from "./repositories/workspace-repository.js";
import { ProviderSettingsStore } from "./services/ai/provider-settings-store.js";
import { PromptSettingsStore } from "./services/settings/prompt-settings-store.js";
import { RemoteAccessStore } from "./services/remote-access-store.js";
import { UiPreferencesStore } from "./services/settings/ui-preferences-store.js";
import { createAccessGate } from "./middleware/access-gate.js";
import { createAppInfoRouter, createAppReleasesRouter } from "./routes/app-info.js";
import { createAnnotationsRouter } from "./routes/annotations.js";
import { createBackupRouter } from "./routes/backup.js";
import { createBootstrapRouter } from "./routes/bootstrap.js";
import { createExplanationsRouter } from "./routes/explanations.js";
import { createExportRouter } from "./routes/exports.js";
import { healthRouter } from "./routes/health.js";
import { createImageImportRouter } from "./routes/image-import.js";
import { createMobileRouter } from "./routes/mobile.js";
import { createPaperGroupsRouter } from "./routes/paper-groups.js";
import { createPdfImportRouter } from "./routes/pdf-import.js";
import { createQuestionAssetsRouter } from "./routes/question-assets.js";
import { createQuestionGroupsRouter } from "./routes/question-groups.js";
import { createQuestionsRouter } from "./routes/questions.js";
import { createRagRouter } from "./routes/rag.js";
import { createSettingsRouter } from "./routes/settings.js";
import { createSolutionRouter } from "./routes/solution.js";
import { createStepsRouter } from "./routes/steps.js";
import { AssetStore } from "./services/asset-store.js";
import { createCredentialStore } from "./services/credentials/index.js";
import { MobileSessionStore } from "./services/mobile-session.js";
import type { MobileRuntime } from "./services/mobile-runtime.js";
import type { FrpcManager } from "./services/frpc-manager.js";

export interface CreateAppOptions {
  dbPath?: string;
  uploadsDir?: string;
  /** 凭据存储目录；默认取 dbPath 同级 secrets/，测试用临时 dbPath 即天然隔离 */
  secretsDir?: string;
  /**
   * 局域网移动监听运行时；桌面版注入（懒启动独立监听），
   * Web 版本缺省，移动路由保持原有行为。
   */
  mobileRuntime?: MobileRuntime;
  /**
   * 桌面版内嵌 frpc 管理器（服务广播开关联动）；Web 版本缺省，
   * 设置路由降级为仅门卫开关。
   */
  frpcManager?: FrpcManager;
}

/** createApp 组装的全部服务实例：入口（index/desktop）与测试按需取用，不再经 app.locals 强转 */
export interface AppDeps {
  db: DatabaseSync;
  repository: WorkspaceRepository;
  settingsStore: ProviderSettingsStore;
  promptSettingsStore: PromptSettingsStore;
  uiPreferencesStore: UiPreferencesStore;
  remoteAccessStore: RemoteAccessStore;
  assetStore: AssetStore;
  mobileSessions: MobileSessionStore;
}

export interface CreatedApp {
  app: Express;
  deps: AppDeps;
}

export function createApp(options: CreateAppOptions = {}): CreatedApp {
  const dbPath = options.dbPath ?? DB_FILE;
  const db = openDatabase(dbPath);
  const repository = new WorkspaceRepository(db);
  const credentialStore = createCredentialStore(
    options.secretsDir ?? path.join(path.dirname(dbPath), "secrets"),
  );
  const settingsStore = new ProviderSettingsStore(db, credentialStore);
  const promptSettingsStore = new PromptSettingsStore(db);
  const uiPreferencesStore = new UiPreferencesStore(db);
  const remoteAccessStore = new RemoteAccessStore(db, credentialStore);
  const mobileSessions = new MobileSessionStore();
  const assetStore = new AssetStore(options.uploadsDir ?? UPLOADS_DIR);

  const app = express();

  app.disable("x-powered-by");
  // 桌面端 4×6MB base64 ≈32MB，移动端 4×4MB ≈21.4MB，均需覆盖
  app.use(express.json({ limit: "40mb" }));
  // 远程接入门卫：在所有业务路由之前；未启用时零影响
  app.use(createAccessGate(remoteAccessStore));

  app.use("/api/health", healthRouter);
  app.use("/api", createAppInfoRouter());
  app.use("/api", createAppReleasesRouter());
  app.use("/api", createBootstrapRouter(repository));
  app.use("/api", createQuestionGroupsRouter(repository));
  app.use("/api", createPaperGroupsRouter(repository));
  app.use("/api", createPdfImportRouter(repository));
  app.use("/api", createImageImportRouter(repository, settingsStore, promptSettingsStore));
  app.use("/api", createQuestionsRouter(repository));
  app.use("/api", createRagRouter());
  app.use("/api", createQuestionAssetsRouter(repository, assetStore));
  app.use("/api", createSolutionRouter(repository, settingsStore, assetStore, promptSettingsStore, uiPreferencesStore));
  app.use("/api", createStepsRouter(repository, settingsStore, promptSettingsStore, assetStore));
  app.use("/api", createExplanationsRouter(repository, settingsStore, promptSettingsStore));
  app.use("/api", createAnnotationsRouter(repository));
  app.use("/api", createExportRouter(repository));
  app.use("/api", createBackupRouter(repository, assetStore));
  app.use("/api", createSettingsRouter(settingsStore, promptSettingsStore, uiPreferencesStore, remoteAccessStore, repository, options.frpcManager));
  app.use(
    createMobileRouter(
      repository,
      settingsStore,
      mobileSessions,
      assetStore,
      promptSettingsStore,
      options.mobileRuntime,
      remoteAccessStore,
    ),
  );

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ code: "NOT_FOUND", message: "接口不存在" });
  });

  if (isProduction) {
    if (!existsSync(WEB_DIST)) {
      console.warn(`[server] 未找到前端构建产物：${WEB_DIST}`);
    }
    app.use(express.static(WEB_DIST, { index: false }));
    app.use((req: Request, res: Response) => {
      if (req.method !== "GET") return;
      const indexFile = path.join(WEB_DIST, "index.html");
      if (!existsSync(indexFile)) return;
      res.sendFile(indexFile);
    });
  }

  app.use(errorHandler);

  return {
    app,
    deps: {
      db,
      repository,
      settingsStore,
      promptSettingsStore,
      uiPreferencesStore,
      remoteAccessStore,
      assetStore,
      mobileSessions,
    },
  };
}
