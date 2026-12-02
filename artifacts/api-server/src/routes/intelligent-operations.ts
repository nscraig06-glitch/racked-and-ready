import { Router } from "express";
import * as V from "@workspace/api-zod";
import { endpoint, success } from "./operation-helpers";
import { actor, assert, canViewMemberNumbers, log, readAccess, redactMemberNumbers, supervisor, withContext } from "../lib/operation-store";
import { analytics, analyticsCsv, analyticsFilters } from "../lib/club-analytics";
import { alertBoard } from "../lib/operational-alerts";
import { assistantReply, limitAssistant } from "../lib/racked-assistant";
import { bagRoom, mapSlots, normalizeSlot, validateLayout } from "../lib/storage-map";
import { demoState } from "../lib/operation-seed";
import { clubZone, regionalSettings } from "../lib/regional-settings";

const router = Router();
router.get(["/analytics/summary", "/analytics/series", "/analytics/insights"], endpoint(null, V.GetAnalyticsResponse, (ctx, _input, req) => {
  supervisor(ctx); return analytics(ctx.state, analyticsFilters(req.query, new Date(), clubZone(ctx.state)));
}));
router.get("/analytics/export", async (req, res): Promise<void> => {
  const csv = await withContext(req, res, ctx => {
    supervisor(ctx); return analyticsCsv(V.GetAnalyticsResponse.parse(analytics(ctx.state, analyticsFilters(req.query, new Date(), clubZone(ctx.state)))), regionalSettings(ctx.state));
  });
  res.type("text/csv").attachment("racked-ready-analytics.csv").send(csv);
});
router.get("/intelligence/alerts", endpoint(null, V.GetOperationalAlertsResponse, ctx => {
  readAccess(ctx); return alertBoard(ctx.state);
}));
router.post("/intelligence/briefing", endpoint(null, V.GenerateBriefingResponse, ctx => {
  readAccess(ctx); limitAssistant(ctx); return assistantReply(ctx);
}));
router.post("/intelligence/questions", endpoint(V.AskRackedBody, V.AskRackedResponse, (ctx, input) => {
  readAccess(ctx); limitAssistant(ctx); assert(input.question.trim(), "Enter an operational question.");
  return assistantReply(ctx, input.question);
}));
router.post("/intelligence/acknowledge", endpoint(V.AcknowledgeAlertBody, V.AcknowledgeAlertResponse, (ctx, input) => {
  const staff = actor(ctx);
  assert(alertBoard(ctx.state).active.some(a => a.id === input.id), "This alert is no longer active.", 409);
  ctx.state.intelligence ??= { warningMinutes: 30, acknowledged: {}, resolved: [] };
  ctx.state.intelligence.acknowledged[input.id] = { at: new Date().toISOString(), staffId: staff.id };
  log(ctx, "Operational alert acknowledged", "Awareness recorded; the underlying issue remains open.");
  return success("Acknowledged. Complete the underlying workflow to resolve this alert.");
}));
router.post("/intelligence/preferences", endpoint(V.SaveIntelligencePreferencesBody, V.SaveIntelligencePreferencesResponse, (ctx, input) => {
  supervisor(ctx);
  ctx.state.intelligence ??= { warningMinutes: 30, acknowledged: {}, resolved: [] };
  ctx.state.intelligence.warningMinutes = input.warningMinutes;
  log(ctx, "Alert warning threshold updated", `${input.warningMinutes} minutes`);
  return success("Warning threshold saved.");
}));
router.get("/bag-room/layout", endpoint(null, V.GetBagRoomResponse, ctx => {
  readAccess(ctx);
  return redactMemberNumbers(ctx, bagRoom(ctx.state, !ctx.session.kiosk && ctx.actor?.role !== "staff" && (ctx.demo || !!ctx.clerkId)));
}));
router.put("/bag-room/layout/draft", endpoint(V.SaveBagRoomDraftBody, V.SaveBagRoomDraftResponse, (ctx, input) => {
  supervisor(ctx);
  assert(input.revision === (ctx.state.storageMap?.revision || 0), "The layout changed on another device. Reload before saving.", 409);
  const layout = validateLayout(input.layout);
  ctx.state.storageMap = { ...ctx.state.storageMap, revision: input.revision + 1, draft: layout, publishedAt: ctx.state.storageMap?.publishedAt || "" };
  log(ctx, "Bag room draft saved", `${layout.racks.length} racks; registry assignments unchanged`);
  return success("Draft saved. Preview before publishing.");
}));
router.post("/bag-room/layout/publish", endpoint(V.PublishBagRoomBody, V.PublishBagRoomResponse, (ctx, input) => {
  supervisor(ctx);
  assert(input.revision === ctx.state.storageMap?.revision, "The layout changed. Reload before publishing.", 409);
  assert(ctx.state.storageMap?.draft, "Save a layout draft first.");
  ctx.state.storageMap.published = validateLayout(structuredClone(ctx.state.storageMap.draft));
  delete ctx.state.storageMap.draft;
  ctx.state.storageMap.revision++;
  ctx.state.storageMap.publishedAt = new Date().toISOString();
  log(ctx, "Bag room layout published", "Visual map updated; registry assignments unchanged");
  return success("Layout published.");
}));
router.get("/bag-room/search", endpoint(null, V.SearchBagRoomResponse, (ctx, _input, req) => {
  readAccess(ctx); const { q } = V.SearchBagRoomQueryParams.parse(req.query);
  assert(q.length <= 100, "Search must be 100 characters or fewer.");
  const term = q.trim().toLowerCase();
  const slots = mapSlots(ctx.state).filter(s =>
    [s.label, s.name, s.description, s.rackName, ...(canViewMemberNumbers(ctx) ? [s.memberNumber ?? ""] : [])]
      .some(v => v.toLowerCase().includes(term))).slice(0, 100);
  return redactMemberNumbers(ctx, slots);
}));
router.get("/bag-room/slot", endpoint(null, V.GetBagRoomSlotResponse, (ctx, _input, req) => {
  readAccess(ctx); const { slot } = V.GetBagRoomSlotQueryParams.parse(req.query);
  assert(slot.length <= 40, "Invalid slot.");
  const item = mapSlots(ctx.state).find(s => s.label === normalizeSlot(slot));
  assert(item, "Slot not found.", 404); return redactMemberNumbers(ctx, item);
}));
router.post("/demo/reset", endpoint(V.ResetOperationsDemoBody, V.ResetOperationsDemoResponse, (ctx, input) => {
  assert(ctx.demo && ctx.session.namespace.startsWith("demo:"), "Only this fictional demo can be reset.", 403);
  assert(input.confirmation === "RESET DEMO", "Confirm RESET DEMO.");
  Object.assign(ctx.state, demoState(ctx.session.namespace));
  ctx.session.kiosk = false; ctx.session.selectedStaffId = ctx.state.staff[0]!.id;
  ctx.session.selectedAt = Date.now(); return success("Your fictional demonstration has been reset. Real club records are unchanged.");
}));
export default router;
