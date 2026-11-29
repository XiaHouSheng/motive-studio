import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { HttpError } from "../http-error.js";
import type { WorkspaceRepository } from "../repositories/workspace-repository.js";
import { resolveActiveProvider } from "../services/ai/provider-factory.js";
import { runImageImportGeneration } from "../services/image-import-service.js";
import { toHttpError } from "../services/ai/errors.js";
import type { ProviderSettingsStore } from "../services/ai/provider-settings-store.js";
import type { PromptSettingsStore } from "../services/settings/prompt-settings-store.js";
import { readExtraPrompt, readImages } from "./image-input.js";
import { readBody, readParam } from "./validation.js";

export function createImageImportRouter(
  repository: WorkspaceRepository,
  settingsStore: ProviderSettingsStore,
  promptStore: PromptSettingsStore,
): Router {
  const router = Router();

  router.post(
    "/question-groups/:id/image-import",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const groupId = readParam(req.params, "id");
        repository.getGroupTitle(groupId);
        const body = readBody(req.body);
        const images = readImages(body);
        const extraPrompt = readExtraPrompt(body);

        const { provider, config } = resolveActiveProvider(settingsStore);
        // 与手机拍照导入（routes/mobile.ts）共用生成 + 双路记账用例
        const result = await runImageImportGeneration({
          repository,
          provider,
          images,
          systemPrompt: promptStore.getSettings().image_import,
          extraPrompt,
          model: config.model,
          profileId: config.id,
        });
        res.json({ questions: result.questions });
      } catch (error) {
        if (error instanceof HttpError) {
          next(error);
        } else {
          next(toHttpError(error));
        }
      }
    },
  );

  return router;
}
