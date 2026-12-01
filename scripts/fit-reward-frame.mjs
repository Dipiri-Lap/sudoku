// 그림 테두리(보상 테두리) 원본 PNG를 공용 .frame-image 배율에 맞는 512 캔버스 webp 로 바꾼다.
// 좀비·단어 박사·퍼즐 조각과 같은 링 바깥 위치(x 36~477, y 41~461)에 맞춘다.
// 링 바깥은 가운데 행·열에서 재므로, 모서리 장식이나 위아래로 튀어나온 장식(눈, 고드름)은 무시된다.
//
// Usage: node scripts/fit-reward-frame.mjs <원본.png> <public/images/frames/id.webp> [--square]
// --square: 링 위아래에 눈·고드름처럼 가운데 열까지 덮는 장식이 있을 때. 링을 정사각으로 보고 가로 폭을 세로에도 쓰며,
//           세로 중심은 잰 위·아래 끝의 가운데로 둔다.
// --cols 0.3,0.7: 링 위·아래 끝을 잴 열(가로 비율). 위아래 가운데에 장식이 솟아 있으면 장식을 피한 열을 준다(기본 0.45,0.5,0.55).
// --square-bottom: 위쪽 가장자리에만 솟은 장식(왕관 뾰족이 등)이 있을 때. 링을 정사각으로 보고 아래 끝을 기준으로 위 끝을 정한다.
import sharp from 'sharp';

const argv = process.argv.slice(2);
const colsIdx = argv.indexOf('--cols');
const COLS = colsIdx >= 0 ? argv[colsIdx + 1].split(',').map(Number) : [0.45, 0.5, 0.55];
// --cols 의 값 자리는 파일 경로가 아니므로 빼고, 나머지 중 -- 로 시작하지 않는 것이 원본·출력 경로다
const [src, out] = argv.filter((a, i) => !a.startsWith('--') && !(colsIdx >= 0 && i === colsIdx + 1));
const SQUARE = process.argv.includes('--square');
const SQUARE_BOTTOM = process.argv.includes('--square-bottom');
if (!src || !out) { console.error('usage: fit-reward-frame.mjs <src.png> <out.webp>'); process.exit(1); }
const BOX = { l: 36, r: 477, t: 41, b: 461 };

async function measure(f) {
  const { data, info } = await sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const a = (x, y) => data[(y * W + x) * 4 + 3];
  const rows = [0.45, 0.5, 0.55].map(v => Math.round(H * v));
  const cols = COLS.map(v => Math.round(W * v));
  const L = [], R = [], T = [], B = [];
  for (const y of rows) { let l = -1, r = -1; for (let x = 0; x < W; x++) if (a(x, y) > 40) { if (l < 0) l = x; r = x; } L.push(l); R.push(r); }
  for (const x of cols) { let t = -1, b = -1; for (let y = 0; y < H; y++) if (a(x, y) > 40) { if (t < 0) t = y; b = y; } T.push(t); B.push(b); }
  return { W, H, l: Math.min(...L), r: Math.max(...R), t: Math.min(...T), b: Math.max(...B) };
}

const m = await measure(src);
if (SQUARE) { const cy = (m.t + m.b) / 2, half = (m.r - m.l) / 2; m.t = Math.round(cy - half); m.b = Math.round(cy + half); }
if (SQUARE_BOTTOM) m.t = m.b - (m.r - m.l);
const sx = (BOX.r - BOX.l) / (m.r - m.l), sy = (BOX.b - BOX.t) / (m.b - m.t);
const nw = Math.round(m.W * sx), nh = Math.round(m.H * sy);
const ox = Math.round(BOX.l - m.l * sx), oy = Math.round(BOX.t - m.t * sy);
const resized = await sharp(src).resize(nw, nh, { fit: 'fill' }).png().toBuffer();
const left = Math.max(0, -ox), top = Math.max(0, -oy);
const part = await sharp(resized).extract({
  left, top,
  width: Math.min(nw - left, 512 - Math.max(0, ox)),
  height: Math.min(nh - top, 512 - Math.max(0, oy)),
}).toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: part, left: Math.max(0, ox), top: Math.max(0, oy) }])
  .webp({ quality: 90, alphaQuality: 100 })
  .toFile(out);
const after = await measure(out);
console.log(`원본 링 ${m.r - m.l}×${m.b - m.t} (배율 ${sx.toFixed(4)} / ${sy.toFixed(4)}) → ${out} 링 x ${after.l}~${after.r}, y ${after.t}~${after.b}`);
