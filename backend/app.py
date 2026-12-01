import json
import math
import os
import re
import sqlite3
import uuid
from contextlib import closing
from datetime import date as date_type, datetime, timedelta, timezone
from pathlib import Path

from flask import Flask, jsonify, request

app = Flask(__name__)

DATABASE_PATH = Path(
    os.environ.get(
        "DATABASE_PATH",
        str(Path(__file__).resolve().with_name("kaamsathi.db")),
    )
)
DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
DEMO_WORKER_ID = "worker-demo"
DEMO_CONTRACTOR_ID = "contractor-demo"
ENTRY_TYPES = {"work_hours", "overtime", "advance", "payment"}
CONTRACTOR_RESPONSE_TYPES = {"acknowledge", "suggest_correction", "disagree"}
AGREEMENT_PAY_BASES = {"daily", "hourly", "task"}

ENTRY_KEYWORDS = {
    "overtime": ("ओवरटाइम", "ओवर टाइम", "अतिरिक्त समय", "overtime", "extra time"),
    "advance": ("अग्रिम", "एडवांस", "पेशगी", "advance"),
    "payment": ("भुगतान", "पेमेंट", "पैसे मिले", "मजदूरी मिली", "payment", "paid"),
    "work_hours": ("काम किया", "काम के घंटे", "घंटे काम", "work hours", "worked"),
}
NUMBER_PATTERN = re.compile(r"\d+(?:\.\d+)?")
EMAIL_PATTERN = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
DEMO_WORKER_ID_PATTERN = re.compile(r"demo-worker-[a-f0-9]{12}")


def get_db_connection():
    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def current_timestamp():
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="microseconds")
        .replace("+00:00", "Z")
    )


def normalized_email(value):
    if not isinstance(value, str):
        return None
    email = value.strip().casefold()
    if len(email) > 254 or not EMAIL_PATTERN.fullmatch(email):
        return None
    return email


def is_positive_finite_number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    if isinstance(value, int):
        return 0 < value < 2**63
    return math.isfinite(value) and value > 0


def initialize_database(connection):
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT NOT NULL CHECK (type IN ('work_hours', 'overtime', 'advance', 'payment')),
            recognized_text TEXT NOT NULL,
            date TEXT,
            site_name TEXT,
            hours REAL,
            amount REAL,
            expected_amount REAL,
            visibility TEXT NOT NULL DEFAULT 'private'
                CHECK (visibility IN ('private', 'shared'))
        )
        """
    )
    entry_columns = {
        row["name"] for row in connection.execute("PRAGMA table_info(entries)")
    }
    if "worker_id" not in entry_columns:
        connection.execute(
            "ALTER TABLE entries ADD COLUMN worker_id TEXT NOT NULL DEFAULT 'worker-demo'"
        )
    if "expected_amount" not in entry_columns:
        connection.execute("ALTER TABLE entries ADD COLUMN expected_amount REAL")
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS entry_shares (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
            worker_id TEXT NOT NULL,
            contractor_id TEXT NOT NULL,
            shared_at TEXT NOT NULL,
            UNIQUE (entry_id, contractor_id)
        )
        """
    )
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS contractor_responses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            share_id INTEGER NOT NULL REFERENCES entry_shares(id) ON DELETE CASCADE,
            response_type TEXT NOT NULL
                CHECK (response_type IN ('acknowledge', 'suggest_correction', 'disagree')),
            suggested_values TEXT NOT NULL DEFAULT '{}',
            response_timestamp TEXT NOT NULL
        )
        """
    )
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS work_agreements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            worker_id TEXT NOT NULL,
            work_description TEXT NOT NULL,
            pay_basis TEXT NOT NULL CHECK (pay_basis IN ('daily', 'hourly', 'task')),
            pay_amount REAL NOT NULL,
            expected_hours REAL,
            overtime_terms TEXT,
            payment_frequency TEXT NOT NULL,
            work_site TEXT NOT NULL,
            agreement_date TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS agreement_shares (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            agreement_id INTEGER NOT NULL REFERENCES work_agreements(id) ON DELETE CASCADE,
            worker_id TEXT NOT NULL,
            contractor_id TEXT NOT NULL,
            shared_at TEXT NOT NULL,
            UNIQUE (agreement_id, contractor_id)
        )
        """
    )
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS agreement_responses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            share_id INTEGER NOT NULL REFERENCES agreement_shares(id) ON DELETE CASCADE,
            response_type TEXT NOT NULL
                CHECK (response_type IN ('acknowledge', 'suggest_correction', 'disagree')),
            suggested_values TEXT NOT NULL DEFAULT '{}',
            response_timestamp TEXT NOT NULL
        )
        """
    )
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS worker_profiles (
            worker_id TEXT PRIMARY KEY,
            email TEXT,
            name TEXT NOT NULL,
            preferred_language TEXT NOT NULL,
            created_at TEXT NOT NULL,
            skill TEXT NOT NULL DEFAULT '',
            preferred_area TEXT NOT NULL DEFAULT '',
            availability TEXT NOT NULL DEFAULT '',
            available_for_work INTEGER NOT NULL DEFAULT 0 CHECK (available_for_work IN (0, 1)),
            discoverable INTEGER NOT NULL DEFAULT 0 CHECK (discoverable IN (0, 1))
        )
        """
    )
    worker_profile_columns = {
        row["name"] for row in connection.execute("PRAGMA table_info(worker_profiles)")
    }
    worker_profile_migrations = {
        "email": "TEXT",
        "skill": "TEXT NOT NULL DEFAULT ''",
        "preferred_area": "TEXT NOT NULL DEFAULT ''",
        "availability": "TEXT NOT NULL DEFAULT ''",
        "available_for_work": "INTEGER NOT NULL DEFAULT 0 CHECK (available_for_work IN (0, 1))",
        "discoverable": "INTEGER NOT NULL DEFAULT 0 CHECK (discoverable IN (0, 1))",
    }
    for column, definition in worker_profile_migrations.items():
        if column not in worker_profile_columns:
            connection.execute(
                f"ALTER TABLE worker_profiles ADD COLUMN {column} {definition}"
            )
    connection.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS worker_profiles_email_unique
        ON worker_profiles(email COLLATE NOCASE)
        WHERE email IS NOT NULL
        """
    )
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS worker_connection_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            worker_id TEXT NOT NULL REFERENCES worker_profiles(worker_id) ON DELETE CASCADE,
            contractor_id TEXT NOT NULL CHECK (contractor_id = 'contractor-demo'),
            status TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'accepted')),
            requested_at TEXT NOT NULL,
            responded_at TEXT,
            UNIQUE (worker_id, contractor_id)
        )
        """
    )
    connection.commit()


