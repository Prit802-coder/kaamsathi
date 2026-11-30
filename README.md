# KaamSaathi

KaamSaathi is a hackathon prototype idea for a voice-first Hindi work and payment diary for daily-wage construction workers.

## What it aims to do

Workers can record work hours, overtime, advances, and payments by voice. The app reads each entry back so the worker can confirm or correct it before it is saved.

Workers keep their ledger private by default. If they choose to share an entry, a sample supervisor can confirm it, suggest a correction, or disagree. Both responses remain visible.

## Project status

In development. Features described above are planned for the prototype and may change as we build and test it.

## Demo data and limitations

The prototype will use fictional sample data. KaamSaathi does not verify work hours, decide who is right, calculate wages using assumed rates, or connect to real employers, banks, or government systems.

## Run the backend with Docker Compose

This Docker Compose setup runs **only the Flask backend**; there is no
frontend yet, so it is not the complete hackathon app. From the repository
root, start the backend with:

```powershell
docker compose up --build
```

Leave that terminal open while it runs. The backend health check is at
<http://localhost:5000/api/health>.

Press **Ctrl+C** in that terminal to stop the service. Alternatively, start it
in the background with `docker compose up --build -d` and stop it with
`docker compose down` from the repository root.

The Compose service mounts the local `backend/` directory into the container.
SQLite therefore uses `backend/kaamsaathi.db` on the host: the supplied local
database and its fictional demo entry remain in place, and new entries survive
container stops and rebuilds. The database is ignored by Git, so a fresh clone
may not contain it; the backend creates the database and tables when a
database-backed route is first used, but it does not automatically add the
demo entry. No `.env` file or API keys are required.
