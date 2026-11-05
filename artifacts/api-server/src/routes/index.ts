import { Router, type IRouter } from "express";
import healthRouter from "./health";
import bagsRouter from "./bags";
import teeSheetsRouter from "./tee-sheets";
import platformRouter from "./platform";

const router: IRouter = Router();

router.use(healthRouter);
router.use(platformRouter);
router.use(bagsRouter);
router.use(teeSheetsRouter);

export default router;
