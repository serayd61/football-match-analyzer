# İlk keşif raporu — dc-1.0, 2026-12-07

Kaynak: `prediction_ledger` (sonuçlanmış dc-1.0 tahminleri, n = 17.522; kapanış oranlı 2.236).
Yöntem: `src/lib/learning/discovery.ts` ile aynı testler (SQL ile; takım segmenti hariç).
144 test, Benjamini–Hochberg; "tekrar" = segmentin en yeni üçte birinde aynı yön.

## Güçlü bulgular (q ≪ 0.05, tekrar ediyor)

| Segment | Metrik | n | Gözlenen | Model | Etki | z | Yeni dilim z |
|---|---|---|---|---|---|---|---|
| beklenen gol < 2.2 | maç başı gol | 3.380 | 2.42 | 1.84 | +0.57 | 21.2 | 11.1 |
| beklenen gol < 2.2 | 2.5 üst | 3.380 | %44.3 | %29.4 | +14.8 puan | 19.3 | 8.3 |
| beklenen gol 2.2–2.6 | maç başı gol | 3.613 | 2.72 | 2.41 | +0.31 | 11.2 | 6.2 |
| beklenen gol 3.0+ | maç başı gol | 6.640 | 3.40 | 3.68 | −0.28 | −11.9 | −5.9 |
| tüm ligler | 2.5 üst | 17.522 | %56.2 | %52.8 | +3.4 puan | 9.6 | 3.4 |
| tüm ligler | beraberlik | 17.522 | %23.7 | %25.6 | −2.0 puan | −6.0 | −2.9 |
| beklenen gol < 2.2 | beraberlik | 3.380 | %28.4 | %34.0 | −5.6 puan | −6.9 | −3.7 |
| favori %40–50 | ev galibiyeti | 5.994 | %41.1 | %38.0 | +3.1 puan | 5.0 | 2.9 |
| tüm ligler | piyasa farkı (LL) | 2.236 | — | — | +0.024 (piyasa iyi) | 4.7 | — |

Piyasa farkı favori gücüne göre: <%40 +0.039, %40–50 +0.029, %50–60 +0.021, %60–70 +0.021, %70+ +0.006 (fark yok).

## Yorum

1. **Gol beklentisi fazla uçta.** Düşük beklenen gollü maçlar beklenenden çok daha golcü,
   yüksek beklenen gollüler daha az. Eğim ≈ 0.53 (gerçek gol ≈ 2.9 + 0.53·(λ − 2.9)).
   Beraberlik fazlası ve 2.5 üst eksikliği büyük ölçüde bunun sonucu.
   **Aday gölge sürüm:** toplam λ'yı lig ortalamasına doğru büzme (k ≈ 0.5–0.7), haftalık kapı karar verir.
2. **Dengeli maçlarda piyasa belirgin şekilde iyi, büyük favorilerde fark yok.** Eksik bilgi
   (kadro/sakat) dengeli maçlarda daha çok ağırlık taşıyor olabilir → fotmob4 sakat/kadro besleme.
3. %70+ favorilerde ev galibiyeti fazlası (−3.2 puan) en yeni dilimde tekrar etmiyor → güçlü değil.

## Düzeltme (aynı gün)

Bu rapor dc-1.0'ın **tüm geçmişini** taradı. Oysa `engine_model_versions.dc-1.0.params.calib`
(Ü2.5 / KG Platt kalibrasyonu) **2026-11-06**'dan beri açık; ondan önceki satırlar bugünkü
modeli temsil etmiyor. 2026-11-07 sonrası (n = 2.057):

| beklenen gol | n | 2.5 üst gerçek | 2.5 üst model | beraberlik gerçek | beraberlik model |
|---|---|---|---|---|---|
| < 2.2 | 280 | %45.0 | %45.0 | %32.1 | %32.9 |
| 2.2–2.6 | 451 | %50.1 | %51.8 | %25.5 | %28.2 |
| 2.6–3.0 | 512 | %49.2 | %56.5 | %27.9 | %25.2 |
| 3.0+ | 814 | %65.1 | %64.7 | %20.3 | %20.5 |
| toplam | 2.057 | %55.1 | %57.2 | %24.9 | %25.1 |

Sonuç: Ü/A ve beraberlik büyük ölçüde kalibre; 1. maddedeki "gol beklentisi fazla uçta"
bulgusunun pazar etkisi kalibrasyonla zaten giderilmiş. λ büzme ön ölçümü (Ekim+, Poisson):
1X2 log-loss 0.9895 → 0.9886 (k = 0.6) — kapı eşiğinin (−0.003) altında; gölge sürüm açılmadı.
Ders: keşif ajanı artık varsayılan olarak **son 120 günü** tarar (`DEFAULT_WINDOW_DAYS`).
Piyasa farkı (2. madde) geçerli kalıyor.
