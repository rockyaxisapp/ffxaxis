import { randomInt } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import { syncPlayerSearch } from './player_search.js';
const EMPTY_SOCIALS = {
    youtube: '',
    youtubeHandle: '',
    tiktok: '',
    tiktokHandle: '',
    facebook: '',
    facebookHandle: '',
    instagram: '',
    instagramHandle: '',
    twitter: '',
    discord: '',
};
function mapSocials(value) {
    const data = (value && typeof value === 'object' ? value : {});
    const str = (key) => String(data[key] ?? '');
    return {
        youtube: str('youtube'),
        youtubeHandle: str('youtubeHandle'),
        tiktok: str('tiktok'),
        tiktokHandle: str('tiktokHandle'),
        facebook: str('facebook'),
        facebookHandle: str('facebookHandle'),
        instagram: str('instagram'),
        instagramHandle: str('instagramHandle'),
        twitter: str('twitter'),
        discord: str('discord'),
    };
}
const USERS = 'users';
const USERNAMES = 'usernames';
export const PRIVATE_PLAYER_LOCATIONS = 'privatePlayerLocations';
function toIso(value) {
    if (value instanceof Timestamp)
        return value.toDate().toISOString();
    if (value instanceof Date)
        return value.toISOString();
    if (typeof value === 'string')
        return value;
    return null;
}
function mapProvider(value) {
    if (value === 'google' || value === 'google.com')
        return 'google';
    if (value === 'password')
        return 'password';
    return 'unknown';
}
function mapProfile(uid, data) {
    const realName = String(data.realName ?? data.displayName ?? '');
    const profileImageUrl = String(data.profileImageUrl ?? data.photoUrl ?? '');
    return {
        uid,
        email: String(data.email ?? ''),
        realName,
        displayName: realName,
        username: String(data.username ?? ''),
        ign: String(data.ign ?? ''),
        gameUid: String(data.gameUid ?? ''),
        gameRegion: String(data.gameRegion ?? ''),
        gameLevel: String(data.gameLevel ?? ''),
        gender: String(data.gender ?? 'Prefer not to say'),
        profileImageUrl,
        photoUrl: profileImageUrl,
        role: data.role === 'admin' || data.role === 'moderator' ? data.role : 'user',
        bio: String(data.bio ?? ''),
        country: String(data.country ?? ''),
        language: String(data.language ?? ''),
        address: String(data.address ?? ''),
        contactPhone: String(data.contactPhone ?? ''),
        contactEmail: String(data.contactEmail ?? ''),
        socials: mapSocials(data.socials),
        deviceName: String(data.deviceName ?? ''),
        provider: mapProvider(data.provider),
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
        isActive: data.isActive !== false,
        profileCompleted: data.profileCompleted === true,
    };
}
function userRef(uid) {
    return firestore().collection(USERS).doc(uid);
}
function privateLocationRef(uid) {
    return firestore().collection(PRIVATE_PLAYER_LOCATIONS).doc(uid);
}
export async function getPrivateLocationStatus(uid) {
    const snapshot = await privateLocationRef(uid).get();
    if (!snapshot.exists) {
        return { enabled: false, accuracyMeters: null, updatedAt: null };
    }
    const data = snapshot.data() ?? {};
    return {
        enabled: true,
        accuracyMeters: typeof data.accuracyMeters === 'number' ? data.accuracyMeters : null,
        updatedAt: toIso(data.updatedAt),
    };
}
export async function savePrivatePlayerLocation(uid, location) {
    await privateLocationRef(uid).set({
        ...location,
        updatedAt: FieldValue.serverTimestamp(),
    });
    return getPrivateLocationStatus(uid);
}
export async function removePrivatePlayerLocation(uid) {
    await privateLocationRef(uid).delete();
}
function usernameRef(username) {
    return firestore().collection(USERNAMES).doc(username.trim().toLowerCase());
}
function usernameTaken() {
    return new ApiError(409, 'username_taken', 'That username is already taken');
}
export async function getUserProfile(uid) {
    const snapshot = await userRef(uid).get();
    if (!snapshot.exists)
        return null;
    return mapProfile(uid, snapshot.data() ?? {});
}
/**
 * Retained for the legacy backend auth endpoints. New app flows exchange a
 * Firebase token for a backend session and explicitly complete their profile.
 */
