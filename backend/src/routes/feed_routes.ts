import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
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
  FeedCommentInputSchema,
  FeedCommentsQuerySchema,
  FeedPostIdSchema,
  FeedPostInputSchema,
  FeedPostUpdateSchema,
  FeedPostsQuerySchema,
} from '../schemas/feed_schemas.js';
import {
  addFeedComment,
  createFeedPost,
  deleteFeedPost,
  listFeedCommentReplies,
  listFeedComments,
  listFeedPosts,
  toggleFeedPostLike,
  updateFeedPost,
} from '../services/feed_service.js';

export const feedRouter = Router();
feedRouter.use(requireSession);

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

const upload = multer({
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

const parseUpload: RequestHandler = (req, res, next) => {
  upload.single('file')(req, res, (error) => {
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

feedRouter.get(
  '/posts',
  asyncHandler(async (req, res) => {
    const query = FeedPostsQuerySchema.parse(req.query);
    const page = await listFeedPosts(req.session!.sub, query);
    res.json({ ok: true, data: page });
  }),
);

feedRouter.post(
  '/posts',
  asyncHandler(async (req, res) => {
    const input = FeedPostInputSchema.parse(req.body);
    const result = await createFeedPost(
      req.session!.sub,
      req.session!.displayName ?? '',
      input,
    );
    const { invalidatePosts } = await import('../lib/cache.js');
    await invalidatePosts();
    res.status(201).json({ ok: true, data: { post: result.post, nextPostAt: null } });
  }),
);

feedRouter.patch(
  '/posts/:id',
  asyncHandler(async (req, res) => {
    const id = FeedPostIdSchema.parse(req.params.id ?? '');
    const patch = FeedPostUpdateSchema.parse(req.body);
    const post = await updateFeedPost(req.session!.sub, id, patch);
    const { invalidatePosts } = await import('../lib/cache.js');
    await invalidatePosts(id);
    res.json({ ok: true, data: { post } });
  }),
);

feedRouter.delete(
  '/posts/:id',
  asyncHandler(async (req, res) => {
    const id = FeedPostIdSchema.parse(req.params.id ?? '');
    await deleteFeedPost(req.session!.sub, id);
    const { invalidatePosts } = await import('../lib/cache.js');
    await invalidatePosts(id);
    res.json({ ok: true, data: { deleted: true } });
  }),
);

feedRouter.post(
  '/posts/:id/like',
  asyncHandler(async (req, res) => {
    const id = FeedPostIdSchema.parse(req.params.id ?? '');
    const result = await toggleFeedPostLike(req.session!.sub, id);
    res.json({ ok: true, data: result });
  }),
);

feedRouter.get(
  '/posts/:id/comments',
  asyncHandler(async (req, res) => {
    const id = FeedPostIdSchema.parse(req.params.id ?? '');
    const query = FeedCommentsQuerySchema.parse(req.query);
    const page = await listFeedComments(req.session!.sub, id, query);
    res.json({ ok: true, data: page });
  }),
);

feedRouter.post(
  '/posts/:id/comments',
  asyncHandler(async (req, res) => {
    const id = FeedPostIdSchema.parse(req.params.id ?? '');
    const input = FeedCommentInputSchema.parse(req.body);
    const { comment, parentReplyCount } = await addFeedComment(
      req.session!.sub,
      req.session!.displayName ?? '',
      id,
      input.body,
      input.parentId,
    );
    res.status(201).json({ ok: true, data: { comment, parentReplyCount } });
  }),
);

feedRouter.get(
  '/posts/:id/comments/:commentId/replies',
  asyncHandler(async (req, res) => {
    const id = FeedPostIdSchema.parse(req.params.id ?? '');
    const commentId = FeedPostIdSchema.parse(req.params.commentId ?? '');
    const replies = await listFeedCommentReplies(req.session!.sub, id, commentId);
    res.json({ ok: true, data: { replies } });
  }),
);

feedRouter.post(
  '/uploads',
  parseUpload,
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new ApiError(400, 'file_required', 'Attach an image or video as `file`');

    const type = file.mimetype.startsWith('video/') ? 'video' : 'image';
    const name = file.originalname || `${type} attachment`;
    if (!isCloudinaryConfigured()) {
      const uploadsRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'uploads', 'feed');
      mkdirSync(uploadsRoot, { recursive: true });
      const extension = extname(file.originalname || '').toLowerCase();
      const safeExtension = /^\.(jpe?g|png|webp|gif|avif|heic|heif|mp4|mov|webm|m4v|3gp)$/.test(extension)
        ? extension
        : type === 'video' ? '.mp4' : '.jpg';
      const filename = `${Date.now()}_${randomUUID().slice(0, 8)}${safeExtension}`;
      writeFileSync(join(uploadsRoot, filename), file.buffer);
      res.status(201).json({
        ok: true,
        data: {
          attachment: {
            type,
            url: `${req.protocol}://${req.get('host')}/uploads/feed/${filename}`,
            name,
            size: file.buffer.length,
          },
        },
      });
      return;
    }

    configureCloudinary();
    const uploaded = await new Promise<{ secure_url: string; bytes: number }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'ffx-axis/feed', resource_type: type === 'video' ? 'video' : 'image' },
        (error, result) => {
          if (error || !result) {
            reject(new ApiError(502, 'upload_failed', 'Feed media upload failed'));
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
          name,
          size: uploaded.bytes,
        },
      },
    });
  }),
);
