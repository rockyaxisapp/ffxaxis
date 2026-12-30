import { getEnv } from './env.js';
/**
 * Returns true when Cloudinary credentials are present. When false, chat media
 * uploads fall back to local storage (`backend/uploads/chat`) for development.
 */
export function isCloudinaryConfigured() {
    const env = getEnv();
    if (env.CLOUDINARY_URL && env.CLOUDINARY_URL.trim().length > 0)
        return true;
    return Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
}
//# sourceMappingURL=media.js.map