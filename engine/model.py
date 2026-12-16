"""
Dixon-Coles-lite gol modeli (saf Python, bağımlılık yok).
- Zaman-ağırlıklı Poisson MLE (sabit-nokta iterasyonu) ile takım atak/defans gücü.
- Dixon-Coles düşük-skor düzeltmesi (rho) — artık modelde saklanır (sürüm parametresi).
- Skor matrisinden 1X2 / Üst-Alt 2.5 / KG olasılıkları.

2026-09-07 (haftalık öğrenme döngüsü, Faz 3):
- fit(..., rho=RHO, shrink_k=0.0): `shrink_k` yeni/az maçlı takım büzülmesi —
  döngü sonunda A[t] = (n_t·A[t] + k·1) / (n_t + k), D aynı; n_t = takımın ağırlık
  toplamı (etkin maç sayısı). k=0 → çıktı birebir eski (parite testi).
- Dönen sözlükte "rho" ve "n_eff" (takım → etkin maç) vardır; predict rho'yu
  modelden okur (yoksa RHO sabiti), servis n_eff ile az maçlı takımı atlar.
"""
import math

MAX_GOALS = 10
RHO = -0.10  # Dixon-Coles düşük skor düzeltmesi (varsayılan)


def _pois(k, lam):
    if lam <= 0:
        return 1.0 if k == 0 else 0.0
    return math.exp(-lam) * (lam ** k) / math.factorial(k)


def level_factor(model, matches, ref_date, half_life_days=45.0, shrink_k=40.0, window_days=540):
    """
    LİG GOL SEVİYESİ ÇARPANI (2026-09-27 deneyi). `base` 540g/180g ile ~1,5 sezonun
    ortalamasıdır ve sezon-içi gol seviyesine ataletle tepki verir (canlı denetim:
    λ toplamı 2,82 vs gerçek 3,07). Bu çarpan aynı fit'in λ̂'larına karşı yakın geçmişin
    gerçek gollerini KISA yarı-ömürle tartar ve uzun seviyeye doğru büzülür:
        f = (Σ w_s·g + k·ḡ) / (Σ w_s·λ̂ + k·ḡ),   ḡ = maç başı beklenen gol (uzun fit)
    k "maç eşdeğeri" (etkin ağırlık); veri azsa f → 1. predict() iki λ'yı da f ile çarpar;
    takım güçleri (A, D) ve ev avantajı (H) değişmez, yalnız seviye kayar.
    """
    if model is None or not half_life_days:
        return 1.0
    train = [m for m in matches if m["date"] < ref_date]
    if window_days:
        cutoff = ref_date.toordinal() - window_days
        train = [m for m in train if m["date"].toordinal() >= cutoff]
    if not train:
        return 1.0
    A, D, H, base = model["A"], model["D"], model["H"], model["base"]
    ln2 = math.log(2.0)
    num = den = 0.0
    tot_exp = 0.0
    for m in train:
        lam = base * (A.get(m["home"], 1.0) * D.get(m["away"], 1.0) * H + A.get(m["away"], 1.0) * D.get(m["home"], 1.0))
        tot_exp += lam
        age = ref_date.toordinal() - m["date"].toordinal()
        w = math.exp(-ln2 * age / half_life_days)
        num += w * (m["fthg"] + m["ftag"])
        den += w * lam
    gbar = tot_exp / len(train)
    f = (num + shrink_k * gbar) / (den + shrink_k * gbar) if (den + shrink_k * gbar) > 0 else 1.0
    return min(max(f, 0.8), 1.25)


def newcomers(train, ref_date, new_team_days):
    """Eğitim kümesindeki ilk maçı ref_date'ten en çok `new_team_days` gün önce olan takımlar.
    days<=0 → boş küme (parite)."""
    if not new_team_days or new_team_days <= 0:
        return set()
    first = {}
    for m in train:
        o = m["date"].toordinal()
        for t in (m["home"], m["away"]):
            if t not in first or o < first[t]:
                first[t] = o
    cutoff = ref_date.toordinal() - int(new_team_days)
    return {t for t, o in first.items() if o >= cutoff}


