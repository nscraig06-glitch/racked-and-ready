import { Router } from "express";
import * as V from "@workspace/api-zod";
import { endpoint } from "./operation-helpers";
import { admin } from "../lib/operation-store";
import { previewOperationalReset, resetOperations } from "../lib/operations-reset";

const router = Router();
router.post("/admin/reset-preview", endpoint(V.PreviewOperationalResetBody, V.PreviewOperationalResetResponse, (ctx, input) => {
  admin(ctx);
  return previewOperationalReset(ctx.state, input);
}));
router.post("/admin/reset", endpoint(V.ResetOperationsBody, V.ResetOperationsResponse, (ctx, input) => {
  admin(ctx);
  return resetOperations(ctx, input);
}));
export default router;
