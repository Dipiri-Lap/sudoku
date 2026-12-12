/**
 * 그림 PNG → 애로우웨이 모양 마스크(emoji-masks.json) + 색 영역별 부분 마스크 + 판 크기별 미리보기 PNG.
 *
 * 예전에는 그림마다 배경 지우기·색 나누기를 일회용 코드로 새로 짰다. 이 스크립트는 그 과정을 고정한다.
 * 원본 규격(이걸 지키면 옵션 없이 대부분 끝난다):
 *   단색 배경(흰색 권장) · 대상 하나만 가운데 · 굵은 어두운 윤곽선 · 평면 색 3~5개(그라데이션/그림자 없음)
 *   · 1칸 굵기로 뭉개질 가는 디테일(수염·줄·김) 없음.
 *
 * 처리 순서
 *   1. 가장자리에서 배경색과 비슷한 픽셀을 flood fill 로 지운다.
 *   2. 대상 안쪽에 갇힌 배경색 구멍(손잡이 안쪽 등) 중 충분히 큰 것은 빈 칸으로 남긴다.
 *   3. 대상 픽셀을 k-means 로 (색 수 + 윤곽선) 묶음으로 나눈다. 가장 어두운 묶음이 윤곽선이다.
 *   4. 윤곽선 묶음 중 선보다 두꺼운 덩어리(코코아 표면처럼 윤곽선과 같은 색의 면)는 영역으로 살리고,
 *      가는 선 부분은 가장 가까운 색 영역에 흡수시킨다. (--keep-line 이면 선도 하나의 영역으로 둔다)
 *   5. 기준 격자(250×250)에 칸별 다수결로 옮겨, 전체 마스크(key)와 부분 마스크(key_1, key_2 ...)로 저장한다.
 *      면적이 가장 큰 영역이 기본(rest) 영역이고 나머지가 부분 마스크가 된다.
 *   6. 판 크기별(--sides) 미리보기 PNG 와 apply-arrow-animal-stages.ts 의 SLOTS 에 붙일 설정을 출력한다.
 *
 *   npx tsx scripts/image-to-arrow-mask.ts --in generated-images/arrow-shapes/cocoa.png --key cocoa --name 핫초코 \
 *     --colors 4 --labels "빨간 머그,코코아,흰 마시멜로,분홍 마시멜로"      # 먼저 미리보기만 (저장 안 함)
 *   ... --save                                                            # emoji-masks.json 에 저장
 *
 * --labels 는 면적 큰 순서의 영역 이름(출력된 표를 보고 붙인다). 미리보기는 generated-images/arrow-shapes/<key>-preview.png.
 */
import sharp from 'sharp';
import { readFileSync, writeFileSync } from 'node:fs';

// ── 인자 ─────────────────────────────────────────────────────────────────────
const arg = (name: string, def?: string) => {
  const a = process.argv.find(x => x.startsWith(`--${name}=`));
  if (a) return a.slice(name.length + 3);
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')) return process.argv[i + 1];
  return def;
};
const flag = (name: string) => process.argv.includes(`--${name}`);

const IN = arg('in');
const KEY = arg('key');
const NAME = arg('name', KEY);
if (!IN || !KEY) {
  console.error('사용법: --in <png> --key <영문키> [--name 이름] [--colors 4] [--labels "a,b,c"] [--sides 30,34,38] [--save]');
  process.exit(1);
}
const N_COLORS = Number(arg('colors', '4'));       // 윤곽선을 뺀 채색 수
const REF = Number(arg('ref', '250'));             // 기준 격자 해상도
const BG_TOL = Number(arg('bg-tol', '40'));        // 배경 flood fill 허용 색 거리
const HOLE_TOL = Number(arg('hole-tol', '14'));    // 안쪽 구멍으로 볼 배경색 거리(크림색과 흰색을 구분하려면 작게)
const HOLE_MIN = Number(arg('hole-min', '0.004')); // 대상 면적 대비 이 비율 이상인 구멍만 빈 칸으로
const MERGE_MIN = Number(arg('merge-min', '0.015'));// 대상 면적 대비 이 비율 미만의 색 묶음은 가까운 색에 합친다
const SAME_DIST = Number(arg('same-dist', '32')); // 이 색 거리보다 가까운 묶음은 같은 색으로 합친다
const KEEP_LINE = flag('keep-line');
const SIDES = (arg('sides', '30,34,38') as string).split(',').map(Number);
const LABELS = (arg('labels', '') as string).split(',').map(s => s.trim()).filter(Boolean);
const SAVE = flag('save');
const MASKS_PATH = 'src/features/arrow-puzzle/data/emoji-masks.json';
const PREVIEW = arg('preview', `generated-images/arrow-shapes/${KEY}-preview.png`) as string;

