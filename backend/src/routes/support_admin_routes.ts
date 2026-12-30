import { Router } from 'express';

import { asyncHandler } from '../lib/async_handler.js';
import { requireAdmin, requireSession } from '../middleware/auth.js';
import {
  AdminSupportTicketsQuerySchema,
  SupportRepliesQuerySchema,
  SupportReplyInputSchema,
  SupportStatusInputSchema,
} from '../schemas/support_schemas.js';
import {
  addSupportReply,
  getAdminSupportTicket,
  listAdminSupportTickets,
  listSupportReplies,
  updateSupportTicketStatus,
} from '../services/support_service.js';

export const supportAdminRouter = Router();
supportAdminRouter.use(requireSession, requireAdmin);

supportAdminRouter.get(
  '/tickets',
  asyncHandler(async (req, res) => {
    const query = AdminSupportTicketsQuerySchema.parse(req.query);
    const page = await listAdminSupportTickets(query);
    res.json({ ok: true, data: page });
  }),
);

supportAdminRouter.get(
  '/tickets/:id',
  asyncHandler(async (req, res) => {
    const result = await getAdminSupportTicket(req.params.id ?? '');
    res.json({ ok: true, data: result });
  }),
);

supportAdminRouter.get(
  '/tickets/:id/replies',
  asyncHandler(async (req, res) => {
    const query = SupportRepliesQuerySchema.parse(req.query);
    const page = await listSupportReplies(
      req.session!.sub,
      req.params.id ?? '',
      query,
      true,
    );
    res.json({ ok: true, data: page });
  }),
);

supportAdminRouter.post(
  '/tickets/:id/replies',
  asyncHandler(async (req, res) => {
    const input = SupportReplyInputSchema.parse(req.body);
    const result = await addSupportReply(
      req.params.id ?? '',
      {
        uid: req.session!.sub,
        role: 'admin',
        displayName: req.session!.displayName ?? '',
      },
      input.body,
    );
    res.status(201).json({ ok: true, data: result });
  }),
);

supportAdminRouter.patch(
  '/tickets/:id/status',
  asyncHandler(async (req, res) => {
    const input = SupportStatusInputSchema.parse(req.body);
    const ticket = await updateSupportTicketStatus(req.params.id ?? '', input.status, req.session!.sub);
    res.json({ ok: true, data: { ticket } });
  }),
);
