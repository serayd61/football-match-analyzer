// ============================================================================
// AKIŞ SAĞLAYICI KATMANI — saf (ağ/DB yok, test edilebilir)
// ----------------------------------------------------------------------------
// 2026-12-02: free-api-live-football-data ~30 Kasım'da arkadaki veri kümesini
// değiştirdi (bkz. feed-schema.ts); maç/lig/takım id'lerimiz artık orada yok.
// Aynı FotMob id'lerini taşıyan "FotMob" API'sine (RapidAPI-Org, host fotmob4)
// geçildi. Ölçüm (29 Kas): 378 maçın 358'i aynı maç id'si, hepsinde takım ve
// lig id'leri birebir aynı.
//
// Çağıranlar eski yolları (/football-get-matches-by-date?date=…) kullanmaya
// devam eder; bu katman yolu yeni adrese çevirir ve yanıtı eski `response`
// gövdesinin biçimine getirir. Böylece ayrıştırıcılar, şema koruması ve
// yedek yollar değişmeden çalışır.
//
// Geri dönüş: FOOTBALL_FEED_PROVIDER=legacy (eski sağlayıcı veriyi düzeltirse).
// ============================================================================

export type FeedProvider = 'fotmob4' | 'legacy';

export const FEED_HOSTS: Record<FeedProvider, string> = {
  fotmob4: 'fotmob4.p.rapidapi.com',
  legacy: 'free-api-live-football-data.p.rapidapi.com',
};

export function feedProvider(raw: string | undefined = process.env.FOOTBALL_FEED_PROVIDER): FeedProvider {
  return (raw || '').trim().toLowerCase() === 'legacy' ? 'legacy' : 'fotmob4';
}

const V1 = '/api/fotmob/v1';

/** Oran ucu ISO alpha-3 ister; bizde 2 harfli kodlar ve FotMob lig kodları (ENG, GER…) dolaşır. */
const ALPHA3: Record<string, string> = {
  GB: 'GBR', UK: 'GBR', ENG: 'GBR', SCO: 'GBR', WAL: 'GBR', NIR: 'GBR',
  ES: 'ESP', DE: 'DEU', GER: 'DEU', IT: 'ITA', FR: 'FRA', TR: 'TUR',
  NL: 'NLD', NED: 'NLD', PT: 'PRT', POR: 'PRT', BE: 'BEL', CH: 'CHE', SUI: 'CHE',
  AT: 'AUT', DK: 'DNK', DEN: 'DNK', SE: 'SWE', NO: 'NOR', GR: 'GRC', GRE: 'GRC',
  US: 'USA', BR: 'BRA', AR: 'ARG', MX: 'MEX', CRO: 'HRV', IE: 'IRL',
};
export function oddsAlpha3(code: string | null | undefined): string {
  const c = (code || '').trim().toUpperCase();
  if (ALPHA3[c]) return ALPHA3[c];
  return /^[A-Z]{3}$/.test(c) ? c : 'GBR';
}

/** YYYYMMDD → YYYY-MM-DD (zaten tireliyse dokunulmaz). */
function isoDate(d: string): string {
  return /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d;
}

/**
 * Lig gruplarına bölünmüş maç listesini düz listeye çevirir.
 * Grup adı/ülkesi satıra `_league` olarak eklenir: maçlar sezonluk lig id'si
 * taşır ve lig haritası bunları çoğu zaman çözemez; grup bilgisi yedek addır.
 * Liste değilse null (hata gövdesi) — çağıran "kaynak yok" sayar.
 */
export function flattenLeagueGroups(groups: unknown): any[] | null {
  if (!Array.isArray(groups)) return null;
  const out: any[] = [];
  for (const g of groups) {
    if (!g || !Array.isArray((g as any).matches)) continue;
    const meta = {
      name: String((g as any).name || ''),
      ccode: String((g as any).ccode || ''),
      primaryId: Number.isFinite(Number((g as any).primaryId)) ? Number((g as any).primaryId) : null,
    };
    for (const m of (g as any).matches) {
      if (!m || m.id == null) continue;
      out.push({ ...m, leagueId: m.leagueId ?? (g as any).id, _league: meta });
    }
  }
  return out;
}

