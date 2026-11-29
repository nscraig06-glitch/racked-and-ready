import { Router } from "express";
import * as V from "@workspace/api-zod";
import { endpoint } from "./operation-helpers";
import { assert, log, readAccess, supervisor, withContext } from "../lib/operation-store";
import {
  changeLost, createLost, lostActor, lostBrowse, lostConfig, lostInventory, lostItem, lostMembers,
  lostMetrics, lostStore, lostView, updateLost,
} from "../lib/lost-found";
import { completeLostUpload, lostPhotoFile, requestLostUpload } from "../lib/lost-found-storage";

const router = Router();
router.get("/lost-found/config", endpoint(null, V.GetLostFoundConfigResponse, ctx => lostConfig(ctx)));
router.post("/lost-found/config", endpoint(V.SaveLostFoundConfigBody, V.SaveLostFoundConfigResponse, (ctx, input) => {
  supervisor(ctx); lostStore(ctx).retentionDays = input.retentionDays;
  log(ctx, "Lost item retention threshold updated", `${input.retentionDays} days; no automatic disposal`);
  return lostConfig(ctx);
}));
router.get("/lost-found/items", endpoint(null, V.GetLostItemsResponse, ctx => lostInventory(ctx)));
router.post("/lost-found/items", endpoint(V.CreateLostItemBody, V.CreateLostItemResponse, (ctx, input) => createLost(ctx, input)));
router.get("/lost-found/items/:id", endpoint(null, V.GetLostItemResponse, (ctx, _input, req) => {
  lostBrowse(ctx);
  const { id } = V.GetLostItemParams.parse(req.params);
  return lostView(ctx, lostItem(ctx, id));
}));
router.put("/lost-found/items/:id", endpoint(V.UpdateLostItemBody, V.UpdateLostItemResponse, (ctx, input, req) => {
  const { id } = V.UpdateLostItemParams.parse(req.params);
  return updateLost(ctx, id, input);
}));
router.post("/lost-found/items/:id/status", endpoint(V.ChangeLostItemStatusBody, V.ChangeLostItemStatusResponse, (ctx, input, req) => {
  const { id } = V.ChangeLostItemStatusParams.parse(req.params);
  return changeLost(ctx, id, input);
}));
router.get("/lost-found/members", endpoint(null, V.SearchLostFoundMembersResponse, (ctx, _input, req) => {
  const { q } = V.SearchLostFoundMembersQueryParams.parse(req.query);
  return lostMembers(ctx, q);
}));
router.get("/lost-found/metrics", endpoint(null, V.GetLostFoundMetricsResponse, (ctx, _input, req) => {
  const { from, to } = V.GetLostFoundMetricsQueryParams.parse(req.query);
  return lostMetrics(ctx, from, to);
}));
router.post("/lost-found/photos/upload", endpoint(V.RequestLostPhotoUploadBody, V.RequestLostPhotoUploadResponse, (ctx, input) => requestLostUpload(ctx, input)));
router.post("/lost-found/photos/complete", endpoint(V.CompleteLostPhotoUploadBody, V.CompleteLostPhotoUploadResponse, (ctx, input) => completeLostUpload(ctx, input.uploadId)));
router.get("/lost-found/photos/:id", async (req, res): Promise<void> => {
  const { id } = V.GetLostPhotoParams.parse(req.params);
  const photo = await withContext(req, res, ctx => lostPhotoFile(ctx, id));
  const [exists] = await photo.exists();
  assert(exists, "Photo not found.", 404);
  const [bytes] = await photo.download();
  res.set({ "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" });
  res.send(bytes);
});
router.post("/lost-found/identify", endpoint(V.IdentifyLostPhotoBody, V.IdentifyLostPhotoResponse, (ctx, input) => {
  lostActor(ctx); readAccess(ctx);
  assert(lostStore(ctx).photos.some(p => p.id === input.uploadId), "Photo not found.", 404);
  return { available: false, message: lostConfig(ctx).visionMessage };
}));
export default router;
