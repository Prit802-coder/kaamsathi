import sqlite3
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path

from flask import Blueprint, jsonify, send_from_directory

summary_bp = Blueprint("summary", __name__)
DATABASE_PATH = Path(__file__).resolve().with_name("kaamsathi.db")
DISCLAIMER_EN = "This summary is based only on the entries you recorded."
DISCLAIMER_HI = "यह सारांश केवल आपके दर्ज किए गए रिकॉर्ड पर आधारित है।"


def load_entries():
    try:
        with closing(sqlite3.connect(DATABASE_PATH)) as connection:
            connection.row_factory = sqlite3.Row
            rows = connection.execute("SELECT * FROM entries").fetchall()
        return [dict(row) for row in rows]
    except sqlite3.OperationalError:
        return []


@summary_bp.get("/api/summary")
def weekly_summary():
    today = date.today()
    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)
    start, end = week_start.isoformat(), week_end.isoformat()

    entries = load_entries()
    week = [e for e in entries if e["date"] and start <= e["date"] <= end]
    undated = len([e for e in entries if not e["date"]])

    def total(kind, field):
        return sum((e[field] or 0) for e in week if e["type"] == kind)

    days_worked = len({e["date"] for e in week if e["type"] in ("work_hours", "overtime")})
    hours = total("work_hours", "hours")
    overtime = total("overtime", "hours")
    advances = total("advance", "amount")
    payments = total("payment", "amount")

    if not week:
        spoken_en = "No entries are recorded for this week. " + DISCLAIMER_EN
        spoken_hi = "इस हफ्ते कोई एंट्री दर्ज नहीं है। " + DISCLAIMER_HI
    else:
        spoken_en = (
            f"This week you recorded {days_worked} work days, {hours:g} hours, "
            f"{overtime:g} overtime hours, advances of {advances:g} rupees, "
            f"and payments of {payments:g} rupees. " + DISCLAIMER_EN
        )
        spoken_hi = (
            f"इस हफ्ते आपने {days_worked} दिन काम, {hours:g} घंटे, "
            f"{overtime:g} घंटे ओवरटाइम, {advances:g} रुपये एडवांस, "
            f"और {payments:g} रुपये भुगतान दर्ज किया। " + DISCLAIMER_HI
        )

    return jsonify({
        "week_start": start,
        "week_end": end,
        "days_worked": days_worked,
        "total_hours": hours,
        "total_overtime_hours": overtime,
        "total_advances": advances,
        "total_payments": payments,
        "entries_in_week": len(week),
        "entries_without_date": undated,
        "expected_pay_comparison": None,
        "note": DISCLAIMER_EN,
        "spoken_text_en": spoken_en,
        "spoken_text_hi": spoken_hi,
    })
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"


@summary_bp.get("/ledger")
def ledger_page():
    return send_from_directory(FRONTEND_DIR, "ledger.html")