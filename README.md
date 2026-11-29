# Sage X3 Desk

Centralized Sage X3 Team Operations, Ticketing & Deployment Platform with a decoupled 4-component hybrid hosting architecture.

---

## Architecture

| Component | Folder | Hosting | Purpose |
|---|---|---|---|
| **Frontend** | `frontend/` | Vercel | React + Vite UI, Socket.IO client, multi-endpoint failover |
| **Backend** | `backend/` | Local / Vercel | Express API, JWT/RBAC, Socket.IO hub, Nodemailer, email scheduler |
| **Database** | `db/` | Local Mini PC | MongoDB (`127.0.0.1:27017`), Mongoose models, DB gateway, backups & seed |
| **AI Server** | `ai/` | Local Mini PC | Ollama (`qwen2.5-coder:1.5b`), OCR, intent & context services, AI gateway |
| **Connectivity** | — | Tailscale | Private mesh + HTTPS Funnel (`https://<node>.ts.net` → port `5001`) |

---

## Quick Start (Windows)

### Production Authentication Secret
Set `JWT_SECRET` in the backend environment and in the Vercel project serving the API. Use the same long, random value in every deployment environment (Production, Preview, and Development). Production now refuses to issue or accept sessions without this persistent secret; an in-memory fallback would invalidate sessions across serverless instances.

### 1. First-Time Machine Setup
Run once on a new machine:
```cmd
setup.bat
```
This automatically:
- Installs/verifies **Node.js LTS**, **MongoDB**, **Ollama** (`qwen2.5-coder:1.5b`), and **Tailscale**
- Installs npm dependencies across `frontend/`, `backend/`, `db/`, and `ai/`
- Creates `backend/.env` and syncs your Tailscale Funnel URL
- Seeds the database (pass `--seed` to re-seed anytime)
- Starts the backend silently in the background

### 2. Daily Start / Restart (Silent, No CMD Popup)
```cmd
start.bat
```
Clears stale ports, verifies Tailscale, warms up Ollama AI, and starts the backend silently in the background (`logs/backend.log`).

---

## Useful Commands & Features

- **Admin CMD Console**: Available in the UI under **Admin → Admin Console (CMD)** (`/admin/console`) for live logs, `health`, `tailscale`, `ai`, `db`, and `env` diagnostics.
- **Database Seed**: `npm run seed`
- **Database Backup**: `npm run backup:db`
- **Local Dev (API + Frontend)**: `npm run dev`
- **Frontend Production Build**: `npm run build`
