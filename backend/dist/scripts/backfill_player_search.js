/**
 * One-time backfill: builds the low-read `playerSearch` index for every
 * existing user profile. Safe to re-run (uses merge writes).
 *
 * Usage:
 *   node --env-file=.env node_modules/tsx/dist/cli.mjs src/scripts/backfill_player_search.ts
 */
import { firestore } from '../lib/firebase.js';
import { syncPlayerSearch } from '../services/player_search.js';
async function main() {
    const snapshot = await firestore().collection('users').limit(5000).get();
    let synced = 0;
    for (const doc of snapshot.docs) {
        const data = doc.data() ?? {};
        if (!data.username && !data.ign && !data.gameUid)
            continue;
        await syncPlayerSearch({
            uid: doc.id,
            username: String(data.username ?? ''),
            realName: String(data.realName ?? data.displayName ?? ''),
            ign: String(data.ign ?? ''),
            gameUid: String(data.gameUid ?? ''),
            gameLevel: String(data.gameLevel ?? ''),
            gameRegion: String(data.gameRegion ?? ''),
            avatar: String(data.profileImageUrl ?? data.photoUrl ?? ''),
            gender: String(data.gender ?? 'Prefer not to say'),
        });
        synced += 1;
    }
    console.log(`Backfilled playerSearch for ${synced} of ${snapshot.size} users.`);
}
main().catch((err) => {
    console.error('Backfill failed:', err);
    process.exit(1);
});
//# sourceMappingURL=backfill_player_search.js.map