// ── 이미지 읽기 (긴 변 1024 로 맞춰 속도 확보) ───────────────────────────────
const img = sharp(IN).flatten({ background: '#ffffff' }).resize(1024, 1024, { fit: 'inside' });
const { data: px, info } = await img.raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height, CH = info.channels;
const rgb = (i: number): [number, number, number] => [px[i * CH], px[i * CH + 1], px[i * CH + 2]];
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const N = W * H;

// 1. 배경: 네 귀퉁이 평균색에서 시작해 가장자리부터 flood fill
const corners = [0, W - 1, (H - 1) * W, N - 1].map(rgb);
const bgColor = [0, 1, 2].map(k => corners.reduce((s, c) => s + c[k], 0) / 4);
const BG = 1, OBJ = 0;
const kind = new Uint8Array(N); // 0=대상, 1=배경
{
  const stack: number[] = [];
  const push = (i: number) => { if (!kind[i] && dist(rgb(i), bgColor) < BG_TOL) { kind[i] = BG; stack.push(i); } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (stack.length) {
    const i = stack.pop()!, x = i % W, y = (i / W) | 0;
    if (x > 0) push(i - 1); if (x < W - 1) push(i + 1);
    if (y > 0) push(i - W); if (y < H - 1) push(i + W);
  }
}

/** mask(값 1) 픽셀의 4-연결 덩어리. 각 덩어리의 픽셀 목록을 돌려준다. */
function components(isOn: (i: number) => boolean): number[][] {
  const seen = new Uint8Array(N);
  const out: number[][] = [];
  for (let s = 0; s < N; s++) {
    if (seen[s] || !isOn(s)) continue;
    const comp: number[] = [];
    const st = [s]; seen[s] = 1;
    while (st.length) {
      const i = st.pop()!; comp.push(i);
      const x = i % W, y = (i / W) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
        if (j >= 0 && !seen[j] && isOn(j)) { seen[j] = 1; st.push(j); }
      }
    }
    out.push(comp);
  }
  return out;
}

// 대상은 가장 큰 덩어리만 (주변에 떠 있는 장식 제거)
{
  const objs = components(i => kind[i] === OBJ).sort((a, b) => b.length - a.length);
  for (const c of objs.slice(1)) for (const i of c) kind[i] = BG;
}
let objArea = 0;
for (let i = 0; i < N; i++) if (kind[i] === OBJ) objArea++;

// 2. 안쪽 구멍: 배경색과 아주 가까운 갇힌 덩어리 중 큰 것
let holes = 0;
for (const c of components(i => kind[i] === OBJ && dist(rgb(i), bgColor) < HOLE_TOL)) {
  if (c.length >= objArea * HOLE_MIN) { for (const i of c) kind[i] = BG; holes++; objArea -= c.length; }
}

