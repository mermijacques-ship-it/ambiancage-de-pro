"""Unit tests for bot/fetch_data.py and bot/calendars_2027.py."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

BOT_DIR = Path(__file__).resolve().parent.parent
if str(BOT_DIR) not in sys.path:
    sys.path.insert(0, str(BOT_DIR))

import calendars_2027  # noqa: E402
import fetch_data  # noqa: E402


class TestCalendarsAndBot(unittest.TestCase):
    def test_2027_calendars_counts(self) -> None:
        f1 = calendars_2027.build_f1_2027_rounds()
        mgp = calendars_2027.build_motogp_2027_rounds()
        self.assertEqual(len(f1), 24)
        self.assertEqual(sum(1 for r in f1 if r["hasSprint"]), 10)
        self.assertEqual(len(mgp), 22)
        self.assertTrue(all(r["hasSprint"] for r in mgp))
        self.assertTrue(all(r["timesEstimated"] for r in f1))
        self.assertTrue(all(r["timesEstimated"] for r in mgp))

    def test_compute_excitement_is_spoiler_free(self) -> None:
        sample_rows = [
            {"position": 1, "grid": 6, "gap": "1:30:00.000", "dnf": False, "name": "Charles Leclerc", "constructor": "Ferrari"},
            {"position": 2, "grid": 1, "gap": "+0.452", "dnf": False, "name": "Max Verstappen", "constructor": "Red Bull"},
            {"position": 3, "grid": 8, "gap": "+1.900", "dnf": False, "name": "Kimi Antonelli", "constructor": "Mercedes"},
            {"position": 4, "grid": 2, "gap": "+4.200", "dnf": True, "name": "Lando Norris", "constructor": "McLaren"},
            {"position": 5, "grid": 10, "gap": "+8.000", "dnf": True, "name": "George Russell", "constructor": "Mercedes"},
            {"position": 6, "grid": 12, "gap": "+9.000", "dnf": True, "name": "Lewis Hamilton", "constructor": "Ferrari"},
        ]
        exc = fetch_data.compute_excitement(sample_rows, condition_track="Wet", has_sprint=True)
        self.assertIsNotNone(exc)
        self.assertGreaterEqual(exc["rating"], 4.5)
        self.assertLessEqual(len(exc["tags"]), 2)
        blob = f"{exc['label']} {' '.join(exc['tags'])}".lower()
        for forbidden in ("leclerc", "verstappen", "antonelli", "norris", "russell", "hamilton", "ferrari", "mercedes", "mclaren", "red bull"):
            self.assertNotIn(forbidden, blob)

    def test_parse_gap_seconds(self) -> None:
        self.assertAlmostEqual(fetch_data.parse_gap_seconds("+0.845"), 0.845)
        self.assertAlmostEqual(fetch_data.parse_gap_seconds("+1:02.500"), 62.5)
        self.assertIsNone(fetch_data.parse_gap_seconds("+1 tour"))
        self.assertIsNone(fetch_data.parse_gap_seconds("+2 Laps"))

    def test_is_f1_dnf_lapped_not_dnf(self) -> None:
        self.assertFalse(fetch_data._is_f1_dnf("12", "Lapped"))
        self.assertFalse(fetch_data._is_f1_dnf("1", "Finished"))
        self.assertFalse(fetch_data._is_f1_dnf("14", "+1 Lap"))
        self.assertTrue(fetch_data._is_f1_dnf("R", "Retired"))
        self.assertTrue(fetch_data._is_f1_dnf("20", "Did not start"))

    def test_classify_mixed_rss(self) -> None:
        self.assertEqual(fetch_data.classify_mixed_item("F1 – Ferrari : test", []), "f1")
        self.assertEqual(fetch_data.classify_mixed_item("MotoGP – Zarco prêt pour 2027", []), "motogp")
        self.assertEqual(fetch_data.classify_mixed_item("Nouveau règlement", ["Formule 1"]), "f1")
        self.assertEqual(fetch_data.classify_mixed_item("Essais hivernaux", ["MotoGP"]), "motogp")
        self.assertIsNone(fetch_data.classify_mixed_item("WSBK – Finale", ["WSBK"]))

    def test_motogp_best_rider_constructor_rule(self) -> None:
        payload = {
            "pointsSystem": "best_rider_per_constructor",
            "rounds": [
                {
                    "sessions": {
                        "sprint": {
                            "results": [
                                {"driverId": "a1", "name": "R1", "constructor": "Aprilia", "points": 12},
                                {"driverId": "a2", "name": "R2", "constructor": "Aprilia", "points": 9},
                                {"driverId": "d1", "name": "R3", "constructor": "Ducati", "points": 7},
                            ]
                        },
                        "race": {
                            "results": [
                                {"driverId": "a1", "name": "R1", "constructor": "Aprilia", "points": 20},
                                {"driverId": "a2", "name": "R2", "constructor": "Aprilia", "points": 25},
                                {"driverId": "d1", "name": "R3", "constructor": "Ducati", "points": 16},
                            ]
                        },
                    }
                }
            ],
        }
        drivers, ctors = fetch_data.compute_final_totals(payload)
        self.assertEqual(dict(drivers)["R1"], 32.0)
        self.assertEqual(dict(drivers)["R2"], 34.0)
        self.assertEqual(dict(ctors)["Aprilia"], 37.0)  # 12 (sprint best) + 25 (race best)
        self.assertEqual(dict(ctors)["Ducati"], 23.0)

    def test_motogp_satellite_and_factory_team_meta(self) -> None:
        sat_cases = [
            ("SuperFile Trackhouse MotoGP Team", "Aprilia", "Trackhouse (Aprilia)", "#0EA5E9", "#A855F7"),
            ("BK8 Gresini Racing MotoGP", "Ducati", "Gresini (Ducati)", "#60A5FA", "#E10600"),
            ("Pertamina Enduro VR46 Racing Team", "Ducati", "VR46 (Ducati)", "#FACC15", "#E10600"),
            ("Castrol Honda LCR", "Honda", "LCR (Honda)", "#22C55E", "#EF4444"),
            ("Prima Pramac Yamaha MotoGP", "Yamaha", "Pramac (Yamaha)", "#C026D3", "#2563EB"),
            ("Red Bull KTM Tech3", "KTM", "Tech3 (KTM)", "#F97316", "#F97316"),
        ]
        for team, ctor, exp_label, exp_color, exp_parent in sat_cases:
            meta = calendars_2027.resolve_motogp_team_meta(team, ctor)
            self.assertTrue(meta["isSatellite"], team)
            self.assertEqual(meta["teamDisplay"], exp_label)
            self.assertEqual(meta["teamColor"], exp_color)
            self.assertEqual(meta["constructorColor"], exp_parent)

        factory_cases = [
            ("Aprilia Racing", "Aprilia", "#A855F7"),
            ("Ducati Lenovo Team", "Ducati", "#E10600"),
            ("Honda HRC Castrol", "Honda", "#EF4444"),
            ("Red Bull KTM Factory Racing", "KTM", "#F97316"),
            ("Monster Energy Yamaha MotoGP Team", "Yamaha", "#2563EB"),
        ]
        for team, ctor, exp_color in factory_cases:
            meta = calendars_2027.resolve_motogp_team_meta(team, ctor)
            self.assertFalse(meta["isSatellite"], team)
            self.assertEqual(meta["teamDisplay"], ctor)
            self.assertEqual(meta["teamColor"], exp_color)
            self.assertEqual(meta["constructorColor"], exp_color)

    def test_f1_brazilian_gp_french_name(self) -> None:
        self.assertEqual(fetch_data.F1_RACE_NAMES_FR["Brazilian Grand Prix"], "GP du Brésil")


if __name__ == "__main__":
    unittest.main()
