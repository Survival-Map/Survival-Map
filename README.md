# PROJECT: SURVIVAL MAP V2.0

A mobile-first Firebase + Leaflet location-sharing web app.

## Included
- Email/password and Google sign-in
- Friends via username requests and acceptance
- Explicit location sharing switch
- Exact location visible only to accepted friends (when sharing mode is Friends or Both)
- Public opt-in location uses grid-cell indexes only (~1.1 km north-south cells); no public raw GPS coordinates are stored
- Block and report controls
- Local-only movement trail, pause, clear, GPX export
- Street, satellite and hybrid map layers

## Important privacy and technical notes
- Location sharing defaults to OFF. The user must sign in and press Start sharing.
- Public location is intentionally approximate. The database stores integer grid-cell indexes, not public latitude/longitude.
- Exact friend locations are protected by Firestore Rules and require an accepted friendship, active sharing, and no block in either direction.
- The trail stays in browser localStorage and is not uploaded.
- Reports are submitted to Firestore but there is no moderation dashboard in this starter.
- This web app tracks only while its page is open; browser background GPS is not guaranteed.
- Browser geolocation and device compass generally require HTTPS and user permission.
- This is a starter implementation, not a security-audited production service. Before inviting others, test rules with Firebase Emulator/Rules Playground and consider adding App Check, abuse controls, and an admin moderation workflow.
- Firebase free-tier quotas and map tile provider terms/limits apply. "Free" is subject to those limits and may change.
- Public map uses OpenStreetMap/CARTO/Esri tile services. Do not assume unlimited free tile usage.

## 1. Create Firebase project
1. Open https://console.firebase.google.com/ and create a project.
2. Add a Web App and copy its Firebase config.
3. In Authentication > Sign-in method, enable Email/Password and Google.
4. In Firestore Database, create the database.
5. In Firestore > Rules, paste `firestore.rules` and publish.
6. In `app.js`, replace the `YOUR_...` values in `firebaseConfig` with your Firebase web app config.
7. For Google sign-in, add your hosting domain under Authentication > Settings > Authorized domains.

## 2. Host free with GitHub Pages
1. Create a GitHub repository, e.g. `survival-map`.
2. Upload `index.html`, `styles.css`, and `app.js` to the repository root.
3. In repository Settings > Pages, deploy from the `main` branch / root.
4. Open the HTTPS GitHub Pages URL on your phone.
5. Test sign-up, sign-in, profile, friend requests, blocking, and sharing with two test accounts.

## 3. Firestore structure
- `users/{uid}`: visibility and sharing state (owner-readable)
- `users/{uid}/private/location`: precise location (friend-readable only under rules)
- `users/{uid}/blocks/{otherUid}`: user's block list
- `publicProfiles/{uid}`: username and display name
- `publicLocations/{uid}`: approximate grid-cell location only
- `friendRequests/{targetUid}/incoming/{senderUid}`: friend requests
- `friendships/{sortedUid1_sortedUid2}`: accepted relationship
- `reports/{reportId}`: private user reports

## 4. Free-tier cautions
Firestore reads/writes and authentication are subject to Firebase Spark plan quotas. Realtime public-map reads may grow with user count. The current client refreshes public locations with a realtime listener; keep the first test group small. Map tile servers also have fair-use policies. No paid plan is required for basic testing, but scaling may require a budget and billing plan.
