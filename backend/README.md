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

This command uses Flask's built-in development server. The backend Docker
image uses Gunicorn on `0.0.0.0:5000`.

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

Entries are stored in `backend/kaamsathi.db` by default. Set the
`DATABASE_PATH` environment variable to override that location; its parent
directory is created when the backend starts. That database and its SQLite
sidecar files are ignored by Git. Omitted optional fields stay empty; the
backend does not fill them in or calculate wages.

For Railway, mount a persistent volume at `/data` and set
`DATABASE_PATH=/data/kaamsathi.db`. Use one backend replica with SQLite, and
keep all deployed data fictional because this prototype does not provide real
authentication.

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

The response has an `entries` array containing only entries joined to an
explicit share record for `worker-demo` and `contractor-demo`. Each result
includes the shared diary details (`id`, `type`, `recognized_text`, `date`,
`site_name`, `hours`, `amount`, and `expected_amount`), share information, and
its separate `responses` array. The contractor response does not include the
worker ID or the entry's raw `visibility` field. Entries without a matching
share record are not returned.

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

## Demo work agreements

The demo agreement routes use the fixed fictional IDs `worker-demo` and
`contractor-demo`; they do not provide authentication. Agreements and responses
are separate from work diary entries. Saving a draft does not share it. Sharing
creates a separate share record, and contractor responses are appended as
separate dated records without overwriting the worker's terms.

Create a worker draft:

```http
POST /api/workers/worker-demo/agreements
Content-Type: application/json

{
  "work_description": "Worker-entered work description",
  "pay_basis": "daily",
  "pay_amount": "<worker-entered positive amount>",
  "expected_hours": null,
  "overtime_terms": null,
  "payment_frequency": "Worker-entered frequency",
  "work_site": "Worker-entered site",
  "agreement_date": "2026-12-01"
}
```

The `pay_amount` value above is a placeholder, not a suggested or default rate;
replace it with an amount explicitly agreed by the worker.

`work_description`, `payment_frequency`, `work_site`, and `agreement_date` are
required. `pay_basis` must be `daily`, `hourly`, or `task`, and `pay_amount`
must be a positive finite number explicitly entered by the worker. Optional
`expected_hours`, when provided, must be positive and finite; optional
`overtime_terms` is text. The backend does not supply or calculate a rate.

The response includes the saved terms, `created_at`, `status: "draft"`,
`share: null`, and an empty `responses` array. Retrieve worker drafts and shared
agreements with:

```http
GET /api/workers/worker-demo/agreements
```

Explicitly share an agreement:

```http
POST /api/workers/worker-demo/agreements/1/shares
Content-Type: application/json

{"contractor_id":"contractor-demo"}
```

The response includes `shared_at`. The contractor sees only shared agreements:

```http
GET /api/contractors/contractor-demo/agreements
```

Both list responses include the unchanged agreement terms, `status`, a
`share` object (or `null` for a draft), and a `responses` array.

The contractor can acknowledge, suggest a correction, or disagree. A
correction is a JSON object of suggested values; it remains separate from the
worker's agreement:

```http
POST /api/contractors/contractor-demo/agreements/1/responses
Content-Type: application/json

{"response_type":"suggest_correction","suggested_values":{"note":"Please confirm this term."}}
```

`response_type` must be `acknowledge`, `suggest_correction`, or `disagree`.
`suggested_values` is optional and defaults to `{}`. The backend supplies
`response_timestamp`; do not send a response date. The worker can retrieve the
separate responses through `GET /api/workers/worker-demo/agreements`.

These are fictional demo records, not legally binding agreements. An
acknowledgement does not prove that work was performed or payment was made.

## Demo worker profiles and connection requests

The connection flow stores fictional worker profiles and requests in SQLite.
It is a prototype, not real authentication. The worker's signed-in demo
account email is stored privately for matching, and the contractor is the
fixed `contractor-demo` account. There is no route that lists all registered
profiles. Contractor discovery returns only workers who explicitly opted in
to the availability board. Passwords are never requested or sent.

The Flask process must be restarted after these routes are added or changed;
it does not reload Python source by default. For the Compose setup, restart
only the backend service with `docker compose restart backend`.

Worker sign-up and login in the prototype use browser-local demo accounts,
not backend authentication. The frontend now registers or syncs a Worker
account's email, name, and preferred language through `POST /api/demo/workers`
before completing sign-up/login. It never sends the password. Existing
browser-local Worker accounts are synced the next time they log in; an already
open Worker session also syncs when the app loads. The Connections form can
retry or update the profile details.

Register a profile with the worker's signed-in demo account email and
worker-entered details:

```http
POST /api/demo/workers
Content-Type: application/json

{"email":"worker@example.test","name":"<worker-entered demo name>","preferred_language":"Hindi"}
```

The three fields shown above are required strings. Email is normalized to
lowercase and must be a valid address; `name` is limited to 80 characters and
`preferred_language` to 40. A new profile returns `201 Created` with a
generated internal `worker_id`, the submitted non-email profile fields, and
`created_at`.
Registering again with the same email updates that profile's name/language and
returns the same internal ID with `200 OK`. The email is not included in the
response. Profiles created before email matching was added have no email; the
worker should register their profile again from Connections to associate the
signed-in account email.

