// ============================================================================
// MAÇ AKIŞI (RapidAPI) — FotMob tabanlı. Birincil canlı/fikstür/sonuç kaynağı.
// 2026-12-02: sağlayıcı "FotMob" (host fotmob4); eski free-api-live-football-data
// veri kümesini değiştirdi. Yol çevirisi ve yanıt uyarlaması: feed-provider.ts.
// Çağıranlar eski yol adlarını kullanır (FOOTBALL_FEED_PROVIDER=legacy ile geri dönülür).
// ============================================================================

import { noteFeedQuota } from './feed-quota';
import { isForeignMatchShape, createForeignHold } from './feed-schema';
import { feedProvider, fotmob4Request, FEED_HOSTS } from './feed-provider';

const PROVIDER = feedProvider();
const HOST = FEED_HOSTS[PROVIDER];
/** Puan durumu gibi kendi isteğini atan modüller için. */
export const FF_HOST = HOST;
export const FF_PROVIDER = PROVIDER;
/** Akış isteği başına üst sınır (ms). Normal yanıt ~1 sn; 8 sn üstü sağlayıcı arızasıdır. */
export const FF_TIMEOUT_MS = Math.max(2000, Number(process.env.FOOTBALL_API_TIMEOUT_MS) || 8000);
const BASE = `https://${HOST}`;
// Anahtar zinciri (2026-09-17): FOOTBALL_API_KEY RapidAPI'de geçersiz kaldı
// ("Invalid API key"), site 14 Eyl 07:00 UTC'den beri fikstür/oran alamadı,
// motor 3 gün tahmin üretmedi. Aynı hesabın RAPIDAPI_KEY'i bu host'a abone ve
// çalışıyor → ilk anahtar 401/403 verirse sıradakine geçilir, çalışan hatırlanır.
const KEYS = [process.env.FOOTBALL_API_KEY, process.env.RAPIDAPI_KEY].map((k) => (k || '').trim()).filter((k, i, a) => k && a.indexOf(k) === i);
let keyIdx = 0;
/** Deneme sırasıyla anahtarlar (çalışan önce); 401/403 gören çağıran ffNoteBadKey ile ilerletir. */
export function ffKeys(): string[] { return KEYS.map((_, i) => KEYS[(keyIdx + i) % KEYS.length]); }
export function ffNoteBadKey(key: string) { if (KEYS[keyIdx] === key && KEYS.length > 1) keyIdx = (keyIdx + 1) % KEYS.length; }

const FOTMOB_TEAM_LOGO = (id: number | string) =>
  `https://images.fotmob.com/image_resources/logo/teamlogo/${id}.png`;
const FOTMOB_LEAGUE_LOGO = (id: number | string) =>
  `https://images.fotmob.com/image_resources/logo/leaguelogo/dark/${id}.png`;

