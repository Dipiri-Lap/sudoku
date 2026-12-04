/**
 * Crop every Tiny Seek stage image top/bottom to a target height/width ratio, choosing per stage
 * the vertical offset that clips the fewest targets, and shift the boxes in stages.ts to match.
 *   node scripts/seek-crop-stages.cjs 1.4
 * Source images stay untouched in generated-images/; only public/images/seek/<id>.webp is rewritten.
 */
const fs = require('fs');
const { execFileSync } = require('child_process');
const R = +process.argv[2];
const P = 'src/features/seek/data/stages.ts';
const SRC = { market: 'generated-images/seek-codex2/market.png' };
let ts = fs.readFileSync(P, 'utf8').replace(/\r/g, '');
const parts = ts.split("        id: '");
for (let k = 1; k < parts.length; k++) {
  let b = parts[k];
  const id = b.slice(0, b.indexOf("'"));
  const W = +b.match(/size: (\d+)/)[1];
  const H = +((b.match(/height: (\d+)/) || [0, W])[1]);
  const T = Math.round(H - W * R);
  if (T <= 0) { console.log(id, 'already', (H / W).toFixed(2)); continue; }
  const boxes = [...b.matchAll(/boxes: (\[\[.*?\]\])/g)].flatMap(m => JSON.parse(m[1]));
  let best = null;
  for (let L = 0; L <= T; L++) {
    let worst = 0;
    for (const q of boxes) worst = Math.max(worst, (Math.max(0, L - q[1]) + Math.max(0, q[3] - (H - (T - L)))) / (q[3] - q[1]));
    if (!best || worst < best.worst || (worst === best.worst && Math.abs(L - T / 2) < Math.abs(best.L - T / 2))) best = { L, worst };
  }
  const L = best.L, NH = H - T;
  b = b.replace(/boxes: (\[\[.*?\]\])/g, (_, j) => 'boxes: ' + JSON.stringify(JSON.parse(j).map(q => [q[0], Math.max(0, q[1] - L), q[2], Math.min(NH, q[3] - L)])).replace(/,/g, ', '));
  b = b.replace(/height: \d+/, `height: ${NH}`);
  parts[k] = b;
  const src = SRC[id] || `generated-images/seek-stages/${id}.png`;
  execFileSync('python', ['-c', `from PIL import Image\nim=Image.open(r'${src}').convert('RGB').crop((0,${L},${W},${L + NH}))\nim.save(r'public/images/seek/${id}.webp',quality=88)`]);
  console.log(id.padEnd(7), `top ${L} bottom ${T - L} -> ${W}x${NH}`, best.worst ? `clips ${Math.round(best.worst * 100)}%` : '');
}
fs.writeFileSync(P, parts.join("        id: '"));
