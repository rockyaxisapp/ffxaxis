<<<<<<< HEAD
# FFx Axis

FFx Axis is a React Native app built with Expo, backed by an Express API using
the Firebase Admin SDK.

## Data and authentication architecture

- Email/password login, registration and password reset are handled by the
  backend with the Firebase Admin SDK; the app never calls Firebase client
  auth for those flows.
  - `POST /api/auth/register` creates the Firebase Auth user and Firestore
    profile in one atomic operation (rolling the Auth user back if the profile
    fails), then issues a session.
  - `POST /api/auth/login` verifies credentials server-side and issues a
    session.
  - `POST /api/auth/forgot-password` sends the reset email and returns the
    same response whether or not the address exists (no user enumeration).
- Google sign-in still uses the native Firebase client SDK for the Google
  credential exchange; the resulting Firebase ID token is exchanged at
  `POST /api/auth/session` for a backend session.
- Backend sessions are signed JWTs with a unique `jti` and a server-side
  `sessions/{jti}` record. `POST /api/auth/logout` deletes the record so the
  session is revoked immediately, not just after expiry.
- The app stores only the backend session (in secure storage) and performs all
  Firestore profile reads and writes through the API with the Admin SDK. It
  never imports the Firestore client SDK.
- Firestore security rules deny all client reads and writes. The Admin SDK
  accesses Firestore on the trusted backend and is not subject to those rules.

## Run locally

Start the backend in a terminal:

```powershell
cd backend
npm install
npm run dev
```

Then start the Expo app from the project root:

```powershell
npm install
npx expo run:android
```

The development app uses `http://10.0.2.2:8080` on the Android emulator and
`http://localhost:8080` on web/iOS simulator by default. For a physical device,
create `.env` from `.env.example` and set `EXPO_PUBLIC_API_URL` to the
development computer's LAN address. Restart Expo after changing environment
variables.

The backend requires `JWT_SECRET` and Firebase Admin credentials. For local
development, keep them in `backend/.env` and the ignored
`backend/service-account.json`; never put these server credentials in the app
or commit them.

## Android calls

Voice and video calls use LiveKit. Active calls continue while navigating in the
app and run in an Android foreground service with an ongoing call notification.
Leaving the app during a video call enters Android Picture-in-Picture; the
in-app call banner returns to the call from other screens. Screen sharing,
camera flip, and PiP are Android-specific.

The call service and PiP support are native modules, so changes to them require
a new Android development or production build; an Expo JavaScript update alone
cannot add this functionality to an already-installed app.

Android call notifications show the caller identity and provide Accept/Decline
actions. Chat notifications show the sender and message, with notification
actions for inline Reply and Like; while the app is open, messages appear in an
in-app card instead. These background actions require an installed Android
build with the notification task registered.

## Firebase setup

1. Enable Email/Password and Google providers in Firebase Authentication.
2. Create the Firestore database.
3. Deploy the deny-all rules from `backend/`:

   ```powershell
   firebase deploy --only firestore:rules --project rockyaxisapp-ff
   ```

4. Configure Android OAuth fingerprints and the Google Web client ID for native
   Google sign-in. Expo Go does not support the native Google Sign-In module;
   use an Android development build.
5. Deploy the composite Firestore indexes (required for fast feed, comment and
   search queries) from `backend/firestore.indexes.json`:

   ```powershell
   firebase deploy --only firestore:indexes --project rockyaxisapp-ff
   ```

6. Backfill existing `feedPosts` documents once so they get a category, post
   type, `isPrivate` flag, search tokens, and no legacy 24-hour expiry. The
   script only fills in or normalises fields, so it is safe to re-run:

   ```powershell
   cd backend
   node --env-file=.env node_modules/tsx/dist/cli.mjs src/scripts/backfill_feed_posts.ts
   ```

## Account deletion

- In-app: **App Settings → Account settings → Delete account** (email accounts re-enter
their password; Google accounts confirm a fresh Google sign-in). Calls `DELETE /api/me/account`.
- External web mechanism (Google Play requirement): the admin panel hosts a public
page at `/account-deletion` that calls `POST /api/auth/account-deletion-request`
with email + password. Publish that URL in the Play Store listing.
- Deletion is idempotent/retryable; it removes the Firebase Auth user, profile, team
membership (transferring leadership), match registrations, chat/feed/community data,
notifications, device tokens, private location and Cloudinary media, then revokes all sessions.
- Admins: Admin Console → **Users & Deletion** (`/users`) to search, inspect, delete and track status.

## App icon

The Android launcher icon and Expo icon are generated from `app-icon.jpeg` by
`scripts/generate_icons.ps1` (iOS/Expo `assets/icon.png`, Android legacy + round
mipmaps, adaptive foreground/background/monochrome). Re-run it and rebuild after
changing the source image.

## Production

Deploy the `backend/` service to Vercel or Render, configure its JWT and Firebase
Admin credentials as server-side environment variables, then set
`EXPO_PUBLIC_API_URL` to the deployed HTTPS API URL in the app build environment.
The backend does not need to run on Vercel/Render during local development.

## Checks

```powershell
npm run typecheck
npm run lint
cd backend
npm run typecheck
npm test
```
=======
# ffxaxis-backend
>>>>>>> b16e28a631a42a788fc301ad64e2239ebb64922f
