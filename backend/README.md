# FFx Axis backend

Express API for the FFx Axis React Native app. All Firestore data access runs
here through the Firebase Admin SDK; the app uses Firebase Auth only for
identity and never reads or writes Firestore directly.

## Request flow

1. The app signs in with Firebase Auth and obtains a Firebase ID token.
2. `POST /api/auth/session` verifies that token and returns a short-lived API
   session JWT.
3. The app calls the API with `Authorization: Bearer <session JWT>`.
4. Authenticated routes derive the user ID from the verified session, validate
   input, and access Firestore through the Admin SDK.
5. Firestore client security rules deny all reads and writes. Admin SDK access
   is server-only and bypasses those rules.

Passwords are handled by Firebase Auth and are not sent to the data API.
Service-account credentials and `JWT_SECRET` must remain server-side.

## API

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/` | Public | Root status JSON (`app: FFx Axis`, `status: running`) |
| GET | `/health`, `/api/health` | Public | Health check |
| POST | `/api/auth/register` | Public, rate limited | Create Auth user + profile atomically, issue session |
| POST | `/api/auth/login` | Public, rate limited | Verify credentials server-side, issue session |
| POST | `/api/auth/forgot-password` | Public, rate limited | Send reset email (same response for unknown emails) |
| POST | `/api/auth/session` | Firebase ID token | Exchange identity token (Google) for API session |
| POST | `/api/auth/incomplete` | Session | Create an incomplete profile for recovery |
| POST | `/api/auth/logout` | Session | Revoke the caller's session server-side |
| GET | `/api/usernames/:username/availability` | Public, rate limited | Registration username pre-check |
| GET | `/api/me` | Session | Read the caller's profile |
| POST | `/api/me/register` | Session | Create profile and reserve username atomically |
| POST | `/api/me/google-profile` | Google session | Create a profile and generate a unique username |
| PATCH | `/api/me` | Session | Update allow-listed profile fields |
| POST | `/api/me/device-token` | Session | Add a push token to the caller's profile |

### Sensi module (`/api/sensi`, `/api/admin`)

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/sensi/catalog` | Session | RAM categories, settings, store products |
| POST | `/api/sensi/recommendation` | Session | Device recommendation (DPI + sensitivity) for reported device info |
| GET | `/api/sensi/products[/:id]` | Session | Published store products / detail |
| GET/POST/PATCH/DELETE | `/api/admin/ram-categories[/:ramCategory]` | Admin | Manage RAM categories + DPI |
| GET/PUT/DELETE | `/api/admin/device-overrides[/:deviceKey]` | Admin | Device-specific overrides |
| GET/POST/PATCH/DELETE | `/api/admin/products[/:id]` | Admin | Manage store products |
| POST | `/api/admin/uploads/image` | Admin | Upload image to Cloudinary |
| GET/PATCH | `/api/admin/settings` | Admin | App settings (sensitivity range, announcement) |
| GET | `/api/admin/overview`, `/api/admin/activity` | Admin | Dashboard stats + audit log |

