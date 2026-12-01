import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isForeignMatchShape, isForeignStandingShape, isPoisonedStandingRows, createForeignHold, FOREIGN_HOLD_MS } from '../src/lib/data-sources/feed-schema';

// Gerçek yanıtlardan alınmış örnekler (2026-12-01, football-get-matches-by-date).
const foreignMatch = {
  id: 4750685, leagueId: 11, time: '2026-12-02T23:00:00+05:00',
  home: { id: 154, score: -1, name: 'Real Sociedad' }, away: { id: 131, score: -1, name: 'Real Madrid' },
  eliminatedTeamId: null, statusId: 2, tournamentStage: 'Round', status: 'Scheduled', timeTS: 1796234400000,
};
// Tanıdığımız şema: status bir nesne.
const knownMatch = {
  id: 5868239, leagueId: 87, home: { id: 8560, score: 0, name: 'Real Sociedad' }, away: { id: 8633, score: 0, name: 'Real Madrid' },
  status: { utcTime: '2026-12-02T18:00:00.000Z', started: false, finished: false, cancelled: false },
};

test('düz metin status taşıyan maç listesi yabancı şemadır', () => {
  assert.equal(isForeignMatchShape([foreignMatch, { ...foreignMatch, id: 1, status: 'Ended', statusId: 4 }]), true);
});

test('tanıdık şema ve boş liste yabancı sayılmaz', () => {
  assert.equal(isForeignMatchShape([knownMatch, knownMatch]), false);
  assert.equal(isForeignMatchShape([]), false);
  assert.equal(isForeignMatchShape(undefined), false);
  // status alanı hiç olmayan eski satırlar (statusId de yok) tanıdık kabul edilir.
  assert.equal(isForeignMatchShape([{ id: 1, leagueId: 47, home: {}, away: {} }]), false);
});

test('tek bozuk satır günü düşürmez, çoğunluk belirler', () => {
  assert.equal(isForeignMatchShape([knownMatch, knownMatch, foreignMatch]), false);
  assert.equal(isForeignMatchShape([knownMatch, foreignMatch, foreignMatch]), true);
});

test('idx/pts/scoresStr taşımayan puan durumu yabancıdır', () => {
  // leagueid=7 yanıtının ilk satırı (2026-12-01)
  const foreign = [{ name: 'Arsenal FC', shortName: 'Arsenal', id: 104, played: 12, wins: 9, draws: 2, losses: 1, qualColor: '#E10000' }];
  const known = [{ name: 'Arsenal', id: 9825, idx: 1, played: 12, wins: 9, draws: 2, losses: 1, scoresStr: '25-8', goalConDiff: 17, pts: 29 }];
  assert.equal(isForeignStandingShape(foreign), true);
  assert.equal(isForeignStandingShape(known), false);
  assert.equal(isForeignStandingShape([]), false);
});

test('sırasız ve puansız saklı tablo zehirli kopyadır', () => {
  const poisoned = [{ pos: 0, teamId: 634, name: 'Hapoel Jerusalem', pts: 0 }, { pos: 0, teamId: 640, name: 'Maccabi Rishon Lezion', pts: 0 }];
  const good = [{ pos: 1, teamId: 9825, name: 'Arsenal', pts: 29 }, { pos: 2, teamId: 8456, name: 'Manchester City', pts: 23 }];
  assert.equal(isPoisonedStandingRows(poisoned), true);
  assert.equal(isPoisonedStandingRows(good), false);
  // Sezon başı: herkes 0 puan ama sıralar dolu → zehirli değil.
  assert.equal(isPoisonedStandingRows([{ pos: 1, teamId: 1, name: 'A', pts: 0 }, { pos: 2, teamId: 2, name: 'B', pts: 0 }]), false);
  assert.equal(isPoisonedStandingRows([]), false);
});

test('yabancı şema beklemesi: süre boyunca etkin, dolunca yeniden yoklanır', () => {
  let t = 1_000_000;
  const hold = createForeignHold(() => t);
  assert.equal(hold.active(), false);
  hold.trip();
  assert.equal(hold.active(), true);
  t += FOREIGN_HOLD_MS - 1;
  assert.equal(hold.active(), true);
  t += 1;
  assert.equal(hold.active(), false, 'süre dolunca akışa yeniden sorulur');
  hold.trip(); hold.clear();
  assert.equal(hold.active(), false);
});
