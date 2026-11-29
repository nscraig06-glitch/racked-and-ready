import { Router } from "express";
import * as V from "@workspace/api-zod";
import { endpoint } from "./operation-helpers";
import { operationsOverview } from "../lib/operations-overview";

const router = Router();
router.get("/overview", endpoint(null, V.GetOverviewResponse, ctx => operationsOverview(ctx)));
export default router;
