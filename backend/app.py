import math
import re
import sqlite3
from contextlib import closing
from datetime import date as date_type
from pathlib import Path

from flask import Flask, jsonify, request

app = Flask(__name__)

DATABASE_PATH = Path(__file__).resolve().with_name("kaamsathi.db")
ENTRY_TYPES = {"work_hours", "overtime", "advance", "payment"}
VISIBILITIES = {"private", "shared"}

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
    return connection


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
            visibility TEXT NOT NULL DEFAULT 'private'
                CHECK (visibility IN ('private', 'shared'))
        )
        """
    )
    connection.commit()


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

    numeric_values = {}
    for field in ("hours", "amount"):
        value = payload.get(field)
        if value is not None:
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                return jsonify({"error": f"{field} must be a number or null."}), 400
            if isinstance(value, int) and not -(2**63) <= value < 2**63:
                return jsonify({"error": f"{field} is outside the supported range."}), 400
            if isinstance(value, float) and not math.isfinite(value):
                return jsonify({"error": f"{field} must be a finite number."}), 400
        numeric_values[field] = value

    visibility = payload.get("visibility", "private")
    if not isinstance(visibility, str) or visibility not in VISIBILITIES:
        return jsonify({"error": "visibility must be private or shared."}), 400

    values = (
        entry_type,
        recognized_text.strip(),
        entry_date,
        site_name.strip() if site_name is not None else None,
        numeric_values["hours"],
        numeric_values["amount"],
        visibility,
    )

    with closing(get_db_connection()) as connection:
        initialize_database(connection)
        with connection:
            cursor = connection.execute(
                """
                INSERT INTO entries
                    (type, recognized_text, date, site_name, hours, amount, visibility)
                VALUES (?, ?, ?, ?, ?, ?, ?)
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
            "SELECT * FROM entries ORDER BY id"
        ).fetchall()
    return jsonify({"entries": [dict(row) for row in rows]})

from summary import summary_bp
app.register_blueprint(summary_bp)

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
