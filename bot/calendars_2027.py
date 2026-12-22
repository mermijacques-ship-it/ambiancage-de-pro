"""Official 2027 FIA F1 and FIM MotoGP calendars (fallback until live APIs publish)."""

from __future__ import annotations

F1_TEAM_COLORS: dict[str, str] = {
    "Mercedes": "#27F4D2",
    "Ferrari": "#E8002D",
    "McLaren": "#FF8000",
    "Red Bull": "#3671C6",
    "Aston Martin": "#229971",
    "Alpine F1 Team": "#FF87BC",
    "Alpine": "#FF87BC",
    "Williams": "#64C4FF",
    "RB F1 Team": "#6692FF",
    "Racing Bulls": "#6692FF",
    "Haas F1 Team": "#B6BABD",
    "Haas": "#B6BABD",
    "Sauber": "#52E252",
    "Audi": "#F50537",
    "Cadillac": "#C5A059",
}

MOTOGP_CONSTRUCTOR_COLORS: dict[str, str] = {
    "Aprilia": "#A855F7",
    "Ducati": "#E10600",
    "KTM": "#F97316",
    "Honda": "#EF4444",
    "Yamaha": "#2563EB",
}

# (substring_match, short_name, satellite_color_or_none_to_inherit_parent)
MOTOGP_SATELLITE_TEAMS: list[tuple[str, str, str | None]] = [
    ("trackhouse", "Trackhouse", "#0EA5E9"),
    ("gresini", "Gresini", "#60A5FA"),
    ("vr46", "VR46", "#FACC15"),
    ("lcr", "LCR", "#22C55E"),
    ("pramac", "Pramac", "#C026D3"),
    ("tech3", "Tech3", "#F97316"),
]


def resolve_motogp_team_meta(team_name: str | None, constructor_name: str) -> dict:
    """Resolve display label, team color, parent constructor color, and satellite flag."""
    ctor = (constructor_name or "Autre").strip()
    ctor_color = MOTOGP_CONSTRUCTOR_COLORS.get(ctor)
    if not ctor_color:
        ctor_low = ctor.lower()
        for k, v in MOTOGP_CONSTRUCTOR_COLORS.items():
            if k.lower() in ctor_low:
                ctor_color = v
                break
    ctor_color = ctor_color or "#94A3B8"

    team_low = (team_name or "").lower()
    for token, short_name, sat_color in MOTOGP_SATELLITE_TEAMS:
        if token in team_low:
            return {
                "teamDisplay": f"{short_name} ({ctor})",
                "teamColor": sat_color or ctor_color,
                "constructorColor": ctor_color,
                "isSatellite": True,
            }

    return {
        "teamDisplay": ctor,
        "teamColor": ctor_color,
        "constructorColor": ctor_color,
        "isSatellite": False,
    }