export interface FeedRequest { path: string; adapt: (json: any) => any | null }

/**
 * Eski yol → yeni sağlayıcıdaki istek + yanıtı eski `response` biçimine çeviren işlev.
 * Tanınmayan yol için null (çağıran isteği atmadan "kaynak yok" döner).
 */
export function fotmob4Request(legacyPath: string): FeedRequest | null {
  const [route, query = ''] = legacyPath.split('?');
  const q = new URLSearchParams(query);
  switch (route) {
    case '/football-get-matches-by-date': {
      const date = isoDate(q.get('date') || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      return {
        path: `${V1}/match/list?date=${date}&timezone=UTC`,
        adapt: (j) => { const m = flattenLeagueGroups(j); return m ? { matches: m } : null; },
      };
    }
    case '/football-current-live':
      return {
        path: `${V1}/match/live?timezone=UTC`,
        adapt: (j) => { const m = flattenLeagueGroups(j); return m ? { live: m } : null; },
      };
    case '/football-popular-leagues':
      return { path: `${V1}/league/top`, adapt: (j) => (Array.isArray(j) ? { popular: j } : null) };
    case '/football-get-all-leagues':
      return {
        path: `${V1}/league/all`,
        adapt: (j) => (Array.isArray(j)
          ? { leagues: j.flatMap((c: any) => (Array.isArray(c?.leagues) ? c.leagues.map((l: any) => ({ ...l, ccode: l?.ccode || c?.ccode || '' })) : [])) }
          : null),
      };
    case '/football-get-match-detail': {
      const id = q.get('eventid');
      if (!id) return null;
      return {
        path: `${V1}/match/details?match_id=${encodeURIComponent(id)}`,
        adapt: (j) => (j?.general ? { detail: j.general } : null),
      };
    }
    case '/football-get-match-teamnews': {
      // 2026-12-07: eksikler (sakat/cezalı) + kadro. fotmob4 /match/details yalnız
      // {general, header, ongoing} döndürüyor (content yok) → ayrı /match/details/lineup ucu.
      const id = q.get('eventid');
      if (!id) return null;
      return {
        path: `${V1}/match/details/lineup?match_id=${encodeURIComponent(id)}`,
        // 2026-12-07: ilk canlı çalışmada 23 maçın hepsi boş geldi → biçim farklı olabilir.
        // Gövdenin tamamı da döner; ayrıştırıcı lineup bulamazsa derin arar ve biçimi loglar.
        adapt: (j) => (j && typeof j === 'object' && !Array.isArray(j) && j.error !== true ? { lineup: j?.content?.lineup ?? j?.lineup ?? (j?.homeTeam && j?.awayTeam ? j : null), body: j } : null),
      };
    }
    case '/football-get-league-detail': {
      const id = q.get('leagueid');
      if (!id) return null;
      return {
        path: `${V1}/league/details?league_id=${encodeURIComponent(id)}`,
        adapt: (j) => (j?.name ? { details: j } : null),
      };
    }
    case '/football-event-odds': {
      const id = q.get('eventid');
      if (!id) return null;
      return {
        path: `${V1}/match/details/odds?match_id=${encodeURIComponent(id)}&alpha3=${oddsAlpha3(q.get('countrycode'))}`,
        adapt: (j) => (j && typeof j === 'object' && !Array.isArray(j) && (j.odds || j.persistentKey) ? { odds: j } : null),
      };
    }
    case '/football-get-standing-all': {
      const id = q.get('leagueid');
      if (!id) return null;
      return {
        path: `${V1}/league/details/table?league_id=${encodeURIComponent(id)}`,
        adapt: (j) => (Array.isArray(j?.all) ? { standing: j.all } : null),
      };
    }
    default:
      return null;
  }
}
