"""Sonuç deposu: fotmob4 maç listesi düzleştirme ve yabancı şema reddi."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from store import flatten_groups, _norm

GROUP = {"ccode": "ENG", "id": 47, "primaryId": 47, "name": "Premier League", "matches": [{
    "id": 5795539, "leagueId": 47,
    "home": {"id": 8669, "score": 2, "name": "Coventry City", "shortName": "Coventry"},
    "away": {"id": 9902, "score": 0, "name": "Ipswich Town", "shortName": "Ipswich"},
    "status": {"utcTime": "2026-12-01T20:00:00.000Z", "finished": True, "started": True, "cancelled": False},
    "timeTS": 1796155200000}]}


class StoreFeedTest(unittest.TestCase):
    def test_flatten_and_norm(self):
        ms = flatten_groups([GROUP, {"id": 9, "matches": [{"id": 1, "home": {}, "away": {}}]}, None])
        self.assertEqual([m["id"] for m in ms], [5795539, 1])
        self.assertEqual(ms[1]["leagueId"], 9)   # satırda yoksa grubun id'si
        self.assertEqual(_norm(ms[0]), {
            "id": 5795539, "leagueId": 47, "date": "2026-12-01T20:00:00.000Z",
            "homeId": 8669, "homeName": "Coventry City", "awayId": 9902, "awayName": "Ipswich Town",
            "fthg": 2, "ftag": 0})
        self.assertIsNone(_norm(ms[1]))          # bitmemiş

    def test_foreign_string_status_is_skipped(self):
        # 30 Kas 2026 yabancı veri kümesi: status düz metin, id'ler bizim değil.
        self.assertIsNone(_norm({"id": 4750685, "leagueId": 11, "status": "Ended", "statusId": 4,
                                 "home": {"id": 154, "score": 1}, "away": {"id": 131, "score": 2}}))


if __name__ == "__main__":
    unittest.main()
