import json
import math
import re
import sqlite3
from contextlib import closing
from datetime import date as date_type, datetime, timedelta, timezone
from pathlib import Path

from flask import Flask, jsonify, request

app = Flask(__name__)

DATABASE_PATH = Path(__file__).resolve().with_name("kaamsathi.db")
DEMO_WORKER_ID = "worker-demo"
DEMO_CONTRACTOR_ID = "contractor-demo"
ENTRY_TYPES = {"work_hours", "overtime", "advance", "payment"}
CONTRACTOR_RESPONSE_TYPES = {"acknowledge", "suggest_correction", "disagree"}

ENTRY_KEYWORDS = {
    "overtime": ("ओवरटाइम", "ओवर टाइम", "अतिरिक्त समय", "overtime", "extra time"),
    "advance": ("अग्रिम", "एडवांस", "पेशगी", "advance"),
    "payment": ("भुगतान", "पेमेंट", "पैसे मिले", "मजदूरी मिली", "payment", "paid"),
    "work_hours": ("काम किया", "काम के घंटे", "घंटे काम", "work hours", "worked"),
}
NUMBER_PATTERN = re.compile(r"\d+(?:\.\d+)?")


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


@app.get("/api/health")
def health():
    return jsonify({"status": "ok"})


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
            SELECT e.*, s.id AS share_id, s.contractor_id, s.shared_at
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
