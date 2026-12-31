import { Router } from 'express';

import { asyncHandler } from '../lib/async_handler.js';
import { requireSession } from '../middleware/auth.js';
import {
  CreateTeammateRequestSchema,
  TeammateFeedQuerySchema,
  TeammateMineQuerySchema,
  TeammateRequestIdSchema,
} from '../schemas/teammate_schemas.js';
import {
  createTeammateRequest,
  deleteMyTeammateRequest,
  listMyTeammateRequests,
  listTeammateRequests,
  updateMyTeammateRequest,
} from '../services/teammate_service.js';

export const teammateRouter = Router();

teammateRouter.get(
  '/mine',
  requireSession,
  asyncHandler(async (req, res) => {
    const query = TeammateMineQuerySchema.parse({ cursor: req.query.cursor });
    const page = await listMyTeammateRequests(req.session!.sub, query.cursor);
    res.json({ ok: true, data: page });
  }),
);

teammateRouter.get(
  '/',
  requireSession,
  asyncHandler(async (req, res) => {
    const query = TeammateFeedQuerySchema.parse({
      cursor: req.query.cursor,
      search: req.query.search,
      gender: req.query.gender,
    });
    const page = await listTeammateRequests(req.session!.sub, query.cursor, query.search, query.gender);
    res.json({ ok: true, data: page });
  }),
);

teammateRouter.patch(
  '/:id',
  requireSession,
  asyncHandler(async (req, res) => {
    const requestId = TeammateRequestIdSchema.parse(req.params.id);
    const input = CreateTeammateRequestSchema.parse(req.body);
    const request = await updateMyTeammateRequest(req.session!.sub, requestId, input);
    const { invalidateTeammateSearches } = await import('../lib/cache.js');
    await invalidateTeammateSearches();
    res.json({ ok: true, data: { request } });
  }),
);

teammateRouter.delete(
  '/:id',
  requireSession,
  asyncHandler(async (req, res) => {
    const requestId = TeammateRequestIdSchema.parse(req.params.id);
    await deleteMyTeammateRequest(req.session!.sub, requestId);
    const { invalidateTeammateSearches } = await import('../lib/cache.js');
    await invalidateTeammateSearches();
    res.json({ ok: true, data: { deleted: true } });
  }),
);

teammateRouter.post(
  '/',
  requireSession,
  asyncHandler(async (req, res) => {
    const input = CreateTeammateRequestSchema.parse(req.body);
    const result = await createTeammateRequest(req.session!.sub, input);
    const { invalidateTeammateSearches } = await import('../lib/cache.js');
    await invalidateTeammateSearches();
    res.status(201).json({ ok: true, data: result });
  }),
);
