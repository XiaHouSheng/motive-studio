import { Router } from "express";
import type { Request, Response } from "express";
import { APP_VERSION } from "../config.js";

export const healthRouter = Router();

healthRouter.get("/", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    service: "motive-studio",
    version: APP_VERSION,
    time: Date.now(),
  });
});