export async function ensureUserProfile(params) {
    const ref = userRef(params.uid);
    const snapshot = await ref.get();
    const existing = snapshot.data();
    const incomingProvider = mapProvider(params.provider);
    if (!snapshot.exists) {
        const now = FieldValue.serverTimestamp();
        await firestore().runTransaction(async (transaction) => {
            const current = await transaction.get(ref);
            if (current.exists)
                return;
            transaction.create(ref, {
                uid: params.uid,
                email: params.email ?? '',
                realName: params.displayName ?? '',
                displayName: params.displayName ?? '',
                username: '',
                ign: '',
                gameUid: '',
                gameRegion: '',
                profileImageUrl: params.photoUrl ?? '',
                photoUrl: params.photoUrl ?? '',
                provider: incomingProvider,
                role: 'user',
                bio: '',
                gender: 'Prefer not to say',
                createdAt: now,
                updatedAt: now,
                isActive: true,
                profileCompleted: false,
            });
        });
    }
    else {
        const updates = {};
        if (params.email && existing?.email !== params.email)
            updates.email = params.email;
        if (params.displayName && existing?.realName !== params.displayName) {
            updates.realName = params.displayName;
            updates.displayName = params.displayName;
        }
        if (params.photoUrl && existing?.profileImageUrl !== params.photoUrl) {
            updates.profileImageUrl = params.photoUrl;
            updates.photoUrl = params.photoUrl;
        }
        if (incomingProvider !== 'unknown' && existing?.provider !== incomingProvider) {
            updates.provider = incomingProvider;
        }
        if (Object.keys(updates).length > 0) {
            updates.updatedAt = FieldValue.serverTimestamp();
            await ref.set(updates, { merge: true });
        }
    }
    const profile = await getUserProfile(params.uid);
    if (!profile)
        throw new Error('User profile could not be loaded after creation');
    return profile;
}
export async function isUsernameAvailable(username) {
    const snapshot = await usernameRef(username).get();
    return !snapshot.exists;
}
export async function createUserProfile(uid, email, input) {
    const normalizedUsername = input.username.trim().toLowerCase();
    const profileRef = userRef(uid);
    const nameRef = usernameRef(normalizedUsername);
    const db = firestore();
    await db.runTransaction(async (transaction) => {
        const [profileSnapshot, usernameSnapshot] = await Promise.all([
            transaction.get(profileRef),
            transaction.get(nameRef),
        ]);
        const current = profileSnapshot.data();
        if (usernameSnapshot.exists && usernameSnapshot.data()?.uid !== uid) {
            throw usernameTaken();
        }
        if (profileSnapshot.exists && current?.profileCompleted === true) {
            if (String(current.username ?? '').toLowerCase() !== normalizedUsername) {
                throw new ApiError(409, 'profile_already_completed', 'This profile is already complete');
            }
            return;
        }
        const now = FieldValue.serverTimestamp();
        transaction.set(nameRef, {
            uid,
            username: normalizedUsername,
            createdAt: current?.username === normalizedUsername
                ? current.createdAt ?? now
                : now,
        }, { merge: true });
        transaction.set(profileRef, {
            uid,
            email,
            realName: input.realName,
            displayName: input.realName,
            username: normalizedUsername,
            ign: input.ign,
            gameUid: input.gameUid,
            gameRegion: input.gameRegion,
            gameLevel: input.gameLevel ?? '',
            gender: current?.gender ?? 'Prefer not to say',
            profileImageUrl: input.profileImageUrl,
            photoUrl: input.profileImageUrl,
            role: current?.role ?? 'user',
            bio: String(current?.bio ?? ''),
            provider: current?.provider ?? 'unknown',
            createdAt: current?.createdAt ?? now,
            updatedAt: now,
            isActive: current?.isActive !== false,
            profileCompleted: true,
        }, { merge: true });
    });
    const profile = await getUserProfile(uid);
    if (!profile)
        throw new Error('User profile could not be loaded after registration');
    await syncPlayerSearch({
        uid,
        username: profile.username,
        realName: profile.realName,
        ign: profile.ign,
        gameUid: profile.gameUid,
        gameLevel: profile.gameLevel,
        gameRegion: profile.gameRegion,
        avatar: profile.profileImageUrl,
        gender: profile.gender,
    });
    return profile;
}
export async function createIncompleteProfile(uid, email) {
    const ref = userRef(uid);
    await firestore().runTransaction(async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (snapshot.exists)
            return;
        const now = FieldValue.serverTimestamp();
        transaction.create(ref, {
            uid,
            email,
            realName: '',
            displayName: '',
            username: '',
            ign: '',
            gameUid: '',
            gameRegion: '',
            profileImageUrl: '',
            photoUrl: '',
            role: 'user',
            bio: '',
            gender: 'Prefer not to say',
            provider: 'unknown',
            createdAt: now,
            updatedAt: now,
            isActive: true,
            profileCompleted: false,
        });
    });
    const profile = await getUserProfile(uid);
    if (!profile)
        throw new Error('Incomplete profile could not be loaded after creation');
    return profile;
}
function usernameBase(displayName, email) {
    const raw = (displayName || email.split('@')[0] || 'player')
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '');
    const prefixed = /^[a-z]/.test(raw) ? raw : `player${raw}`;
    const padded = prefixed.length >= 4 ? prefixed : `${prefixed}player`;
    return padded.slice(0, 20);
}
export async function createGoogleUserProfile(params) {
    const existing = await getUserProfile(params.uid);
    if (existing)
        return existing;
    const base = usernameBase(params.displayName, params.email);
    const profileRef = userRef(params.uid);
    const db = firestore();
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const suffix = attempt === 0 ? '' : String(randomInt(1000, 10000));
        const candidate = `${base.slice(0, 20 - suffix.length)}${suffix}`;
        const nameRef = usernameRef(candidate);
        try {
            await db.runTransaction(async (transaction) => {
                const [profileSnapshot, usernameSnapshot] = await Promise.all([
                    transaction.get(profileRef),
                    transaction.get(nameRef),
                ]);
                if (profileSnapshot.exists)
                    return;
                if (usernameSnapshot.exists)
                    throw usernameTaken();
                const now = FieldValue.serverTimestamp();
                transaction.create(nameRef, {
                    uid: params.uid,
                    username: candidate,
                    createdAt: now,
                });
                transaction.create(profileRef, {
                    uid: params.uid,
                    email: params.email,
                    realName: params.displayName,
                    displayName: params.displayName,
                    username: candidate,
                    ign: '',
                    gameUid: '',
                    gameRegion: '',
                    profileImageUrl: params.photoUrl,
                    photoUrl: params.photoUrl,
                    role: 'user',
                    bio: '',
                    gender: 'Prefer not to say',
                    provider: 'google',
                    createdAt: now,
                    updatedAt: now,
                    isActive: true,
                    profileCompleted: true,
                });
            });
            const profile = await getUserProfile(params.uid);
            if (!profile)
                throw new Error('Google profile could not be loaded after creation');
            await syncPlayerSearch({
                uid: params.uid,
                username: profile.username,
                realName: profile.realName,
                ign: profile.ign,
                gameUid: profile.gameUid,
                gameLevel: profile.gameLevel,
                gameRegion: profile.gameRegion,
                avatar: profile.profileImageUrl,
                gender: profile.gender,
            });
            return profile;
        }
        catch (err) {
            if (!(err instanceof ApiError) || err.code !== 'username_taken')
                throw err;
        }
    }
    throw new ApiError(503, 'username_generation_failed', 'Could not reserve a username. Try again.');
}
export async function updateUserProfile(uid, updates) {
    const ref = userRef(uid);
    const snapshot = await ref.get();
    if (!snapshot.exists)
        return null;
    const current = snapshot.data() ?? {};
    const patch = { updatedAt: FieldValue.serverTimestamp() };
    if (updates.displayName !== undefined) {
        patch.realName = updates.displayName;
        patch.displayName = updates.displayName;
    }
    if (updates.realName !== undefined) {
        patch.realName = updates.realName;
        patch.displayName = updates.realName;
    }
    if (updates.email !== undefined)
        patch.email = updates.email;
    if (updates.ign !== undefined)
        patch.ign = updates.ign;
    if (updates.gameUid !== undefined)
        patch.gameUid = updates.gameUid;
    if (updates.gameRegion !== undefined)
        patch.gameRegion = updates.gameRegion;
    if (updates.gameLevel !== undefined)
        patch.gameLevel = updates.gameLevel;
    if (updates.gender !== undefined)
        patch.gender = updates.gender;
    if (updates.country !== undefined)
        patch.country = updates.country;
    if (updates.language !== undefined)
        patch.language = updates.language;
    if (updates.bio !== undefined)
        patch.bio = updates.bio;
    if (updates.address !== undefined)
        patch.address = updates.address;
    if (updates.contactPhone !== undefined)
        patch.contactPhone = updates.contactPhone;
    if (updates.contactEmail !== undefined)
        patch.contactEmail = updates.contactEmail;
    if (updates.deviceName !== undefined)
        patch.deviceName = updates.deviceName;
    if (updates.profileImageUrl !== undefined) {
        patch.profileImageUrl = updates.profileImageUrl;
        patch.photoUrl = updates.profileImageUrl;
    }
    if (updates.socials !== undefined) {
        patch.socials = { ...EMPTY_SOCIALS, ...(current.socials ?? {}), ...updates.socials };
    }
    // Username change: reserve the new name transactionally and release the old one.
    if (updates.username !== undefined) {
        const nextUsername = updates.username.trim().toLowerCase();
        const prevUsername = String(current.username ?? '').trim().toLowerCase();
        if (nextUsername !== prevUsername) {
            const newRef = usernameRef(nextUsername);
            const oldRef = prevUsername ? usernameRef(prevUsername) : null;
            const db = firestore();
            await db.runTransaction(async (transaction) => {
                const nextSnap = await transaction.get(newRef);
                if (nextSnap.exists && nextSnap.data()?.uid !== uid) {
                    throw new ApiError(409, 'username_taken', 'That username is already taken');
                }
                transaction.set(newRef, { uid, username: nextUsername, createdAt: FieldValue.serverTimestamp() });
                if (oldRef && prevUsername !== nextUsername) {
                    const oldSnap = await transaction.get(oldRef);
                    if (oldSnap.exists && oldSnap.data()?.uid === uid)
                        transaction.delete(oldRef);
                }
                transaction.update(ref, { ...patch, username: nextUsername });
            });
            const updated = await getUserProfile(uid);
            if (updated) {
                await syncPlayerSearch({
                    uid,
                    username: updated.username,
                    realName: updated.realName,
                    ign: updated.ign,
                    gameUid: updated.gameUid,
                    gameLevel: updated.gameLevel,
                    gameRegion: updated.gameRegion,
                    avatar: updated.profileImageUrl,
                    gender: updated.gender,
                });
            }
            return updated;
        }
    }
    await ref.update(patch);
    const updated = await getUserProfile(uid);
    if (updated) {
        await syncPlayerSearch({
            uid,
            username: updated.username,
            realName: updated.realName,
            ign: updated.ign,
            gameUid: updated.gameUid,
            gameLevel: updated.gameLevel,
            gameRegion: updated.gameRegion,
            avatar: updated.profileImageUrl,
            gender: updated.gender,
        });
    }
    return updated;
}
export async function addDeviceToken(uid, token) {
    const ref = userRef(uid);
    const snapshot = await ref.get();
    if (!snapshot.exists) {
        throw new ApiError(404, 'user_not_found', 'User profile does not exist');
    }
    await ref.update({
        fcmTokens: FieldValue.arrayUnion(token),
        updatedAt: FieldValue.serverTimestamp(),
    });
}
//# sourceMappingURL=user_service.js.map