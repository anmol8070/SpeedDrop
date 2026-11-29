# ⚡ SpeedDrop

> Instant peer-to-peer file sharing — no servers store your files, no sign-up required.

SpeedDrop uses **WebRTC DataChannels** for direct browser-to-browser file transfer and **Socket.IO** for the lightweight signalling layer. Files travel directly between peers — the server never sees file contents.

---

## Features

- 🔒 **End-to-end P2P** — files never touch the server
- 🗂 **Multi-file sessions** — up to 20 files, 100 MB combined
- 📊 **Live transfer progress** — per-file and overall, with speed indicator
- 📥 **Individual downloads** — receiver downloads each file separately
- 🔑 **OTP-secured sessions** — 6-digit code, 5-minute expiry
- 🛡 **Rate limiting** — protects against brute-force OTP guessing
- 📱 **Responsive UI** — desktop and mobile

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19 + Vite 5 + JavaScript |
| Styling | Tailwind CSS 3 |
| Icons | Lucide React |
| Backend | Node.js ≥ 18 + Express 5 |
| Real-time | Socket.IO 4 |
| File transfer | WebRTC DataChannel (64 KB chunks) |

---

## Project Structure

```
SpeedDrop/
├── frontend/
│   ├── public/
│   │   └── _redirects          # Cloudflare Pages SPA routing
│   ├── src/
│   │   ├── App.jsx
│   │   ├── components/
│   │   │   ├── SendPanel.jsx
│   │   │   └── ReceivePanel.jsx
│   │   └── utils/
│   │       ├── config.js       # API / Socket URL from env vars
│   │       ├── socket.js       # Socket.IO factory
│   │       ├── fileTransferProtocol.js
│   │       └── fileValidation.js
│   ├── .env.example
│   └── vite.config.js          # Dev proxy → backend :5000
│
├── backend/
│   ├── src/
│   │   ├── index.js            # Server bootstrap + Socket.IO
│   │   ├── app.js              # Express app + CORS + rate limiting
│   │   ├── routes/
│   │   │   ├── health.js
│   │   │   └── session.js
│   │   ├── socket/
│   │   │   └── index.js        # WebRTC signalling handlers
│   │   └── store/
│   │       └── sessionStore.js
│   ├── tests/
│   │   └── session.test.js
│   └── .env.example
│
├── .github/workflows/
│   └── backend-health-check.yml  # Scheduled GET /api/health
├── render.yaml                 # Render deployment blueprint
├── package.json                # Root workspace scripts
├── TURN_DEPLOYMENT.md          # Separate Ubuntu coturn host
└── .gitignore
```

---

## Local Development

### Prerequisites
- Node.js ≥ 18
- npm ≥ 9

### Install

```bash
# From the project root
npm run install:all
```

### Run (both apps, one terminal)

```bash
npm run dev
```

| App | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend | http://localhost:5000 |
| Health check | http://localhost:5000/api/health |

No environment variables are needed for local development. The Vite dev server proxies `/api` and `/socket.io` to `localhost:5000` automatically.

### Run individually

```bash
npm run dev:frontend   # Vite dev server on :5173
npm run dev:backend    # Nodemon on :5000
```

### Run tests

```bash
# Backend (unit + integration)
cd backend && node --test tests/session.test.js

# Frontend (utility / protocol / validation)
cd frontend && node --test src/utils/fileValidation.test.js src/utils/fileTransferProtocol.test.js

# Frontend production build
cd frontend && npm run build
```

---

## Production Deployment

SpeedDrop is designed to deploy with:

