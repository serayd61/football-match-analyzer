import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isBetterHomeLeague, isContinentalCup } from '@/lib/site/teams';
import { leagueBySlug, SITE_LEAGUES } from '@/lib/site/leagues';

test('team index: a club keeps its domestic league in a European week', () => {
  // Galatasaray, Fenerbahçe ve FC Midtjylland o haftaki kupa maçı yüzünden "Champions League" /
  // "Conference League" etiketi taşıyordu (dizin en son satırın ligini alıyordu).
  const tsl = leagueBySlug('super-lig')!, cl = leagueBySlug('champions-league')!, uecl = leagueBySlug('conference-league')!;
  const pl = leagueBySlug('premier-league')!, elc = leagueBySlug('championship')!;
  for (const l of SITE_LEAGUES) assert.equal(isContinentalCup(l), ['champions-league', 'europa-league', 'conference-league'].includes(l.slug), l.slug);
  // The index reads rows newest first; replay both orders so the rule does not depend on it.
  const home = (rows: Array<{ league: typeof tsl; at: string }>) => rows.slice(1).reduce((cur, r) => (isBetterHomeLeague(cur, r) ? r : cur), rows[0]).league.slug;
  const euroWeek = [{ league: cl, at: '2026-11-25T20:00:00Z' }, { league: tsl, at: '2026-11-21T17:00:00Z' }, { league: cl, at: '2026-11-04T20:00:00Z' }, { league: tsl, at: '2026-11-01T16:00:00Z' }];
  assert.equal(home(euroWeek), 'super-lig');
  assert.equal(home([...euroWeek].reverse()), 'super-lig');
  // Lig değiştiren kulüp: daha yeni iç lig satırı kazanır.
  const relegated = [{ league: elc, at: '2026-11-21T15:00:00Z' }, { league: pl, at: '2026-05-24T15:00:00Z' }];
  assert.equal(home(relegated), 'championship');
  assert.equal(home([...relegated].reverse()), 'championship');
  // Kapsam dışı ligden gelen kulübün yalnız kupa satırı var: en yeni kupada kalır.
  const cupOnly = [{ league: uecl, at: '2026-11-26T20:00:00Z' }, { league: cl, at: '2026-08-12T19:00:00Z' }];
  assert.equal(home(cupOnly), 'conference-league');
  assert.equal(home([...cupOnly].reverse()), 'conference-league');
  // Dizin kuralı kullanıyor, önbellek anahtarı yenilendi.
  const src = readFileSync(resolve(process.cwd(), 'src/lib/site/team-data.ts'), 'utf8');
  assert.match(src, /isBetterHomeLeague\(\{ league: cur\.league, at: cur\.leagueAt \}, \{ league, at: r\.kickoff \}\)/);
  assert.ok(!/cur\.name = name; cur\.league = league;/.test(src), 'en son satırın ligi artık doğrudan yazılmıyor');
  assert.match(src, /\['site-teams-v3'\]/);
});
