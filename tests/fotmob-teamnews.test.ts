import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFotmobTeamNews, teamNewsSummary } from '../src/lib/data-sources/fotmob-teamnews';
import { fotmob4Request } from '../src/lib/data-sources/feed-provider';

const xi = (prefix: string) => Array.from({ length: 11 }, (_, i) => ({ id: i, name: `${prefix}${i}`, shirtNumber: i + 1, positionStringShort: i === 0 ? 'GK' : 'DF' }));

const current = {
  lineupType: 'standard',
  homeTeam: {
    name: 'Villarreal', formation: '4-4-2', coach: { name: 'Coach A' }, starters: xi('H'), subs: [{ name: 'HS1', shirtNumber: 20 }],
    unavailable: [
      { id: 1, name: 'Gerard Moreno', unavailability: { type: 'injury', expectedReturn: 'Late December 2026' } },
      { id: 2, name: 'Kambwala', unavailability: { type: 'red_card' } },
      { id: 1, name: 'Gerard Moreno', unavailability: { type: 'injury' } },
    ],
  },
  awayTeam: { name: 'Sabah', formation: '4-3-3', starters: xi('A'), subs: [], unavailable: [] },
};

test('güncel FotMob biçimi: eksikler, tip, dönüş tarihi, tekrar atılır', () => {
  const n = parseFotmobTeamNews(current, 'Villarreal', 'Sabah FK');
  assert.equal(n.injuries.length, 2);
  assert.deepEqual(n.injuries[0], { side: 'home', team: 'Villarreal', player: 'Gerard Moreno', type: 'Injured', reason: 'dönüş: Late December 2026' });
  assert.equal(n.injuries[1].type, 'Suspended');
  assert.equal(n.lineupType, 'standard');
  assert.equal(n.lineups!.length, 2);
  assert.equal(n.lineups![0].startXI.length, 11);
  assert.equal(n.lineups![0].coach, 'Coach A');
  assert.equal(n.lineups![0].startXI[0].pos, 'GK');
});

test('tahmini kadro (predicted) kadro sayılmaz ama eksikler alınır', () => {
  const n = parseFotmobTeamNews({ ...current, lineupType: 'predicted' }, 'Villarreal', 'Sabah');
  assert.equal(n.lineups, null);
  assert.equal(n.injuries.length, 2);
});

test('boş / eksik gövde güvenli', () => {
  assert.deepEqual(parseFotmobTeamNews(null, 'A', 'B'), { injuries: [], lineups: null, lineupType: null });
  assert.equal(parseFotmobTeamNews({ homeTeam: { starters: xi('H').slice(0, 5) }, awayTeam: {} }, 'A', 'B').lineups, null);
});

test('eski biçim: naPlayers + lineup[]', () => {
  const n = parseFotmobTeamNews({
    lineup: [{ name: 'A', players: [xi('H').slice(0, 1), xi('H').slice(1)] }, { name: 'B', players: [xi('A')] }],
    naPlayers: { homeTeam: [{ name: { fullName: 'Oyuncu X' }, injury: { type: 'Knock' } }] },
  }, 'A', 'B');
  assert.equal(n.injuries.length, 1);
  assert.equal(n.injuries[0].player, 'Oyuncu X');
  assert.equal(n.injuries[0].type, 'Injured');
  assert.equal(n.lineups![0].startXI.length, 11);
});

test('özet metni ve fotmob4 yolu', () => {
  const n = parseFotmobTeamNews(current, 'Villarreal', 'Sabah');
  const s = teamNewsSummary(n.injuries, null, 'Villarreal', 'Sabah')!;
  assert.match(s, /Villarreal eksikleri: Gerard Moreno \(Injured; dönüş: Late December 2026\)/);
  assert.equal(teamNewsSummary([], null, 'A', 'B'), null);
  const req = fotmob4Request('/football-get-match-teamnews?eventid=6106329')!;
  assert.match(req.path, /match\/details\/lineup\?match_id=6106329/);
  assert.equal(req.adapt({ homeTeam: { starters: [] }, awayTeam: { starters: [] } })?.lineup?.homeTeam?.starters?.length, 0);
  assert.deepEqual(req.adapt({ general: {}, content: { lineup: { lineupType: 'x' } } })?.lineup, { lineupType: 'x' });
  assert.equal(req.adapt({ error: true }), null);
  assert.equal(req.adapt([1]), null);
});

test('derin arama: lineup farklı yerde', async () => {
  const { findLineupDeep, shapeOf } = await import('../src/lib/data-sources/fotmob-teamnews');
  const body = { general: {}, content: { matchFacts: {}, lineup2: { data: { homeTeam: { unavailable: [{ name: 'X' }] }, awayTeam: { starters: [] } } } } };
  const found = findLineupDeep(body);
  assert.ok(found?.homeTeam);
  assert.equal(parseFotmobTeamNews(found, 'A', 'B').injuries[0].player, 'X');
  assert.equal(findLineupDeep({ a: 1 }), null);
  assert.match(shapeOf(body), /top\[general,content\] content\[matchFacts,lineup2\]/);
  const req = fotmob4Request('/football-get-match-teamnews?eventid=1')!;
  assert.deepEqual(req.adapt({ general: {} }), { lineup: null, body: { general: {} } });
});
