"""Data bot for 'Ambiançage de pro' (F1 + MotoGP + French RSS).

Pure Python 3.12 stdlib (zero external pip dependencies).
Generates JSON data bundles into web/data/ for the static GitHub Pages PWA.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import email.utils
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
BOT_DIR = Path(__file__).resolve().parent
CACHE_DIR = BOT_DIR / "cache"
OUT_DIR = ROOT_DIR / "web" / "data"

if str(BOT_DIR) not in sys.path:
    sys.path.insert(0, str(BOT_DIR))

from calendars_2027 import (  # noqa: E402
    F1_TEAM_COLORS,
    MOTOGP_CONSTRUCTOR_COLORS,
    build_f1_2027_rounds,
    build_motogp_2027_rounds,
    resolve_motogp_team_meta,
)

USER_AGENT = "Mozilla/5.0 AmbiancageDeProBot/1.0 (+https://github.com/ambiancage-de-pro)"
JOLPICA_BASE = "https://api.jolpi.ca/ergast/f1"
MOTOGP_BASE = "https://api.motogp.pulselive.com/motogp/v1/results"

RSS_FEEDS = [
    ("Motorsport.com FR", "https://fr.motorsport.com/rss/f1/news/", "f1"),
    ("Nextgen-Auto", "https://motorsport.nextgen-auto.com/spip.php?page=backend", "f1"),
    ("Motorsport.com FR", "https://fr.motorsport.com/rss/motogp/news/", "motogp"),
    ("GP Inside", "https://www.gp-inside.com/feed/", "motogp"),
    ("Paddock-GP", "https://www.paddock-gp.com/feed/", "mixed"),
]

F1_COUNTRY_FR = {
    "Australia": ("Australie", "AU"),
    "China": ("Chine", "CN"),
    "Japan": ("Japon", "JP"),
    "Bahrain": ("Bahreïn", "BH"),
    "Saudi Arabia": ("Arabie saoudite", "SA"),
    "USA": ("États-Unis", "US"),
    "United States": ("États-Unis", "US"),
    "Italy": ("Italie", "IT"),
    "Monaco": ("Monaco", "MC"),
    "Spain": ("Espagne", "ES"),
    "Canada": ("Canada", "CA"),
    "Austria": ("Autriche", "AT"),
    "UK": ("Royaume-Uni", "GB"),
    "Great Britain": ("Royaume-Uni", "GB"),
    "Belgium": ("Belgique", "BE"),
    "Hungary": ("Hongrie", "HU"),
    "Netherlands": ("Pays-Bas", "NL"),
    "Azerbaijan": ("Azerbaïdjan", "AZ"),
    "Singapore": ("Singapour", "SG"),
    "Mexico": ("Mexique", "MX"),
    "Brazil": ("Brésil", "BR"),
    "Qatar": ("Qatar", "QA"),
    "UAE": ("Émirats arabes unis", "AE"),
    "Portugal": ("Portugal", "PT"),
    "Turkey": ("Turquie", "TR"),
}

F1_RACE_NAMES_FR = {
    "Australian Grand Prix": "GP d'Australie",
    "Chinese Grand Prix": "GP de Chine",
    "Japanese Grand Prix": "GP du Japon",
    "Bahrain Grand Prix": "GP de Bahreïn",
    "Saudi Arabian Grand Prix": "GP d'Arabie saoudite",
    "Miami Grand Prix": "GP de Miami",
    "Emilia Romagna Grand Prix": "GP d'Émilie-Romagne",
    "Monaco Grand Prix": "GP de Monaco",
    "Spanish Grand Prix": "GP d'Espagne",
    "Canadian Grand Prix": "GP du Canada",
    "Austrian Grand Prix": "GP d'Autriche",
    "British Grand Prix": "GP de Grande-Bretagne",
    "Belgian Grand Prix": "GP de Belgique",
    "Hungarian Grand Prix": "GP de Hongrie",
    "Dutch Grand Prix": "GP des Pays-Bas",
    "Italian Grand Prix": "GP d'Italie",
    "Azerbaijan Grand Prix": "GP d'Azerbaïdjan",
    "Singapore Grand Prix": "GP de Singapour",
    "United States Grand Prix": "GP des États-Unis",
    "Mexico City Grand Prix": "GP du Mexique",
    "São Paulo Grand Prix": "GP du Brésil",
    "Brazilian Grand Prix": "GP du Brésil",
    "Las Vegas Grand Prix": "GP de Las Vegas",
    "Qatar Grand Prix": "GP du Qatar",
    "Abu Dhabi Grand Prix": "GP d'Abou Dhabi",
    "Portuguese Grand Prix": "GP du Portugal",
    "Turkish Grand Prix": "GP de Turquie",
    "Madrid Grand Prix": "GP de Madrid",
}

MOTOGP_NAMES_FR = {
    "THA": "GP de Thaïlande",
    "ARG": "GP d'Argentine",
    "AME": "GP des Amériques",
    "USA": "GP des États-Unis",
    "QAT": "GP du Qatar",
    "SPA": "GP d'Espagne",
    "FRA": "GP de France",
    "GBR": "GP de Grande-Bretagne",
    "ARA": "GP d'Aragón",
    "ITA": "GP d'Italie",
    "NED": "GP des Pays-Bas",
    "GER": "GP d'Allemagne",
    "CZE": "GP de Tchéquie",
    "AUT": "GP d'Autriche",
    "HUN": "GP de Hongrie",
    "CAT": "GP de Catalogne",
    "RSM": "GP de Saint-Marin",
    "JPN": "GP du Japon",
    "INA": "GP d'Indonésie",
    "AUS": "GP d'Australie",
    "MAL": "GP de Malaisie",
    "POR": "GP du Portugal",
    "VAL": "GP de Valence",
    "BRA": "GP du Brésil",
    "IND": "GP d'Inde",
    "KAZ": "GP du Kazakhstan",
}

TAG_STRIP_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")


def http_get_text(url: str, timeout: int = 20, retries: int = 4, delay: float = 0.0) -> str:
    if delay > 0:
        time.sleep(delay)
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as err:
            last_err = err
            if err.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                wait = (1.5 ** attempt) * 1.4
                time.sleep(wait)
                continue
            raise
        except Exception as err:  # pragma: no cover - network flakiness
            last_err = err
            if attempt < retries - 1:
                time.sleep((1.5 ** attempt) * 1.2)
                continue
            raise
    assert last_err is not None
    raise last_err


def http_get_json(url: str, timeout: int = 20, retries: int = 4, delay: float = 0.0) -> dict | list:
    return json.loads(http_get_text(url, timeout=timeout, retries=retries, delay=delay))


def iso_utc_from_parts(date_str: str | None, time_str: str | None) -> str | None:
    if not date_str:
        return None
    if not time_str:
        return f"{date_str}T12:00:00Z"
    t = time_str.strip()
    if t.endswith("Z"):
        return f"{date_str}T{t}"
    return f"{date_str}T{t}Z"


def normalize_iso_utc(raw: str | None) -> str | None:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return raw


def parse_gap_seconds(gap_str: str | None) -> float | None:
    if gap_str is None:
        return None
    s = str(gap_str).strip().lstrip("+").rstrip("sS").strip()
    if not s or "lap" in s.lower() or "tour" in s.lower():
        return None
    if ":" in s:
        parts = s.split(":")
        try:
            if len(parts) == 2:
                return int(parts[0]) * 60.0 + float(parts[1])
            if len(parts) == 3:
                return int(parts[0]) * 3600.0 + int(parts[1]) * 60.0 + float(parts[2])
        except ValueError:
            return None
    try:
        return float(s)
    except ValueError:
        return None


def round_half(val: float) -> float:
    return max(1.5, min(5.0, round(val * 2.0) / 2.0))


def compute_excitement(
    race_results: list[dict],
    condition_track: str | None = None,
    has_sprint: bool = False,
) -> dict | None:
    """Compute a strictly spoiler-free excitement rating (1.5..5.0) and neutral tags."""
    if not race_results:
        return None

    score = 2.6
    tags: list[str] = []

    p1 = next((r for r in race_results if r.get("position") == 1), None)
    p2 = next((r for r in race_results if r.get("position") == 2), None)
    p3 = next((r for r in race_results if r.get("position") == 3), None)

    gap_12 = parse_gap_seconds(p2.get("gap")) if p2 else None
    gap_13 = parse_gap_seconds(p3.get("gap")) if p3 else None

    if gap_12 is not None:
        if gap_12 < 0.8:
            score += 1.2
            tags.append("Arrivée très serrée")
        elif gap_12 < 2.2:
            score += 0.85
            tags.append("Duel final serré")
        elif gap_12 < 5.0:
            score += 0.45
        elif gap_12 > 18.0:
            score -= 0.55

    if gap_13 is not None and gap_13 < 4.5 and "Arrivée très serrée" not in tags:
        score += 0.35

    # Position changes (grid vs finish)
    deltas = []
    for r in race_results:
        pos = r.get("position")
        grid = r.get("grid")
        if isinstance(pos, int) and isinstance(grid, int) and grid > 0 and not r.get("dnf"):
            deltas.append(abs(grid - pos))
    if deltas:
        avg_delta = sum(deltas) / len(deltas)
        if avg_delta >= 3.4:
            score += 0.75
            tags.append("Peloton très animé")
        elif avg_delta >= 2.2:
            score += 0.4
            tags.append("Belles remontées")

    # Winner did not start from pole (pure boolean signal, zero names)
    if p1 and isinstance(p1.get("grid"), int) and p1["grid"] > 1:
        score += 0.35 if p1["grid"] <= 3 else 0.65
        if p1["grid"] >= 4 and len(tags) < 3:
            tags.append("Scénario imprévisible")

    # Retirements / attrition
    dnf_count = sum(1 for r in race_results if r.get("dnf"))
    if dnf_count >= 5:
        score += 0.5
        tags.append("Rebondissements")
    elif dnf_count >= 3:
        score += 0.25

    # Track weather condition (MotoGP provides it reliably)
    if condition_track:
        tr = condition_track.lower()
        if any(k in tr for k in ("wet", "rain", "damp", "mixed")):
            score += 0.65
            tags.append("Piste piégeuse")

    if has_sprint and score < 4.5:
        score += 0.15

    rating = round_half(score)
    if rating >= 4.5:
        label = "À voir absolument"
    elif rating >= 4.0:
        label = "Très bon GP"
    elif rating >= 3.0:
        label = "GP solide"
    else:
        label = "Course tactique"

    return {
        "rating": rating,
        "label": label,
        "tags": tags[:2],
    }


def _team_color_f1(name: str) -> str:
    if name in F1_TEAM_COLORS:
        return F1_TEAM_COLORS[name]
    low = name.lower()
    for k, v in F1_TEAM_COLORS.items():
        if k.lower() in low:
            return v
    return "#94A3B8"


def _constructor_color_motogp(name: str) -> str:
    if name in MOTOGP_CONSTRUCTOR_COLORS:
        return MOTOGP_CONSTRUCTOR_COLORS[name]
    low = name.lower()
    for k, v in MOTOGP_CONSTRUCTOR_COLORS.items():
        if k.lower() in low:
            return v
    return "#94A3B8"


def _jolpica_paginate_races(year: int, resource: str) -> dict[int, list[dict]]:
    """Fetch all paginated races for a Jolpica resource (results, qualifying, sprint)."""
    offset = 0
    limit = 100
    by_round: dict[int, list[dict]] = {}
    key_map = {
        "results": "Results",
        "qualifying": "QualifyingResults",
        "sprint": "SprintResults",
    }
    row_key = key_map[resource]
    while True:
        url = f"{JOLPICA_BASE}/{year}/{resource}.json?limit={limit}&offset={offset}"
        data = http_get_json(url, delay=0.35)
        mr = data["MRData"]
        total = int(mr.get("total", 0))
        races = mr.get("RaceTable", {}).get("Races", [])
        for race in races:
            rnd = int(race["round"])
            rows = race.get(row_key, [])
            by_round.setdefault(rnd, []).extend(rows)
        offset += limit
        if offset >= total or not races:
            break
    return by_round


def _is_f1_dnf(position_text: str | None, status: str | None) -> bool:
    pt = (position_text or "").strip().upper()
    if pt in ("R", "D", "E", "W", "F", "N"):
        return True
    st = (status or "").strip()
    if not st:
        return False
    if st in ("Finished", "Lapped") or st.startswith("+") or st.endswith("Lap") or st.endswith("Laps"):
        return False
    return True


def fetch_f1_season(year: int) -> dict:
    cal_data = http_get_json(f"{JOLPICA_BASE}/{year}.json", delay=0.2)
    races = cal_data["MRData"]["RaceTable"]["Races"]

    if not races:
        if year == 2027:
            return {
                "series": "f1",
                "season": 2027,
                "source": "Calendrier officiel FIA 2027 (en attente de données live Jolpica)",
                "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "pointsSystem": "sum_all_drivers",
                "roster": [],
                "rounds": build_f1_2027_rounds(),
            }
        return {
            "series": "f1",
            "season": year,
            "source": "Jolpica-F1",
            "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "pointsSystem": "sum_all_drivers",
            "roster": [],
            "rounds": [],
        }

    results_by_rnd = _jolpica_paginate_races(year, "results")
    qual_by_rnd = _jolpica_paginate_races(year, "qualifying")
    sprint_by_rnd = _jolpica_paginate_races(year, "sprint")

    rounds: list[dict] = []
    roster_map: dict[str, dict] = {}

    for race in races:
        rnd = int(race["round"])
        raw_name = race["raceName"]
        name_fr = F1_RACE_NAMES_FR.get(raw_name, raw_name)
        loc = race["Circuit"]["Location"]
        country_en = loc.get("country", "")
        country_fr, cc = F1_COUNTRY_FR.get(country_en, (country_en, ""))

        qual_info = race.get("Qualifying") or {}
        sprint_info = race.get("Sprint") or {}
        has_sprint = bool(sprint_info) or rnd in sprint_by_rnd

        qual_rows = []
        for q in qual_by_rnd.get(rnd, []):
            d = q["Driver"]
            c = q["Constructor"]
            did = d["driverId"]
            dname = f"{d['givenName']} {d['familyName']}"
            cname = c["name"]
            ccolor = _team_color_f1(cname)
            row = {
                "position": int(q["position"]),
                "driverId": did,
                "code": d.get("code") or d["familyName"][:3].upper(),
                "number": int(d.get("permanentNumber") or q.get("number") or 0),
                "name": dname,
                "nationality": d.get("nationality", ""),
                "constructorId": c["constructorId"],
                "constructor": cname,
                "teamColor": ccolor,
                "q1": q.get("Q1"),
                "q2": q.get("Q2"),
                "q3": q.get("Q3"),
                "bestTime": q.get("Q3") or q.get("Q2") or q.get("Q1"),
            }
            qual_rows.append(row)
            roster_map[did] = {
                "driverId": did,
                "code": row["code"],
                "number": row["number"],
                "name": dname,
                "nationality": row["nationality"],
                "constructorId": row["constructorId"],
                "constructor": cname,
                "teamColor": ccolor,
            }
        qual_rows.sort(key=lambda x: x["position"])

        def _convert_race_rows(raw_rows: list[dict]) -> list[dict]:
            out = []
            for r in raw_rows:
                d = r["Driver"]
                c = r["Constructor"]
                did = d["driverId"]
                dname = f"{d['givenName']} {d['familyName']}"
                cname = c["name"]
                ccolor = _team_color_f1(cname)
                pt = r.get("positionText")
                status = r.get("status", "")
                fl = r.get("FastestLap") or {}
                fl_rank = int(fl["rank"]) if fl.get("rank") else None
                pos = int(r["position"]) if r.get("position") else None
                t_obj = r.get("Time") or {}
                gap = t_obj.get("time")
                if pos and pos > 1 and not gap and status.startswith("+"):
                    gap = status
                item = {
                    "position": pos,
                    "positionText": pt,
                    "grid": int(r.get("grid") or 0),
                    "driverId": did,
                    "code": d.get("code") or d["familyName"][:3].upper(),
                    "number": int(d.get("permanentNumber") or r.get("number") or 0),
                    "name": dname,
                    "nationality": d.get("nationality", ""),
                    "constructorId": c["constructorId"],
                    "constructor": cname,
                    "teamColor": ccolor,
                    "points": float(r.get("points") or 0),
                    "status": status,
                    "dnf": _is_f1_dnf(pt, status),
                    "laps": int(r.get("laps") or 0),
                    "gap": gap,
                    "fastestLap": fl_rank == 1,
                    "fastestLapTime": fl.get("Time", {}).get("time"),
                }
                out.append(item)
                roster_map[did] = {
                    "driverId": did,
                    "code": item["code"],
                    "number": item["number"],
                    "name": dname,
                    "nationality": item["nationality"],
                    "constructorId": item["constructorId"],
                    "constructor": cname,
                    "teamColor": ccolor,
                }
            out.sort(key=lambda x: (x["position"] is None, x["position"] or 999))
            return out

        sprint_rows = _convert_race_rows(sprint_by_rnd.get(rnd, []))
        race_rows = _convert_race_rows(results_by_rnd.get(rnd, []))

        sessions: dict[str, dict] = {
            "qualif": {
                "startUtc": iso_utc_from_parts(qual_info.get("date") or race.get("date"), qual_info.get("time")),
                "hasResults": bool(qual_rows),
                "results": qual_rows,
            }
        }
        if has_sprint:
            sessions["sprint"] = {
                "startUtc": iso_utc_from_parts(sprint_info.get("date") or race.get("date"), sprint_info.get("time")),
                "hasResults": bool(sprint_rows),
                "results": sprint_rows,
            }
        sessions["race"] = {
            "startUtc": iso_utc_from_parts(race.get("date"), race.get("time")),
            "hasResults": bool(race_rows),
            "results": race_rows,
        }

        excitement = compute_excitement(race_rows, has_sprint=has_sprint) if race_rows else None

        rounds.append(
            {
                "round": rnd,
                "id": f"f1-{year}-r{rnd:02d}",
                "name": name_fr,
                "circuit": race["Circuit"]["circuitName"],
                "locality": loc.get("locality", ""),
                "country": country_fr,
                "countryCode": cc,
                "dateStart": (race.get("FirstPractice") or {}).get("date") or race.get("date"),
                "dateEnd": race.get("date"),
                "hasSprint": has_sprint,
                "timesEstimated": False,
                "sessions": sessions,
                "excitement": excitement,
            }
        )

    roster = sorted(roster_map.values(), key=lambda x: (x["constructor"], x["name"]))
    return {
        "series": "f1",
        "season": year,
        "source": "Jolpica-F1",
        "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "pointsSystem": "sum_all_drivers",
        "roster": roster,
        "rounds": rounds,
    }


def _rider_code(full_name: str) -> str:
    parts = [p for p in full_name.strip().split() if p]
    if not parts:
        return "UNK"
    last = re.sub(r"[^A-Za-zÀ-ÿ]", "", parts[-1])
    return last[:3].upper()


def _parse_motogp_event(event: dict, rnd: int, year: int, cat_uuid: str) -> dict:
    eid = event["id"]
    short = (event.get("short_name") or "").upper()
    name_fr = MOTOGP_NAMES_FR.get(short, event.get("name", short).title())
    circuit_obj = event.get("circuit") or {}
    country_obj = event.get("country") or {}
    is_finished = (event.get("status") or "").upper() == "FINISHED"

    sessions_raw = http_get_json(
        f"{MOTOGP_BASE}/sessions?eventUuid={eid}&categoryUuid={cat_uuid}",
        delay=0.05,
    )
    def _fetch_cls(session_obj: dict | None) -> tuple[list[dict], dict | None]:
        if not session_obj or not is_finished:
            return [], None
        sid = session_obj["id"]
        data = http_get_json(f"{MOTOGP_BASE}/session/{sid}/classification?test=false", delay=0.05)
        rows = data.get("classification") or []
        fl_rec = next((rec for rec in (data.get("records") or []) if rec.get("type") == "fastestLap"), None)
        return rows, fl_rec

    def _pick_best_session(candidates: list[dict]) -> tuple[dict | None, list[dict], dict | None]:
        """Handle red-flagged restarts (e.g. RAC + RAC #2) by preferring highest-numbered session with points."""
        if not candidates:
            return None, [], None
        ordered = sorted(candidates, key=lambda s: int(s.get("number") or 0), reverse=True)
        fallback: tuple[dict, list[dict], dict | None] | None = None
        for cand in ordered:
            rows, fl_rec = _fetch_cls(cand)
            if any(float(row.get("points") or 0) > 0 for row in rows):
                return cand, rows, fl_rec
            if fallback is None and rows:
                fallback = (cand, rows, fl_rec)
        if fallback is not None:
            return fallback
        return ordered[0], [], None

    q_candidates = [s for s in sessions_raw if s.get("type") == "Q" and s.get("number") == 2]
    if not q_candidates:
        q_candidates = [s for s in sessions_raw if s.get("type") == "Q" and s.get("number") == 1]
    q_sel = q_candidates[0] if q_candidates else None
    q_raw, _ = _fetch_cls(q_sel)

    spr_sel, spr_raw, spr_fl = _pick_best_session([s for s in sessions_raw if s.get("type") == "SPR"])
    rac_sel, rac_raw, rac_fl = _pick_best_session([s for s in sessions_raw if s.get("type") == "RAC"])

    grid_by_rider: dict[str, int] = {}
    qual_rows: list[dict] = []
    for row in q_raw:
        rider = row.get("rider") or {}
        team = row.get("team") or {}
        ctor = row.get("constructor") or {}
        rid = rider.get("id") or rider.get("riders_id") or rider.get("full_name", "")
        rname = rider.get("full_name", "Inconnu")
        cname = ctor.get("name", "Autre")
        tname = team.get("name", cname)
        tmeta = resolve_motogp_team_meta(tname, cname)
        pos = row.get("position")
        if isinstance(pos, int):
            grid_by_rider[rid] = pos
        qual_rows.append(
            {
                "position": int(pos) if isinstance(pos, int) else None,
                "driverId": rid,
                "code": _rider_code(rname),
                "number": int(rider.get("number") or 0),
                "name": rname,
                "nationality": (rider.get("country") or {}).get("iso", ""),
                "constructorId": ctor.get("id") or cname.lower(),
                "constructor": cname,
                "constructorColor": tmeta["constructorColor"],
                "team": tname,
                "teamDisplay": tmeta["teamDisplay"],
                "teamColor": tmeta["teamColor"],
                "isSatellite": tmeta["isSatellite"],
                "bestTime": (row.get("best_lap") or {}).get("time") or row.get("time"),
            }
        )
    qual_rows.sort(key=lambda x: (x["position"] is None, x["position"] or 999))

    def _convert_mgp_race(raw_rows: list[dict], fl_rec: dict | None) -> list[dict]:
        fl_rider_id = (fl_rec or {}).get("rider", {}).get("id")
        fl_time = ((fl_rec or {}).get("bestLap") or {}).get("time")
        out = []
        for row in raw_rows:
            rider = row.get("rider") or {}
            team = row.get("team") or {}
            ctor = row.get("constructor") or {}
            rid = rider.get("id") or rider.get("riders_id") or rider.get("full_name", "")
            rname = rider.get("full_name", "Inconnu")
            cname = ctor.get("name", "Autre")
            tname = team.get("name", cname)
            tmeta = resolve_motogp_team_meta(tname, cname)
            pos_raw = row.get("position")
            pos = int(pos_raw) if isinstance(pos_raw, int) else None
            st_code = (row.get("status") or "").upper()
            dnf = pos is None or st_code in ("OUTSTND", "NC", "DSQ", "RET", "DNF")
            gap_obj = row.get("gap") or {}
            gap_first = gap_obj.get("first")
            gap_lap = gap_obj.get("lap")
            if pos == 1:
                gap = row.get("time") or "0.000"
            elif gap_first and str(gap_first) != "0.000":
                gap = f"+{gap_first}"
            elif gap_lap and str(gap_lap) not in ("0", ""):
                gap = f"+{gap_lap} tour" if str(gap_lap) == "1" else f"+{gap_lap} tours"
            else:
                gap = None
            is_fl = bool(fl_rider_id and rid == fl_rider_id)
            out.append(
                {
                    "position": pos,
                    "positionText": str(pos) if pos is not None else "NC",
                    "grid": grid_by_rider.get(rid, 0),
                    "driverId": rid,
                    "code": _rider_code(rname),
                    "number": int(rider.get("number") or 0),
                    "name": rname,
                    "nationality": (rider.get("country") or {}).get("iso", ""),
                    "constructorId": ctor.get("id") or cname.lower(),
                    "constructor": cname,
                    "constructorColor": tmeta["constructorColor"],
                    "team": tname,
                    "teamDisplay": tmeta["teamDisplay"],
                    "teamColor": tmeta["teamColor"],
                    "isSatellite": tmeta["isSatellite"],
                    "points": float(row.get("points") or 0),
                    "status": "Classé" if not dnf else "Abandon",
                    "dnf": dnf,
                    "laps": int(row.get("total_laps") or 0),
                    "gap": gap,
                    "fastestLap": is_fl,
                    "fastestLapTime": fl_time if is_fl else None,
                }
            )
        out.sort(key=lambda x: (x["position"] is None, x["position"] or 999))
        return out

    spr_rows = _convert_mgp_race(spr_raw, spr_fl)
    rac_rows = _convert_mgp_race(rac_raw, rac_fl)

    rac_cond = (rac_sel or {}).get("condition") or {}
    condition_track = rac_cond.get("track")

    has_sprint = bool(spr_sel or spr_rows)
    sessions: dict[str, dict] = {
        "qualif": {
            "startUtc": normalize_iso_utc(q_sel.get("date")) if q_sel else None,
            "hasResults": bool(qual_rows),
            "results": qual_rows,
        },
    }
    if has_sprint:
        sessions["sprint"] = {
            "startUtc": normalize_iso_utc(spr_sel.get("date")) if spr_sel else None,
            "hasResults": bool(spr_rows),
            "results": spr_rows,
        }
    sessions["race"] = {
        "startUtc": normalize_iso_utc(rac_sel.get("date")) if rac_sel else None,
        "hasResults": bool(rac_rows),
        "condition": condition_track,
        "weather": rac_cond.get("weather"),
        "results": rac_rows,
    }

    excitement = compute_excitement(rac_rows, condition_track=condition_track, has_sprint=has_sprint) if rac_rows else None

    return {
        "round": rnd,
        "id": f"motogp-{year}-r{rnd:02d}",
        "name": name_fr,
        "shortCode": short,
        "circuit": circuit_obj.get("name", ""),
        "locality": circuit_obj.get("place", ""),
        "country": country_obj.get("name", ""),
        "countryCode": country_obj.get("iso", ""),
        "dateStart": (event.get("date_start") or "")[:10],
        "dateEnd": (event.get("date_end") or "")[:10],
        "hasSprint": has_sprint,
        "timesEstimated": False,
        "noteTimesLocal": True,
        "sessions": sessions,
        "excitement": excitement,
    }


def fetch_motogp_season(year: int) -> dict:
    seasons = http_get_json(f"{MOTOGP_BASE}/seasons", delay=0.1)
    season_obj = next((s for s in seasons if int(s.get("year", 0)) == year), None)

    if not season_obj:
        if year == 2027:
            return {
                "series": "motogp",
                "season": 2027,
                "source": "Calendrier officiel FIM 2027 (en attente de données live Pulselive)",
                "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "pointsSystem": "best_rider_per_constructor",
                "roster": [],
                "rounds": build_motogp_2027_rounds(),
            }
        return {
            "series": "motogp",
            "season": year,
            "source": "MotoGP Pulselive",
            "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "pointsSystem": "best_rider_per_constructor",
            "roster": [],
            "rounds": [],
        }

    s_uuid = season_obj["id"]
    cats = http_get_json(f"{MOTOGP_BASE}/categories?seasonUuid={s_uuid}", delay=0.1)
    mgp_cat = next((c for c in cats if "motogp" in (c.get("name") or "").lower()), cats[0])
    cat_uuid = mgp_cat["id"]

    events = http_get_json(f"{MOTOGP_BASE}/events?seasonUuid={s_uuid}", delay=0.1)
    non_test = [e for e in events if not e.get("test")]
    non_test.sort(key=lambda e: e.get("date_start") or "")

    if not non_test:
        if year == 2027:
            return {
                "series": "motogp",
                "season": 2027,
                "source": "Calendrier officiel FIM 2027 (en attente de données live Pulselive)",
                "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "pointsSystem": "best_rider_per_constructor",
                "roster": [],
                "rounds": build_motogp_2027_rounds(),
            }
        return {
            "series": "motogp",
            "season": year,
            "source": "MotoGP Pulselive",
            "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "pointsSystem": "best_rider_per_constructor",
            "roster": [],
            "rounds": [],
        }

    rounds: list[dict] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
        futs = [
            ex.submit(_parse_motogp_event, ev, idx + 1, year, cat_uuid)
            for idx, ev in enumerate(non_test)
        ]
        for fut in futs:
            rounds.append(fut.result())

    rounds.sort(key=lambda r: r["round"])

    roster_map: dict[str, dict] = {}
    for rnd in rounds:
        for s_name in ("race", "sprint", "qualif"):
            for r in rnd["sessions"].get(s_name, {}).get("results", []):
                roster_map[r["driverId"]] = {
                    "driverId": r["driverId"],
                    "code": r["code"],
                    "number": r["number"],
                    "name": r["name"],
                    "nationality": r["nationality"],
                    "constructorId": r["constructorId"],
                    "constructor": r["constructor"],
                    "constructorColor": r.get("constructorColor", r["teamColor"]),
                    "team": r.get("team", r["constructor"]),
                    "teamDisplay": r.get("teamDisplay", r["constructor"]),
                    "teamColor": r["teamColor"],
                    "isSatellite": bool(r.get("isSatellite", False)),
                }

    return {
        "series": "motogp",
        "season": year,
        "source": "MotoGP Pulselive",
        "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "pointsSystem": "best_rider_per_constructor",
        "roster": sorted(roster_map.values(), key=lambda x: (x["constructor"], x["name"])),
        "rounds": rounds,
    }


def _strip_html(text: str | None, max_len: int = 220) -> str:
    if not text:
        return ""
    clean = html.unescape(TAG_STRIP_RE.sub(" ", text))
    clean = WS_RE.sub(" ", clean).strip()
    if len(clean) > max_len:
        return clean[: max_len - 1].rsplit(" ", 1)[0] + "…"
    return clean


def _parse_pubdate_iso(raw: str | None) -> str | None:
    if not raw:
        return None
    try:
        dt = email.utils.parsedate_to_datetime(raw.strip())
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except Exception:
        return normalize_iso_utc(raw)


def classify_mixed_item(title: str, categories: list[str]) -> str | None:
    """Classify Paddock-GP (mixed F1/MotoGP) RSS items strictly into 'f1', 'motogp', or None."""
    t_low = title.lower()
    cats_low = [c.lower() for c in categories]

    if t_low.startswith("f1") or re.match(r"^formule\s*1\b", t_low):
        return "f1"
    if re.match(r"^moto\s*(gp|2|3|e)?\b", t_low) or t_low.startswith("wsbk"):
        return "motogp" if "wsbk" not in t_low else None

    has_f1 = any("f1" in c or "formule 1" in c for c in cats_low)
    has_mgp = any("motogp" in c or "moto2" in c or "moto3" in c for c in cats_low)
    if has_f1 and not has_mgp:
        return "f1"
    if has_mgp and not has_f1:
        return "motogp"
    return None


def fetch_rss_news(max_per_series: int = 40) -> dict:
    collected: dict[str, list[dict]] = {"f1": [], "motogp": []}
    seen_keys: dict[str, set[str]] = {"f1": set(), "motogp": set()}
    feed_status: list[dict] = []

    for source_name, url, target in RSS_FEEDS:
        try:
            xml_text = http_get_text(url, timeout=15, retries=2)
            root = ET.fromstring(xml_text)
            items = root.findall(".//item")
            added = 0
            for item in items:
                title = _strip_html(item.findtext("title"), max_len=240)
                link = (item.findtext("link") or "").strip()
                pub_iso = _parse_pubdate_iso(item.findtext("pubDate"))
                summary = _strip_html(item.findtext("description"), max_len=220)
                cats = [c.text.strip() for c in item.findall("category") if c.text]
                if not title or not link:
                    continue

                series = classify_mixed_item(title, cats) if target == "mixed" else target
                if series not in ("f1", "motogp"):
                    continue

                norm_key = re.sub(r"[^a-z0-9]", "", title.lower())[:64]
                if link in seen_keys[series] or norm_key in seen_keys[series]:
                    continue
                seen_keys[series].add(link)
                seen_keys[series].add(norm_key)

                collected[series].append(
                    {
                        "id": f"{series}-{len(collected[series]) + 1}-{abs(hash(link)) % 100000}",
                        "series": series,
                        "source": source_name,
                        "title": title,
                        "summary": summary,
                        "url": link,
                        "publishedUtc": pub_iso,
                    }
                )
                added += 1
            feed_status.append({"source": source_name, "url": url, "ok": True, "added": added})
        except Exception as exc:
            print(f"[WARN] RSS failed ({source_name} {url}): {exc}", file=sys.stderr)
            feed_status.append({"source": source_name, "url": url, "ok": False, "error": str(exc)})

    for series in ("f1", "motogp"):
        collected[series].sort(key=lambda x: x.get("publishedUtc") or "", reverse=True)
        collected[series] = collected[series][:max_per_series]

    return {
        "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "feeds": feed_status,
        "f1": collected["f1"],
        "motogp": collected["motogp"],
    }


def compute_final_totals(payload: dict) -> tuple[list[tuple[str, float]], list[tuple[str, float]]]:
    """Quick sanity check helper for CLI output & tests (mirrors JS spoiler-engine)."""
    drivers: dict[str, dict] = {}
    constructors: dict[str, float] = {}
    best_rider_mode = payload.get("pointsSystem") == "best_rider_per_constructor"

    for rnd in payload.get("rounds", []):
        for s_name in ("sprint", "race"):
            rows = rnd.get("sessions", {}).get(s_name, {}).get("results", [])
            if not rows:
                continue
            ctor_best: dict[str, float] = {}
            for r in rows:
                did = r["driverId"]
                pts = float(r.get("points") or 0)
                if did not in drivers:
                    drivers[did] = {"name": r["name"], "points": 0.0}
                drivers[did]["points"] += pts
                cname = r.get("constructor", "Autre")
                if best_rider_mode:
                    if pts > ctor_best.get(cname, -1.0):
                        ctor_best[cname] = pts
                else:
                    constructors[cname] = constructors.get(cname, 0.0) + pts
            if best_rider_mode:
                for cname, best_pts in ctor_best.items():
                    constructors[cname] = constructors.get(cname, 0.0) + best_pts

    d_sorted = sorted(((v["name"], v["points"]) for v in drivers.values()), key=lambda x: -x[1])
    c_sorted = sorted(constructors.items(), key=lambda x: -x[1])
    return d_sorted, c_sorted


def _write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def _load_cached_or_fetch(cache_name: str, refresh: bool, fetcher) -> dict:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE_DIR / cache_name
    out_path = OUT_DIR / cache_name
    if not refresh:
        for candidate in (cache_path, out_path):
            if candidate.exists():
                try:
                    cached = json.loads(candidate.read_text(encoding="utf-8"))
                    if cached.get("rounds"):
                        print(f"[CACHE] Loaded {candidate.relative_to(ROOT_DIR)} ({len(cached['rounds'])} rounds)")
                        return cached
                except Exception:
                    pass
    data = fetcher()
    if data.get("rounds"):
        cache_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return data


def normalize_f1_payload(payload: dict) -> dict:
    """Apply French race names and consistent team metadata to cached or live F1 payloads."""
    for rnd in payload.get("rounds", []):
        rnd["name"] = F1_RACE_NAMES_FR.get(rnd.get("name", ""), rnd.get("name", ""))
        for s_obj in (rnd.get("sessions") or {}).values():
            for row in (s_obj or {}).get("results", []):
                tc = row.get("teamColor") or _team_color_f1(row.get("constructor", ""))
                row["teamColor"] = tc
                row["constructorColor"] = tc
                row["teamDisplay"] = row.get("constructor", "Autre")
                row["isSatellite"] = False
    for row in payload.get("roster", []):
        tc = row.get("teamColor") or _team_color_f1(row.get("constructor", ""))
        row["teamColor"] = tc
        row["constructorColor"] = tc
        row["teamDisplay"] = row.get("constructor", "Autre")
        row["isSatellite"] = False
    return payload


def normalize_motogp_payload(payload: dict) -> dict:
    """Apply satellite team labels, distinct colors, and parent constructor colors."""
    for rnd in payload.get("rounds", []):
        for s_obj in (rnd.get("sessions") or {}).values():
            for row in (s_obj or {}).get("results", []):
                tmeta = resolve_motogp_team_meta(row.get("team"), row.get("constructor", "Autre"))
                row["constructorColor"] = tmeta["constructorColor"]
                row["teamDisplay"] = tmeta["teamDisplay"]
                row["teamColor"] = tmeta["teamColor"]
                row["isSatellite"] = tmeta["isSatellite"]
    for row in payload.get("roster", []):
        tmeta = resolve_motogp_team_meta(row.get("team"), row.get("constructor", "Autre"))
        row["constructorColor"] = tmeta["constructorColor"]
        row["teamDisplay"] = tmeta["teamDisplay"]
        row["teamColor"] = tmeta["teamColor"]
        row["isSatellite"] = tmeta["isSatellite"]
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch F1, MotoGP & French RSS data for Ambiançage de pro.")
    parser.add_argument("--refresh-2026", action="store_true", help="Bypass cache and re-fetch 2026 seasons.")
    parser.add_argument("--skip-rss", action="store_true", help="Skip RSS news fetch.")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    print("[BOT] Fetching F1 2026...")
    f1_2026 = normalize_f1_payload(
        _load_cached_or_fetch("f1_2026.json", args.refresh_2026, lambda: fetch_f1_season(2026))
    )
    print("[BOT] Fetching F1 2027...")
    try:
        f1_2027 = normalize_f1_payload(fetch_f1_season(2027))
    except Exception as exc:
        print(f"[WARN] F1 2027 live fetch failed ({exc}); using existing/official fallback.", file=sys.stderr)
        existing_f1_27 = OUT_DIR / "f1_2027.json"
        if existing_f1_27.exists():
            f1_2027 = normalize_f1_payload(json.loads(existing_f1_27.read_text(encoding="utf-8")))
        else:
            f1_2027 = normalize_f1_payload(
                {
                    "series": "f1",
                    "season": 2027,
                    "source": "Calendrier officiel FIA 2027 (en attente de données live Jolpica)",
                    "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "pointsSystem": "sum_all_drivers",
                    "roster": [],
                    "rounds": build_f1_2027_rounds(),
                }
            )
    if not f1_2027.get("roster") and f1_2026.get("roster"):
        f1_2027["roster"] = f1_2026["roster"]
        f1_2027["rosterProvisional"] = True

    print("[BOT] Fetching MotoGP 2026...")
    mgp_2026 = normalize_motogp_payload(
        _load_cached_or_fetch("motogp_2026.json", args.refresh_2026, lambda: fetch_motogp_season(2026))
    )
    print("[BOT] Fetching MotoGP 2027...")
    try:
        mgp_2027 = normalize_motogp_payload(fetch_motogp_season(2027))
    except Exception as exc:
        print(f"[WARN] MotoGP 2027 live fetch failed ({exc}); using existing/official fallback.", file=sys.stderr)
        existing_mgp_27 = OUT_DIR / "motogp_2027.json"
        if existing_mgp_27.exists():
            mgp_2027 = normalize_motogp_payload(json.loads(existing_mgp_27.read_text(encoding="utf-8")))
        else:
            mgp_2027 = normalize_motogp_payload(
                {
                    "series": "motogp",
                    "season": 2027,
                    "source": "Calendrier officiel FIM 2027 (en attente de données live Pulselive)",
                    "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "pointsSystem": "best_rider_per_constructor",
                    "roster": [],
                    "rounds": build_motogp_2027_rounds(),
                }
            )
    if not mgp_2027.get("roster") and mgp_2026.get("roster"):
        # Keep 2026 roster for Pronos before 2027 entry list publishes
        mgp_2027["roster"] = mgp_2026["roster"]
        mgp_2027["rosterProvisional"] = True

    if args.skip_rss:
        news = {"updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "feeds": [], "f1": [], "motogp": []}
    else:
        print("[BOT] Fetching French RSS news...")
        news = fetch_rss_news(max_per_series=40)
        news_path = OUT_DIR / "news.json"
        if not news.get("f1") and not news.get("motogp") and news_path.exists():
            try:
                prev_news = json.loads(news_path.read_text(encoding="utf-8"))
                if prev_news.get("f1") or prev_news.get("motogp"):
                    print("[WARN] RSS returned empty; preserving existing web/data/news.json.", file=sys.stderr)
                    news = prev_news
            except Exception:
                pass

    _write_json(OUT_DIR / "f1_2026.json", f1_2026)
    _write_json(OUT_DIR / "f1_2027.json", f1_2027)
    _write_json(OUT_DIR / "motogp_2026.json", mgp_2026)
    _write_json(OUT_DIR / "motogp_2027.json", mgp_2027)
    _write_json(OUT_DIR / "news.json", news)

    f1_d, f1_c = compute_final_totals(f1_2026)
    mgp_d, mgp_c = compute_final_totals(mgp_2026)

    meta = {
        "app": "Ambiançage de pro",
        "updatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "availableSeasons": [2026, 2027],
        "defaultSeason": 2026,
        "summary": {
            "f1_2026_rounds": len(f1_2026["rounds"]),
            "f1_2027_rounds": len(f1_2027["rounds"]),
            "motogp_2026_rounds": len(mgp_2026["rounds"]),
            "motogp_2027_rounds": len(mgp_2027["rounds"]),
            "news_f1": len(news["f1"]),
            "news_motogp": len(news["motogp"]),
        },
        "sources": {
            "f1": f1_2027["source"],
            "motogp": mgp_2027["source"],
        },
    }
    _write_json(OUT_DIR / "meta.json", meta)

    print(f"[DONE] F1 2026: {len(f1_2026['rounds'])} rounds | Top 3: {f1_d[:3]} | Ctors: {f1_c[:3]}")
    print(f"[DONE] MotoGP 2026: {len(mgp_2026['rounds'])} rounds | Top 3: {mgp_d[:3]} | Ctors: {mgp_c[:3]}")
    print(f"[DONE] F1 2027: {len(f1_2027['rounds'])} rounds | MotoGP 2027: {len(mgp_2027['rounds'])} rounds")
    print(f"[DONE] News: F1={len(news['f1'])}, MotoGP={len(news['motogp'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
