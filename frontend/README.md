# MediFlow Frontend

Modern, minimal frontend for MediFlow AI built with **React**, **Vite**, **Tailwind CSS v4**, **Three.js**, and **DM Sans** (Light & Dark mode only).

## Routes
- `/` — Home page (booking card with free times, departments, doctors, check-ups, how the AI stays safe, and demo buttons)
- `/auth` — Sign in, sign up, forgotten password and Google login (through Keycloak, PKCE S256), and Demo mode
- `/patient` — Patient portal (Overview, New intake with deterministic red-flag safety checks, workflow timeline, Health guides, Privacy & consent)
- `/clinician` — Clinician dashboard (Review queue, split-pane draft review with live editing/approve/reject, Knowledge library)
- Video visits — patient and doctor talk inside `/patient` and `/clinician`. The call goes straight between the two browsers (WebRTC). Browsers allow the camera only on `127.0.0.1`, `localhost` or an `https` address
- `/beds` — Walk through the hospital in 3D and see which beds are free (Three.js, in `src/components/three/hospital`)
- `/reception` — Reception page (book for walk-in patients and people who phone, see the day, call patients after a cancellation, give and free beds)
- `/admin` — Admin page (add and remove doctors and reception staff, change the prices of check-ups)

## Commands

```bash
cd frontend
npm install
npm run dev      # http://127.0.0.1:5173 (allowlisted in Keycloak realm)
npm run build    # Production bundle in frontend/dist/
```

## Configuration

Optional environment variables in `frontend/.env.local`:
- `VITE_API_URL` (default `http://127.0.0.1:8000`)
- `VITE_KEYCLOAK_URL` (default `http://127.0.0.1:8080`)
- `VITE_KEYCLOAK_REALM` (default `mediflow`)
- `VITE_KEYCLOAK_CLIENT_ID` (default `mediflow-web`)

When Keycloak or the FastAPI backend is offline, use **Demo patient** or **Demo clinician** on `/auth`.
