# 1X2 yeniden kalibrasyonu (dc-1.5-x12) — keşif bulgularından gölgeye

Tarih: 2026-12-16 · Veri: `prediction_ledger`, dc-1.0, sonuçlanmış 12.999 maç (2026-08-19 → 12-16)
· Kod: `engine/model.py apply_x12`, `src/lib/learning/x12-fit.ts`, `x12-run.ts`

## Soru
Keşif ajanının 2026-12-14 güçlü bulguları (gol beklentisi <2,2'de beraberlik −5,0 puan fazla;
2,6–3,0'da gol +0,16 eksik; 3,0+'da −0,25 fazla; büyük favori ev sahibi −3,1 puan) 1X2'de
ölçülebilir kazanca dönüşür mü? Gol/Ü-A tarafı 6 Kasım'dan beri Platt ile kalibre (son üçte birde
Ü2,5 sapması ≈0), λ-büzme 1X2'de yalnız −0,001 vermişti. Bu yüzden düzeltme yalnız 1X2'ye:
`s_H=t·ln p_H+h0, s_D=t·ln p_D+d0+d1·x, s_A=t·ln p_A`, x = λ toplam − 2,7.

## Sonuçlar
| Kurgu | Test | n | ΔLL (aday − dc-1.0) |
|---|---|--:|--:|
| Sabit uydurma (19 Ağu–15 Kas), test 16 Kas–16 Ara | eğitim içi | 11.071 | −0,0088 |
|  | dış örnek | 1.992 | **+0,0020** (se 0,0033) |
| Haftalık yeniden uydurma, son 4 hafta (ızgara argmin) | walk-forward 13 hafta | 7.557 | **−0,0020** |
| ″ son 6 hafta | ″ | 7.557 | −0,0020 |
| ″ son 8 hafta | ″ | 7.557 | −0,0016 |

Haftalık (4 hafta): 8/13 hafta iyileşme; 16 Kas sonrası 5 haftada −0,002, +0,001, +0,003, −0,003, +0,009 (62 maç).

Dönem farkı: Ağu–Kas ortası beraberlik gerçek %23,3 / model %25,6 ve t≈0,67 (güçlü aşırı güven);
16 Kas sonrası beraberlik %24,9 / %24,9 — beraberlik bulgusu bu dönemde YOK; kalan sinyal t≈0,85
(se 0,06) ve h0≈+0,08 (se 0,06). Sapmalar sezon başına özgü ve zamanla değişiyor.

## Karar
- Sabit düzeltme ALINMIYOR (dış örnekte kötü).
- Haftalık yeniden uydurulan düzeltme gölgeye: `dc-1.5-x12` (candidate → motor deploy sonrası shadow).
  Beklenen ΔLL ≈ −0,002 < kapı eşiği 0,003 → terfi ihtimali düşük, ama ölçüm canlıda ve otomatik.
- Ü/A, KG ve λ değişmez → haftalık kapının ikincil pazar koşulu (kötüleşme yok) yapısal olarak sağlanır.
- Keşif → LLM ajanı: takım/lig notları zaten giriyor (adj-1.1+). Segment düzeyi 1X2 notlarını LLM'e
  eklemedim: aynı düzeltme istatistiksel olarak gölgede; LLM'e de vermek çift sayım olur ve adj-1.2
  ölçümünü yarıda değiştirir.
