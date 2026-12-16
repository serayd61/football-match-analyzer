import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { splitRecentForHub } from '@/lib/site/hub-split';
import en from '../messages/en.json';
import de from '../messages/de.json';
import it from '../messages/it.json';
import tr from '../messages/tr.json';

const row = (kickoff: string, i: number) => ({ kickoff, i });

test('match hub: the top results block is the newest rows, capped, and loses no row', () => {
  const rows = [row('2026-11-29T13:00:00Z', 0), ...Array.from({ length: 20 }, (_, i) => row('2026-11-28T19:00:00Z', 1 + i))];
  const { top, rest } = splitRecentForHub(rows, 8);
  assert.equal(top.length, 8); // early in the day the block is filled from the day before
  assert.deepEqual([...top, ...rest], rows);
  assert.deepEqual(splitRecentForHub(rows.slice(0, 3), 8), { top: rows.slice(0, 3), rest: [] });
  assert.deepEqual(splitRecentForHub([], 8), { top: [], rest: [] });
});

test('match hub: Turkish keeps results first, upcoming follows the short block; four locales carry the heading', () => {
  const src = readFileSync(resolve(process.cwd(), 'src/app/(site)/[locale]/matches/page.tsx'), 'utf8');
  const iTop = src.indexOf('{recentFirst && recentTop}'), iUp = src.indexOf('aria-labelledby="upcoming-h"'), iRest = src.indexOf('{recentFirst ? recentRest : recentAll}');
  assert.ok(iTop > 0 && iUp > iTop && iRest > iUp, 'order: short results, upcoming, remaining results');
  for (const m of [en, de, it, tr]) assert.ok((m as any).matches.hub.recentMoreH, 'recentMoreH');
});
