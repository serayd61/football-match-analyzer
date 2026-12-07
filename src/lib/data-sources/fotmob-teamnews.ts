// ============================================================================
// FotMob (fotmob4) eksikler + kadro ayrıştırıcı — saf (ağ/DB yok, testli)
// ----------------------------------------------------------------------------
// 2026-12-07: API-Football akışı (af_fixture_context) 16 Ekim'de durdu (eşleme
// tablosu da). fotmob4 aynı FotMob maç id'lerini taşır → eşleme gerekmez.
// Kaynak: /match/details → content.lineup. Bilinen biçim (FotMob web, 2025–26):
//   lineup = { lineupType: 'standard' | 'predicted' | …,
//              homeTeam: { name, formation, coach: {name}, starters: [...], subs: [...],
//                          unavailable: [{ name, unavailability: { type, expectedReturn } }] },
//              awayTeam: { … } }
// Eski biçim (go-fotmob): lineup.lineup[] + lineup.naPlayers — savunmacı destek.
// Çıktı mevcut AfInjury / AfLineup tipleri (maç sayfası ve LLM aynı şekli okur).
// Kadro yalnız lineupType 'predicted' DEĞİLSE (açıklanmış) döner.
// ============================================================================

import type { AfInjury, AfLineup, AfLineupPlayer, AfSide } from './api-football-pure';

const str = (x: any): string => (typeof x === 'string' ? x.trim() : x == null ? '' : String(x).trim());

function nameOf(p: any): string {
  if (!p) return '';
  if (typeof p.name === 'string') return p.name.trim();
  if (p.name && typeof p.name === 'object') return str(p.name.fullName || p.name.lastName || p.name.firstName);
  return str(p.fullName || p.playerName);
}

function typeOf(p: any): string {
  const u = p?.unavailability || p?.injury || {};
  const raw = str(u.type || p?.type || p?.reasonType).toLowerCase();
  if (/susp|red|card|ban/.test(raw)) return 'Suspended';
  if (/inj|knock|ill|doubt/.test(raw)) return raw.includes('doubt') ? 'Questionable' : 'Injured';
  if (/inter|national/.test(raw)) return 'International duty';
  return raw ? raw[0].toUpperCase() + raw.slice(1) : 'Missing Fixture';
}