// 3. k-means (대상 픽셀 표본, 결정적 초기화)
const objIdx: number[] = [];
for (let i = 0; i < N; i++) if (kind[i] === OBJ) objIdx.push(i);
const sample = objIdx.filter((_, k) => k % Math.max(1, Math.floor(objIdx.length / 60000)) === 0).map(rgb);
const K = N_COLORS + 1;
// 넉넉히(K+8) 나눈 뒤 Ward 기준(크기 가중 거리)으로 가까운 묶음끼리 합쳐 K 개로 줄인다.
// 처음부터 K 개로 나누면 경계 안티앨리어싱 색이나 같은 색의 미세한 차이(윤곽선 갈색 3갈래)가 묶음을 차지하고,
// 정작 크림색·분홍처럼 가까운 두 채색이 한 묶음으로 합쳐진다.
const K0 = K + 8;
let centers: number[][] = [sample[0]];
while (centers.length < K0) { // 결정적 초기화: 지금까지의 중심에서 가장 먼 점
  let best = sample[0], bd = -1;
  for (const p of sample) { const d = Math.min(...centers.map(c => dist(p, c))); if (d > bd) { bd = d; best = p; } }
  centers.push(best);
}
let counts: number[] = [];
const lloyd = () => {
  for (let it = 0; it < 20; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const p of sample) {
      let bi = 0, bd = Infinity;
      centers.forEach((c, ci) => { const d = dist(p, c); if (d < bd) { bd = d; bi = ci; } });
      sum[bi][0] += p[0]; sum[bi][1] += p[1]; sum[bi][2] += p[2]; sum[bi][3]++;
    }
    centers = centers.map((c, ci) => sum[ci][3] ? [sum[ci][0] / sum[ci][3], sum[ci][1] / sum[ci][3], sum[ci][2] / sum[ci][3]] : c);
    counts = sum.map(s => s[3]);
  }
};
lloyd();
{ // 빈 묶음 제거 후 Ward 병합
  const keep = counts.map((n, i) => (n > 0 ? i : -1)).filter(i => i >= 0);
  centers = keep.map(i => centers[i]); counts = keep.map(i => counts[i]);
  while (centers.length > K) {
    let bi = 0, bj = 1, bc = Infinity;
    for (let i = 0; i < centers.length; i++) for (let j = i + 1; j < centers.length; j++) {
      const cost = (counts[i] * counts[j]) / (counts[i] + counts[j]) * dist(centers[i], centers[j]) ** 2;
      if (cost < bc) { bc = cost; bi = i; bj = j; }
    }
    const n = counts[bi] + counts[bj];
    centers[bi] = [0, 1, 2].map(k => (centers[bi][k] * counts[bi] + centers[bj][k] * counts[bj]) / n);
    counts[bi] = n;
    centers.splice(bj, 1); counts.splice(bj, 1);
  }
  // 색이 거의 같은 묶음(같은 갈색의 미세한 차이)은 개수와 상관없이 합친다
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < centers.length && !merged; i++) for (let j = i + 1; j < centers.length && !merged; j++) {
      if (dist(centers[i], centers[j]) >= SAME_DIST) continue;
      const n = counts[i] + counts[j];
      centers[i] = [0, 1, 2].map(k => (centers[i][k] * counts[i] + centers[j][k] * counts[j]) / n);
      counts[i] = n; centers.splice(j, 1); counts.splice(j, 1); merged = true;
    }
  }
}
const label = new Int16Array(N).fill(-1);
for (const i of objIdx) {
  const p = rgb(i);
  let bi = 0, bd = Infinity;
  centers.forEach((c, ci) => { const d = dist(p, c); if (d < bd) { bd = d; bi = ci; } });
  label[i] = bi;
}
const lum = (c: number[]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const lineCluster = centers.map((c, i) => [lum(c), i]).sort((a, b) => a[0] - b[0])[0][1];
// 경계 안티앨리어싱 같은 작은 묶음은 선 처리 전에 색이 가장 가까운 큰 묶음으로 보낸다
// (남겨 두면 윤곽선 가장자리에 붙어 있다가 선 흡수 단계에서 선 전체를 자기 영역으로 가져간다).
{
  const total = counts.reduce((a, b) => a + b, 0);
  const small = new Set(counts.map((n, i) => (n < total * MERGE_MIN ? i : -1)).filter(i => i >= 0));
  if (small.size && small.size < centers.length) {
    for (const i of objIdx) {
      if (!small.has(label[i])) continue;
      const p = rgb(i);
      let bi = -1, bd = Infinity;
      centers.forEach((c, ci) => { if (small.has(ci)) return; const d = dist(p, c); if (d < bd) { bd = d; bi = ci; } });
      label[i] = bi;
    }
  }
}
if (flag('debug')) centers.forEach((c, i) => console.log(`  묶음 #${i} ${c.map(v => Math.round(v)).join(',')} n=${counts[i]}${i === lineCluster ? ' (윤곽선)' : ''}`));

// 4. 윤곽선 처리: 선 두께보다 굵은 부분(윤곽선과 같은 색의 면)은 영역으로 살리고, 가는 선은 가장 가까운 색 영역에 흡수한다.
//    선 픽셀마다 "선 바깥까지의 거리"(chamfer 거리 변환)를 잰다. 폭 w 인 띠에서 거리값은 1..w/2 에 고르게 퍼지므로
//    중앙값 ≈ w/4 → 반폭 ≈ 2×중앙값. 반폭의 1.6배보다 깊은 픽셀을 면의 핵으로 보고, 핵에서 그 깊이만큼 다시 불린 범위를 면으로 친다.
const isLine = (i: number) => label[i] === lineCluster;
const origLabel = Int16Array.from(label); // 선 흡수 전 묶음 — 영역 색은 흡수된 선 픽셀을 빼고 잰다
if (!KEEP_LINE) {
  const INF = 1e9;
  const chamfer = (src: (i: number) => boolean): Float64Array => { // src 픽셀에서 0, 나머지는 src 까지의 거리
    const d = new Float64Array(N).fill(INF);
    for (let i = 0; i < N; i++) if (src(i)) d[i] = 0;
    const A = 1, B = Math.SQRT2;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + A);
      if (y > 0) { v = Math.min(v, d[i - W] + A); if (x > 0) v = Math.min(v, d[i - W - 1] + B); if (x < W - 1) v = Math.min(v, d[i - W + 1] + B); }
      d[i] = v;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x; let v = d[i];
      if (x < W - 1) v = Math.min(v, d[i + 1] + A);
      if (y < H - 1) { v = Math.min(v, d[i + W] + A); if (x < W - 1) v = Math.min(v, d[i + W + 1] + B); if (x > 0) v = Math.min(v, d[i + W - 1] + B); }
      d[i] = v;
    }
    return d;
  };
  const depth = chamfer(i => !isLine(i)); // 선 픽셀의 깊이
  const depths: number[] = [];
  for (let i = 0; i < N; i++) if (isLine(i)) depths.push(depth[i]);
  depths.sort((a, b) => a - b);
  const half = 2 * depths[Math.floor(depths.length / 2)];
  const coreDepth = half * 1.6;
  const fromCore = chamfer(i => isLine(i) && depth[i] > coreDepth);
  let solidPx = 0;
  for (let i = 0; i < N; i++) if (isLine(i) && fromCore[i] <= coreDepth) { label[i] = K; solidPx++; }
  // 배경과 맞닿은 테두리의 연한 안티앨리어싱 띠, 그리고 선 사이에 낀 작은 조각은 출발점이 되면 선을 엉뚱한 색으로
  // 가져가므로(바깥 윤곽이 분홍·크림으로 칠해졌다) 선으로 돌려 함께 흡수시킨다.
  const toBg = chamfer(i => kind[i] !== OBJ);
  for (const i of objIdx) if (label[i] !== K && label[i] !== lineCluster && toBg[i] <= 4) label[i] = lineCluster;
  for (let l = 0; l <= K; l++) {
    if (l === lineCluster) continue;
    for (const c of components(i => kind[i] === OBJ && label[i] === l)) {
      if (c.length < objArea * 0.002) for (const i of c) label[i] = lineCluster;
    }
  }
  // 가는 선은 다중 출발 BFS 로 가장 가까운 비선 영역에 흡수
  const q: number[] = [];
  for (const i of objIdx) if (label[i] >= 0 && !isLine(i)) q.push(i);
  let head = 0;
  while (head < q.length) {
    const i = q[head++], x = i % W, y = (i / W) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
      if (j >= 0 && kind[j] === OBJ && isLine(j)) { label[j] = label[i]; q.push(j); }
    }
  }
  console.log(`윤곽선 묶음 #${lineCluster}: 선 반폭 약 ${half.toFixed(1)}px, 굵은 면 ${solidPx}px 은 영역으로 남기고 나머지 선은 흡수`);
}