### Community / Notice module (`/api/community`, `/api/admin/community`)

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/community/announcements` | Session | Published notices (category, search, paging; includes categories + settings) |
| GET | `/api/community/announcements/:id` | Session | Notice detail + my reaction + first comments page |
| POST/PATCH/DELETE | `/api/community/announcements[/:id]` | Admin or approved creator | Publish / edit / delete notices (normal users 403) |
| GET | `/api/community/categories` | Session | Active categories |
| GET | `/api/community/creators[/:id]` | Session | Approved creator profiles / profile + their notices |
| POST | `/api/community/creators/apply` | Session | Apply for a creator profile (admin approval required) |
| GET/POST | `/api/community/announcements/:id/comments` | Session | List (paged) / add comments |
| GET | `/api/community/comments/:id/replies` | Session | Replies for a comment |
| PATCH/DELETE | `/api/community/comments/:id` | Owner (or admin) | Edit / delete own comment |
| POST | `/api/community/comments/:id/like` | Session | Toggle comment like (one per user) |
| POST | `/api/community/comments/:id/report` | Session | Report a comment (one per user) |
| POST | `/api/community/announcements/:id/reaction` | Session | Set / change / remove my reaction (one per user) |
| GET/PATCH | `/api/community/notification-preferences` | Session | Read / update notification preferences |
| POST/DELETE | `/api/community/device-token` | Session | Register / remove FCM device token |
| GET | `/api/admin/community/overview` | Admin | Community analytics |
| GET/POST/PATCH/DELETE | `/api/admin/community/announcements[/:id]` | Admin | Announcement management (draft, schedule, publish, pin, feature) |
| GET/POST/PATCH/DELETE | `/api/admin/community/categories[/:id]` | Admin | Category management |
| GET | `/api/admin/community/comments`, `/reports` | Admin | Moderation lists |
| POST | `/api/admin/community/comments/:id/hide` | Admin | Hide / restore a comment |
| DELETE | `/api/admin/community/comments/:id` | Admin | Delete a comment + replies |
| POST | `/api/admin/community/reports/:id/resolve` | Admin | Resolve / dismiss a report |
| POST | `/api/admin/community/users/:uid/comment-restriction` | Admin | Block / temporary / permanent restriction |
| GET/POST/PATCH/DELETE | `/api/admin/community/creators[...]` | Admin | Creator management (approve, reject, verify, revoke, publishing) |
| GET/PATCH | `/api/admin/community/settings` | Admin | Global comments/reactions/notifications toggles + allowed reaction types |
| GET | `/api/admin/community/reactions` | Admin | Reaction statistics per announcement |
| GET/POST/DELETE | `/api/admin/community/notifications[...]` | Admin | Send / list / delete notifications, templates |
| POST | `/api/admin/community/notifications/deliver-due` | Admin | Deliver due scheduled notifications |
| GET | `/api/admin/community/activity` | Admin | Moderation audit log |

Community data lives in `communityMessages`, `communityCategories`, `comments`,
`commentLikes`, `reactions`, `commentReports`, `creators`, `communityNotifications`,
`communityNotificationTemplates`, `notificationPreferences`, `communityModeration`,
`communitySettings` and `adminActivityLogs`. Firestore client rules deny all
reads and writes; every mutation is authorised on the backend.

### Chats & calls module (`/api/chats`, `/api/calls`, `/api/admin/chats`, `ws://…/ws/chat`)

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/chats/conversations` | Session | Conversation list (pinned, global pins, featured, recent) + presence |
| POST | `/api/chats/conversations/private` | Session | Get or create a private conversation (block/privacy checked) |
| POST | `/api/chats/conversations/group` | Session | Create a group conversation |
| GET | `/api/chats/groups/official` | Session | Official groups (globally pinned / featured) |
| GET | `/api/chats/users/search?q=` | Session | Search players to message |
| GET/POST | `/api/chats/conversations/:id/messages` | Member | Cursor-paginated history / send message |
| PATCH/DELETE | `/api/chats/conversations/:id/messages/:mid` | Owner | Edit (60 min) / delete for me or everyone (30 min) |
| POST | `…/messages/:mid/reaction`, `/forward` | Member | React (one per user) / forward |
| POST | `/api/chats/conversations/:id/read` | Member | Mark read + read receipt |
| PATCH | `…/conversations/:id/pin`, `/mute` | Member | Personal pin / mute |
| GET/PATCH | `/api/chats/conversations/:id/group` | Member | Group info + members / edit (permission-checked) |
| POST/DELETE | `…/group/members[/:uid]` | Group admin | Add / remove members |
| POST | `…/group/members/:uid/role`, `/transfer-ownership` | Owner | Admin role / ownership transfer |
| POST/DELETE | `…/group/join`, `/leave`, `DELETE …/group` | Member/Owner | Join, leave, delete group |
| GET/PATCH | `/api/chats/privacy` | Session | Privacy: online, last seen, read receipts, who can message/call |
| GET/POST/DELETE | `/api/chats/blocks[/:uid]` | Session | Block / unblock |
| POST/GET | `/api/chats/reports` | Session | Report user/message/group; list my reports |
| GET/PATCH | `/api/chats/notification-preferences` | Session | Chat notification prefs |
| POST | `/api/calls`, `/api/calls/:id/token`, `/api/calls/:id/action` | Participant | Start call / LiveKit token / accept-reject-end |
| GET | `/api/calls` | Session | Call history |
| GET | `/api/admin/chats/overview`, `/reports`, `/settings`, `/activity` | Admin | Stats, reports, limits, audit |
| PATCH | `/api/admin/chats/reports/:id` | Admin | Resolve / dismiss / reopen a report |
| POST | `/api/admin/chats/users/:uid/restriction` | Admin | Suspend / restrict messaging |
| GET/POST/PATCH | `/api/admin/chats/groups[/:id]` | Admin | Official group management |
| POST | `/api/admin/chats/groups/:id/members[/all-users]` | Admin | Add selected / all eligible users (batched) |
| POST | `/api/admin/chats/groups/broadcast` | Admin | Official group announcement (deduplicated, schedulable) |

Real-time gateway: `ws://<host>/ws/chat?token=<session JWT>` (rooms, typing,
presence, read receipts, calls). Calls use **LiveKit** (SFU + TURN); the backend
issues short-lived tokens (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`)
and the mobile app never sees the secret. Chat data lives in `conversations`,
`messages`, `conversationMembers`, `groups`, `callSessions`, `userPresence`,
`userPrivacySettings`, `blockedUsers`, `userReports`, `chatNotifications`,
`notificationPreferences`, `chatSettings` and `chatModeration`.

**Privacy rule**: admins cannot browse private conversations. Moderation sees
only the snapshot of a reported message, and every moderation action is written
to `adminActivityLogs`.

The request body never selects a user ID. Profile routes always use the
authenticated session subject. Username uniqueness is enforced transactionally
on the server; the public availability endpoint is only a UI pre-check.

Sessions are JWTs with a `jti` claim backed by a `sessions/{jti}` Firestore
record; `requireSession` rejects tokens whose record is missing or expired, so
logout revokes access immediately.

## Local development

Requirements: Node.js 20 or newer, Firebase Admin credentials, and a
`JWT_SECRET` of at least 32 characters.

```powershell
cd backend
npm install
npm run dev
```

For local Admin SDK credentials, use the ignored
`backend/service-account.json`, or set `FIREBASE_SERVICE_ACCOUNT_JSON` in
`backend/.env`. Never commit or expose the service-account key.

Start the Expo app separately from the project root. Android emulator requests
use `http://10.0.2.2:8080` by default. For a physical device, set
`EXPO_PUBLIC_API_URL` in the app's environment to the computer's LAN address.

## Deploy Firestore rules

From this directory, deploy the deny-all client rules:

```powershell
firebase deploy --only firestore:rules --project rockyaxisapp-ff
```

The Admin SDK is unaffected by Firestore security rules. Keep all credentials
and Admin SDK operations on the backend.

## Deploy the API

### Vercel

Vercel detects the Express app (its detector scans `app|index|server` at the
project root and under `src/`) and runs the whole app as one Vercel Function
(no rewrites needed). Root directory must be `backend`.

**Entry points:** Vercel's detector picks `src/app.ts` (it scans `app|index|server`
under `src/` first). `src/app.ts` therefore exposes a default request-handler
export (`export default vercelHandler`) in addition to the named `createApp()`
used by tests and `src/index.ts`.