| Component | Platform | Plan |
|---|---|---|
| Backend | [Render](https://render.com) | Free Web Service |
| Frontend | [Cloudflare Pages](https://pages.cloudflare.com) | Free |

> [!NOTE]
> Render's free tier **spins down after 15 minutes of inactivity**. The first request after a spin-down takes ~30 seconds (cold start). Upgrade to a paid plan to eliminate cold starts.

---

### Step 1 — Push to GitHub

```bash
cd d:\SpeedDrop
git init
git add .
git commit -m "initial commit"
git remote add origin https://github.com/YOUR_USERNAME/speeddrop.git
git push -u origin main
```

> [!IMPORTANT]
> Never commit `.env` files. The root `.gitignore` already excludes `backend/.env`, `frontend/.env`, and `.env.local`.

---

### Step 2 — Deploy the Backend on Render

1. Go to [render.com](https://render.com) → **New** → **Web Service**
2. Connect your GitHub repository
3. Configure the service:

   | Field | Value |
   |---|---|
   | **Name** | `speeddrop-backend` (or any name) |
   | **Root Directory** | `backend` |
   | **Runtime** | `Node` |
   | **Build Command** | `npm install` |
   | **Start Command** | `npm start` |
   | **Health Check Path** | `/api/health` |

4. Under **Environment Variables**, add:

   | Key | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `CLIENT_ORIGIN` | *(leave blank for now — fill in after Step 3)* |

5. Click **Create Web Service**. Wait for the first deploy to finish.
6. Copy your Render URL — it will look like `https://speeddrop-backend.onrender.com`.

---

### Step 3 — Deploy the Frontend on Cloudflare Pages

1. Go to [pages.cloudflare.com](https://pages.cloudflare.com) → **Create a project** → **Connect to Git**
2. Select your GitHub repository
3. Configure the build:

   | Field | Value |
   |---|---|
   | **Project name** | `speeddrop` |
   | **Root directory** | `frontend` |
   | **Framework preset** | `Vite` |
   | **Build command** | `npm run build` |
   | **Build output directory** | `dist` |

4. Under **Environment Variables → Production**, add:

   | Key | Value |
   |---|---|
   | `VITE_API_URL` | `https://speeddrop-backend.onrender.com` |
   | `VITE_SOCKET_URL` | `https://speeddrop-backend.onrender.com` |

5. Click **Save and Deploy**. Wait for the build to finish.
6. Copy your Pages URL — it will look like `https://speeddrop.pages.dev`.

---

### Step 4 — Wire Backend CORS to the Frontend Domain

1. Go back to your Render service → **Environment** tab
2. Set `CLIENT_ORIGIN` to your Cloudflare Pages URL:

   ```
   CLIENT_ORIGIN=https://speeddrop.pages.dev
   ```

   For multiple origins (e.g. preview + production), use a comma-separated list:

   ```
   CLIENT_ORIGIN=https://speeddrop.pages.dev,https://www.example.com
   ```

3. Save — Render will redeploy automatically.
4. Verify: open `https://speeddrop-backend.onrender.com/api/health` — it should return `{"status":"ok",...}`.

---

### Step 5 — Smoke Test

1. Open `https://speeddrop.pages.dev` in **Browser A** → click **Send Files**
2. Add one or more files → note the 6-digit OTP
3. Open `https://speeddrop.pages.dev` in **Browser B** (or a different device) → click **Receive Files** → enter the OTP
4. Confirm in Browser A → watch the transfer progress
5. Download each file individually in Browser B and verify integrity

---

### Backend health monitoring

`.github/workflows/backend-health-check.yml` checks the live backend every 10 minutes. It does not change the backend. Each run sends:

```http
GET https://speeddrop-39oz.onrender.com/api/health
```

The request times out after 30 seconds. The job passes only when the response is HTTP 200 and the JSON body contains `"status": "ok"`. The log prints `timestamp`, `http_status`, and `health_result`. A timeout, any other status, or a missing `ok` value fails the job and shows a red X on the Actions tab.

1. Commit this workflow and push it to the repository’s default branch (`main`). Scheduled workflows do not run from other branches.
2. Open the repository on GitHub → **Actions**. Enable Actions if GitHub asks.
3. Select **Backend health check** → **Run workflow**. That uses the same check immediately, without waiting for the schedule.
4. After that run is green, leave the workflow in place. GitHub starts it about every 10 minutes. A schedule can start a few minutes late.

Render’s free tier sleeps after 15 minutes without traffic. A check every 10 minutes keeps the service awake. If it is already asleep, the first request can take about 30 seconds, which is the same limit as this check.

---

## Environment Variables Reference

### Frontend (`frontend/.env`)

| Variable | Required for prod | Description | Example |
|---|---|---|---|
| `VITE_API_URL` | ✅ | Full URL of the backend for REST calls | `https://speeddrop-backend.onrender.com` |
| `VITE_SOCKET_URL` | ✅ | Full URL of the backend for Socket.IO | `https://speeddrop-backend.onrender.com` |

Copy `frontend/.env.example` to `frontend/.env` for local overrides.  
In development (no env vars set), Vite's proxy sends all API and socket traffic to `localhost:5000`.

### Backend (`backend/.env`)

| Variable | Required for prod | Default | Description |
|---|---|---|---|
| `NODE_ENV` | ✅ | `development` | Set to `production` on Render |
| `PORT` | — | `5000` | Port to listen on (Render sets this automatically) |
| `CLIENT_ORIGIN` | ✅ | — | Comma-separated allowed origins for CORS |
| `STUN_URLS` | — | Google STUN | Comma-separated STUN URLs |
| `TURN_URLS` | — | unset | Comma-separated TURN URLs for a separately deployed coturn server. A bare `turn:` URL is offered on UDP and TCP |
| `TURN_SECRET` | — | unset | Coturn `static-auth-secret`. Stays on the server. Short-lived credentials are derived from it |
| `TURN_CREDENTIAL_TTL_SECONDS` | — | `1800` | Lifetime of each issued TURN username, from 60 to 86400 seconds |

Copy `backend/.env.example` to `backend/.env` for local overrides.

When `TURN_URLS` or `TURN_SECRET` is empty, the app returns STUN only and does not invent a TURN password. Direct peer-to-peer remains the first choice either way. `iceTransportPolicy` stays `all`, so a TURN relay is used only when a direct path fails.

---

## Security Notes

- **Files never reach the server.** Only OTP + session metadata is stored in-memory and auto-expires.
- **OTP expiry:** 5 minutes. The code stops accepting a new receiver after that. A session that already has a receiver (including one waiting for approval) keeps its metadata and WebRTC signaling until the 30-minute session expiry.
- **Session expiry:** 30 minutes. The cleanup timer then deletes the session and notifies any connected participants. This timer runs only while the backend process is alive.
- **Rate limiting:** 10 join attempts per IP per minute, and 30 ICE credential requests per IP per minute (both return `429`).
- **TURN secret:** `TURN_SECRET` is never sent to the browser. `POST /api/session/ice` returns a username of the form `<expiry-unix>:<name>` and a base64 HMAC-SHA1 password that coturn can check with `use-auth-secret`.
- **One receiver per session:** a second join attempt is rejected with `409`, whether the first receiver is waiting for approval or already approved.
- **Filename sanitisation:** path traversal, control characters, and reserved Windows names are stripped before any download.
- **CORS:** only the origin(s) listed in `CLIENT_ORIGIN` are allowed in production.
- **`trust proxy: 1`:** set so `express-rate-limit` reads the real client IP behind Render's reverse proxy.

---

## API Reference

### `GET /api/health`

```jsonc
// 200 OK
{
  "status": "ok",
  "service": "speeddrop-backend",
  "timestamp": "2026-01-01T00:00:00.000Z",
  "uptime": 42
}
```

### `POST /api/session/create`

Request body:

```jsonc
{
  "files": [
    { "name": "photo.jpg", "size": 1048576, "type": "image/jpeg" }
  ]
}
```

Response `201`:

```jsonc
{ "otp": "123456", "sessionId": "uuid-...", "expiresAt": "..." }
```

### `POST /api/session/join`

Request body:

```jsonc
{ "otp": "123456" }
```

Response `200`:

```jsonc
{ "sessionId": "uuid-...", "files": [...] }
```

Error codes: `400` bad request · `409` session already occupied · `404` not found · `410` expired · `429` rate limited

### `POST /api/session/ice`

Request body from a sender or a receiver that already joined:

```jsonc
{ "otp": "123456", "token": "participant-token" }
```

Response `200` includes `ice.iceServers`. When TURN is configured, one server has a short-lived `username` and `credential`. A missing or unknown token returns `401` and no credential. The long-term secret is not in this response.

---

## Coturn, deployed separately

SpeedDrop does not run coturn. The production steps for an Ubuntu host — package install, the shared secret, UDP and TCP 3478, relay ports 49152–65535, firewall rules, backend variables, and Trickle ICE checks — are in [TURN_DEPLOYMENT.md](TURN_DEPLOYMENT.md).

`TURN_SECRET` stays on the coturn host and in the backend environment. It is not a frontend variable and it does not belong in git. Leave `TURN_URLS` or `TURN_SECRET` empty to keep STUN-only behavior.

---

## Current limitations

- **In-memory sessions are lost on backend restart.** Session metadata, OTP state, and rate-limit counters live only in the backend process. Restarting or redeploying the server drops every active session. Senders and receivers have to start a new transfer. Nothing is written to disk or a database.
- **Cross-network transfer has not been verified.** Transfers have been checked between two browsers on the same computer. Direct peer-to-peer stays the first choice. If you deploy coturn and set `TURN_URLS` and `TURN_SECRET`, browsers can fall back to that relay when a direct path fails. No live TURN server was used to verify that fallback, and the backend still does not receive or store file bytes.

---

## License

MIT