Worker availability fields can also be supplied to this upsert:

```json
{
  "email":"worker@example.test",
  "name":"<worker-entered demo name>",
  "preferred_language":"Hindi",
  "skill":"<worker-entered skill>",
  "preferred_area":"<worker-entered area>",
  "availability":"<worker-entered availability>",
  "available_for_work":true,
  "discoverable":true
}
```

`skill`, `preferred_area`, and `availability` are optional strings, limited to
80, 120, and 160 characters respectively. `discoverable` is an optional
boolean and defaults to `false` for new profiles. `available_for_work` is a
separate optional boolean and also defaults to `false`; it describes whether
the worker is currently available, while `availability` holds worker-entered
days or times. When a worker opts in, all three discovery text fields must be
non-empty. Fields omitted during a profile sync retain their saved values.
Opting out sets `discoverable` to false without deleting the profile or its
other records.

Contractors can retrieve only explicitly opted-in profiles:

```http
GET /api/contractors/contractor-demo/discoverable-workers
```

The response contains only `worker_id`, `skill`, `preferred_area`,
`preferred_language`, `availability`, `available_for_work`, and this
contractor's `connection_status` (`null`, `pending`, or `accepted`).
`available_for_work` is included only for opted-in profiles. The response
never includes a worker's name, email, phone, diary, or payment details.

The Worker Profile page saves the worker's name, language, skills, preferred
area, availability details, available-for-work setting, and separate Find
Workers opt-in through this backend profile route. The generated Worker ID is
shown there with a copy control. Contractor profile details (name, company,
fixed ID `contractor-demo`, sites/operating area, worker types sought,
language, and optional contact number) are browser-local demo account data;
there is no contractor-profile backend route. Contractor contact details are
not included in worker discovery or connection responses.

The contractor can request a connection using a discovered Worker ID:

```http
POST /api/contractors/contractor-demo/connection-requests
Content-Type: application/json

{"worker_id":"demo-worker-<12 lowercase hex characters>"}
```

The ID format is generated by the backend and is also shown in the worker's
account Profile. ID-based requests are accepted only while the profile is
opted in. The existing email request remains supported:

```json
{"email":"worker@example.test"}
```

The backend stores the internal worker ID on the request but does not include
the email or worker ID in the request receipt. An unknown email returns `404`;
an unknown or opted-out Worker ID also returns `404`. Requests use
`status: "pending"` and backend-generated `requested_at`; a duplicate pending
or accepted request returns `409`.

The worker checks requests only for a supplied worker ID:

```http
GET /api/demo/workers/<worker_id>/connection-requests
```

The response contains the worker's profile and that worker's request records
(`id`, `worker_id`, `contractor_id`, `status`, `requested_at`, and
`responded_at`). The worker explicitly accepts a pending request:

```http
POST /api/demo/workers/<worker_id>/connection-requests/<request_id>/accept
```

The worker-side request route uses the internal worker ID returned by profile
registration. Acceptance changes the request status to `accepted` and records
`responded_at`. Only accepted profiles appear in the contractor's Workers
list:

```http
GET /api/contractors/contractor-demo/workers
```

That response includes only accepted workers' `name`, `preferred_language`,
and `connected_at`; it does not include email addresses, internal worker IDs,
or diary entries. Connections do not create or change entry-share records.
Contractors can still see diary entries only through the separate explicit
entry-sharing flow documented above. The existing diary is associated with
the fixed `worker-demo` ID; these profile/connection records do not grant
access to it.

### Manual opt-in discovery flow

1. Sign in as a Worker and open **Find Work**. Enter only the skill, preferred
   work area, preferred language, and availability you choose to share. The
   opt-in checkbox starts off; save while opted out to remain hidden.
2. Turn on **Show my limited profile in Contractor Find Workers** and save.
   The generated Worker ID is also shown in Profile and can be copied.
3. Sign in as the demo Contractor and open **Find Workers**. Filter the
   opted-in profiles if desired, then request a connection by the Worker ID.
   The board does not display names, email, phone, diary, or payment data.
4. Sign in as the Worker, open **Connections**, check requests using the
   Worker ID, and accept the pending request.
5. In Contractor mode, open **Workers** to confirm the connection appears
   only after acceptance. Diary entries remain private until separately
   shared.

### Manual connection flow

1. Sign up or log in as the Worker demo account. The frontend registers its
   email with the backend; **Connections** can update the demo name and
   preferred language if needed.
2. Switch to Contractor mode, open **Workers**, enter the worker's registered
   email, and send the request. The email and internal ID are not shown in the
   contractor's connected-workers list.
3. Switch back to Worker mode, open **Connections**, check requests, and
   accept the pending request.
4. In Contractor mode, open **Workers** again. The profile should now appear.
   The contractor entries route remains limited to entries explicitly shared
   with `contractor-demo`; accepting a connection does not reveal private
   entries.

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
