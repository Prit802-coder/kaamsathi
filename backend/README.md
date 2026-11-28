# KaamSaathi backend

This Flask backend has a health route, a text preview route, and SQLite
storage for entries confirmed by the worker. The preview only suggests an
entry type and extracts a number; it does not save data. New saved entries are
private unless `visibility` is explicitly set to `shared`.

## Run it in VS Code

1. Open the project folder in VS Code.
2. Open **Terminal → New Terminal**.
3. Go to the backend folder:

   ```powershell
   cd backend
   ```

4. Create a virtual environment and install Flask:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   ```

5. Start the server:

   ```powershell
   .\.venv\Scripts\python.exe app.py
   ```

Keep the terminal open while the server is running. Visit
<http://127.0.0.1:5000/api/health> in your browser to check the health route.
For a preview, open a second terminal in VS Code and send JSON with PowerShell:

```powershell
Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:5000/api/entries/preview `
  -ContentType "application/json" `
  -Body '{"recognized_text":"आज 8 घंटे काम किया"}'
```

The preview returns suggested details only; it does not save an entry. If the
type or number is unclear, the response asks for clarification.

## Save and retrieve a confirmed entry

After the worker reviews an entry, send `confirmed: true` to save it. For
example, in a second PowerShell terminal, save this fictional entry:

```powershell
$entry = @{
  confirmed = $true
  type = "work_hours"
  recognized_text = "Worked 8 hours at Demo Site"
  date = "2026-11-28"
  site_name = "Demo Site"
  hours = 8
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:5000/api/entries `
  -ContentType "application/json" `
  -Body $entry
```

The saved response includes its ID and defaults to `visibility: "private"`.
Retrieve entries for the demo worker with:

```powershell
Invoke-RestMethod -Method Get -Uri http://127.0.0.1:5000/api/entries
```

Entries are stored in `backend/kaamsathi.db`. That database and its SQLite
sidecar files are ignored by Git. Omitted optional fields stay empty; the
backend does not fill them in or calculate wages.

Press **Ctrl+C** in the terminal to stop the server.