if (flag('debug')) { // 픽셀 단위 영역 지도
  const pal = [[230, 30, 30], [40, 160, 40], [40, 80, 220], [230, 180, 0], [160, 0, 200], [0, 200, 200], [120, 120, 120]];
  const dbg = Buffer.alloc(N * 3, 255);
  for (let i = 0; i < N; i++) if (kind[i] === OBJ && label[i] >= 0) { const c = pal[label[i] % pal.length]; dbg.set(c, i * 3); }
  await sharp(dbg, { raw: { width: W, height: H, channels: 3 } }).png().toFile(PREVIEW.replace(/\.png$/, '-labels.png'));
}
// 영역 = 남은 묶음들. 평균색을 다시 재고, 작은 묶음은 색이 가까운 큰 묶음에 합친다.
const regionIds = [...new Set(objIdx.map(i => label[i]).filter(l => l >= 0))];
const stat = new Map<number, { n: number; sum: number[] }>();
for (const i of objIdx) {
  if (kind[i] !== OBJ) continue;
  const l = label[i]; if (l < 0) continue;
  const s = stat.get(l) ?? { n: 0, sum: [0, 0, 0] };
  const p = rgb(i); s.n++; s.sum[0] += p[0]; s.sum[1] += p[1]; s.sum[2] += p[2];
  stat.set(l, s);
}
const mean = (l: number) => stat.get(l)!.sum.map(v => v / stat.get(l)!.n);
const alias = new Map<number, number>(regionIds.map(l => [l, l]));
for (const l of [...regionIds].sort((a, b) => (stat.get(a)?.n ?? 0) - (stat.get(b)?.n ?? 0))) {
  const s = stat.get(l); if (!s) continue;
  if (s.n >= objArea * MERGE_MIN) continue;
  const others = regionIds.filter(o => o !== l && alias.get(o) === o && (stat.get(o)?.n ?? 0) >= objArea * MERGE_MIN);
  if (!others.length) continue;
  const to = others.sort((a, b) => dist(mean(a), mean(l)) - dist(mean(b), mean(l)))[0];
  alias.set(l, to);
}
const regions = [...new Set([...alias.values()])]
  .map(l => ({ l, n: [...alias.entries()].filter(([, t]) => t === l).reduce((s, [f]) => s + (stat.get(f)?.n ?? 0), 0) }))
  .sort((a, b) => b.n - a.n);
