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