async function ffFetch(path: string): Promise<any | null> {
  if (!KEYS.length) {
    console.error('[free-football] FOOTBALL_API_KEY missing');
    return null;
  }
  // Yeni sağlayıcıda yol ve yanıt biçimi farklı: çevir, yanıtı eski gövdeye uyarla.
  const req = PROVIDER === 'fotmob4' ? fotmob4Request(path) : null;
  if (PROVIDER === 'fotmob4' && !req) {
    console.error(`[free-football] ${path}: yeni sağlayıcıda karşılığı yok`);
    return null;
  }
  try {
    let res: Response | null = null;
    for (let tries = 0; tries < KEYS.length; tries++) {
      res = await fetch(`${BASE}${req ? req.path : path}`, {
        headers: { 'x-rapidapi-host': HOST, 'x-rapidapi-key': KEYS[keyIdx] },
        next: { revalidate: 0 },
        // 2026-09-23: RapidAPI asılı kalınca (502/hiç yanıt yok) her sayfa ve cron Vercel
        // zaman aşımına düştü (30–300 sn). Sert sınır: akış cevap vermiyorsa hızlı düş,
        // sayfa veritabanındaki tahminlerle açılsın, settle "kaynak yok" deyip ertelesin.
        signal: AbortSignal.timeout(FF_TIMEOUT_MS),
      });
      if (res.status !== 401 && res.status !== 403) break;
      console.error(`[free-football] ${path} HTTP ${res.status} (anahtar #${keyIdx + 1} geçersiz)`);
      keyIdx = (keyIdx + 1) % KEYS.length;
    }
    if (res) noteFeedQuota(res.headers);
    if (!res || !res.ok) {
      console.error(`[free-football] ${path} HTTP ${res?.status}`);
      return null;
    }
    const json = await res.json();
    if (req) {
      const adapted = json?.error === true ? null : req.adapt(json);
      if (adapted === null) console.error(`[free-football] ${path}: beklenmeyen yanıt ${JSON.stringify(json).slice(0, 200)}`);
      return adapted;
    }
    if (json?.status && json.status !== 'success') {
      console.error(`[free-football] ${path} status=${json.status}`);
      return null;
    }
    return json?.response ?? null;
  } catch (e: any) {
    console.error(`[free-football] ${path} failed:`, e?.message);
    return null;
  }
}

// YYYY-MM-DD veya Date -> YYYYMMDD
export function toDateParam(d: string | Date): string {
  const iso = typeof d === 'string' ? d : d.toISOString();
  return iso.split('T')[0].replace(/-/g, '');
}

// ---- Lig isim/logo haritası (popular + all-leagues birleşik, cache'li) ----
export interface LeagueMeta { id: number; name: string; ccode: string; logo: string }
let _leagueCache: { at: number; map: Map<number, LeagueMeta> } | null = null;
const LEAGUE_TTL = 6 * 60 * 60 * 1000; // 6 saat

export async function getLeagueMap(): Promise<Map<number, LeagueMeta>> {
  if (_leagueCache && Date.now() - _leagueCache.at < LEAGUE_TTL) return _leagueCache.map;
  const [popular, all] = await Promise.all([
    ffFetch('/football-popular-leagues'),
    ffFetch('/football-get-all-leagues'),
  ]);
  const map = new Map<number, LeagueMeta>();
  const add = (l: any) => {
    if (!l?.id || map.has(l.id)) return;
    map.set(l.id, {
      id: l.id,
      name: l.localizedName || l.name || `League ${l.id}`,
      ccode: l.ccode || '',
      logo: l.logo || FOTMOB_LEAGUE_LOGO(l.id),
    });
  };
  for (const l of popular?.popular || []) add(l);
  for (const l of all?.leagues || []) add(l);
  if (map.size) _leagueCache = { at: Date.now(), map };
  return map;
}

// Opsiyonel kısıtlama: FOOTBALL_LEAGUE_IDS set ise yalnızca o ligler; değilse TÜM ligler.
function getAllowedIds(): Set<number> | null {
  const raw = process.env.FOOTBALL_LEAGUE_IDS;
  if (!raw) return null; // null = filtre yok (tüm ligler)
  const ids = raw.split(',').map(s => parseInt(s.trim(), 10)).filter(Number.isFinite);
  return ids.length ? new Set(ids) : null;
}

// ---- Normalize edilmiş maç ----
export interface FFMatch {
  id: number;
  leagueId: number;
  leagueName: string;
  leagueLogo: string;
  leagueCountry: string;
  homeId: number;
  homeName: string;
  homeLogo: string;
  awayId: number;
  awayName: string;
  awayLogo: string;
  homeScore: number | null;
  awayScore: number | null;
  utcTime: string;
  finished: boolean;
  started: boolean;
  cancelled: boolean;
}

