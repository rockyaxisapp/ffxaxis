import { Router } from 'express';

import { asyncHandler } from '../lib/async_handler.js';
import { requireSession } from '../middleware/auth.js';
import { getHomeFeed } from '../services/home_service.js';

export const homeRouter = Router();
homeRouter.use(requireSession);

/** GET /api/home — aggregated home feed (announcement, free sensi, trending posts, Nepal Best teams). */
homeRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const feed = await getHomeFeed(req.session!.sub);
    res.json({ ok: true, data: feed });
  }),
);