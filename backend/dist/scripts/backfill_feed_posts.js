/**
 * One-time backfill: brings every existing `feedPosts` document up to the new shape
 * (no 24-hour expiry, category, type, privacy flag, search tokens).
 *
 * Safe to re-run: only fills in / normalises fields, never deletes content.
 *
 * Usage: node --env-file=.env node_modules/tsx/dist/cli.mjs src/scripts/backfill_feed_posts.ts
 */
import { FieldValue } from 'firebase-admin/firestore';
import { firestore } from '../lib/firebase.js';
import { FeedAttachmentSchema } from '../schemas/feed_schemas.js';
import { buildFeedSearchTokens, derivePostType } from '../services/feed_service.js';
const POSTS = 'feedPosts';
const PAGE = 200;
async function main() {
    const db = firestore();
    let scanned = 0;
    let updated = 0;
    let lastId = null;
    for (;;) {
        let query = db.collection(POSTS).orderBy('__name__').limit(PAGE);
        if (lastId)
            query = query.startAfter(lastId);
        const snapshot = await query.get();
        if (snapshot.empty)
            break;
        for (const doc of snapshot.docs) {
            scanned += 1;
            const data = doc.data();
            const attachments = Array.isArray(data.attachments)
                ? data.attachments.flatMap((item) => {
                    const parsed = FeedAttachmentSchema.safeParse(item);
                    return parsed.success ? [parsed.data] : [];
                })
                : [];
            const title = typeof data.title === 'string' ? data.title : '';
            const description = typeof data.description === 'string' ? data.description : '';
            const category = typeof data.category === 'string' ? data.category : 'general';
            const patch = {};
            if (typeof data.category !== 'string' || !data.category)
                patch.category = category;
            if (typeof data.type !== 'string' || !data.type)
                patch.type = derivePostType(attachments);
            if (typeof data.isPrivate !== 'boolean')
                patch.isPrivate = false;
            if (!Array.isArray(data.searchTokens) || data.searchTokens.length === 0) {
                patch.searchTokens = buildFeedSearchTokens({ title, description, category });
            }
            // Posts no longer expire — drop the legacy 24-hour deadline.
            if (data.expiresAt !== undefined)
                patch.expiresAt = FieldValue.delete();
            if (Object.keys(patch).length > 0) {
                await doc.ref.update(patch);
                updated += 1;
            }
        }
        lastId = snapshot.docs[snapshot.docs.length - 1]?.id ?? null;
        if (snapshot.docs.length < PAGE)
            break;
    }
    console.log(`[backfill_feed_posts] scanned ${scanned} posts, updated ${updated}.`);
}
main().catch((error) => {
    console.error('[backfill_feed_posts] failed', error);
    process.exitCode = 1;
});
//# sourceMappingURL=backfill_feed_posts.js.map