// Lig haritasında bulunmayan turnuva id'leri için elle düzeltme
// (popular/all-leagues listeleri büyük turnuvaların sezonluk id'lerini
// içermiyor → "League 894789" gibi çirkin adlar çıkıyordu).
// Adlar tek kaynaktan: src/lib/league-names.ts (client kartlarıyla ortak).
import { LEAGUE_NAME_FIX } from '@/lib/league-names';
import { getCatalogMap, feedLeagueCatalog } from '@/lib/league-catalog';
const LEAGUE_CCODE_FIX: Record<number, string> = {
  77: 'INT',
  894789: 'INT',
};

// Canlı harita + kalıcı katalog birleşimi. Feed maçlarda SEZONLUK lig id'si
// taşıyor; popular/all-leagues haritası neredeyse hiç eşleşmiyor (2026-08-08
// ölçümü: 561 maçta 4 çözüm). Katalog (Supabase league_catalog), league-detail
// cron'unun çözdüğü id'leri kalıcı tutar; harita taze çekildiğinde katalog da
// beslenir (fire-and-forget).
async function getMergedLeagueMap(): Promise<Map<number, LeagueMeta>> {
  const [live, catalog] = await Promise.all([getLeagueMap(), getCatalogMap()]);
  const merged = new Map(live);
  for (const [id, e] of catalog) {
    if (!merged.has(id)) {
      merged.set(id, { id, name: e.name, ccode: e.ccode, logo: e.logo || FOTMOB_LEAGUE_LOGO(id) });
    }
  }
  // Yalnız kataloğa göre yeni ya da adı/ülkesi değişen ligleri yaz (2026-11-04,
  // Supabase Disk IO uyarısı): her soğuk başlangıçta tüm haritayı upsert etmek
  // 762 satırlık tabloda 5,2M güncelleme + 6k autovacuum biriktirmişti.
  // last_seen tazeliği gecelik league-catalog cron'unun işi.
  const changed: LeagueMeta[] = [];
  for (const l of live.values()) {
    const c = catalog.get(l.id);
    if (!c || c.name !== l.name || (c.ccode || '') !== (l.ccode || '').toUpperCase()) changed.push(l);
  }
  if (changed.length) {
    feedLeagueCatalog(changed);
  }
  return merged;
}

/**
 * Bir maçın detayından LİG bilgisi (ad + ülke kodu) çıkarır. Sezonluk lig
 * id'leri league-detail endpoint'inde çözülemiyor (status=failed, 2026-08-08
 * ölçümü: 60/60 başarısız) — ama match-detail yanıtının general bloğu
 * leagueName + countryCode taşır. league-catalog cron'u çözümsüz ligler için
 * o ligden örnek bir maçla bunu çağırır.
 */
export async function getMatchLeagueInfo(
  eventId: number
): Promise<{ name: string; ccode: string; parentLeagueId: number | null } | null> {
  const r = await ffFetch(`/football-get-match-detail?eventid=${eventId}`);
  // Doğrulanmış şema (2026-08-08): { detail: { leagueId, leagueName,
  // parentLeagueId, countryCode, ... } } — alanlar detail'in doğrudan üstünde.
  const gen = r?.detail || r?.general || r;
  const name = gen?.leagueName || gen?.parentLeagueName || '';
  const ccode = gen?.countryCode || gen?.ccode || '';
  if (!name || /^League \d+$/.test(String(name).trim())) {
    // Şema teşhisi: parse ıskalarsa ham yanıtın başını logla (bir kez yeter)
    if (r) console.warn(`[free-football] match-detail parse miss ev=${eventId} shape=${JSON.stringify(r).slice(0, 500)}`);
    return null;
  }
  return {
    name: String(name).trim(),
    ccode: String(ccode || '').trim(),
    parentLeagueId: Number.isFinite(Number(gen?.parentLeagueId)) ? Number(gen.parentLeagueId) : null,
  };
}

export interface MatchOdds {
  home: number; draw: number; away: number;
  overround: number;
  pHome: number; pDraw: number; pAway: number;
  provider: string;
  raw: any;
}