const regionOf = (l: number) => regions.findIndex(r => r.l === alias.get(l));
// 영역 색: 원래부터 그 묶음이던 픽셀(흡수된 윤곽선·테두리 제외, 굵은 면은 그대로)만 평균 낸다
const regionColor = regions.map(r => {
  const sum = [0, 0, 0]; let n = 0;
  for (const i of objIdx) {
    if (kind[i] !== OBJ || label[i] < 0 || alias.get(label[i]) !== r.l) continue;
    if (label[i] !== K && origLabel[i] !== label[i]) continue;
    const p = rgb(i); sum[0] += p[0]; sum[1] += p[1]; sum[2] += p[2]; n++;
  }
  return n ? sum.map(v => v / n) : [128, 128, 128];
});

// 5. 기준 격자로 옮기기 (대상 바운딩 박스를 정사각으로 감싸 REF 칸에 맞춤, 칸별 다수결)
let bx0 = W, bx1 = 0, by0 = H, by1 = 0;
for (let i = 0; i < N; i++) if (kind[i] === OBJ) { const x = i % W, y = (i / W) | 0; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
const span = Math.max(bx1 - bx0 + 1, by1 - by0 + 1);
const ox = bx0 - (span - (bx1 - bx0 + 1)) / 2, oy = by0 - (span - (by1 - by0 + 1)) / 2;
const refLabel = new Int16Array(REF * REF).fill(-1);
for (let r = 0; r < REF; r++) for (let c = 0; c < REF; c++) {
  const x0 = Math.floor(ox + (c / REF) * span), x1 = Math.floor(ox + ((c + 1) / REF) * span);
  const y0 = Math.floor(oy + (r / REF) * span), y1 = Math.floor(oy + ((r + 1) / REF) * span);
  const votes = new Array(regions.length + 1).fill(0); // 마지막 = 배경
  for (let y = y0; y <= Math.max(y0, y1 - 1); y++) for (let x = x0; x <= Math.max(x0, x1 - 1); x++) {
    if (x < 0 || y < 0 || x >= W || y >= H) { votes[regions.length]++; continue; }
    const i = y * W + x;
    votes[kind[i] === OBJ && label[i] >= 0 ? regionOf(label[i]) : regions.length]++;
  }
  const bg = votes[regions.length], fg = votes.slice(0, -1).reduce((a, b) => a + b, 0);
  if (fg >= bg) refLabel[r * REF + c] = votes.slice(0, -1).indexOf(Math.max(...votes.slice(0, -1)));
}

// 팔레트: 영역 평균색 + 조금 어둡게/밝게
const hex = (c: number[]) => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const shade = (c: number[], f: number) => c.map(v => (f < 0 ? v * (1 + f) : v + (255 - v) * f));
// 흰색처럼 이미 아주 밝은 색은 "밝게" 해도 그대로라 중복이 되므로 대신 살짝 어둡게 한 톤을 쓴다
const palettes = regionColor.map(c => [hex(c), hex(shade(c, -0.14)), hex(Math.min(...c) > 235 ? shade(c, -0.06) : shade(c, 0.16))]);
const names = regions.map((_, i) => LABELS[i] ?? `영역${i}`);

console.log(`\n${NAME} (${KEY}) — 대상 ${objArea}px, 구멍 ${holes}개, 영역 ${regions.length}개 (면적 큰 순)`);
regions.forEach((r, i) => console.log(`  [${i}] ${names[i].padEnd(10)} ${hex(regionColor[i])}  ${(100 * r.n / objArea).toFixed(1)}%${i === 0 ? '  ← 기본(rest) 영역' : `  → ${KEY}_${i}`}`));

// 6. 판 크기별 샘플링 (shapes.ts 의 shapeFromGrid + buildMask 와 같은 식)
function sampleAt(side: number): Int16Array {
  const out = new Int16Array(side * side).fill(-1);
  for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) {
    const x = (c - (side - 1) / 2) / (side / 2), y = (r - (side - 1) / 2) / (side / 2);
    const rc = Math.round(x * (REF / 2) + (REF - 1) / 2), rr = Math.round(y * (REF / 2) + (REF - 1) / 2);
    if (rc >= 0 && rc < REF && rr >= 0 && rr < REF) out[r * side + c] = refLabel[rr * REF + rc];
  }
  return out;
}
function compCount(grid: Int16Array, side: number, want: (v: number) => boolean): number[] {
  const seen = new Uint8Array(side * side); const sizes: number[] = [];
  for (let s = 0; s < side * side; s++) {
    if (seen[s] || !want(grid[s])) continue;
    let n = 0; const st = [s]; seen[s] = 1;
    while (st.length) {
      const i = st.pop()!; n++; const x = i % side, y = (i / side) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < side - 1 ? i + 1 : -1, y > 0 ? i - side : -1, y < side - 1 ? i + side : -1])
        if (j >= 0 && !seen[j] && want(grid[j])) { seen[j] = 1; st.push(j); }
    }
    sizes.push(n);
  }
  return sizes;
}
console.log('\n판 크기별 영역 칸 수 (덩어리 수, 3칸 미만 티끌 수)');
for (const side of SIDES) {
  const g = sampleAt(side);
  const total = g.filter(v => v >= 0).length;
  const parts = regions.map((_, ri) => {
    const sz = compCount(g, side, v => v === ri);
    return `${names[ri]} ${sz.reduce((a, b) => a + b, 0)}(${sz.length}${sz.some(s => s < 3) ? `, 티끌 ${sz.filter(s => s < 3).length}` : ''})`;
  });
  console.log(`  ${side}×${side}: 전체 ${total}칸 · ${parts.join(' · ')}`);
}

