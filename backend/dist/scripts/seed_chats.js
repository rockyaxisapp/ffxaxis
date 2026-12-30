/**
 * Seeds the Chats module:
 *   - chatSettings/global
 *   - one official group (globally pinned + featured) that new users auto-join
 *   - a welcome message inside the official group
 *
 * Safe to re-run. Uses the first two non-admin users for (optional) demo data.
 * Usage: node --env-file=.env node_modules/tsx/dist/cli.mjs src/scripts/seed_chats.ts
 */
import { FieldValue } from 'firebase-admin/firestore';
import { firestore } from '../lib/firebase.js';
import { adminAddMembers, adminBroadcastMessage, adminCreateGroup, getChatSettings, listMembers, updateChatSettings, } from '../services/chat_service.js';
async function main() {
    const db = firestore();
    // Settings
    const settings = await getChatSettings();
    if (!settings.updatedAt) {
        await updateChatSettings({
            messagingEnabled: true,
            callsEnabled: true,
            groupCallsEnabled: true,
        });
        console.log('chatSettings/global created');
    }
    // Find a real admin uid to own the official group (fall back to system).
    const usersSnap = await db.collection('users').limit(50).get();
    const adminUser = usersSnap.docs.find((d) => d.data().role === 'admin');
    const ownerId = adminUser?.id ?? 'system';
    // Official group
    const existing = await db.collection('groups').where('isOfficial', '==', true).limit(1).get();
    let conversationId = existing.docs[0]?.id ?? '';
    if (!conversationId) {
        const group = await adminCreateGroup(ownerId, {
            name: 'FFx Axis Official',
            description: 'Official FFx Axis announcements, updates and community chat.',
            pictureUrl: '',
            visibility: 'public',
            whoCanAddMembers: 'admins',
            whoCanEditInfo: 'admins',
            whoCanSendMessages: 'everyone',
            isOfficial: true,
            isGloballyPinned: true,
            pinPriority: 10,
            pinExpiresAt: null,
            isFeatured: true,
            autoJoinNewUsers: true,
            joinPolicy: 'open',
            adminIds: adminUser ? [adminUser.id] : [],
            memberIds: [],
        });
        conversationId = group.conversationId;
        console.log(`Official group created: ${conversationId}`);
        // Add some existing users as members so the group has life.
        const otherUsers = usersSnap.docs.filter((d) => d.id !== ownerId).slice(0, 10).map((d) => d.id);
        if (otherUsers.length > 0) {
            const added = await adminAddMembers(conversationId, otherUsers, 'member');
            console.log(`Added ${added.added} existing users to the official group`);
        }
        // Welcome message from the admin.
        await adminBroadcastMessage(ownerId, {
            groupIds: [conversationId],
            allOfficialGroups: false,
            text: 'Welcome to the official FFx Axis group! Use this space for community chat. Official notices stay in the Notice tab.',
            pinned: true,
            scheduledAt: null,
        });
        console.log('Welcome message sent');
    }
    else {
        console.log('Official group already exists — kept');
    }
    const members = conversationId ? await listMembers(conversationId) : [];
    console.log(`Done. Conversation ${conversationId}, members: ${members.length}`);
    void FieldValue;
}
main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
});
//# sourceMappingURL=seed_chats.js.map