> **Do NOT create an `api/` folder in this project.** Vercel reserves `/api/*` for
> filesystem functions in `api/`, which conflicts with the framework-detected
> Express app and makes every `/api/*` request return Vercel's platform
> `404 NOT_FOUND` while non-`/api` paths still reach Express. With no `api/`
> folder, the single detected Express app (`src/app.ts`) serves **all** paths,
> including `/api/*`. If the build fails with
> `The default export must be a function or server`, check that `src/app.ts`
> still has a default export.

1. Import the repository and set the Vercel root directory to `backend`.
2. Add every variable from `backend/.env.example` in Project → Settings →
   Environment Variables. At minimum:
   - `JWT_SECRET` (random, 32+ characters)
   - `JWT_EXPIRES_IN=7d`
   - `FIREBASE_SERVICE_ACCOUNT_JSON` — the full service-account JSON as a
     **single line** (the raw file already has escaped `\n` in `private_key`)
   - `FIREBASE_PROJECT_ID=rockyaxisapp-ff`
   - `FIREBASE_WEB_API_KEY`
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
     (required on Vercel; the local `uploads/` fallback is not writable in a
     serverless function)
   - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
   - `CORS_ORIGINS=*`, `RATE_LIMIT_MAX=300`, `AUTH_RATE_LIMIT_MAX=30`
3. `.env.vercel` (gitignored) is a ready-to-paste copy of all of the above.
4. Deploy and set the app build's `EXPO_PUBLIC_API_URL` to the HTTPS API URL
   (`https://ffxaxis-backend.vercel.app`).
5. If the build fails with TS2349 on `helmet`/`express-rate-limit`, the
   namespace-import fix in `src/lib/rate_limit.ts` is what makes the type
   resolution portable across Vercel builds.
   Note: the WebSocket chat gateway (`src/realtime/chat_gateway.ts`) is started
   by `src/index.ts` and does **not** run on Vercel serverless functions — use
   Render (below) if you need realtime WebSocket chat.

### Render

1. Create a Blueprint from the repository; Render uses `render.yaml`.
2. Set `FIREBASE_SERVICE_ACCOUNT_JSON` in the service environment.
3. Deploy and set the app build's `EXPO_PUBLIC_API_URL` to the HTTPS service URL.

`JWT_SECRET` is generated by the Render blueprint. Avoid wildcard CORS origins
if the API is used by a browser client; CORS is not an authorization mechanism.

## Checks

```powershell
npm run typecheck
npm test
```
