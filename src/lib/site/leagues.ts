// Leagues the Dixon-Coles model is fitted on (see lib/model-coverage.ts).
// Public URLs use stable slugs; rows are matched by `name|ccode` (feed league
// ids are seasonal, so "Premier League" alone is ambiguous — ENG vs RUS vs UKR).
// League names are proper nouns and are not translated.

export interface SiteLeague {
  slug: string;
  name: string;
  ccode: string;
  /** football-data.org competition code (model params key) */
  fdCode: string;
  /** canonical FotMob ids (fallback when the catalog cannot resolve a name) */
  ids: number[];
  country: string;
}

export const SITE_LEAGUES: SiteLeague[] = [
  // 2026-12-15: fotmob4 geçişi (2 Ara) 1000xxxxxx mevsimlik kimlikler getirdi. Katalog bazılarını
  // yanlış ccode ile (Süper Lig 1000001862 → "INT") ya da hiç (Ekstraklasa 1000002095) tutuyor →
  // ad+ülke eşleşmesi düşüyor, maçlar sitede görünmüyordu. Kimlikle eşleşme katalogdan bağımsız.
  { slug: 'premier-league', name: 'Premier League', ccode: 'ENG', fdCode: 'PL', ids: [47], country: 'England' },
  { slug: 'championship', name: 'Championship', ccode: 'ENG', fdCode: 'ELC', ids: [48, 1000001801], country: 'England' },
  { slug: 'la-liga', name: 'LaLiga', ccode: 'ESP', fdCode: 'PD', ids: [87], country: 'Spain' },
  { slug: 'serie-a', name: 'Serie A', ccode: 'ITA', fdCode: 'SA', ids: [55], country: 'Italy' },
  { slug: 'bundesliga', name: 'Bundesliga', ccode: 'GER', fdCode: 'BL1', ids: [54, 1000005083], country: 'Germany' },
  { slug: 'ligue-1', name: 'Ligue 1', ccode: 'FRA', fdCode: 'FL1', ids: [53, 1000006325], country: 'France' },
  { slug: 'eredivisie', name: 'Eredivisie', ccode: 'NED', fdCode: 'DED', ids: [57], country: 'Netherlands' },
  { slug: 'liga-portugal', name: 'Liga Portugal', ccode: 'POR', fdCode: 'PPL', ids: [61], country: 'Portugal' },
  // 2026-09-27: FotMob 2026-27 lig aşamasını YENİ kimlikle veriyor (943230, ccode "INT-2");
  // 42 eski sezon kimliği. İkisi de kapsam sayılır; resolveLeague "INT-2" → "INT" katlar.
  { slug: 'champions-league', name: 'Champions League', ccode: 'INT', fdCode: 'CL', ids: [42, 943230], country: 'Europe' },
  // 2026-11-04: Avrupa Ligi ve Konferans Ligi kapsama alındı. Motor (Hetzner) bu kupaları kendi
  // deposundan fit eder: 2025/26 lig aşaması + eleme id'leri LEAGUE_ALIASES ile kanonik 73 / 10216'ya
  // bağlı (bkz. engine/DEPLOY.md). fdCode yalnız football-data.org yer paylaşımı içindir; ikisi de
  // ücretsiz katmanda yok (FD_FREE_CODES dışı) → yer paylaşımı yapılmaz. ids[0] puan durumu akışı için.
  { slug: 'europa-league', name: 'Europa League', ccode: 'INT', fdCode: 'EL', ids: [73, 943229], country: 'Europe' },
  { slug: 'conference-league', name: 'Conference League', ccode: 'INT', fdCode: 'UECL', ids: [10216, 943231], country: 'Europe' },
  { slug: 'brasileirao', name: 'Brasileirão', ccode: 'BRA', fdCode: 'BSA', ids: [268, 1000001407], country: 'Brazil' },
  // 2026-09-13: kullanıcı isteğiyle eklendi. Motor (Hetzner) ligi kendi
  // verisinden fit ediyor (dc-1.0, 39 sonuçlanmış maç). Günün seçimi beyaz
  // listesine GİRMEZ (1X2 13/39; gol pazarları henüz küçük örneklem).
  { slug: 'super-lig', name: 'Süper Lig', ccode: 'TUR', fdCode: 'TSL', ids: [71, 1000001862], country: 'Türkiye' },
  // 2026-10-18: kullanıcı kararıyla beyaz listeye alınan ligler slug kazandı; sicil beyaz listesi
  // tek başına 'covered' yapmıyor (ana sayfa/dashboard/tahminler r.covered filtreler). ids[0]
  // kanonik FotMob kimliği (puan durumu akışı onu ister), ikincisi 2026-27 mevsimlik kimlik.
  { slug: 'ekstraklasa', name: 'Ekstraklasa', ccode: 'POL', fdCode: 'PEK', ids: [196, 937879, 1000002095], country: 'Poland' },
  { slug: 'eliteserien', name: 'Eliteserien', ccode: 'NOR', fdCode: 'NEL', ids: [59], country: 'Norway' },
  { slug: 'superligaen', name: 'Superligaen', ccode: 'DEN', fdCode: 'DSL', ids: [85, 935487], country: 'Denmark' },
  { slug: '1-divisjon', name: '1. Divisjon', ccode: 'NOR', fdCode: 'NOB', ids: [203], country: 'Norway' },
];

const NAME_ALIASES: Record<string, string> = {
  'Brazilian Serie A': 'Brasileirão',
  'Brasileirao': 'Brasileirão',
  'Campeonato Brasileiro Série A': 'Brasileirão',
  'Primera División': 'LaLiga',
  'La Liga': 'LaLiga',
  'UEFA Champions League': 'Champions League',
  'UEFA Europa League': 'Europa League',
  'UEFA Europa Conference League': 'Conference League',
  'UEFA Conference League': 'Conference League',
  'EFL Championship': 'Championship',
  // 2026-10-13: FotMob 2026-27 Championship'ı yeni mevsimlik id (1000001801) ve uzun adla veriyor
  'English Football League - Championship': 'Championship',
  'Primeira Liga': 'Liga Portugal',
  'Super Lig': 'Süper Lig',
  'Trendyol Süper Lig': 'Süper Lig',
};

const BY_SLUG = new Map(SITE_LEAGUES.map((l) => [l.slug, l]));
const BY_ID = new Map<number, SiteLeague>();
const BY_KEY = new Map<string, SiteLeague>();
for (const l of SITE_LEAGUES) {
  for (const id of l.ids) BY_ID.set(id, l);
  BY_KEY.set(`${l.name}|${l.ccode}`, l);
}

export function leagueBySlug(slug: string): SiteLeague | null {
  return BY_SLUG.get(slug) || null;
}

/**
 * Resolve an engine row to a covered league, or null when the match is
 * outside model coverage. `ccode` comes from the league catalog lookup.
 */
export function resolveLeague(leagueName: string | null | undefined, leagueId: number | null | undefined, ccode?: string | null): SiteLeague | null {
  if (leagueId != null && BY_ID.has(Number(leagueId))) return BY_ID.get(Number(leagueId))!;
  const raw = (leagueName || '').trim();
  const name = NAME_ALIASES[raw] || raw;
  // FotMob uluslararası kupalarda sezon kimliğiyle birlikte ccode'u da değiştiriyor ("INT" → "INT-2").
  const cc = (ccode || '').trim().toUpperCase().replace(/-\d+$/, '');
  if (name && cc) {
    const hit = BY_KEY.get(`${name}|${cc}`);
    if (hit) return hit;
  }
  return null;
}
