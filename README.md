# FFx Axis

FFx Axis is a React Native app built with Expo, backed by an Express API using
the Firebase Admin SDK.

## Data and authentication architecture

- Firebase Auth in the app handles email/password and Google sign-in.
- The app exchanges the resulting Firebase ID token at `POST /api/auth/session`.
- The backend issues a short-lived API session and performs all Firestore
  profile reads and writes with the Admin SDK.
- The app does not import or call the Firestore client SDK.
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
