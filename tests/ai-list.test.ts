import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiMarketCode, aiSelCode, agentsShort, toAiListFlag, measuredVerdict, stripVerdictClaims, VERDICT_RECORD } from '@/lib/site/ai-list';

// Satır altı AI özeti (24 Eki): unified_analysis JSON yollarından yerelden bağımsız kodlara.
test('ai-list: üretimdeki pazar/seçim değerleri kodlanır', () => {
  assert.equal(aiMarketCode('Over/Under 2.5'), 'ou25');
  assert.equal(aiMarketCode('OU'), 'ou25');
  assert.equal(aiMarketCode('MS'), 'x12');
  assert.equal(aiMarketCode('1X2'), 'x12');
  assert.equal(aiMarketCode('BTTS'), 'btts');
  assert.equal(aiMarketCode('corners'), null);
  assert.equal(aiSelCode('ou25', 'Over'), 'over');
  assert.equal(aiSelCode('ou25', 'Under'), 'under');
  assert.equal(aiSelCode('x12', '1'), '1');
  assert.equal(aiSelCode('x12', 'Away'), '2');
  assert.equal(aiSelCode('x12', 'X'), 'X');
  assert.equal(aiSelCode('btts', 'Yes'), 'yes');
  assert.equal(aiSelCode('btts', 'maybe'), null);
});

test('ai-list: uzlaşı metni kısa orana iner', () => {
  assert.equal(agentsShort('2/3 ajan aynı fikirde'), '2/3');
  assert.equal(agentsShort('3 / 3 agents agree'), '3/3');
  assert.equal(agentsShort('tek ajan'), null);
  assert.equal(agentsShort(null), null);
});

test('ai-list: satır → bayrak (karar var)', () => {
  const f = toAiListFlag({ b_market: 'Over/Under 2.5', b_sel: 'Over', b_conf: '69.3', v_market: 'OU', v_sel: 'Over', v_conf: 79, v_agents: '2/3 ajan aynı fikirde' });
  assert.equal(f.verdict, true);
  assert.deepEqual(f.pick, { market: 'ou25', sel: 'over', conf: 69 });
  assert.deepEqual(f.agent, { market: 'ou25', sel: 'over', conf: 54, agents: '2/3' }); // 79 puan → ölçülen isabet %54
});

test('ai-list: karar yok → verdict false, agent null; bestBet yine okunur', () => {
  const f = toAiListFlag({ b_market: 'Over/Under 2.5', b_sel: 'Under', b_conf: 61, v_market: null, v_sel: null, v_conf: null, v_agents: null });
  assert.equal(f.verdict, false);
  assert.equal(f.agent, null);
  assert.deepEqual(f.pick, { market: 'ou25', sel: 'under', conf: 61 });
});

test('ai-list: tanınmayan pazar → pick null, satır çökmez', () => {
  const f = toAiListFlag({ b_market: 'Corners', b_sel: 'Over 9.5', b_conf: 55 });
  assert.equal(f.pick, null);
  assert.equal(f.agent, null);
  assert.equal(f.verdict, false);
});

// 31 Eki: hüküm–konsensüs çelişkisi (canlıda Over %62 kart + "Alt 2.5 Gol %60" hüküm) ve Türkçe metin ayrıştırma.
test('verdictConflicts: aynı pazarda konsensüsten farklı seçim çelişkidir', async () => {
  const { verdictConflicts, historyShort } = await import('@/lib/site/ai-list');
  const c = { x12: '1' as const, ou25: 'over' as const, btts: 'yes' as const };
  assert.equal(verdictConflicts('ou25', 'under', c), true);
  assert.equal(verdictConflicts('ou25', 'over', c), false);
  assert.equal(verdictConflicts('x12', '2', c), true);
  assert.equal(verdictConflicts('btts', 'yes', c), false);
  assert.deepEqual(historyShort("50 benzer maçın %52'i bu yönde"), { n: 50, pct: 52 });
  assert.deepEqual(historyShort("120 benzer maçın %68'inde bu yönde"), { n: 120, pct: 68 });
  assert.equal(historyShort(null), null);
  assert.equal(historyShort('no history'), null);
});

test('ajan kararı: ham puan yerine o dilimin ölçülen isabeti gösterilir', () => {
  assert.deepEqual(measuredVerdict(95), { pct: 65, n: 78 });
  assert.deepEqual(measuredVerdict(90), { pct: 65, n: 78 });
  assert.deepEqual(measuredVerdict(89), { pct: 54, n: 449 });
  assert.deepEqual(measuredVerdict('60'), { pct: 54, n: 449 });
  assert.deepEqual(measuredVerdict(null), { pct: 54, n: 449 });
  // hiçbir dilim ham puanın üstünde bir sayı göstermez
  assert.ok(measuredVerdict(95).pct < VERDICT_RECORD.top.minScore);
  assert.equal(
    stripVerdictClaims("3/3 ajan aynı yönde. Tartışma yok. Tarih konuşuyor: 33 benzer maçın %70'u bu sonucu verdi. Bu sonuç GÜVENLİ. Karar verildi. Tarihsel veri bu tahmini güçlendiriyor."),
    "3/3 ajan aynı yönde. Tartışma yok. Tarih konuşuyor: 33 benzer maçın %70'u bu sonucu verdi.",
  );
  assert.equal(stripVerdictClaims(null), '');
});
