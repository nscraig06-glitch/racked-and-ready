import { Router } from "express";
import * as V from "@workspace/api-zod";
import { endpoint } from "./operation-helpers";
import { actor, readAccess, redactMemberNumbers, supervisor } from "../lib/operation-store";
import { commit, preview, validDate } from "../lib/tee-import";

const router = Router();
router.post("/imports/preview", endpoint(V.PreviewImportBody, V.PreviewImportResponse, (ctx, input) => {
  if (input.source === "csv") actor(ctx); else supervisor(ctx);
  return redactMemberNumbers(ctx, preview(ctx.state, input));
}));
router.post("/imports", endpoint(V.CommitImportBody, V.CommitImportResponse, (ctx, input) => {
  if (input.source === "csv") actor(ctx); else supervisor(ctx);
  return redactMemberNumbers(ctx, commit(ctx, input));
}));
router.get("/imports", endpoint(null, V.GetImportsResponse, (ctx, _input, req) => {
  readAccess(ctx);
  const { date } = V.GetImportsQueryParams.parse(req.query);
  if (date) validDate(date);
  return redactMemberNumbers(ctx, ctx.state.imports.filter(v => !date || v.date === date).slice().reverse());
}));
export default router;
