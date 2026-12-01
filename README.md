# KaamSathi

KaamSathi is a hackathon prototype idea for a voice-first Hindi work and payment diary for daily-wage construction workers.

## What it aims to do

Workers can record work hours, overtime, advances, and payments by voice. The app reads each entry back so the worker can confirm or correct it before it is saved.

Workers keep their ledger private by default. If they choose to share an entry, a sample supervisor can confirm it, suggest a correction, or disagree. Both responses remain visible.

## Demo data and limitations

The prototype will use fictional sample data. KaamSathi does not verify work hours, decide who is right, calculate wages using assumed rates, or connect to real employers, banks, or government systems.

## Run the app locally with Docker Compose

From the repository root, build and start both the frontend and backend:

```powershell
docker compose up --build
```

Open <http://localhost:5000> for the frontend. Its `/api/` requests are
proxied to the backend inside the Compose network. The health check is
available at <http://localhost:5000/api/health>.

Press **Ctrl+C** in that terminal to stop the service. Alternatively, start it
in the background with `docker compose up --build -d` and stop it with
`docker compose down` from the repository root.

Compose mounts the local `backend/` directory into the backend container.
SQLite therefore uses `backend/kaamsathi.db` on the host by default, and data
survives container rebuilds. A fresh clone may not contain the database; the
backend creates its database and tables when a database-backed route is first
used. No `.env` file or API keys are required for local Compose.

## Deploy two services to Railway

Create two Railway services from this same GitHub repository and deploy them
in the same Railway project environment:

| Service | Root directory | Container port | Networking |
| --- | --- | --- | --- |
| `backend` | `/backend` | `5000` | Private; no public domain required |
| `frontend` | `/frontend` | `80` | Public; route HTTP to port `80` |

Both services use their existing Dockerfiles. The frontend Nginx startup
template reads `BACKEND_URL`. Set the frontend Railway variable to:

```text
BACKEND_URL=http://${{backend.RAILWAY_PRIVATE_DOMAIN}}:5000
```

Attach a Railway volume to the backend service with mount path `/data`, and
set this backend variable:

```text
DATABASE_PATH=/data/kaamsathi.db
```

Do not mount the volume over `/app`; that directory contains the backend
application. Keep the backend at one replica when using SQLite. The local
Compose configuration uses the default database path and its existing
`./backend:/app` bind mount, so these Railway settings do not change local
development.

This prototype has no real authentication. Deploy and test it with fictional
demo data only; do not enter real worker or payment information.
