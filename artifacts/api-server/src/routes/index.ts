import { Router, type IRouter } from "express";
import healthRouter from "./health";
import bagsRouter from "./bags";
import teeSheetsRouter from "./tee-sheets";
import platformRouter from "./platform";
import intelligentOperationsRouter from "./intelligent-operations";
import lostFoundRouter from "./lost-found";
import overviewRouter from "./overview";
import adminOperationsRouter from "./admin-operations";

const router: IRouter = Router();

router.use(healthRouter);
router.use(platformRouter);
router.use(bagsRouter);
router.use(teeSheetsRouter);
router.use(intelligentOperationsRouter);
router.use(lostFoundRouter);
router.use(overviewRouter);
router.use(adminOperationsRouter);

export default router;