def response_dict(row):
    response = dict(row)
    response["suggested_values"] = json.loads(response["suggested_values"])
    return response


def responses_for_entry(connection, entry_id):
    rows = connection.execute(
        """
        SELECT r.id, s.contractor_id, r.response_type, r.suggested_values,
               r.response_timestamp
        FROM entry_shares AS s
        JOIN contractor_responses AS r ON r.share_id = s.id
        WHERE s.entry_id = ?
        ORDER BY r.id
        """,
        (entry_id,),
    ).fetchall()
    return [response_dict(row) for row in rows]


def agreement_response_dict(row):
    response = dict(row)
    response["suggested_values"] = json.loads(response["suggested_values"])
    return response


def agreement_with_relations(connection, row):
    agreement = dict(row)
    share = connection.execute(
        """
        SELECT id, contractor_id, shared_at
        FROM agreement_shares
        WHERE agreement_id = ?
        """,
        (agreement["id"],),
    ).fetchone()
    if share is None:
        agreement["share"] = None
        agreement["responses"] = []
        agreement["status"] = "draft"
        return agreement

    share = dict(share)
    responses = connection.execute(
        """
        SELECT id, response_type, suggested_values, response_timestamp
        FROM agreement_responses
        WHERE share_id = ?
        ORDER BY id
        """,
        (share["id"],),
    ).fetchall()
    agreement["share"] = {
        "contractor_id": share["contractor_id"],
        "shared_at": share["shared_at"],
    }
    agreement["responses"] = [agreement_response_dict(response) for response in responses]
    agreement["status"] = "shared"
    return agreement


@app.get("/api/health")
def health():
    return jsonify({"status": "ok"})


