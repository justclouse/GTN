import { Router, type IRouter } from "express";
import healthRouter from "./health";
import gtnRouter from "./gtn";
import alertsRouter from "./alerts";
import scenariosRouter from "./scenarios";
import aiRouter from "./ai";
import quarterlyReviewRouter from "./quarterly-review";
import auditPackRouter from "./audit-pack";
import agentsRouter from "./agents";

const router: IRouter = Router();

router.use(healthRouter);
router.use(gtnRouter);
router.use(alertsRouter);
router.use(scenariosRouter);
router.use(aiRouter);
router.use(quarterlyReviewRouter);
router.use(auditPackRouter);
router.use(agentsRouter);

export default router;
