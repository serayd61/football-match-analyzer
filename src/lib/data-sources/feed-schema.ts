// ============================================================================
// AKIŞ ŞEMA KORUMASI — saf (ağ/DB yok, test edilebilir)
// ----------------------------------------------------------------------------
// 2026-11-30: free-api-live-football-data HTTP 200 + status=success dönmeye
// devam ederken arkadaki veri kümesini değiştirdi. Yeni yanıtlarda:
//   • maç `status` nesne değil düz metin ("Ended", "Scheduled") + `statusId`
//   • maç, lig ve takım id'leri başka bir numara uzayında
//     (R. Sociedad–R. Madrid 5868239 → 4750685, LaLiga 87 → 11, Arsenal → 104)
//   • puan durumu satırlarında idx/pts/scoresStr yok; eski lig id'siyle sorulan
//     tablo BAŞKA bir ligin tablosu (leagueid=47 → İsrail ligi)
// Bu veriyi eski id'lermiş gibi işlemek sessizce yanlış sonuç üretir: her maç
// "başlamadı" görünür, settle hiçbir satırı bulamaz, feed_matches'e yazılan
// yeni id'ler geçmiş sezonların satırlarıyla çakışır, lig sayfaları yanlış
// tabloyu gösterir. Bu yüzden yabancı şema "kaynak yok" sayılır; çağıranların
// mevcut yedek yolları (son iyi kopya, football-data.org) devreye girer.
// ============================================================================

/** Maç listesi tanıdığımız (FotMob) şemada değil mi? Boş liste yabancı sayılmaz. */
export function isForeignMatchShape(matches: unknown): boolean {
  if (!Array.isArray(matches) || matches.length === 0) return false;
  // Tek bozuk satır yüzünden günü atmamak için çoğunluğa bakılır.
  let foreign = 0;
  for (const m of matches) {
    const st = (m as any)?.status;
    if (typeof st === 'string' || (st == null && (m as any)?.statusId != null)) foreign++;
  }
  return foreign * 2 > matches.length;
}

/** Puan durumu satırları tanıdığımız şemada değil mi? Boş liste yabancı sayılmaz. */
export function isForeignStandingShape(rows: unknown): boolean {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  return !rows.some((r: any) => r && (r.idx != null || r.pts != null || r.scoresStr != null));
}

/**
 * Koruma gelmeden önce saklanmış yabancı tablo mu? O satırlar bizim ayrıştırıcıdan
 * sıra ve puan almadan geçti (idx/pts yoktu) → hepsi pos=0, pts=0. Gerçek bir tabloda
 * sıralar 1'den başlar. Böyle bir kopya "son iyi kopya" sayılmaz.
 */
export function isPoisonedStandingRows(rows: unknown): boolean {
  if (!Array.isArray(rows) || rows.length < 2) return false;
  return rows.every((r: any) => !Number(r?.pos) && !Number(r?.pts));
}

/**
 * Yabancı şema görüldükten sonra akışa bir süre yeniden sormama kuralı (saf).
 * Neden (2026-12-01): koruma başarısız yanıtı önbelleğe yazmadığı için her fikstür
 * isteği sağlayıcıya yeniden gidiyordu (maç listesi + iki lig listesi çağrısı);
 * aylık kota 25 Kasım'da aynı desenle bitmişti. Süre dolunca tek bir yoklama yapılır:
 * sağlayıcı eski şemaya dönerse en geç FOREIGN_HOLD_MS sonra fark edilir.
 */
export const FOREIGN_HOLD_MS = 10 * 60_000;
export function createForeignHold(now: () => number = () => Date.now(), ms: number = FOREIGN_HOLD_MS) {
  let until = 0;
  return {
    active: () => now() < until,
    trip: () => { until = now() + ms; },
    clear: () => { until = 0; },
  };
}