def fit(matches, ref_date, half_life_days=180, window_days=540, iters=25, min_matches=120,
        rho=RHO, shrink_k=0.0, level_half_life_days=None, level_shrink_k=40.0,
        new_team_k=0.0, new_team_days=0):
    """ref_date'ten ÖNCEKİ maçlarla zaman-ağırlıklı Poisson MLE.
    level_half_life_days verilirse model["level"] = level_factor(...) (yoksa 1.0 → parite).
    new_team_k / new_team_days (2026-11-22, Championship teşhisi): ligdeki İLK maçı son
    `new_team_days` gün içinde olan takım (yükselen/düşen, az geçmiş) atak/defansta lig
    ortalamasına (1.0) `new_team_k` sanal maçla çekilir; k=0 ya da days=0 → parite."""
    train = [m for m in matches if m["date"] < ref_date]
    if window_days:
        cutoff = ref_date.toordinal() - window_days
        train = [m for m in train if m["date"].toordinal() >= cutoff]
    if len(train) < min_matches:
        return None

    teams = sorted({m["home"] for m in train} | {m["away"] for m in train})
    A = {t: 1.0 for t in teams}   # atak
    D = {t: 1.0 for t in teams}   # defans
    H = 1.35                      # ev avantajı (gol çarpanı)
    base = 1.3                    # lig taban gol

    ln2 = math.log(2.0)
    w = []
    n_eff = {t: 0.0 for t in teams}
    for m in train:
        age = ref_date.toordinal() - m["date"].toordinal()
        wk = math.exp(-ln2 * age / half_life_days) * float(m.get("w", 1.0))  # m["w"]: havuz ağırlığı (cup-pool), vars. 1
        w.append(wk)
        n_eff[m["home"]] += wk
        n_eff[m["away"]] += wk

    for _ in range(iters):
        # base
        num = den = 0.0
        for k, m in enumerate(train):
            num += w[k] * (m["fthg"] + m["ftag"])
            den += w[k] * (A[m["home"]] * D[m["away"]] * H + A[m["away"]] * D[m["home"]])
        if den > 0:
            base = num / den

        # atak
        a_num = {t: 0.0 for t in teams}
        a_den = {t: 0.0 for t in teams}
        d_num = {t: 0.0 for t in teams}
        d_den = {t: 0.0 for t in teams}
        h_num = h_den = 0.0
        for k, m in enumerate(train):
            wk, h, a = w[k], m["home"], m["away"]
            # atak payları
            a_num[h] += wk * m["fthg"]
            a_num[a] += wk * m["ftag"]
            a_den[h] += wk * base * D[a] * H
            a_den[a] += wk * base * D[h]
            # defans payları (yenen goller)
            d_num[a] += wk * m["fthg"]   # away team i=a, conceded fthg
            d_num[h] += wk * m["ftag"]
            d_den[a] += wk * base * A[h] * H
            d_den[h] += wk * base * A[a]
            # ev avantajı
            h_num += wk * m["fthg"]
            h_den += wk * base * A[h] * D[a]

        for t in teams:
            if a_den[t] > 0:
                A[t] = a_num[t] / a_den[t]
            if d_den[t] > 0:
                D[t] = d_num[t] / d_den[t]
        if h_den > 0:
            H = h_num / h_den

        # kimliklenebilirlik: atak & defans ortalamasını 1'e sabitle
        ma = sum(A.values()) / len(teams)
        md = sum(D.values()) / len(teams)
        if ma > 0 and md > 0:
            for t in teams:
                A[t] /= ma
                D[t] /= md
            base *= ma * md

    if shrink_k and shrink_k > 0:
        # Az maçlı takımı lig ortalamasına (1.0) çek; çok maçlı takım neredeyse değişmez.
        for t in teams:
            n = n_eff[t]
            A[t] = (n * A[t] + shrink_k * 1.0) / (n + shrink_k)
            D[t] = (n * D[t] + shrink_k * 1.0) / (n + shrink_k)

    new_teams = newcomers(train, ref_date, new_team_days)
    if new_team_k and new_team_k > 0 and new_teams:
        for t in new_teams:
            n = n_eff[t]
            A[t] = (n * A[t] + new_team_k * 1.0) / (n + new_team_k)
            D[t] = (n * D[t] + new_team_k * 1.0) / (n + new_team_k)

    mdl = {"A": A, "D": D, "H": H, "base": base, "teams": set(teams), "rho": rho, "n_eff": n_eff, "level": 1.0,
           "new_teams": new_teams}
    if level_half_life_days:
        mdl["level"] = level_factor(mdl, matches, ref_date, level_half_life_days, level_shrink_k, window_days)
    return mdl