# (round, name_fr, circuit, locality, country_fr, country_code, date_start, date_end, has_sprint, qualif_utc, sprint_utc, race_utc)
_F1_2027_RAW = [
    (1, "GP de Bahreïn", "Bahrain International Circuit", "Sakhir", "Bahreïn", "BH", "2027-03-12", "2027-03-14", True, "2027-03-13T16:00:00Z", "2027-03-13T12:00:00Z", "2027-03-14T15:00:00Z"),
    (2, "GP d'Arabie saoudite", "Jeddah Corniche Circuit", "Djeddah", "Arabie saoudite", "SA", "2027-03-19", "2027-03-21", False, "2027-03-20T17:00:00Z", None, "2027-03-21T17:00:00Z"),
    (3, "GP d'Australie", "Albert Park Grand Prix Circuit", "Melbourne", "Australie", "AU", "2027-04-02", "2027-04-04", True, "2027-04-03T06:00:00Z", "2027-04-03T02:00:00Z", "2027-04-04T05:00:00Z"),
    (4, "GP du Japon", "Suzuka Circuit", "Suzuka", "Japon", "JP", "2027-04-09", "2027-04-11", True, "2027-04-10T06:00:00Z", "2027-04-10T02:00:00Z", "2027-04-11T05:00:00Z"),
    (5, "GP de Chine", "Shanghai International Circuit", "Shanghai", "Chine", "CN", "2027-04-16", "2027-04-18", False, "2027-04-17T07:00:00Z", None, "2027-04-18T07:00:00Z"),
    (6, "GP de Miami", "Miami International Autodrome", "Miami", "États-Unis", "US", "2027-04-30", "2027-05-02", False, "2027-05-01T20:00:00Z", None, "2027-05-02T20:00:00Z"),
    (7, "GP du Canada", "Circuit Gilles-Villeneuve", "Montréal", "Canada", "CA", "2027-05-21", "2027-05-23", True, "2027-05-22T20:00:00Z", "2027-05-22T16:00:00Z", "2027-05-23T18:00:00Z"),
    (8, "GP de Monaco", "Circuit de Monaco", "Monte-Carlo", "Monaco", "MC", "2027-06-04", "2027-06-06", True, "2027-06-05T14:00:00Z", "2027-06-05T10:00:00Z", "2027-06-06T13:00:00Z"),
    (9, "GP du Portugal", "Autódromo Internacional do Algarve", "Portimão", "Portugal", "PT", "2027-06-18", "2027-06-20", False, "2027-06-19T14:00:00Z", None, "2027-06-20T13:00:00Z"),
    (10, "GP de Grande-Bretagne", "Silverstone Circuit", "Silverstone", "Royaume-Uni", "GB", "2027-07-02", "2027-07-04", True, "2027-07-03T14:00:00Z", "2027-07-03T10:00:00Z", "2027-07-04T14:00:00Z"),
    (11, "GP d'Autriche", "Red Bull Ring", "Spielberg", "Autriche", "AT", "2027-07-09", "2027-07-11", False, "2027-07-10T14:00:00Z", None, "2027-07-11T13:00:00Z"),
    (12, "GP de Belgique", "Circuit de Spa-Francorchamps", "Spa-Francorchamps", "Belgique", "BE", "2027-07-23", "2027-07-25", False, "2027-07-24T14:00:00Z", None, "2027-07-25T13:00:00Z"),
    (13, "GP de Hongrie", "Hungaroring", "Budapest", "Hongrie", "HU", "2027-07-30", "2027-08-01", False, "2027-07-31T14:00:00Z", None, "2027-08-01T13:00:00Z"),
    (14, "GP d'Italie", "Autodromo Nazionale Monza", "Monza", "Italie", "IT", "2027-09-03", "2027-09-05", True, "2027-09-04T14:00:00Z", "2027-09-04T10:00:00Z", "2027-09-05T13:00:00Z"),
    (15, "GP d'Espagne", "Circuito de Madring", "Madrid", "Espagne", "ES", "2027-09-10", "2027-09-12", False, "2027-09-11T14:00:00Z", None, "2027-09-12T13:00:00Z"),
    (16, "GP d'Azerbaïdjan", "Baku City Circuit", "Bakou", "Azerbaïdjan", "AZ", "2027-09-24", "2027-09-26", False, "2027-09-25T12:00:00Z", None, "2027-09-26T11:00:00Z"),
    (17, "GP de Turquie", "Intercity Istanbul Park", "Istanbul", "Turquie", "TR", "2027-10-01", "2027-10-03", False, "2027-10-02T13:00:00Z", None, "2027-10-03T12:00:00Z"),
    (18, "GP de Singapour", "Marina Bay Street Circuit", "Singapour", "Singapour", "SG", "2027-10-08", "2027-10-10", False, "2027-10-09T13:00:00Z", None, "2027-10-10T12:00:00Z"),
    (19, "GP des États-Unis", "Circuit of the Americas", "Austin", "États-Unis", "US", "2027-10-22", "2027-10-24", False, "2027-10-23T21:00:00Z", None, "2027-10-24T19:00:00Z"),
    (20, "GP du Mexique", "Autódromo Hermanos Rodríguez", "Mexico", "Mexique", "MX", "2027-10-29", "2027-10-31", False, "2027-10-30T21:00:00Z", None, "2027-10-31T20:00:00Z"),
    (21, "GP du Brésil", "Autódromo José Carlos Pace", "São Paulo", "Brésil", "BR", "2027-11-05", "2027-11-07", True, "2027-11-06T18:00:00Z", "2027-11-06T14:00:00Z", "2027-11-07T17:00:00Z"),
    (22, "GP de Las Vegas", "Las Vegas Strip Circuit", "Las Vegas", "États-Unis", "US", "2027-11-18", "2027-11-20", False, "2027-11-20T06:00:00Z", None, "2027-11-21T04:00:00Z"),
    (23, "GP du Qatar", "Lusail International Circuit", "Lusail", "Qatar", "QA", "2027-12-03", "2027-12-05", True, "2027-12-04T18:00:00Z", "2027-12-04T14:00:00Z", "2027-12-05T16:00:00Z"),
    (24, "GP d'Abou Dhabi", "Yas Marina Circuit", "Abou Dhabi", "Émirats arabes unis", "AE", "2027-12-10", "2027-12-12", True, "2027-12-11T14:00:00Z", "2027-12-11T10:00:00Z", "2027-12-12T13:00:00Z"),
]

