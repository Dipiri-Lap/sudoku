/**
 * 오늘의 퍼즐 — 크라운 퀘스트 달 문제 생성
 *
 * Usage: npx tsx scripts/generate-daily-queens.ts 2026-12 [--force]
 *
 * - 일반 스테이지(levels.json)와 겹치지 않는 새 판을 만든다.
 * - 보통(Medium): 7~9칸, 체감 난이도 14~24, 가정(tier4) 없이 풀리는 판
 * - 어려움(Hard): 9~11칸, 체감 난이도 32~50, 고급 소거(tier3) 이상이 필요한 판
 * - 수·토·일은 어려움, 12/25 는 8×8 더블(왕관 2개씩).
 * 난이도 기준은 scripts/queens-difficulty.ts 의 체감 난이도(perceived)와 같다.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { generateLevel, generateDoubleLevel } from '../src/features/queens/utils/generator.js';
import { rateGrid, LEVELS_PATH } from './queens-difficulty.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const month = process.argv[2];
if (!/^\d{4}-\d{2}$/.test(month ?? '')) { console.error('usage: generate-daily-queens.ts YYYY-MM'); process.exit(1); }
const OUT = path.join(ROOT, `src/data/daily/${month}.json`);
if (fs.existsSync(OUT) && !process.argv.includes('--force')) { console.error(`${OUT} already exists (use --force)`); process.exit(1); }

const HARD_WEEKDAYS = new Set([0, 3, 6]); // 일·수·토
const DOUBLE_DAYS = new Set(['12-25']);
const SPEC = {
  Medium: { sizes: [7, 8, 8, 9], min: 14, max: 24, minTier: 1, maxTier: 3 },
  Hard: { sizes: [9, 10, 10, 11], min: 32, max: 50, minTier: 3, maxTier: 4 },
} as const;
const ATTEMPTS: Record<number, number> = { 7: 800, 8: 1500, 9: 3000, 10: 5000, 11: 8000 };

const seen = new Set<string>(JSON.parse(fs.readFileSync(LEVELS_PATH, 'utf-8')).map((l: { grid: number[][] }) => l.grid.flat().join(',')));
const [y, m] = month.split('-').map(Number);
const days = new Date(y, m, 0).getDate();
const out: unknown[] = [];

for (let d = 1; d <= days; d++) {
  const date = `${month}-${String(d).padStart(2, '0')}`;
  const weekday = new Date(y, m - 1, d).getDay();
  const id = Number(date.replace(/-/g, ''));

  if (DOUBLE_DAYS.has(date.slice(5))) {
    let g = null;
    while (!g) { const c = generateDoubleLevel(8, 3000); if (c && !seen.has(c.grid.flat().join(','))) g = c; }
    seen.add(g.grid.flat().join(','));
    out.push({ date, game: 'queens', difficulty: 'Hard', level: { id, size: g.size, grid: g.grid, colors: g.colors, queensPerColor: 2 } });
    console.log(`${date} Hard  double 8×8`);
    continue;
  }

  const difficulty = HARD_WEEKDAYS.has(weekday) ? 'Hard' : 'Medium';
  const spec = SPEC[difficulty];
  let tries = 0;
  for (;;) {
    const n = spec.sizes[Math.floor(Math.random() * spec.sizes.length)];
    const g = generateLevel(n, ATTEMPTS[n]);
    tries++;
    if (!g) continue;
    const key = g.grid.flat().join(',');
    if (seen.has(key)) continue;
    const r = rateGrid(g.grid);
    if (r.perceived < spec.min || r.perceived > spec.max || r.maxTier < spec.minTier || r.maxTier > spec.maxTier) continue;
    seen.add(key);
    out.push({ date, game: 'queens', difficulty, level: { id, size: g.size, grid: g.grid, colors: g.colors } });
    console.log(`${date} ${difficulty.padEnd(6)} ${n}×${n}  perceived ${r.perceived}  tier ${r.maxTier}  (${tries} tries)`);
    break;
  }
}

fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`\n${out.length} puzzles → ${OUT}`);