def predict(model, home, away, level=None):
    """1X2 / Üst-Alt 2.5 / KG olasılıkları + beklenen goller.
    `level`: gol seviyesi çarpanı (None → model["level"], yoksa 1.0)."""
    if model is None:
        return None
    A, D, H, base = model["A"], model["D"], model["H"], model["base"]
    rho = model.get("rho", RHO)
    lvl = level if level is not None else model.get("level", 1.0)
    ah = A.get(home, 1.0); dh = D.get(home, 1.0)
    aa = A.get(away, 1.0); da = D.get(away, 1.0)
    lam_h = base * ah * da * H * lvl
    lam_a = base * aa * dh * lvl
    lam_h = min(max(lam_h, 0.05), 6.0)
    lam_a = min(max(lam_a, 0.05), 6.0)
    return markets_from_lambdas(lam_h, lam_a, rho)


def markets_from_lambdas(lam_h, lam_a, rho=RHO):
    """İki λ + rho → 1X2 / Üst-Alt 2.5 / KG (Dixon-Coles skor ızgarası).
    predict() bunu çağırır; 2026-10-16: predict gövdesinden çıkarıldı, çıktı birebir aynı."""
    ph = [_pois(i, lam_h) for i in range(MAX_GOALS + 1)]
    pa = [_pois(j, lam_a) for j in range(MAX_GOALS + 1)]

    p_home = p_draw = p_away = 0.0
    p_over = p_btts = 0.0
    total = 0.0
    for i in range(MAX_GOALS + 1):
        for j in range(MAX_GOALS + 1):
            p = ph[i] * pa[j]
            # Dixon-Coles düzeltmesi
            if i == 0 and j == 0:
                p *= 1.0 - lam_h * lam_a * rho
            elif i == 1 and j == 0:
                p *= 1.0 + lam_a * rho
            elif i == 0 and j == 1:
                p *= 1.0 + lam_h * rho
            elif i == 1 and j == 1:
                p *= 1.0 - rho
            if p < 0:
                p = 0.0
            total += p
            if i > j: p_home += p
            elif i == j: p_draw += p
            else: p_away += p
            if i + j >= 3: p_over += p
            if i >= 1 and j >= 1: p_btts += p

    if total > 0:
        p_home /= total; p_draw /= total; p_away /= total
        p_over /= total; p_btts /= total

    return {
        "p_home": p_home, "p_draw": p_draw, "p_away": p_away,
        "p_over25": p_over, "p_under25": 1 - p_over,
        "p_btts_yes": p_btts, "p_btts_no": 1 - p_btts,
        "lambda_home": lam_h, "lambda_away": lam_a,
    }

