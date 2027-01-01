import { firestore } from '../lib/firebase.js';
import { listAnnouncements } from './community_service.js';
import { listProducts } from './sensi_service.js';
import { listFeedPosts } from './feed_service.js';
import { listMatchCategories, listPublicMatches } from './match_service.js';

/**
 * Aggregated Home feed for the mobile app — reuses existing services only,
 * no new data sources. Never throws: each block degrades to empty/null.
 */
export async function getHomeFeed(uid: string): Promise<{
  latestAnnouncement: { id: string; title: string; body: string; imageUrl: string; createdAt: string | null } | null;
  freeSensi: { id: string; title: string; description: string; coverImageUrl: string; price: number; downloadUrl: string } | null;
  trendingPosts: { id: string; content: string; authorName: string; authorAvatar: string; likeCount: number; commentCount: number; createdAt: string | null }[];
  nepalBestTeams: { id: string; name: string; teamIdCode: string; ranking: number | null; leaderName: string; leaderAvatar: string; memberCount: number }[];
}> {
  const db = firestore();

  // Most-liked posts — top 3 (community feed, public posts). Loaded first so
  // announcement de-duplication can reference them by id.
  let trendingPosts: Awaited<ReturnType<typeof getHomeFeed>>['trendingPosts'] = [];
  try {
    const page = await listFeedPosts(uid, { limit: 30 } as unknown as Parameters<typeof listFeedPosts>[1]);
    const posts = (page.items ?? [])
      .filter((p) => !p.isPrivate)
      .slice()
      .sort((a, b) => (b.likeCount ?? 0) - (a.likeCount ?? 0))
      .slice(0, 3)
      .map((p) => ({
        id: p.id,
        content: String(p.title || p.description || '').slice(0, 240),
        authorName: p.authorName || 'Player',
        authorAvatar: p.authorAvatarUrl || '',
        likeCount: p.likeCount ?? 0,
        commentCount: p.commentCount ?? 0,
        createdAt: p.createdAt ?? null,
      }));
    trendingPosts = posts;
  } catch {
    // ignore
  }

  // Latest published announcement — de-duplicated by reliable identifiers.
  // If an announcement is already represented by a featured/trending post (same
  // post id as the announcement's linkedFeaturePostId, or same id), skip it and
  // take the next one. Titles are never used for matching.
  let latestAnnouncement: Awaited<ReturnType<typeof getHomeFeed>>['latestAnnouncement'] = null;
  try {
    const trendingIds = new Set(trendingPosts.map((p) => p.id));
    const res = await listAnnouncements({ limit: 6 });
    const candidate = res.announcements.find(
      (a) => !trendingIds.has(a.id) && !(a.linkedFeaturePostId && trendingIds.has(a.linkedFeaturePostId)),
    );
    if (candidate) {
      latestAnnouncement = {
        id: candidate.id,
        title: candidate.title,
        body: candidate.description,
        imageUrl: candidate.coverImage || candidate.media?.[0]?.url || '',
        createdAt: candidate.publishedAt ?? candidate.createdAt,
      };
    }
  } catch {
    // ignore
  }

  // Latest free sensi product.
  let freeSensi: Awaited<ReturnType<typeof getHomeFeed>>['freeSensi'] = null;
  try {
    const products = await listProducts(false);
    const free = products.find((p) => p.tier === 'free' && p.isPublished) ?? products.find((p) => p.tier === 'free');
    if (free) {
      freeSensi = { id: free.id, title: free.title, description: free.description, coverImageUrl: free.coverImageUrl, price: free.price, downloadUrl: free.downloadUrl };
    }
  } catch {
    // ignore
  }

  // Nepal Best leaderboard — top 6 teams in the Nepal Best section (from Team System).
  // Public data → shared cache (Redis-backed) so repeated Home opens don't re-read.
  let nepalBestTeams: Awaited<ReturnType<typeof getHomeFeed>>['nepalBestTeams'] = [];
  try {
    const { TTL, cached } = await import('../lib/cache.js');
    nepalBestTeams = await cached('leaderboard:nepal-best', { ttl: TTL.LEADERBOARD }, async () => {
      const snap = await db
        .collection('esportsTeams')
        .where('categoryId', '==', 'nepal-best')
        .get();
      const docs = snap.docs
        .filter((d) => d.data().status === 'active')
        .sort((a, b) => Number(a.data().ranking ?? 9999) - Number(b.data().ranking ?? 9999))
        .slice(0, 6);
      const leaderUids = Array.from(new Set(docs.map((d) => String(d.data().leaderUid ?? '')).filter(Boolean)));
      const profiles = leaderUids.length
        ? await db.getAll(...leaderUids.map((u) => db.collection('users').doc(u))).catch(() => [])
        : [];
      const profileByUid = new Map(profiles.map((p) => [p.id, p.data() ?? {}]));
      const memberCounts = await Promise.all(
        docs.map((d) => db.collection('esportsTeamMembers').where('teamId', '==', d.id).get().then((s) => s.docs.filter((m) => m.data().status === 'active').length).catch(() => 0)),
      );
      return docs.map((d, i) => {
        const t = d.data();
        const leaderUid = String(t.leaderUid ?? '');
        const leader = profileByUid.get(leaderUid) ?? {};
        return {
          id: d.id,
          name: String(t.name ?? ''),
          teamIdCode: String(t.teamIdCode ?? ''),
          ranking: typeof t.ranking === 'number' ? t.ranking : null,
          leaderName: String(leader.username ?? ''),
          leaderAvatar: String(leader.profileImageUrl ?? leader.photoUrl ?? ''),
          memberCount: memberCounts[i] ?? 0,
        };
      });
    });
  } catch {
    // ignore
  }

  // Ensure match categories are seeded (so the first home load never errors).
  void listMatchCategories(false).catch(() => undefined);
  void listPublicMatches({ limit: 1 }).catch(() => undefined);

  return { latestAnnouncement, freeSensi, trendingPosts, nepalBestTeams };
}