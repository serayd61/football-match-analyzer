import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feedProvider, fotmob4Request, flattenLeagueGroups, oddsAlpha3, FEED_HOSTS } from '../src/lib/data-sources/feed-provider';
import { isForeignMatchShape, isForeignStandingShape } from '../src/lib/data-sources/feed-schema';

// Gerçek yanıttan (2026-12-02, fotmob4 match/list?date=2026-12-01&timezone=UTC) kısaltılmış örnek.
const group = {
  ccode: 'ENG', id: 47, primaryId: 47, name: 'Premier League',
  matches: [{
    id: 5795539, leagueId: 47, time: '01.12.2026 21:00',
    home: { id: 8669, score: 2, name: 'Coventry City', shortName: 'Coventry' },
    away: { id: 9902, score: 0, name: 'Ipswich Town', shortName: 'Ipswich' },
    statusId: 6, tournamentStage: '13',
    status: { utcTime: '2026-12-01T20:00:00.000Z', finished: true, started: true, cancelled: false, scoreStr: '2 - 0' },
    timeTS: 1796155200000,
  }],
};
const seasonal = {
  ccode: 'INT', id: 945371, primaryId: 10358, name: "Women's World Cup Qualification CONCACAF",
  matches: [{ id: 6834806, leagueId: 945371, home: { id: 1, score: 0, name: 'A' }, away: { id: 2, score: 0, name: 'B' }, status: { utcTime: '2026-12-02T01:00:00.000Z', started: true, finished: false, cancelled: false } }],
};

test('varsayılan sağlayıcı fotmob4, legacy ile geri dönülür', () => {
  assert.equal(feedProvider(undefined), 'fotmob4');
  assert.equal(feedProvider(''), 'fotmob4');
  assert.equal(feedProvider(' Legacy '), 'legacy');
  assert.equal(FEED_HOSTS.fotmob4, 'fotmob4.p.rapidapi.com');
});

test('günün maçları: tarih tireli biçime çevrilir, lig grupları düz listeye iner', () => {
  const req = fotmob4Request('/football-get-matches-by-date?date=20261201')!;
  assert.equal(req.path, '/api/fotmob/v1/match/list?date=2026-12-01&timezone=UTC');
  const out = req.adapt([group, seasonal]);
  assert.equal(out.matches.length, 2);
  assert.equal(out.matches[0].id, 5795539);
  assert.equal(out.matches[0].status.finished, true);
  // Sezonluk lig id'si korunur; grup adı/ülkesi yedek olarak satıra eklenir.
  assert.equal(out.matches[1].leagueId, 945371);
  assert.deepEqual(out.matches[1]._league, { name: "Women's World Cup Qualification CONCACAF", ccode: 'INT', primaryId: 10358 });
  // Uyarlanan liste şema korumasından "tanıdık" olarak geçer.
  assert.equal(isForeignMatchShape(out.matches), false);
});

test('hata gövdesi maç listesi sayılmaz (kaynak yok), boş gün boş listedir', () => {
  const req = fotmob4Request('/football-get-matches-by-date?date=20261201')!;
  assert.equal(req.adapt({ error: true, message: 'x' }), null);
  assert.deepEqual(req.adapt([]), { matches: [] });
  assert.equal(flattenLeagueGroups(null), null);
  assert.equal(fotmob4Request('/football-get-matches-by-date?date=bozuk'), null);
});

test('canlı maçlar ve lig listeleri eski gövde adlarına oturur', () => {
  assert.equal(fotmob4Request('/football-current-live')!.path, '/api/fotmob/v1/match/live?timezone=UTC');
  assert.equal(fotmob4Request('/football-current-live')!.adapt([group]).live.length, 1);
  assert.deepEqual(fotmob4Request('/football-popular-leagues')!.adapt([{ id: 47, name: 'Premier League', ccode: 'ENG' }]), { popular: [{ id: 47, name: 'Premier League', ccode: 'ENG' }] });
  const all = fotmob4Request('/football-get-all-leagues')!.adapt([
    { ccode: 'INT', name: 'International', leagues: [{ id: 42, name: 'Champions League' }] },
    { ccode: 'ALB', name: 'Albania', leagues: [{ id: 260, name: 'Kategoria Superiore', ccode: 'ALB' }] },
  ]);
  assert.deepEqual(all.leagues.map((l: any) => [l.id, l.ccode]), [[42, 'INT'], [260, 'ALB']]);
});

test('maç detayı, lig detayı ve oran yolları', () => {
  const det = fotmob4Request('/football-get-match-detail?eventid=5795538')!;
  assert.equal(det.path, '/api/fotmob/v1/match/details?match_id=5795538');
  assert.deepEqual(det.adapt({ general: { leagueId: 47, leagueName: 'Premier League', parentLeagueId: 47, countryCode: 'ENG' } }).detail.leagueName, 'Premier League');
  assert.equal(det.adapt({}), null);

  const lg = fotmob4Request('/football-get-league-detail?leagueid=47')!;
  assert.equal(lg.path, '/api/fotmob/v1/league/details?league_id=47');
  assert.equal(lg.adapt({ id: 47, name: 'Premier League', country: 'ENG' }).details.country, 'ENG');

  const odds = fotmob4Request('/football-event-odds?eventid=5795538&countrycode=GB')!;
  assert.equal(odds.path, '/api/fotmob/v1/match/details/odds?match_id=5795538&alpha3=GBR');
  const book = { persistentKey: 'Ladbrokes_UK', odds: { matchfactMarkets: [] } };
  assert.equal(odds.adapt(book).odds.persistentKey, 'Ladbrokes_UK');
  assert.equal(odds.adapt([]), null);
});

test('oran ülke kodu alpha-3 olur; bilinmeyen GBR', () => {
  assert.equal(oddsAlpha3('GB'), 'GBR');
  assert.equal(oddsAlpha3('ENG'), 'GBR');
  assert.equal(oddsAlpha3('es'), 'ESP');
  assert.equal(oddsAlpha3('GER'), 'DEU');
  assert.equal(oddsAlpha3('BRA'), 'BRA');
  assert.equal(oddsAlpha3(''), 'GBR');
  assert.equal(oddsAlpha3('XX'), 'GBR');
});

test('puan durumu: `all` tablosu alınır, tablosuz lig hata sayılır', () => {
  const req = fotmob4Request('/football-get-standing-all?leagueid=47')!;
  assert.equal(req.path, '/api/fotmob/v1/league/details/table?league_id=47');
  const row = { name: 'Arsenal', id: 9825, played: 12, wins: 9, draws: 2, losses: 1, scoresStr: '19-9', goalConDiff: 10, pts: 29, idx: 1, qualColor: '#2AD572' };
  const out = req.adapt({ all: [row], home: [], away: [] });
  assert.equal(out.standing[0].idx, 1);
  assert.equal(isForeignStandingShape(out.standing), false);
  assert.equal(req.adapt([]), null); // league_id=44 (tablosu olmayan turnuva) → []
});

test('karşılığı olmayan yol null döner', () => {
  assert.equal(fotmob4Request('/football-bilinmeyen'), null);
});