/**
 * Maçın 1X2 ondalık oranları — /football-event-odds?eventid=&countrycode=
 *
 * ⚠️ Yanıt şeması belgelenmemiş; parse SAVUNMACI: tanınan birkaç biçim
 * denenir, hiçbiri tutmazsa ham şeklin başı loglanır (getMatchLeagueInfo'da
 * işe yarayan desen) ve null döner — asla uydurma oran üretilmez.
 *
 * Marj arındırma: oranların ters toplamı 1'i aşar (overround = bahisçi marjı).
 * Olasılıklar bu toplama bölünüp normalize edilir; motorla karşılaştırılabilir
 * hale gelen budur.
 */
/**
 * Eksikler + kadro (fotmob4 /match/details → content.lineup). Ham `lineup` nesnesi;
 * ayrıştırma lib/data-sources/fotmob-teamnews.ts. Kaynak yoksa null, maçta bölüm
 * yoksa { lineup: null }.
 */
export async function getMatchTeamNewsRaw(eventId: number): Promise<{ lineup: any; body?: any } | null> {
  return ffFetch(`/football-get-match-teamnews?eventid=${eventId}`);
}

/** Ham oran yanıtı — yalnızca şema teşhisi (CRON_SECRET'li sonda) için. */
export async function getMatchOddsRaw(eventId: number, countryCode = 'GB'): Promise<any> {
  return ffFetch(
    `/football-event-odds?eventid=${eventId}&countrycode=${encodeURIComponent(countryCode)}`,
  );
}

export async function getMatchOdds(
  eventId: number,
  countryCode = 'GB',
): Promise<MatchOdds | null> {
  const r = await getMatchOddsRaw(eventId, countryCode);
  if (!r) return null;

  const num = (v: any): number | null => {
    const n = typeof v === 'string' ? parseFloat(v) : Number(v);
    return Number.isFinite(n) && n > 1 && n < 1000 ? n : null;
  };

  let h: number | null = null, d: number | null = null, a: number | null = null;
  let provider = 'unknown';

  // --- Doğrulanmış şema (2026-08-11, prod sondası) ---
  // { odds: { persistentKey, providerId, odds: { matchfactMarkets: [
  //     { header: "Full Time Result", headerTranslationKey: "who_will_win",
  //       selections: [{name:"1",oddsDecimal:"2.75"}, {name:"x",...}, {name:"2",...}] }
  // ]}}}
  const book = r?.odds;
  const markets = book?.odds?.matchfactMarkets || book?.matchfactMarkets;
  if (Array.isArray(markets)) {
    const ftr = markets.find(
      (m: any) =>
        m?.headerTranslationKey === 'who_will_win' ||
        /full time result/i.test(String(m?.header || '')),
    );
    const sels = ftr?.selections;
    if (Array.isArray(sels)) {
      const pick = (n: string) =>
        num(sels.find((s: any) => String(s?.name || '').toLowerCase() === n)?.oddsDecimal);
      const hh = pick('1'), dd = pick('x'), aa = pick('2');
      if (hh && dd && aa) {
        h = hh; d = dd; a = aa;
        provider = String(book?.persistentKey || book?.providerId || 'unknown');
      }
    }
  }

  // --- Yedek: şema değişirse genel tarama ---
  const scan = (node: any, depth = 0): boolean => {
    if (!node || depth > 5) return false;
    if (Array.isArray(node)) return node.some((x) => scan(x, depth + 1));
    if (typeof node !== 'object') return false;

    // 1) Adlandırılmış alanlar
    const cand: Array<[any, any, any]> = [
      [node.home, node.draw, node.away],
      [node.homeWin, node.draw, node.awayWin],
      [node['1'], node['X'], node['2']],
      [node.oddsHome, node.oddsDraw, node.oddsAway],
    ];
    for (const [x, y, z] of cand) {
      const hh = num(x), dd = num(y), aa = num(z);
      if (hh && dd && aa) {
        h = hh; d = dd; a = aa;
        provider = String(node.provider || node.bookmaker || node.source || provider);
        return true;
      }
    }
    // 2) 3 elemanlı seçenek dizisi (1/X/2 sırası)
    const opts = node.options || node.outcomes || node.selections;
    if (Array.isArray(opts) && opts.length === 3) {
      const vals = opts.map((o: any) => num(o?.oddsDecimal ?? o?.odds ?? o?.price ?? o?.value ?? o));
      if (vals.every(Boolean)) {
        h = vals[0] as number; d = vals[1] as number; a = vals[2] as number;
        provider = String(node.provider || node.bookmaker || provider);
        return true;
      }
    }
    return Object.values(node).some((v) => scan(v, depth + 1));
  };

  if (!h || !d || !a) scan(r);

  if (!h || !d || !a) {
    console.warn(`[free-football] odds parse miss ev=${eventId} shape=${JSON.stringify(r).slice(0, 600)}`);
    return null;
  }

  const overround = 1 / h + 1 / d + 1 / a;
  const rd = (x: number) => Math.round(x * 1000) / 1000;
  return {
    home: h, draw: d, away: a,
    overround: rd(overround),
    pHome: rd(1 / h / overround),
    pDraw: rd(1 / d / overround),
    pAway: rd(1 / a / overround),
    provider,
    raw: r,
  };
}