@app.post("/api/demo/workers")
def create_demo_worker_profile():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON object is required."}), 400

    email = normalized_email(payload.get("email"))
    name = payload.get("name")
    preferred_language = payload.get("preferred_language")
    if email is None:
        return jsonify({"error": "A valid registered email address is required."}), 400
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 80:
        return jsonify({"error": "name must be a non-empty string of at most 80 characters."}), 400
    if (
        not isinstance(preferred_language, str)
        or not preferred_language.strip()
        or len(preferred_language.strip()) > 40
    ):
        return jsonify({
            "error": "preferred_language must be a non-empty string of at most 40 characters."
        }), 400
    discovery_field_limits = {
        "skill": 80,
        "preferred_area": 120,
        "availability": 160,
    }
    for field, limit in discovery_field_limits.items():
        value = payload.get(field)
        if field in payload and (
            not isinstance(value, str) or len(value.strip()) > limit
        ):
            return jsonify({
                "error": f"{field} must be a string of at most {limit} characters."
            }), 400
    if "discoverable" in payload and not isinstance(payload["discoverable"], bool):
        return jsonify({"error": "discoverable must be a boolean."}), 400
    if "available_for_work" in payload and not isinstance(payload["available_for_work"], bool):
        return jsonify({"error": "available_for_work must be a boolean."}), 400

    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        existing_profile = connection.execute(
            """
            SELECT worker_id, created_at, skill, preferred_area, availability,
                   available_for_work, discoverable
            FROM worker_profiles
            WHERE email = ? COLLATE NOCASE
            """,
            (email,),
        ).fetchone()
        discovery_profile = {
            field: payload.get(
                field,
                existing_profile[field] if existing_profile is not None else "",
            ).strip()
            for field in discovery_field_limits
        }
        discoverable = payload.get(
            "discoverable",
            bool(existing_profile["discoverable"]) if existing_profile is not None else False,
        )
        available_for_work = payload.get(
            "available_for_work",
            bool(existing_profile["available_for_work"])
            if existing_profile is not None
            else False,
        )
        if discoverable and any(not value for value in discovery_profile.values()):
            return jsonify({
                "error": "skill, preferred_area, and availability are required to appear in Find Workers."
            }), 400
        if existing_profile is None:
            profile = {
                "worker_id": f"demo-worker-{uuid.uuid4().hex[:12]}",
                "name": name.strip(),
                "preferred_language": preferred_language.strip(),
                "created_at": current_timestamp(),
                **discovery_profile,
                "available_for_work": available_for_work,
                "discoverable": discoverable,
            }
            connection.execute(
                """
                INSERT INTO worker_profiles
                    (worker_id, email, name, preferred_language, created_at,
                     skill, preferred_area, availability, available_for_work, discoverable)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    profile["worker_id"],
                    email,
                    profile["name"],
                    profile["preferred_language"],
                    profile["created_at"],
                    profile["skill"],
                    profile["preferred_area"],
                    profile["availability"],
                    int(profile["available_for_work"]),
                    int(profile["discoverable"]),
                ),
            )
            status_code = 201
        else:
            profile = {
                "worker_id": existing_profile["worker_id"],
                "name": name.strip(),
                "preferred_language": preferred_language.strip(),
                "created_at": existing_profile["created_at"],
                **discovery_profile,
                "available_for_work": available_for_work,
                "discoverable": discoverable,
            }
            connection.execute(
                """
                UPDATE worker_profiles
                SET name = ?, preferred_language = ?, skill = ?, preferred_area = ?,
                    availability = ?, available_for_work = ?, discoverable = ?
                WHERE worker_id = ?
                """,
                (
                    profile["name"],
                    profile["preferred_language"],
                    profile["skill"],
                    profile["preferred_area"],
                    profile["availability"],
                    int(profile["available_for_work"]),
                    int(profile["discoverable"]),
                    profile["worker_id"],
                ),
            )
            status_code = 200
        connection.commit()

    return jsonify({"worker": profile}), status_code


@app.get("/api/contractors/contractor-demo/discoverable-workers")
def get_demo_contractor_discoverable_workers():
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        workers = connection.execute(
            """
            SELECT p.worker_id, p.skill, p.preferred_area, p.preferred_language,
                   p.availability, p.available_for_work,
                   r.status AS connection_status
            FROM worker_profiles AS p
            LEFT JOIN worker_connection_requests AS r
              ON r.worker_id = p.worker_id AND r.contractor_id = ?
            WHERE p.discoverable = 1
            ORDER BY p.worker_id
            """,
            (DEMO_CONTRACTOR_ID,),
        ).fetchall()

    return jsonify({
        "workers": [
            {**dict(worker), "available_for_work": bool(worker["available_for_work"])}
            for worker in workers
        ]
    })


@app.get("/api/demo/workers/<worker_id>/connection-requests")
def get_demo_worker_connection_requests(worker_id):
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        worker = connection.execute(
            """
            SELECT worker_id, name, preferred_language, created_at
            FROM worker_profiles
            WHERE worker_id = ?
            """,
            (worker_id,),
        ).fetchone()
        if worker is None:
            return jsonify({"error": "Demo worker profile not found."}), 404

        requests_for_worker = connection.execute(
            """
            SELECT id, worker_id, contractor_id, status, requested_at, responded_at
            FROM worker_connection_requests
            WHERE worker_id = ? AND contractor_id = ?
            ORDER BY id
            """,
            (worker_id, DEMO_CONTRACTOR_ID),
        ).fetchall()

    return jsonify({
        "worker": dict(worker),
        "requests": [dict(row) for row in requests_for_worker],
    })


@app.post("/api/contractors/contractor-demo/connection-requests")
def create_demo_worker_connection_request():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON object is required."}), 400

    has_worker_id = "worker_id" in payload
    has_email = "email" in payload
    if has_worker_id == has_email:
        return jsonify({"error": "Provide exactly one of worker_id or email."}), 400
    worker_id = payload.get("worker_id")
    email = None
    if has_worker_id:
        if not isinstance(worker_id, str) or not DEMO_WORKER_ID_PATTERN.fullmatch(worker_id):
            return jsonify({"error": "worker_id must use the generated demo-worker ID format."}), 400
    else:
        email = normalized_email(payload.get("email"))
        if email is None:
            return jsonify({
                "error": "Provide a valid worker account email or generated Worker ID."
            }), 400

    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        if has_worker_id:
            worker = connection.execute(
                """
                SELECT worker_id
                FROM worker_profiles
                WHERE worker_id = ? AND discoverable = 1
                """,
                (worker_id,),
            ).fetchone()
            if worker is None:
                return jsonify({"error": "No opted-in worker found for this Worker ID."}), 404
        else:
            worker = connection.execute(
                """
                SELECT worker_id
                FROM worker_profiles
                WHERE email = ? COLLATE NOCASE
                """,
                (email,),
            ).fetchone()
        if worker is None:
            return jsonify({"error": "No worker account found for this email."}), 404
        worker_id = worker["worker_id"]

        existing_request = connection.execute(
            """
            SELECT id, status
            FROM worker_connection_requests
            WHERE worker_id = ? AND contractor_id = ?
            """,
            (worker_id, DEMO_CONTRACTOR_ID),
        ).fetchone()
        if existing_request is not None:
            if existing_request["status"] == "accepted":
                return jsonify({"error": "This worker is already connected."}), 409
            return jsonify({"error": "A connection request is already pending."}), 409

        requested_at = current_timestamp()
        cursor = connection.execute(
            """
            INSERT INTO worker_connection_requests
                (worker_id, contractor_id, status, requested_at)
            VALUES (?, ?, 'pending', ?)
            """,
            (worker_id, DEMO_CONTRACTOR_ID, requested_at),
        )
        connection.commit()
        connection_request = connection.execute(
            """
            SELECT id, worker_id, contractor_id, status, requested_at, responded_at
            FROM worker_connection_requests
            WHERE id = ?
            """,
            (cursor.lastrowid,),
        ).fetchone()

    request_record = dict(connection_request)
    request_record.pop("worker_id", None)
    return jsonify({"request": request_record}), 201


@app.post("/api/demo/workers/<worker_id>/connection-requests/<int:request_id>/accept")
def accept_demo_worker_connection_request(worker_id, request_id):
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        connection_request = connection.execute(
            """
            SELECT id, worker_id, contractor_id, status, requested_at, responded_at
            FROM worker_connection_requests
            WHERE id = ? AND worker_id = ? AND contractor_id = ?
            """,
            (request_id, worker_id, DEMO_CONTRACTOR_ID),
        ).fetchone()
        if connection_request is None:
            return jsonify({"error": "Connection request not found."}), 404
        if connection_request["status"] != "pending":
            return jsonify({"error": "This connection request has already been accepted."}), 409

        responded_at = current_timestamp()
        connection.execute(
            """
            UPDATE worker_connection_requests
            SET status = 'accepted', responded_at = ?
            WHERE id = ?
            """,
            (responded_at, request_id),
        )
        connection.commit()
        accepted_request = connection.execute(
            """
            SELECT id, worker_id, contractor_id, status, requested_at, responded_at
            FROM worker_connection_requests
            WHERE id = ?
            """,
            (request_id,),
        ).fetchone()

    return jsonify({"request": dict(accepted_request)})


@app.get("/api/contractors/contractor-demo/workers")
def get_demo_contractor_connected_workers():
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        workers = connection.execute(
            """
            SELECT p.name, p.preferred_language,
                   r.responded_at AS connected_at
            FROM worker_connection_requests AS r
            JOIN worker_profiles AS p ON p.worker_id = r.worker_id
            WHERE r.contractor_id = ? AND r.status = 'accepted'
            ORDER BY r.responded_at DESC, p.worker_id
            """,
            (DEMO_CONTRACTOR_ID,),
        ).fetchall()

    return jsonify({"workers": [dict(worker) for worker in workers]})


@app.post("/api/entries/preview")
def preview_entry():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or not isinstance(payload.get("recognized_text"), str):
        return jsonify({"error": "recognized_text must be a string."}), 400

    text = payload["recognized_text"].strip().casefold()
    if not text:
        return jsonify({"error": "recognized_text must not be empty."}), 400

    matching_types = [
        entry_type
        for entry_type, keywords in ENTRY_KEYWORDS.items()
        if any(keyword in text for keyword in keywords)
    ]

    if len(matching_types) != 1:
        return jsonify({
            "suggested_type": None,
            "extracted_details": {},
            "needs_clarification": True,
            "message": "Please clarify whether this is work hours, overtime, an advance, or a payment.",
        })

    entry_type = matching_types[0]
    numbers = NUMBER_PATTERN.findall(text)
    if len(numbers) != 1:
        field = "hours" if entry_type in ("work_hours", "overtime") else "amount"
        message = (
            f"Please confirm the {field}."
            if not numbers
            else f"More than one number was found. Please confirm the {field}."
        )
        return jsonify({
            "suggested_type": entry_type,
            "extracted_details": {},
            "needs_clarification": True,
            "message": message,
        })

    value = float(numbers[0]) if "." in numbers[0] else int(numbers[0])
    field = "hours" if entry_type in ("work_hours", "overtime") else "amount"
    return jsonify({
        "suggested_type": entry_type,
        "extracted_details": {field: value},
        "needs_clarification": False,
        "message": None,
    })


@app.post("/api/entries")
def create_entry():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON object is required."}), 400
    if payload.get("confirmed") is not True:
        return jsonify({
            "error": "Entry was not saved. Set confirmed to true after the worker reviews it."
        }), 400

    entry_type = payload.get("type")
    if not isinstance(entry_type, str) or entry_type not in ENTRY_TYPES:
        return jsonify({
            "error": "type must be work_hours, overtime, advance, or payment."
        }), 400
    if "expected_amount" in payload and entry_type != "work_hours":
        return jsonify({
            "error": "expected_amount is only valid for work_hours entries."
        }), 400

    recognized_text = payload.get("recognized_text")
    if not isinstance(recognized_text, str) or not recognized_text.strip():
        return jsonify({"error": "recognized_text must be a non-empty string."}), 400

    entry_date = payload.get("date")
    if entry_date is not None:
        if not isinstance(entry_date, str):
            return jsonify({"error": "date must use YYYY-MM-DD format."}), 400
        try:
            parsed_date = date_type.fromisoformat(entry_date)
        except ValueError:
            return jsonify({"error": "date must use YYYY-MM-DD format."}), 400
        if parsed_date.isoformat() != entry_date:
            return jsonify({"error": "date must use YYYY-MM-DD format."}), 400

    site_name = payload.get("site_name")
    if site_name is not None and not isinstance(site_name, str):
        return jsonify({"error": "site_name must be a string or null."}), 400

    required_field = (
        "hours" if entry_type in ("work_hours", "overtime") else "amount"
    )
    required_value_error = (
        f"{required_field} must be a positive finite number for {entry_type} entries."
    )
    numeric_values = {}
    for field in ("hours", "amount", "expected_amount"):
        value = payload.get(field)
        if field == "expected_amount" and field in payload and value is None:
            return jsonify({
                "error": "expected_amount must be a finite, non-negative number."
            }), 400
        if value is not None:
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                if field == "expected_amount":
                    return jsonify({
                        "error": "expected_amount must be a finite, non-negative number."
                    }), 400
                if field == required_field:
                    return jsonify({"error": required_value_error}), 400
                return jsonify({"error": f"{field} must be a number or null."}), 400
            if isinstance(value, int) and not -(2**63) <= value < 2**63:
                return jsonify({"error": f"{field} is outside the supported range."}), 400
            if isinstance(value, float) and not math.isfinite(value):
                if field == "expected_amount":
                    return jsonify({
                        "error": "expected_amount must be a finite, non-negative number."
                    }), 400
                if field == required_field:
                    return jsonify({"error": required_value_error}), 400
                return jsonify({"error": f"{field} must be a finite number."}), 400
        numeric_values[field] = value

    if (
        numeric_values["expected_amount"] is not None
        and numeric_values["expected_amount"] < 0
    ):
        return jsonify({
            "error": "expected_amount must be a non-negative number."
        }), 400

    if numeric_values[required_field] is None or numeric_values[required_field] <= 0:
        return jsonify({"error": required_value_error}), 400

    visibility = payload.get("visibility", "private")
    if visibility != "private":
        return jsonify({
            "error": "New entries must be private. Share an entry after it has been saved."
        }), 400

    values = (
        entry_type,
        recognized_text.strip(),
        entry_date,
        site_name.strip() if site_name is not None else None,
        numeric_values["hours"],
        numeric_values["amount"],
        numeric_values["expected_amount"],
        visibility,
        DEMO_WORKER_ID,
    )

    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        with connection:
            cursor = connection.execute(
                """
                INSERT INTO entries
                    (type, recognized_text, date, site_name, hours, amount,
                     expected_amount, visibility, worker_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                values,
            )
            row = connection.execute(
                "SELECT * FROM entries WHERE id = ?", (cursor.lastrowid,)
            ).fetchone()
            saved_entry = dict(row)

    return jsonify(saved_entry), 201


@app.get("/api/entries")
def list_entries():
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        rows = connection.execute(
            "SELECT * FROM entries WHERE worker_id = ? ORDER BY id",
            (DEMO_WORKER_ID,),
        ).fetchall()
    return jsonify({"entries": [dict(row) for row in rows]})

from summary import summary_bp
app.register_blueprint(summary_bp)

@app.post("/api/workers/worker-demo/entries/<int:entry_id>/shares")
def share_entry(entry_id):
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON object is required."}), 400
    if payload.get("contractor_id") != DEMO_CONTRACTOR_ID:
        return jsonify({"error": "contractor_id must be contractor-demo."}), 400

    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        with connection:
            entry = connection.execute(
                "SELECT id FROM entries WHERE id = ? AND worker_id = ?",
                (entry_id, DEMO_WORKER_ID),
            ).fetchone()
            if entry is None:
                return jsonify({"error": "Worker entry not found."}), 404

            existing_share = connection.execute(
                "SELECT id FROM entry_shares WHERE entry_id = ? AND contractor_id = ?",
                (entry_id, DEMO_CONTRACTOR_ID),
            ).fetchone()
            if existing_share is not None:
                return jsonify({"error": "Entry is already shared with this contractor."}), 409

            shared_at = current_timestamp()
            cursor = connection.execute(
                """
                INSERT INTO entry_shares (entry_id, worker_id, contractor_id, shared_at)
                VALUES (?, ?, ?, ?)
                """,
                (entry_id, DEMO_WORKER_ID, DEMO_CONTRACTOR_ID, shared_at),
            )
            share = {
                "id": cursor.lastrowid,
                "entry_id": entry_id,
                "worker_id": DEMO_WORKER_ID,
                "contractor_id": DEMO_CONTRACTOR_ID,
                "shared_at": shared_at,
            }

    return jsonify({"share": share}), 201


@app.get("/api/contractors/contractor-demo/entries")
def contractor_entries():
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        rows = connection.execute(
            """
            SELECT e.id, e.type, e.recognized_text, e.date, e.site_name,
                   e.hours, e.amount, e.expected_amount,
                   s.id AS share_id, s.contractor_id, s.shared_at
            FROM entry_shares AS s
            JOIN entries AS e ON e.id = s.entry_id
            WHERE s.contractor_id = ? AND s.worker_id = ? AND e.worker_id = ?
            ORDER BY e.id
            """,
            (DEMO_CONTRACTOR_ID, DEMO_WORKER_ID, DEMO_WORKER_ID),
        ).fetchall()
        entries = []
        for row in rows:
            entry = dict(row)
            entry["share"] = {
                "contractor_id": entry.pop("contractor_id"),
                "shared_at": entry.pop("shared_at"),
            }
            share_id = entry.pop("share_id")
            entry["responses"] = [
                response_dict(response)
                for response in connection.execute(
                    """
                    SELECT id, response_type, suggested_values, response_timestamp
                    FROM contractor_responses
                    WHERE share_id = ?
                    ORDER BY id
                    """,
                    (share_id,),
                ).fetchall()
            ]
            entries.append(entry)
    return jsonify({"contractor_id": DEMO_CONTRACTOR_ID, "entries": entries})


@app.post("/api/contractors/contractor-demo/entries/<int:entry_id>/responses")
def respond_to_entry(entry_id):
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON object is required."}), 400
    if "response_date" in payload:
        return jsonify({"error": "response_date is recorded by the server."}), 400

    response_type = payload.get("response_type")
    if not isinstance(response_type, str) or response_type not in CONTRACTOR_RESPONSE_TYPES:
        return jsonify({
            "error": "response_type must be acknowledge, suggest_correction, or disagree."
        }), 400

    suggested_values = payload.get("suggested_values", {})
    if not isinstance(suggested_values, dict):
        return jsonify({"error": "suggested_values must be a JSON object."}), 400

    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        with connection:
            share = connection.execute(
                """
                SELECT id FROM entry_shares
                WHERE entry_id = ? AND contractor_id = ? AND worker_id = ?
                """,
                (entry_id, DEMO_CONTRACTOR_ID, DEMO_WORKER_ID),
            ).fetchone()
            if share is None:
                return jsonify({"error": "Shared entry not found."}), 404

            response_timestamp = current_timestamp()
            cursor = connection.execute(
                """
                INSERT INTO contractor_responses
                    (share_id, response_type, suggested_values, response_timestamp)
                VALUES (?, ?, ?, ?)
                """,
                (
                    share["id"],
                    response_type,
                    json.dumps(suggested_values, ensure_ascii=False),
                    response_timestamp,
                ),
            )
            response = {
                "id": cursor.lastrowid,
                "entry_id": entry_id,
                "contractor_id": DEMO_CONTRACTOR_ID,
                "response_type": response_type,
                "suggested_values": suggested_values,
                "response_timestamp": response_timestamp,
            }

    return jsonify({"response": response}), 201


@app.post("/api/workers/worker-demo/agreements")
def create_work_agreement():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON object is required."}), 400

    text_fields = ("work_description", "payment_frequency", "work_site", "agreement_date")
    for field in text_fields:
        if not isinstance(payload.get(field), str) or not payload[field].strip():
            return jsonify({"error": f"{field} must be a non-empty string."}), 400

    pay_basis = payload.get("pay_basis")
    if not isinstance(pay_basis, str) or pay_basis not in AGREEMENT_PAY_BASES:
        return jsonify({"error": "pay_basis must be daily, hourly, or task."}), 400

    pay_amount = payload.get("pay_amount")
    if not is_positive_finite_number(pay_amount):
        return jsonify({"error": "pay_amount must be a positive finite number."}), 400

    expected_hours = payload.get("expected_hours")
    if expected_hours is not None and not is_positive_finite_number(expected_hours):
        return jsonify({"error": "expected_hours must be a positive finite number or null."}), 400

    overtime_terms = payload.get("overtime_terms")
    if overtime_terms is not None and not isinstance(overtime_terms, str):
        return jsonify({"error": "overtime_terms must be a string or null."}), 400
    if overtime_terms is not None:
        overtime_terms = overtime_terms.strip() or None

    agreement_date = payload["agreement_date"]
    try:
        parsed_date = date_type.fromisoformat(agreement_date)
    except ValueError:
        return jsonify({"error": "agreement_date must use YYYY-MM-DD format."}), 400
    if parsed_date.isoformat() != agreement_date:
        return jsonify({"error": "agreement_date must use YYYY-MM-DD format."}), 400

    created_at = current_timestamp()
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        with connection:
            cursor = connection.execute(
                """
                INSERT INTO work_agreements
                    (worker_id, work_description, pay_basis, pay_amount,
                     expected_hours, overtime_terms, payment_frequency, work_site,
                     agreement_date, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    DEMO_WORKER_ID,
                    payload["work_description"].strip(),
                    pay_basis,
                    pay_amount,
                    expected_hours,
                    overtime_terms,
                    payload["payment_frequency"].strip(),
                    payload["work_site"].strip(),
                    agreement_date,
                    created_at,
                ),
            )
            row = connection.execute(
                "SELECT * FROM work_agreements WHERE id = ?", (cursor.lastrowid,)
            ).fetchone()
            agreement = agreement_with_relations(connection, row)

    return jsonify(agreement), 201


@app.get("/api/workers/worker-demo/agreements")
def worker_agreements():
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        rows = connection.execute(
            "SELECT * FROM work_agreements WHERE worker_id = ? ORDER BY id",
            (DEMO_WORKER_ID,),
        ).fetchall()
        agreements = [agreement_with_relations(connection, row) for row in rows]
    return jsonify({"worker_id": DEMO_WORKER_ID, "agreements": agreements})


@app.post("/api/workers/worker-demo/agreements/<int:agreement_id>/shares")
def share_work_agreement(agreement_id):
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON object is required."}), 400
    if payload.get("contractor_id") != DEMO_CONTRACTOR_ID:
        return jsonify({"error": "contractor_id must be contractor-demo."}), 400

    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        with connection:
            agreement = connection.execute(
                "SELECT id FROM work_agreements WHERE id = ? AND worker_id = ?",
                (agreement_id, DEMO_WORKER_ID),
            ).fetchone()
            if agreement is None:
                return jsonify({"error": "Worker agreement not found."}), 404

            existing_share = connection.execute(
                """
                SELECT id FROM agreement_shares
                WHERE agreement_id = ? AND contractor_id = ?
                """,
                (agreement_id, DEMO_CONTRACTOR_ID),
            ).fetchone()
            if existing_share is not None:
                return jsonify({"error": "Agreement is already shared with this contractor."}), 409

            shared_at = current_timestamp()
            cursor = connection.execute(
                """
                INSERT INTO agreement_shares
                    (agreement_id, worker_id, contractor_id, shared_at)
                VALUES (?, ?, ?, ?)
                """,
                (agreement_id, DEMO_WORKER_ID, DEMO_CONTRACTOR_ID, shared_at),
            )
            share = {
                "id": cursor.lastrowid,
                "agreement_id": agreement_id,
                "worker_id": DEMO_WORKER_ID,
                "contractor_id": DEMO_CONTRACTOR_ID,
                "shared_at": shared_at,
            }

    return jsonify({"share": share}), 201


@app.get("/api/contractors/contractor-demo/agreements")
def contractor_agreements():
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        rows = connection.execute(
            """
            SELECT a.*
            FROM agreement_shares AS s
            JOIN work_agreements AS a ON a.id = s.agreement_id
            WHERE s.contractor_id = ? AND s.worker_id = ? AND a.worker_id = ?
            ORDER BY a.id
            """,
            (DEMO_CONTRACTOR_ID, DEMO_WORKER_ID, DEMO_WORKER_ID),
        ).fetchall()
        agreements = [agreement_with_relations(connection, row) for row in rows]
    return jsonify({"contractor_id": DEMO_CONTRACTOR_ID, "agreements": agreements})


@app.post("/api/contractors/contractor-demo/agreements/<int:agreement_id>/responses")
def respond_to_work_agreement(agreement_id):
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON object is required."}), 400
    if "response_date" in payload:
        return jsonify({"error": "response_date is recorded by the server."}), 400

    response_type = payload.get("response_type")
    if not isinstance(response_type, str) or response_type not in CONTRACTOR_RESPONSE_TYPES:
        return jsonify({
            "error": "response_type must be acknowledge, suggest_correction, or disagree."
        }), 400

    suggested_values = payload.get("suggested_values", {})
    if not isinstance(suggested_values, dict):
        return jsonify({"error": "suggested_values must be a JSON object."}), 400

    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        with connection:
            share = connection.execute(
                """
                SELECT id FROM agreement_shares
                WHERE agreement_id = ? AND contractor_id = ? AND worker_id = ?
                """,
                (agreement_id, DEMO_CONTRACTOR_ID, DEMO_WORKER_ID),
            ).fetchone()
            if share is None:
                return jsonify({"error": "Shared agreement not found."}), 404

            response_timestamp = current_timestamp()
            cursor = connection.execute(
                """
                INSERT INTO agreement_responses
                    (share_id, response_type, suggested_values, response_timestamp)
                VALUES (?, ?, ?, ?)
                """,
                (
                    share["id"],
                    response_type,
                    json.dumps(suggested_values, ensure_ascii=False),
                    response_timestamp,
                ),
            )
            response = {
                "id": cursor.lastrowid,
                "agreement_id": agreement_id,
                "contractor_id": DEMO_CONTRACTOR_ID,
                "response_type": response_type,
                "suggested_values": suggested_values,
                "response_timestamp": response_timestamp,
            }

    return jsonify({"response": response}), 201


@app.get("/api/workers/worker-demo/entries")
def worker_entries():
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        rows = connection.execute(
            "SELECT * FROM entries WHERE worker_id = ? ORDER BY id",
            (DEMO_WORKER_ID,),
        ).fetchall()
        entries = []
        for row in rows:
            entry = dict(row)
            entry["responses"] = responses_for_entry(connection, entry["id"])
            entries.append(entry)
    return jsonify({"worker_id": DEMO_WORKER_ID, "entries": entries})


@app.get("/api/workers/worker-demo/summary/weekly")
def worker_weekly_summary():
    week_start = request.args.get("week_start")
    if week_start is None:
        today = date_type.today()
        start_date = today - timedelta(days=today.weekday())
    else:
        try:
            start_date = date_type.fromisoformat(week_start)
        except ValueError:
            return jsonify({"error": "week_start must use YYYY-MM-DD format."}), 400
        if start_date.isoformat() != week_start:
            return jsonify({"error": "week_start must use YYYY-MM-DD format."}), 400

    end_date = start_date + timedelta(days=6)
    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        summary = connection.execute(
            """
            SELECT
                COUNT(*) AS entries_count,
                COUNT(DISTINCT e.date) AS days_with_entries,
                COALESCE(SUM(CASE WHEN e.type = 'work_hours' THEN e.hours ELSE 0 END), 0)
                    AS recorded_work_hours,
                COALESCE(SUM(CASE WHEN e.type = 'overtime' THEN e.hours ELSE 0 END), 0)
                    AS recorded_overtime_hours,
                COALESCE(SUM(CASE WHEN e.type = 'advance' THEN e.amount ELSE 0 END), 0)
                    AS advances_total,
                COALESCE(SUM(CASE WHEN e.type = 'payment' THEN e.amount ELSE 0 END), 0)
                    AS payments_received_total,
                COALESCE(SUM(
                    CASE WHEN e.type = 'work_hours' THEN e.expected_amount ELSE 0 END
                ), 0) AS recorded_expected_pay_total,
                COUNT(CASE
                    WHEN e.type = 'work_hours' AND e.expected_amount IS NOT NULL THEN 1
                END) AS entries_with_expected_amount,
                COUNT(DISTINCT CASE WHEN EXISTS (
                    SELECT 1
                    FROM entry_shares AS s
                    WHERE s.entry_id = e.id
                      AND s.worker_id = e.worker_id
                      AND s.contractor_id = ?
                      AND NOT EXISTS (
                          SELECT 1
                          FROM contractor_responses AS r
                          WHERE r.share_id = s.id
                      )
                ) THEN e.id END) AS entries_awaiting_contractor_response,
                COUNT(DISTINCT CASE WHEN EXISTS (
                    SELECT 1
                    FROM entry_shares AS s
                    JOIN contractor_responses AS r ON r.share_id = s.id
                    WHERE s.entry_id = e.id
                      AND s.worker_id = e.worker_id
                      AND s.contractor_id = ?
                      AND r.response_type = 'disagree'
                ) THEN e.id END) AS entries_marked_disputed
            FROM entries AS e
            WHERE e.worker_id = ?
              AND e.date >= ?
              AND e.date <= ?
            """,
            (
                DEMO_CONTRACTOR_ID,
                DEMO_CONTRACTOR_ID,
                DEMO_WORKER_ID,
                start_date.isoformat(),
                end_date.isoformat(),
            ),
        ).fetchone()

    comparison_available = summary["entries_with_expected_amount"] > 0
    recorded_expected_pay_total = summary["recorded_expected_pay_total"]
    payments_received_total = summary["payments_received_total"]
    return jsonify({
        "worker_id": DEMO_WORKER_ID,
        "period_start": start_date.isoformat(),
        "period_end": end_date.isoformat(),
        "days_with_entries": {
            "count": summary["days_with_entries"],
            "out_of": 7,
        },
        "entries_count": summary["entries_count"],
        "recorded_work_hours": summary["recorded_work_hours"],
        "recorded_overtime_hours": summary["recorded_overtime_hours"],
        "advances_total": summary["advances_total"],
        "recorded_expected_pay_total": recorded_expected_pay_total,
        "payments_received_total": payments_received_total,
        "recorded_difference": (
            recorded_expected_pay_total - payments_received_total
            if comparison_available
            else None
        ),
        "comparison_available": comparison_available,
        "entries_awaiting_contractor_response":
            summary["entries_awaiting_contractor_response"],
        "entries_marked_disputed": summary["entries_marked_disputed"],
    })


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
