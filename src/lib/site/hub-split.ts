// Maç merkezi (TR, 2026-11-29): "sonuçlar önce" düzeni (#266) korunur, ama üç günün ~50 satırı
// yaklaşan maçları mobilde beş ekran aşağı itiyordu. Üstte yalnız en yeni `max` sonuç kalır
// (gün başlıklarıyla; günün ilk saatlerinde tek maçlık blok kalmasın diye güne bağlı değil);
// kalan satırlar sayfanın altında, yaklaşan maçlardan sonra gösterilir.
// Satır kaybı yok: top + rest = rows (sıra korunur, satırlar en yeni önce gelir).
export function splitRecentForHub<T>(rows: T[], max = 8): { top: T[]; rest: T[] } {
  return { top: rows.slice(0, max), rest: rows.slice(max) };
}