/**
 * Tek ligin detayı (id → ad + ülke kodu) — KANONİK id'lerde çalışır; sezonluk
 * id'lerde API failed döner (o durumda getMatchLeagueInfo kullanılır).
 * Çözülemezse null (asla "League X" yazılmaz).
 */
export async function getLeagueDetail(
  leagueId: number
): Promise<{ id: number; name: string; ccode: string; logo: string; raw?: any } | null> {
  const r = await ffFetch(`/football-get-league-detail?leagueid=${leagueId}`);
  const det = r?.details || r?.league || r;
  const name = det?.name || det?.leagueName || det?.localizedName || '';
  const ccode = det?.country || det?.ccode || det?.countryCode || '';
  if (!name || /^League \d+$/.test(String(name).trim())) return null;
  return {
    id: leagueId,
    name: String(name).trim(),
    ccode: String(ccode || '').trim(),
    logo: FOTMOB_LEAGUE_LOGO(leagueId),
    raw: det,
  };
}

function normalize(m: any, leagues: Map<number, LeagueMeta>): FFMatch {
  const lid = m.leagueId;
  const lm = leagues.get(lid);
  const st = m.status || {};
  return {
    id: m.id,
    leagueId: lid,
    // _league: yeni sağlayıcının lig grubu (ad/ülke) — harita sezonluk id'yi çözemezse yedek.
    leagueName: LEAGUE_NAME_FIX[lid] || lm?.name || m._league?.name || `League ${lid}`,
    leagueLogo: lm?.logo || FOTMOB_LEAGUE_LOGO(lid),
    leagueCountry: LEAGUE_CCODE_FIX[lid] || lm?.ccode || m._league?.ccode || '',
    homeId: m.home?.id,
    homeName: m.home?.longName || m.home?.name || 'Unknown',
    homeLogo: FOTMOB_TEAM_LOGO(m.home?.id),
    awayId: m.away?.id,
    awayName: m.away?.longName || m.away?.name || 'Unknown',
    awayLogo: FOTMOB_TEAM_LOGO(m.away?.id),
    homeScore: typeof m.home?.score === 'number' ? m.home.score : null,
    awayScore: typeof m.away?.score === 'number' ? m.away.score : null,
    utcTime: st.utcTime || m.timeTS ? new Date(st.utcTime || m.timeTS).toISOString() : '',
    finished: !!st.finished,
    started: !!st.started,
    cancelled: !!st.cancelled,
  };
}

