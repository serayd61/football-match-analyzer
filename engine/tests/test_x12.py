"""1X2 yeniden kalibrasyonu (model.apply_x12) — parite, yön ve dokunulmazlık testleri (ağ yok).
Çalıştır: cd engine && python3 -m unittest tests.test_x12 -v
"""
import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import model as M
import params as P


class ApplyX12(unittest.TestCase):
    def setUp(self):
        self.pr = {"p_home": 0.62, "p_draw": 0.22, "p_away": 0.16, "p_over25": 0.55, "p_btts_yes": 0.48,
                   "lambda_home": 1.9, "lambda_away": 0.8}

    def test_missing_or_bad_is_parity(self):
        for c in (None, {}, {"t": "x"}, {"t": 0.1}, {"t": float("nan")}, {"t": 1, "h0": 0, "d0": 0, "d1": 0}):
            self.assertEqual(M.apply_x12(self.pr, c), self.pr)
        self.assertIsNone(M.apply_x12(None, {"t": 0.8}))

    def test_sums_to_one_and_other_markets_untouched(self):
        out = M.apply_x12(self.pr, {"t": 0.85, "h0": 0.1, "d0": -0.15, "d1": 0.1})
        self.assertAlmostEqual(out["p_home"] + out["p_draw"] + out["p_away"], 1.0, places=9)
        for k in ("p_over25", "p_btts_yes", "lambda_home", "lambda_away"):
            self.assertEqual(out[k], self.pr[k])

    def test_temperature_softens_favourite(self):
        out = M.apply_x12(self.pr, {"t": 0.8})
        self.assertLess(out["p_home"], self.pr["p_home"])
        self.assertGreater(out["p_away"], self.pr["p_away"])

    def test_draw_term_depends_on_goal_total(self):
        low = dict(self.pr, lambda_home=1.0, lambda_away=0.8)   # x = −0.9
        high = dict(self.pr, lambda_home=2.2, lambda_away=1.4)  # x = +0.9
        c = {"t": 1.0, "d1": 0.2}
        self.assertLess(M.apply_x12(low, c)["p_draw"], low["p_draw"])
        self.assertGreater(M.apply_x12(high, c)["p_draw"], high["p_draw"])

    def test_matches_softmax_formula(self):
        c = {"t": 0.9, "h0": 0.05, "d0": -0.1, "d1": 0.1, "pivot": 2.7}
        x = min(max(1.9 + 0.8 - 2.7, -1.5), 1.5)
        s = [0.9 * math.log(0.62) + 0.05, 0.9 * math.log(0.22) - 0.1 + 0.1 * x, 0.9 * math.log(0.16)]
        z = sum(math.exp(v) for v in s)
        out = M.apply_x12(self.pr, c)
        self.assertAlmostEqual(out["p_home"], math.exp(s[0]) / z, places=12)
        self.assertAlmostEqual(out["p_draw"], math.exp(s[1]) / z, places=12)

    def test_params_pass_through(self):
        spec = {"version": "dc-1.5-x12", "params": {"x12": {"t": 0.85}, "leagues": {"47": {"x12": {"t": 0.9}}}}}
        self.assertEqual(P.params_for_league(spec, 47)["x12"], {"t": 0.9})
        self.assertEqual(P.params_for_league(spec, 87)["x12"], {"t": 0.85})


if __name__ == "__main__":
    unittest.main()
