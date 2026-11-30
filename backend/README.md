# KaamSaathi backend

This Flask backend has a health route, a text preview route, and SQLite
storage for entries confirmed by the worker. The preview only suggests an
entry type and extracts a number; it does not save data. New entries are always
private. The worker must explicitly share an entry with the fictional
`contractor-demo` before it appears in the contractor view.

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
example, in a second PowerShell terminal, save a fictional entry:

```powershell
$entry = @{
  confirmed = $true
  type = "work_hours"
  recognized_text = "Worked 8 hours at Demo Site"
  date = "2026-11-28"
  site_name = "Demo Site"
  hours = 8
  expected_amount = 1200
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:5000/api/entries `
  -ContentType "application/json" `
  -Body $entry
```

The saved response includes its ID and defaults to `visibility: "private"`.
Sending `"visibility": "shared"` when saving is rejected; sharing is a
separate action. Retrieve entries through either the legacy list route or the
worker-specific route:

```powershell
Invoke-RestMethod -Method Get -Uri http://127.0.0.1:5000/api/entries
Invoke-RestMethod -Method Get `
  -Uri http://127.0.0.1:5000/api/workers/worker-demo/entries
```

Entries are stored in `backend/kaamsathi.db`. That database and its SQLite
sidecar files are ignored by Git. Omitted optional fields stay empty; the
backend does not fill them in or calculate wages.

For `work_hours` entries, `expected_amount` is optional and records the amount
the worker says they were told to expect. It is not calculated from hours or
verified. Send a finite, non-negative number when including it; omit it when
there is no recorded expected amount. `work_hours` and `overtime` entries
require positive `hours`; `advance` and `payment` entries require positive
`amount`.

## View a weekly worker summary

Get the demo worker's summary for a seven-day period:

```http
GET /api/workers/worker-demo/summary/weekly?week_start=2026-11-23
```

`week_start` is optional. When omitted, the current calendar week (Monday
through Sunday) is used. The response includes only dated, saved entries
within that period. `days_with_entries` counts distinct dates with entries; it
does not indicate whether the worker worked on dates without entries. Hours
and totals come from saved entry fields only; no wages are calculated.
`recorded_expected_pay_total` sums only worker-stated `expected_amount` values
from `work_hours` entries. The expected total, `payments_received_total`, and
`recorded_difference` are only a comparison of amounts recorded by the worker;
expected amounts are not calculated or verified. `recorded_difference` is
`null` and `comparison_available` is `false` when no expected amount was
recorded that week.
Contractor-response counts describe shared entries only. An entry is awaiting a
response when it has been shared with `contractor-demo` and has no response;
it is marked disputed when a `disagree` response exists. A response does not
verify that an entry is true.

Example response:

```json
{
  "worker_id": "worker-demo",
  "period_start": "2026-11-23",
  "period_end": "2026-11-29",
  "days_with_entries": {
    "count": 1,
    "out_of": 7
  },
  "entries_count": 1,
  "recorded_work_hours": 8.0,
  "recorded_overtime_hours": 0,
  "advances_total": 0,
  "recorded_expected_pay_total": 1200.0,
  "payments_received_total": 0,
  "recorded_difference": 1200.0,
  "comparison_available": true,
  "entries_awaiting_contractor_response": 0,
  "entries_marked_disputed": 0
}
```

An invalid `week_start` returns a JSON error with HTTP `400`.

## Share an entry and record a contractor response

These routes use fixed fictional IDs (`worker-demo` and `contractor-demo`).
They are a demo contract, not authentication.

Share one worker-owned entry:

```http
POST /api/workers/worker-demo/entries/1/shares
Content-Type: application/json

{"contractor_id":"contractor-demo"}
```

The response is `201 Created` and includes the share timestamp:

```json
{
  "share": {
    "id": 1,
    "entry_id": 1,
    "worker_id": "worker-demo",
    "contractor_id": "contractor-demo",
    "shared_at": "2026-11-29T02:20:00Z"
  }
}
```

The contractor can list only entries explicitly shared with that contractor:

```http
GET /api/contractors/contractor-demo/entries
```

The response has an `entries` array. Each entry contains the unchanged worker
entry fields, share information, and its separate `responses` array. Private
entries without a matching share record are not included.

Submit an acknowledgement, suggested correction, or disagreement:

```http
POST /api/contractors/contractor-demo/entries/1/responses
Content-Type: application/json

{"response_type":"disagree","suggested_values":{}}
```

`response_type` must be `acknowledge`, `suggest_correction`, or `disagree`.
`suggested_values` is an optional JSON object (default `{}`). Do not send a
response date: the backend records the UTC `response_timestamp` when it
receives the response. A successful response is `201 Created`:

```json
{
  "response": {
    "id": 1,
    "entry_id": 1,
    "contractor_id": "contractor-demo",
    "response_type": "disagree",
    "suggested_values": {},
    "response_timestamp": "2026-11-29T02:21:00Z"
  }
}
```

Retrieve the worker's entries and their separate contractor responses:

```http
GET /api/workers/worker-demo/entries
```

Each entry includes a `responses` array. Contractor responses are appended as
separate records and do not alter the original entry.

### Manual demo with the existing fictional entry

Start the backend, then use a second PowerShell terminal. The existing
“Worked 8 hours at Demo Site” entry is ID `1` in the supplied database.

1. Confirm it is present in the worker view and absent from the contractor
   view while private:

   ```powershell
   Invoke-RestMethod -Method Get `
     -Uri http://127.0.0.1:5000/api/workers/worker-demo/entries |
     ConvertTo-Json -Depth 8
   Invoke-RestMethod -Method Get `
     -Uri http://127.0.0.1:5000/api/contractors/contractor-demo/entries |
     ConvertTo-Json -Depth 8
   ```

2. Share entry `1` with the sample contractor:

   ```powershell
   $share = @{ contractor_id = "contractor-demo" } | ConvertTo-Json
   Invoke-RestMethod -Method Post `
     -Uri http://127.0.0.1:5000/api/workers/worker-demo/entries/1/shares `
     -ContentType "application/json" -Body $share
   ```

3. Submit a disagreement. The backend supplies its timestamp:

   ```powershell
   $response = @{
     response_type = "disagree"
     suggested_values = @{}
   } | ConvertTo-Json
   Invoke-RestMethod -Method Post `
     -Uri http://127.0.0.1:5000/api/contractors/contractor-demo/entries/1/responses `
     -ContentType "application/json" -Body $response
   ```

4. Retrieve the worker view again. The original `recognized_text`,
   `hours`, and other entry fields remain unchanged, and the separate response
   appears in that entry's `responses` array with its timestamp:

   ```powershell
   Invoke-RestMethod -Method Get `
     -Uri http://127.0.0.1:5000/api/workers/worker-demo/entries |
     ConvertTo-Json -Depth 8
   ```

Sharing the same entry with the same contractor a second time returns
`409 Conflict`; use another unshared entry for a repeat demo.

Press **Ctrl+C** in the terminal to stop the server.