function reasonOf(p: any): string | null {
  const u = p?.unavailability || p?.injury || {};
  const parts = [str(u.injuryType || u.reason || p?.reason), str(u.expectedReturn) ? `dönüş: ${str(u.expectedReturn)}` : '']
    .filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

function playerOf(p: any): AfLineupPlayer {
  const num = Number(p?.shirtNumber ?? p?.shirt ?? p?.number);
  return {
    name: nameOf(p),
    number: Number.isFinite(num) ? num : null,
    pos: str(p?.positionStringShort || p?.role || p?.position) || null,
  };
}

function sideTeam(lineup: any, side: AfSide): any {
  if (!lineup) return null;
  const key = side === 'home' ? 'homeTeam' : 'awayTeam';
  if (lineup[key]) return lineup[key];
  // eski biçim: lineup.lineup = [home, away]
  if (Array.isArray(lineup.lineup)) return lineup.lineup[side === 'home' ? 0 : 1] ?? null;
  return null;
}

function flatStarters(t: any): any[] {
  if (Array.isArray(t?.starters)) return t.starters;
  // eski biçim: players = [[GK], [DEF...], ...]
  if (Array.isArray(t?.players)) return t.players.flat();
  return [];
}

export interface TeamNews {
  injuries: AfInjury[];
  lineups: AfLineup[] | null;
  lineupType: string | null;
}

export function parseFotmobTeamNews(lineup: any, home: string, away: string): TeamNews {
  const injuries: AfInjury[] = [];
  const seen = new Set<string>();
  const sides: AfSide[] = ['home', 'away'];

  for (const side of sides) {
    const t = sideTeam(lineup, side);
    const team = str(t?.name) || (side === 'home' ? home : away);
    let list: any[] = Array.isArray(t?.unavailable) ? t.unavailable : [];
    // eski biçim: naPlayers.{home|away}Team ya da naPlayers.data[i]
    const na = lineup?.naPlayers;
    if (!list.length && na) {
      const v = na[side === 'home' ? 'homeTeam' : 'awayTeam'] ?? (Array.isArray(na.data) ? na.data[side === 'home' ? 0 : 1] : null);
      if (Array.isArray(v)) list = v;
      else if (Array.isArray(v?.players)) list = v.players;
    }
    for (const p of list) {
      const player = nameOf(p);
      if (!player || seen.has(`${side}|${player}`)) continue;
      seen.add(`${side}|${player}`);
      injuries.push({ side, team, player, type: typeOf(p), reason: reasonOf(p) });
    }
  }

  const lineupType = str(lineup?.lineupType) || null;
  let lineups: AfLineup[] | null = null;
  if (lineup && !/predict/i.test(lineupType || '')) {
    const rows = sides.map((side): AfLineup => {
      const t = sideTeam(lineup, side);
      return {
        side, team: str(t?.name) || (side === 'home' ? home : away),
        formation: str(t?.formation) || null,
        coach: nameOf(t?.coach) || null,
        startXI: flatStarters(t).map(playerOf).filter((p) => p.name),
        bench: (Array.isArray(t?.subs) ? t.subs : Array.isArray(t?.bench) ? t.bench : []).map(playerOf).filter((p: AfLineupPlayer) => p.name),
      };
    });
    if (rows.every((r) => r.startXI.length >= 11)) lineups = rows;
  }
  return { injuries, lineups, lineupType };
}

/** LLM bağlamı için kısa Türkçe özet (yalnız olgular). */
export function teamNewsSummary(injuries: AfInjury[] | null, lineups: AfLineup[] | null, home: string, away: string): string | null {
  const parts: string[] = [];
  for (const side of ['home', 'away'] as const) {
    const list = (injuries || []).filter((i) => i.side === side);
    const team = side === 'home' ? home : away;
    if (list.length) parts.push(`${team} eksikleri: ${list.map((i) => `${i.player} (${i.type}${i.reason ? `; ${i.reason}` : ''})`).join(', ')}`);
  }
  for (const l of lineups || []) {
    parts.push(`${l.side === 'home' ? home : away} açıklanan ilk 11 (${l.formation ?? '?'}): ${l.startXI.map((p) => p.name).join(', ')}`);
  }
  return parts.length ? parts.join('\n') : null;
}

/**
 * Gövdede lineup benzeri bölümü derin arar: `unavailable` dizisi ya da `starters`
 * taşıyan homeTeam/awayTeam içeren ilk nesne. Bulamazsa null.
 */
export function findLineupDeep(body: any, depth = 0): any | null {
  if (!body || typeof body !== 'object' || depth > 6) return null;
  if (!Array.isArray(body)) {
    const h = body.homeTeam, a = body.awayTeam;
    if (h && a && typeof h === 'object' && typeof a === 'object' &&
        (Array.isArray(h.unavailable) || Array.isArray(h.starters) || Array.isArray(a.unavailable) || Array.isArray(a.starters))) return body;
    if (body.naPlayers || (Array.isArray(body.lineup) && body.lineup.length === 2)) return body;
  }
  for (const v of Array.isArray(body) ? body : Object.values(body)) {
    if (v && typeof v === 'object') {
      const r = findLineupDeep(v, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

/** Teşhis: gövdenin üst düzey anahtarları + content altı (log için kısa). */
export function shapeOf(body: any): string {
  if (!body || typeof body !== 'object') return String(typeof body);
  const top = Object.keys(body).slice(0, 20).join(',');
  const c = body.content && typeof body.content === 'object' ? Object.keys(body.content).slice(0, 25).join(',') : '-';
  const lu = body.content?.lineup && typeof body.content.lineup === 'object' ? Object.keys(body.content.lineup).slice(0, 20).join(',') : '-';
  return `top[${top}] content[${c}] lineup[${lu}]`;
}
