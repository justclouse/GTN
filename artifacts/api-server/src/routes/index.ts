import { Router, type IRouter } from "express";
import healthRouter from "./health";
import gtnRouter from "./gtn";
import alertsRouter from "./alerts";
import scenariosRouter from "./scenarios";
import aiRouter from "./ai";

const router: IRouter = Router();

router.use(healthRouter);
router.use(gtnRouter);
router.use(alertsRouter);
router.use(scenariosRouter);
router.use(aiRouter);

export default router;