// 미리보기 PNG: 원본 | 판 크기별 색칠 격자
const CELL = 10, PAD = 16, PANEL = 400;
const panels = [PANEL, ...SIDES.map(s => s * CELL)];
const PW = panels.reduce((a, b) => a + b + PAD, PAD), PH = Math.max(...panels) + PAD * 2;
const canvas = Buffer.alloc(PW * PH * 3, 245);
const put = (x: number, y: number, c: number[]) => { const o = (y * PW + x) * 3; canvas[o] = c[0]; canvas[o + 1] = c[1]; canvas[o + 2] = c[2]; };
const orig = await sharp(IN).flatten({ background: '#ffffff' }).resize(PANEL, PANEL, { fit: 'contain', background: '#ffffff' }).raw().toBuffer();
for (let y = 0; y < PANEL; y++) for (let x = 0; x < PANEL; x++) { const o = (y * PANEL + x) * 3; put(PAD + x, PAD + y, [orig[o], orig[o + 1], orig[o + 2]]); }
let cx = PAD * 2 + PANEL;
for (const side of SIDES) {
  const g = sampleAt(side);
  for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) {
    const v = g[r * side + c];
    const col = v >= 0 ? regionColor[v] : [225, 228, 232];
    for (let y = 1; y < CELL; y++) for (let x = 1; x < CELL; x++) put(cx + c * CELL + x, PAD + r * CELL + y, col);
  }
  cx += side * CELL + PAD;
}
await sharp(canvas, { raw: { width: PW, height: PH, channels: 3 } }).png().toFile(PREVIEW);
console.log(`\n미리보기 → ${PREVIEW}`);

