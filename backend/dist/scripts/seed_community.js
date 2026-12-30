/**
 * Seeds the Community module:
 *   - communityCategories (the 9 required categories)
 *   - communitySettings/global
 *   - 2 sample announcements (1 pinned official notice, 1 featured update)
 *   - 1 sample approved creator (for the creator profile demo)
 *
 * Safe to re-run: skips anything that already exists.
 *
 * Usage: node --env-file=.env node_modules/tsx/dist/cli.mjs src/scripts/seed_community.ts
 */
import { FieldValue } from 'firebase-admin/firestore';
import { firestore } from '../lib/firebase.js';
import { DEFAULT_CATEGORIES, REACTION_TYPES } from '../schemas/community_schemas.js';
const CATEGORY_META = {
    'Official News': { color: '#1E90FF', icon: 'megaphone-outline', description: 'Official announcements from FFx Axis' },
    'Game Updates': { color: '#A855F7', icon: 'game-controller-outline', description: 'Free Fire patches and meta changes' },
    'App Updates': { color: '#00D1FF', icon: 'phone-portrait-outline', description: 'New FFx Axis features and releases' },
    Events: { color: '#FFB648', icon: 'calendar-outline', description: 'Events and community activities' },
    Tournaments: { color: '#FF8A3D', icon: 'trophy-outline', description: 'Tournament announcements and results' },
    'Store Updates': { color: '#2FE08C', icon: 'storefront-outline', description: 'New items in the Sensi & Regedit store' },
    Maintenance: { color: '#FF4D6A', icon: 'construct-outline', description: 'Scheduled maintenance windows' },
    'Important Notices': { color: '#FF4D6A', icon: 'alert-circle-outline', description: 'Important notices for all users' },
    'General Announcements': { color: '#8A97AD', icon: 'chatbubbles-outline', description: 'General community updates' },
};
function slug(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}
async function main() {
    const db = firestore();
    // Categories
    const catRef = db.collection('communityCategories');
    let createdCats = 0;
    for (let i = 0; i < DEFAULT_CATEGORIES.length; i += 1) {
        const name = DEFAULT_CATEGORIES[i];
        const id = slug(name);
        const ref = catRef.doc(id);
        const snap = await ref.get();
        if (snap.exists)
            continue;
        const meta = CATEGORY_META[name] ?? { color: '#1E90FF', icon: 'megaphone-outline', description: '' };
        await ref.set({
            name,
            description: meta.description,
            color: meta.color,
            icon: meta.icon,
            order: i,
            isActive: true,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
        });
        createdCats += 1;
    }
    console.log(`Categories: created ${createdCats}`);
    // Settings
    const settingsRef = db.collection('communitySettings').doc('global');
    const settingsSnap = await settingsRef.get();
    if (!settingsSnap.exists) {
        await settingsRef.set({
            commentsGloballyEnabled: true,
            reactionsGloballyEnabled: true,
            notificationsEnabled: true,
            allowedReactionTypes: [...REACTION_TYPES],
            commentRateLimitPerMinute: 6,
            updatedAt: FieldValue.serverTimestamp(),
        });
        console.log('Settings: created global');
    }
    // Sample announcements
    const messages = db.collection('communityMessages');
    const existing = await messages.limit(1).get();
    if (existing.empty) {
        const now = FieldValue.serverTimestamp();
        await messages.doc('welcome-to-ffx-axis').set({
            title: 'Welcome to FFx Axis — Official Notice',
            description: 'Welcome to the official FFx Axis community channel. Here you will find official news, game updates, app updates, events, tournaments, store updates and important notices.\n\nOnly admins and approved creators can publish announcements. Everyone can react and, when enabled, comment.',
            categoryId: 'official-news',
            categoryName: 'Official News',
            coverImage: '',
            media: [],
            externalLinks: [],
            actionButtons: [{ label: 'Open Sensi tab', url: 'ffxaxis://store', style: 'primary' }],
            downloadButtons: [],
            productLinks: [],
            authorId: 'system',
            authorName: 'FFx Axis Team',
            authorUsername: 'ffxaxis',
            authorRole: 'admin',
            authorAvatar: '',
            authorVerified: true,
            status: 'published',
            scheduledAt: null,
            isPinned: true,
            isFeatured: true,
            commentsEnabled: true,
            reactionsEnabled: true,
            views: 0,
            commentCount: 0,
            reactionCounts: Object.fromEntries(REACTION_TYPES.map((t) => [t, 0])),
            createdAt: now,
            publishedAt: now,
            updatedAt: now,
        });
        await messages.doc('sensi-module-now-live').set({
            title: 'FFx Sensi module is now live',
            description: 'The Sensi tab now detects your device, recommends DPI based on your RAM category and shows RAM-based sensitivity presets. The Sensi & Regedit store is also available with free and premium items.\n\nMore presets are added regularly by the FFx Axis team.',
            categoryId: 'app-updates',
            categoryName: 'App Updates',
            coverImage: '',
            media: [],
            externalLinks: [],
            actionButtons: [{ label: 'Open Sensi Store', url: 'ffxaxis://store', style: 'product' }],
            downloadButtons: [],
            productLinks: [],
            authorId: 'system',
            authorName: 'FFx Axis Team',
            authorUsername: 'ffxaxis',
            authorRole: 'admin',
            authorAvatar: '',
            authorVerified: true,
            status: 'published',
            scheduledAt: null,
            isPinned: false,
            isFeatured: true,
            commentsEnabled: true,
            reactionsEnabled: true,
            views: 0,
            commentCount: 0,
            reactionCounts: Object.fromEntries(REACTION_TYPES.map((t) => [t, 0])),
            createdAt: now,
            publishedAt: now,
            updatedAt: now,
        });
        console.log('Announcements: created 2 sample notices');
    }
    else {
        console.log('Announcements: already exist — kept');
    }
    // Sample approved creator
    const creators = db.collection('creators');
    const existingCreators = await creators.limit(1).get();
    if (existingCreators.empty) {
        const now = FieldValue.serverTimestamp();
        await creators.doc('creator-ffx-creator').set({
            uid: 'sample-creator-uid',
            email: 'creator@ffxaxis.example',
            displayName: 'FFx Creator',
            username: 'ffx_creator',
            bio: 'Official FFx Axis community creator — sensitivity tips, HUD layouts and tournaments.',
            avatarUrl: '',
            isVerified: true,
            canPublish: true,
            status: 'approved',
            featured: true,
            socials: {
                tiktok: 'https://www.tiktok.com/@ffxaxis',
                youtube: 'https://www.youtube.com/@ffxaxis',
                instagram: '',
                other: '',
            },
            media: [],
            actionButtons: [{ label: 'Follow on TikTok', url: 'https://www.tiktok.com/@ffxaxis', style: 'secondary' }],
            createdAt: now,
            updatedAt: now,
        });
        console.log('Creators: created sample approved creator');
    }
    else {
        console.log('Creators: already exist — kept');
    }
}
main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
});
//# sourceMappingURL=seed_community.js.map