/**
 * Belirli bir günün maçları (yalnızca allowlist'teki ligler).
 * date: 'YYYY-MM-DD' | 'YYYYMMDD' | Date
 */
export async function getMatchesByDate(date: string | Date): Promise<FFMatch[]> {
  return (await fetchMatchesByDate(date)) ?? [];
}

/**
 * Kaynak hatasını boş günden ayıran sürüm: HTTP 429/403/ağ hatasında THROW eder.
 * 2026-09-20: Vercel'de anahtarlar 403/429 dönerken getMatchesByDate [] verdi;
 * settlement bunu "maç bulunamadı" sayıp 7 gün sonra VOID edecekti, fikstür
 * rotası da boş listeyi önbelleğe yazdı. Kuyruk/sonuç kararı verenler bunu kullanır.
 */
export class FeedUnavailableError extends Error {
  constructor(public readonly date: string) { super(`free-football feed unavailable for ${date}`); this.name = 'FeedUnavailableError'; }
}
export async function getMatchesByDateStrict(date: string | Date): Promise<FFMatch[]> {
  const list = await fetchMatchesByDate(date);
  if (list === null) throw new FeedUnavailableError(String(date));
  return list;
}

// Yabancı şema görüldükten sonra örnek içi bekleme: bu süre boyunca akışa sorulmaz.
// Örnekler arası paylaşım (Redis) çağıranın işidir — bkz. /api/v2/fixtures.
const foreignHold = createForeignHold();
export const feedForeignHoldActive = (): boolean => foreignHold.active();
export const tripFeedForeignHold = (): void => foreignHold.trip();

/** null = kaynak cevap vermedi (hata); [] = gerçekten maç yok */
async function fetchMatchesByDate(date: string | Date): Promise<FFMatch[] | null> {
  const param = /^\d{8}$/.test(String(date)) ? String(date) : toDateParam(date);
  if (foreignHold.active()) return null; // lig listesi çağrıları da atlanır
  const [resp, leagues] = await Promise.all([
    ffFetch(`/football-get-matches-by-date?date=${param}`),
    getMergedLeagueMap(),
  ]);
  if (resp === null) return null;
  const matches = resp?.matches || [];
  // Yabancı veri kümesi (2026-11-30): id'ler ve durum alanı bizimkilerle uyuşmuyor →
  // kaynak hatası say; çağıranlar son iyi kopyaya / yedeğe düşer (bkz. feed-schema.ts).
  if (isForeignMatchShape(matches)) {
    console.error(`[free-football] /football-get-matches-by-date ${param}: foreign schema (${matches.length} rows) — treated as unavailable`);
    foreignHold.trip();
    return null;
  }
  const allowed = getAllowedIds();
  return matches
    .filter((m: any) => (allowed ? allowed.has(m.leagueId) : true))
    .map((m: any) => normalize(m, leagues));
}

/** Tek bir maçı tarih + id ile bul (settle için). */
export async function getMatchById(fixtureId: number, matchDate: string | Date): Promise<FFMatch | null> {
  const list = await getMatchesByDate(matchDate);
  return list.find(m => m.id === Number(fixtureId)) || null;
}

/** Şu an canlı olan maçlar (allowlist'te). */
export async function getLiveMatches(): Promise<FFMatch[]> {
  if (foreignHold.active()) return [];
  const [resp, leagues] = await Promise.all([
    ffFetch('/football-current-live'),
    getMergedLeagueMap(),
  ]);
  const live = resp?.live || [];
  if (isForeignMatchShape(live) || isForeignMatchShape(resp?.matches)) {
    console.error('[free-football] /football-current-live: foreign schema — treated as empty');
    foreignHold.trip();
    return [];
  }
  const allowed = getAllowedIds();
  return live
    .filter((m: any) => (allowed ? allowed.has(m.leagueId) : true))
    .map((m: any) => normalize(m, leagues));
}