// 7. 저장 + SLOTS 설정 출력
const cellsOf = (pred: (v: number) => boolean) => {
  const out: [number, number][] = [];
  for (let r = 0; r < REF; r++) for (let c = 0; c < REF; c++) if (pred(refLabel[r * REF + c])) out.push([c, r]);
  return out;
};
if (SAVE) {
  const masks = JSON.parse(readFileSync(MASKS_PATH, 'utf-8'));
  masks[KEY] = { name: NAME, refCols: REF, refRows: REF, cells: cellsOf(v => v >= 0) };
  for (let i = 1; i < regions.length; i++) masks[`${KEY}_${i}`] = { name: `${NAME} ${names[i]}`, refCols: REF, refRows: REF, cells: cellsOf(v => v === i) };
  writeFileSync(MASKS_PATH, JSON.stringify(masks) + '\n');
  console.log(`저장 → ${MASKS_PATH} (${KEY}, ${regions.slice(1).map((_, i) => `${KEY}_${i + 1}`).join(', ')})`);
}
console.log(`\n// shapes.ts SHAPES 배열에:\n  shapeFromGrid('${KEY}', 24),`);
console.log(`// apply-arrow-animal-stages.ts SLOTS 에 (level·sides·counts 는 자리에 맞게):
  {
    level: 0, shape: '${NAME}', sides: [${SIDES.join(', ')}], counts: [110, 130, 150, 170, 190], minCells: 3,
    multi: {
      parts: [
${regions.slice(1).map((_, i) => `        { key: '${KEY}_${i + 1}', palette: ${JSON.stringify(palettes[i + 1]).replace(/"/g, "'").replace(/,/g, ', ')} }, // ${names[i + 1]}`).join('\n')}
      ],
      restPalette: ${JSON.stringify(palettes[0]).replace(/"/g, "'").replace(/,/g, ', ')}, // ${names[0]}
    },
  },`);