# (round, name_fr, circuit, locality, country_fr, country_code, date_start, date_end, q2_utc, sprint_utc, race_utc)
_MOTOGP_2027_RAW = [
    (1, "GP de Thaïlande", "Chang International Circuit", "Buriram", "Thaïlande", "TH", "2027-03-05", "2027-03-07", "2027-03-06T04:15:00Z", "2027-03-06T08:00:00Z", "2027-03-07T08:00:00Z"),
    (2, "GP du Qatar", "Lusail International Circuit", "Lusail", "Qatar", "QA", "2027-03-12", "2027-03-14", "2027-03-13T13:05:00Z", "2027-03-13T17:00:00Z", "2027-03-14T17:00:00Z"),
    (3, "GP du Brésil", "Autódromo Internacional Ayrton Senna", "Goiânia", "Brésil", "BR", "2027-04-02", "2027-04-04", "2027-04-03T13:50:00Z", "2027-04-03T18:00:00Z", "2027-04-04T17:00:00Z"),
    (4, "GP d'Argentine", "Autódromo Óscar y Juan Gálvez", "Buenos Aires", "Argentine", "AR", "2027-04-09", "2027-04-11", "2027-04-10T14:15:00Z", "2027-04-10T18:00:00Z", "2027-04-11T17:00:00Z"),
    (5, "GP des États-Unis", "Circuit of the Americas", "Austin", "États-Unis", "US", "2027-04-23", "2027-04-25", "2027-04-24T16:15:00Z", "2027-04-24T20:00:00Z", "2027-04-25T19:00:00Z"),
    (6, "GP d'Espagne", "Circuito de Jerez - Ángel Nieto", "Jerez", "Espagne", "ES", "2027-05-07", "2027-05-09", "2027-05-08T09:15:00Z", "2027-05-08T13:00:00Z", "2027-05-09T12:00:00Z"),
    (7, "GP de France", "Circuit Bugatti", "Le Mans", "France", "FR", "2027-05-14", "2027-05-16", "2027-05-15T09:15:00Z", "2027-05-15T13:00:00Z", "2027-05-16T12:00:00Z"),
    (8, "GP d'Italie", "Autodromo Internazionale del Mugello", "Mugello", "Italie", "IT", "2027-05-28", "2027-05-30", "2027-05-29T09:15:00Z", "2027-05-29T13:00:00Z", "2027-05-30T12:00:00Z"),
    (9, "GP de Catalogne", "Circuit de Barcelona-Catalunya", "Barcelone", "Espagne", "ES", "2027-06-11", "2027-06-13", "2027-06-12T09:15:00Z", "2027-06-12T13:00:00Z", "2027-06-13T12:00:00Z"),
    (10, "GP des Pays-Bas", "TT Circuit Assen", "Assen", "Pays-Bas", "NL", "2027-06-25", "2027-06-27", "2027-06-26T09:15:00Z", "2027-06-26T13:00:00Z", "2027-06-27T12:00:00Z"),
    (11, "GP d'Allemagne", "Sachsenring", "Hohenstein-Ernstthal", "Allemagne", "DE", "2027-07-09", "2027-07-11", "2027-07-10T09:15:00Z", "2027-07-10T13:00:00Z", "2027-07-11T12:00:00Z"),
    (12, "GP de Tchéquie", "Automotodrom Brno", "Brno", "Tchéquie", "CZ", "2027-07-16", "2027-07-18", "2027-07-17T09:15:00Z", "2027-07-17T13:00:00Z", "2027-07-18T12:00:00Z"),
    (13, "GP de Grande-Bretagne", "Silverstone Circuit", "Silverstone", "Royaume-Uni", "GB", "2027-08-13", "2027-08-15", "2027-08-14T10:15:00Z", "2027-08-14T14:00:00Z", "2027-08-15T12:00:00Z"),
    (14, "GP d'Autriche", "Red Bull Ring", "Spielberg", "Autriche", "AT", "2027-08-27", "2027-08-29", "2027-08-28T09:15:00Z", "2027-08-28T13:00:00Z", "2027-08-29T12:00:00Z"),
    (15, "GP de Saint-Marin", "Misano World Circuit Marco Simoncelli", "Misano", "Italie", "SM", "2027-09-10", "2027-09-12", "2027-09-11T09:15:00Z", "2027-09-11T13:00:00Z", "2027-09-12T12:00:00Z"),
    (16, "GP d'Aragón", "MotorLand Aragón", "Alcañiz", "Espagne", "ES", "2027-09-17", "2027-09-19", "2027-09-18T09:15:00Z", "2027-09-18T13:00:00Z", "2027-09-19T12:00:00Z"),
    (17, "GP du Portugal", "Autódromo Internacional do Algarve", "Portimão", "Portugal", "PT", "2027-10-01", "2027-10-03", "2027-10-02T10:15:00Z", "2027-10-02T14:00:00Z", "2027-10-03T13:00:00Z"),
    (18, "GP du Japon", "Mobility Resort Motegi", "Motegi", "Japon", "JP", "2027-10-15", "2027-10-17", "2027-10-16T02:15:00Z", "2027-10-16T06:00:00Z", "2027-10-17T05:00:00Z"),
    (19, "GP de Malaisie", "Sepang International Circuit", "Sepang", "Malaisie", "MY", "2027-10-22", "2027-10-24", "2027-10-23T03:15:00Z", "2027-10-23T07:00:00Z", "2027-10-24T07:00:00Z"),
    (20, "GP d'Indonésie", "Pertamina Mandalika Circuit", "Lombok", "Indonésie", "ID", "2027-10-29", "2027-10-31", "2027-10-30T03:15:00Z", "2027-10-30T07:00:00Z", "2027-10-31T07:00:00Z"),
    (21, "GP d'Australie", "Adelaide Street Circuit", "Adélaïde", "Australie", "AU", "2027-11-12", "2027-11-14", "2027-11-13T00:40:00Z", "2027-11-13T04:30:00Z", "2027-11-14T03:30:00Z"),
    (22, "GP de Valence", "Circuit Ricardo Tormo", "Valence", "Espagne", "ES", "2027-11-26", "2027-11-28", "2027-11-27T10:15:00Z", "2027-11-27T14:00:00Z", "2027-11-28T13:00:00Z"),
]


