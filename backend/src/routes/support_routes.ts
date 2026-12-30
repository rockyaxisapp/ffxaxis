import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';

import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { getEnv } from '../lib/env.js';
import { isCloudinaryConfigured } from '../lib/media.js';
import { requireSession } from '../middleware/auth.js';
import {
  SupportRepliesQuerySchema,
  SupportReplyInputSchema,
  SupportTicketInputSchema,
  SupportTicketsQuerySchema,
} from '../schemas/support_schemas.js';
import {
  addSupportReply,
  createSupportTicket,
  getUserSupportTicket,
  listSupportReplies,
  listUserSupportTickets,
} from '../services/support_service.js';

export const supportRouter = Router();
supportRouter.use(requireSession);

const allowedMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
  'video/3gpp',
]);

const supportUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!allowedMimeTypes.has(file.mimetype)) {
      callback(new ApiError(400, 'invalid_file_type', 'Attach an image or video file'));
      return;
    }
    callback(null, true);
  },
});

const parseSupportUpload: RequestHandler = (req, res, next) => {
  supportUpload.single('file')(req, res, (error) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      next(new ApiError(
        tooLarge ? 413 : 400,
        tooLarge ? 'file_too_large' : 'invalid_upload',
        tooLarge ? 'Each attachment must be 25 MB or smaller' : 'Upload one image or video at a time',
      ));
      return;
    }
    next(error);
  });
};

function configureCloudinary(): void {
  const env = getEnv();
  if (env.CLOUDINARY_URL) {
    cloudinary.config({ secure: true });
    return;
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

supportRouter.get(
  '/tickets',
  asyncHandler(async (req, res) => {
    const query = SupportTicketsQuerySchema.parse(req.query);
    const page = await listUserSupportTickets(req.session!.sub, query);
    res.json({ ok: true, data: page });
  }),
);

supportRouter.post(
  '/tickets',
  asyncHandler(async (req, res) => {
    const input = SupportTicketInputSchema.parse(req.body);
    const ticket = await createSupportTicket(req.session!.sub, input);
    res.status(201).json({ ok: true, data: { ticket } });
  }),
);

supportRouter.get(
  '/tickets/:id',
  asyncHandler(async (req, res) => {
    const ticket = await getUserSupportTicket(req.session!.sub, req.params.id ?? '');
    res.json({ ok: true, data: { ticket } });
  }),
);

supportRouter.get(
  '/tickets/:id/replies',
  asyncHandler(async (req, res) => {
    const query = SupportRepliesQuerySchema.parse(req.query);
    const page = await listSupportReplies(req.session!.sub, req.params.id ?? '', query);
    res.json({ ok: true, data: page });
  }),
);

supportRouter.post(
  '/tickets/:id/replies',
  asyncHandler(async (req, res) => {
    const input = SupportReplyInputSchema.parse(req.body);
    const result = await addSupportReply(
      req.params.id ?? '',
      {
        uid: req.session!.sub,
        role: 'user',
        displayName: req.session!.displayName ?? '',
      },
      input.body,
    );
    res.status(201).json({ ok: true, data: result });
  }),
);

supportRouter.post(
  '/uploads',
  parseSupportUpload,
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new ApiError(400, 'file_required', 'Attach an image or video as `file`');

    const type = file.mimetype.startsWith('video/') ? 'video' : 'image';
    if (!isCloudinaryConfigured()) {
      const uploadsRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'uploads', 'support');
      mkdirSync(uploadsRoot, { recursive: true });
      const extension = extname(file.originalname || '').toLowerCase();
      const safeExtension = /^\.(jpe?g|png|webp|gif|avif|heic|heif|mp4|mov|webm|m4v|3gp)$/.test(extension)
        ? extension
        : type === 'video' ? '.mp4' : '.jpg';
      const filename = `${Date.now()}_${randomUUID().slice(0, 8)}${safeExtension}`;
      writeFileSync(join(uploadsRoot, filename), file.buffer);
      const base = `${req.protocol}://${req.get('host')}`;
      res.status(201).json({
        ok: true,
        data: {
          attachment: {
            type,
            url: `${base}/uploads/support/${filename}`,
            name: file.originalname || filename,
            size: file.buffer.length,
          },
        },
      });
      return;
    }

    configureCloudinary();
    const resourceType = type === 'video' ? 'video' : 'image';
    const uploaded = await new Promise<{ secure_url: string; bytes: number }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'ffx-axis/support', resource_type: resourceType },
        (error, result) => {
          if (error || !result) {
            reject(new ApiError(502, 'upload_failed', 'Support attachment upload failed'));
            return;
          }
          resolve({ secure_url: result.secure_url, bytes: result.bytes });
        },
      );
      stream.end(file.buffer);
    });

    res.status(201).json({
      ok: true,
      data: {
        attachment: {
          type,
          url: uploaded.secure_url,
          name: file.originalname || '',
          size: uploaded.bytes,
        },
      },
    });
  }),
);