def apply_calib(pr, calib):
    """
    PAZAR KALİBRASYONU (Platt, 2026-10-12). 30 günlük canlı denetim (3.512 maç): 1X2 favorisi
    kalibre (±5) ama Alt 2,5 ve KG Yok sistematik aşırı güvenli (iddia %65–85 → gerçek
    %50–60), Üst ≥%80 → %69. Poisson kuyruğu fazla sivri: logit 2,2 kat geniş.
    180 günlük dc-1.0 çıktısında lojistik uydurma (zaman ayrımlı sınama: LL Ü/A 0,694→0,668,
    KG 0,703→0,682; kalibre kovalar ±4). Yalnız p_over25 / p_btts_yes dokunur; λ ve 1X2 aynı.
    calib = {"ou25": [a, b], "btts": [a, b]}  →  p' = σ(a + b·logit(p)). Yoksa/bozuksa parite.
    """
    if not pr or not isinstance(calib, dict):
        return pr
    out = dict(pr)
    for key, field in (("ou25", "p_over25"), ("btts", "p_btts_yes")):
        ab = calib.get(key)
        p = out.get(field)
        if not (isinstance(ab, (list, tuple)) and len(ab) == 2) or p is None:
            continue
        try:
            a, b = float(ab[0]), float(ab[1])
        except (TypeError, ValueError):
            continue
        q = min(max(float(p), 1e-4), 1 - 1e-4)
        z = a + b * math.log(q / (1 - q))
        out[field] = 1.0 / (1.0 + math.exp(-z))
    return out


def apply_x12(pr, x12):
    """
    1X2 YENİDEN KALİBRASYONU (2026-12-16, keşif ajanı bulguları → gölge dc-1.5-x12).
    Haftalık keşif (model_findings): düşük gol beklentili maçlarda beraberlik fazla, büyük
    favoriler aşırı güvenli. Bunu λ'ya dokunmadan, yalnız 1X2 üzerinde düzeltir:
        s_H = t·ln p_H + h0
        s_D = t·ln p_D + d0 + d1·x      x = clamp(λ_ev + λ_dep − pivot, ±1.5)
        s_A = t·ln p_A
        p'  = softmax(s)
    x12 = {"t", "h0", "d0", "d1", "pivot"} — haftalık olarak son 4 haftalık dc-1.0 defterinden
    yeniden uydurulur (src/lib/learning/x12-fit.ts). λ, Ü/A 2,5 ve KG aynen kalır (onların Platt
    kalibrasyonu params.calib'te). Yoksa/bozuksa parite.
    """
    if not pr or not isinstance(x12, dict):
        return pr
    try:
        t = float(x12.get("t", 1.0))
        h0 = float(x12.get("h0", 0.0))
        d0 = float(x12.get("d0", 0.0))
        d1 = float(x12.get("d1", 0.0))
        pivot = float(x12.get("pivot", 2.7))
    except (TypeError, ValueError):
        return pr
    if not all(math.isfinite(v) for v in (t, h0, d0, d1, pivot)) or not (0.3 <= t <= 1.5):
        return pr
    if t == 1.0 and h0 == 0.0 and d0 == 0.0 and d1 == 0.0:
        return pr
    try:
        ph, pd, pa = (max(float(pr[k]), 1e-4) for k in ("p_home", "p_draw", "p_away"))
    except (KeyError, TypeError, ValueError):
        return pr
    lt = pr.get("lambda_home"), pr.get("lambda_away")
    x = 0.0
    if lt[0] is not None and lt[1] is not None:
        x = min(max(float(lt[0]) + float(lt[1]) - pivot, -1.5), 1.5)
    sh = t * math.log(ph) + h0
    sd = t * math.log(pd) + d0 + d1 * x
    sa = t * math.log(pa)
    m = max(sh, sd, sa)
    eh, ed, ea = math.exp(sh - m), math.exp(sd - m), math.exp(sa - m)
    z = eh + ed + ea
    out = dict(pr)
    out["p_home"], out["p_draw"], out["p_away"] = eh / z, ed / z, ea / z
    return out