def build_f1_2027_rounds() -> list[dict]:
    rounds = []
    for rnd, name, circuit, locality, country, cc, ds, de, has_sprint, q_utc, s_utc, r_utc in _F1_2027_RAW:
        sessions: dict[str, dict] = {
            "qualif": {
                "startUtc": q_utc,
                "timesEstimated": True,
                "hasResults": False,
                "results": [],
            }
        }
        if has_sprint:
            sessions["sprint"] = {
                "startUtc": s_utc,
                "timesEstimated": True,
                "hasResults": False,
                "results": [],
            }
        sessions["race"] = {
            "startUtc": r_utc,
            "timesEstimated": True,
            "hasResults": False,
            "results": [],
        }
        rounds.append(
            {
                "round": rnd,
                "id": f"f1-2027-r{rnd:02d}",
                "name": name,
                "circuit": circuit,
                "locality": locality,
                "country": country,
                "countryCode": cc,
                "dateStart": ds,
                "dateEnd": de,
                "hasSprint": has_sprint,
                "timesEstimated": True,
                "sessions": sessions,
                "excitement": None,
            }
        )
    return rounds


def build_motogp_2027_rounds() -> list[dict]:
    rounds = []
    for rnd, name, circuit, locality, country, cc, ds, de, q_utc, s_utc, r_utc in _MOTOGP_2027_RAW:
        rounds.append(
            {
                "round": rnd,
                "id": f"motogp-2027-r{rnd:02d}",
                "name": name,
                "circuit": circuit,
                "locality": locality,
                "country": country,
                "countryCode": cc,
                "dateStart": ds,
                "dateEnd": de,
                "hasSprint": True,
                "timesEstimated": True,
                "sessions": {
                    "qualif": {
                        "startUtc": q_utc,
                        "timesEstimated": True,
                        "hasResults": False,
                        "results": [],
                    },
                    "sprint": {
                        "startUtc": s_utc,
                        "timesEstimated": True,
                        "hasResults": False,
                        "results": [],
                    },
                    "race": {
                        "startUtc": r_utc,
                        "timesEstimated": True,
                        "hasResults": False,
                        "results": [],
                    },
                },
                "excitement": None,
            }
        )
    return rounds
