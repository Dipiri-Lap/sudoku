// Aside REPL helpers for Tiny Pieces shorts (KR + JA). Load after helpers.js:
//   eval(await fs.readFile('C:\\Projects\\puzzles\\shorts\\tiny_helpers.js','utf8')); await loadTiny();
globalThis.loadTiny = async () => {
  const tsrc = await fs.readFile('C:\\Projects\\puzzles\\shorts\\tinypieces_fail.js', 'utf8');
  const jaMap = JSON.parse(await fs.readFile('C:\\Projects\\puzzles\\shorts\\tinypieces_ja.json', 'utf8'));
  let jsrc = tsrc; for (const [a, b] of jaMap) jsrc = jsrc.split(a).join(b);
  const mkFn = s => eval('(' + s.slice(s.indexOf('function ({img')).trim().replace(/;\s*$/, '') + ')');
  globalThis.tinyFailKO = mkFn(tsrc); globalThis.tinyFailJA = mkFn(jsrc);
};
globalThis.renderTiny = async (fn, imgName, outName, title, seed, rows = 5, cols = 5) => {
  const img = 'data:image/webp;base64,' + Buffer.from(await (await fetch('https://puzzles.tmhub.co.kr/images/jigsaw/' + imgName)).arrayBuffer()).toString('base64');
  const handImg = 'data:image/png;base64,' + (await fs.readFile('C:\\Projects\\puzzles\\shorts\\assets\\hand_point.png')).toString('base64');
  const tab = await openTab('https://puzzles.tmhub.co.kr/robots.txt');
  await tab.evaluate(fn, {img, rows, cols, title, seed, handImg});
  await tab.locator('#go').click();
  for (let i = 0; i < 45; i++) { await sleep(2500); const st = await tab.evaluate(() => ({done: !!window.__res, err: window.__err})); if (st.err) throw new Error(st.err); if (st.done) break; }
  const len = await tab.evaluate(() => window.__res.b64.length);
  let s = ''; for (let off = 0; off < len; off += 4_000_000) s += await tab.evaluate(([o]) => window.__res.b64.slice(o, o + 4_000_000), [off]);
  const out = path.join(ART, outName); await fs.writeFile(out, Buffer.from(s, 'base64')); await closeTab(tab);
  return {out, size: (await fs.stat(out)).size};
};
globalThis.previewMp4 = async (file, times = [0.5, 3, 15, 33, 38]) => { const b64 = (await fs.readFile(path.join(ART, file))).toString('base64'); return await page.evaluate(async ({b64, times}) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(new Blob([u], {type: 'video/mp4'})); await new Promise(r => v.onloadeddata = r); const c = document.createElement('canvas'); c.width = 216 * times.length; c.height = 384; const g = c.getContext('2d'); for (let k = 0; k < times.length; k++) { v.currentTime = Math.min(times[k], v.duration - 0.1); await new Promise(r => v.onseeked = r); g.drawImage(v, k * 216, 0, 216, 384); } return {dur: v.duration, img: c.toDataURL('image/jpeg', 0.8)}; }, {b64, times}); };
// text overrides for tiny + JP + TikTok
globalThis.setupTexts = () => {
  globalThis.slotHour = (p, platform) => p.hour ?? (p.slot === 'B' ? 19 : (platform === 'yt' ? 12 : 8));
  const igCap0 = globalThis.igCap0 || igCapW; globalThis.igCap0 = igCap0;
  const ncDesc0 = globalThis.ncDesc0 || ncDescW; globalThis.ncDesc0 = ncDesc0;
  const ytDesc0 = globalThis.ytDesc0 || ytDescW; globalThis.ytDesc0 = ytDesc0;
  globalThis.ytTitleW = p => p.yt;
  globalThis.igCapW = p => p.kind === 'tiny' ? `🧩 ${p.title} 25조각, 10초 안에 다 맞출 수 있을까요?\n저는 몇 조각 남기고 실패했어요 😭 여러분은 몇 초 걸리세요? 댓글로 알려주세요!\n\n설치 없이 퍼즐 가든 Tiny Pieces에서 바로 플레이할 수 있어요.\npuzzles.tmhub.co.kr/jigsaw\n\n#직소퍼즐 #퍼즐게임 #두뇌운동 #퍼즐가든 #TinyPieces #jigsawpuzzle` : igCap0(p);
  globalThis.ncDescW = p => p.kind === 'tiny' ? `직소퍼즐 | 🧩 ${p.title} 25조각 10초 도전\n저는 몇 조각 남기고 실패했어요 😭 여러분은 몇 초 걸리세요? 댓글로 알려주세요!\n설치 없이 무료, 네이버에서 '퍼즐 가든' 검색!\n#직소퍼즐 #퍼즐게임 #두뇌운동 #퍼즐가든` : ncDesc0(p);
  globalThis.ytDescW = p => p.ytDesc || (p.kind === 'tiny' ? `${p.title} 25조각을 10초 안에 다 맞출 수 있을까요? 저는 몇 조각 남기고 실패했어요 😭\n여러분은 몇 초 걸리셨는지 댓글로 알려주세요!\n\n설치 없이 무료로 즐기는 직소퍼즐, 퍼즐 가든 Tiny Pieces\nhttps://puzzles.tmhub.co.kr/jigsaw\n\n#직소퍼즐 #퍼즐게임 #두뇌운동 #퍼즐가든 #TinyPieces` : ((p.intro ? p.intro.join('\n') + '\n\n' : '') + ytDesc0(p)));
  globalThis.ttCap = p => p.kind === 'tiny' ? `🧩 ${p.title} 25조각 10초 도전!\n저는 실패했어요 😭 여러분은 몇 초 걸리세요? 댓글로 알려주세요!\n설치 없이 무료, 네이버에서 '퍼즐 가든' 검색\n#직소퍼즐 #퍼즐게임 #두뇌운동 #퍼즐가든 #TinyPieces` : `${p.emoji} ${p.title}\n30초 안에 다른 곳 5개 다 찾으면 눈썰미 천재!\n몇 개 찾으셨어요? 댓글로 알려주세요!\n더 많은 틀린그림찾기는 네이버에서 '퍼즐 가든' 검색\n#${p.kw.replace(/\s/g, '')} #틀린그림찾기 #다른그림찾기 #두뇌운동 #퍼즐가든`;
  globalThis.jpTitle = q => q.kind === 'tiny' ? `【ジグソー】${q.ja} 25ピースを10秒で完成できる? (Tiny Pieces)` : `【間違い探し】${q.ja} 30秒で5つ見つけられる?`;
  globalThis.jpDesc = q => q.kind === 'tiny' ? `${q.ja}のジグソーパズル25ピースを10秒で完成させるチャレンジ!\n惜しくも失敗… あなたは何秒でできそう?コメントで教えてね!\n\nインストール不要・無料で遊べるジグソーパズル「Tiny Pieces」\nhttps://puzzles.tmhub.co.kr/ja/jigsaw\n\n#ジグソーパズル #パズル #脳トレ #パズルガーデン #shorts` : `30秒で5つの間違いを見つけられるかな?(最初の1秒にヒントがあるよ)\nいくつ見つけたかコメントで教えてね!全部見つけた人は「5つ」!\n\n間違い探しや脳トレパズルは「パズルガーデン」で無料で遊べます。\nhttps://puzzles.tmhub.co.kr/ja/snapspot\n\n#間違い探し #${q.kw} #脳トレ #パズルガーデン #shorts`;
  globalThis.toJpItem = q => ({...q, title: q.ja, yt: jpTitle(q), ytDesc: jpDesc(q), slot: 'X'});
};
// TikTok (needs global tt page logged in as puzzlegarden_kr; keep tab in front while content check runs)
globalThis.ttWho = async () => tt.evaluate(async () => { const r = await fetch('/passport/web/account/info/', {credentials: 'include'}); const j = await r.json().catch(() => null); return j?.data?.username || 'none'; });
globalThis.ttFinish = async () => { await tt.bringToFront(); for (let i = 0; i < 35; i++) { const t = await tt.evaluate(() => document.body.innerText); if (!/검사 중입니다/.test(t)) break; await sleep(3000); } const t = await tt.evaluate(() => document.body.innerText); if (/검사 중입니다/.test(t)) return 'still checking'; const s = await snapshot(tt, {interactive: true}); await tt.locator(s.tree.match(/button "예약" \[ref=(e\d+)\]/)[1]).click(); await sleep(6000); return tt.url(); };
globalThis.ttPrepare = async (p) => {
  if (await ttWho() !== 'puzzlegarden_kr') return {ok: false, step: 'account'};
  await tt.goto('https://www.tiktok.com/tiktokstudio/upload'); await sleep(5000); await tt.bringToFront();
  await tt.locator('input[type=file]').first().setInputFiles(path.join(ART, p.file));
  for (let i = 0; i < 40; i++) { await sleep(2000); if (/업로드됨/.test(await tt.evaluate(() => document.body.innerText))) break; }
  let s = await snapshot(tt, {interactive: true}); const ok = s.tree.match(/button "확인" \[ref=(e\d+)\]/); if (ok) await tt.locator(ok[1]).click().catch(() => {});
  const ed = tt.locator('[contenteditable="true"]').first(); await ed.click(); await tt.keyboard.press('Control+A'); await tt.keyboard.press('Delete'); await tt.keyboard.insertText(ttCap(p)); await sleep(500);
  s = await snapshot(tt, {interactive: true}); await tt.locator(s.tree.match(/radio "예약" \[ref=(e\d+)\]/)[1]).click(); await sleep(1500);
  const hh = String(p.hour ?? 19).padStart(2, '0');
  s = await snapshot(tt, {interactive: true}); await tt.locator(s.tree.match(/textbox "\d\d:\d\d" \[ref=(e\d+)\]/)[1]).click(); await sleep(600);
  s = await snapshot(tt, {interactive: true}); const hs = [...s.tree.matchAll(/generic "(\d\d)" \[ref=(e\d+)\]/g)];
  await tt.locator(hs[hs.findIndex(m => m[1] === hh)][2]).click(); await sleep(400);
  await tt.locator(hs[hs.findIndex((m, i) => i >= 24 && m[1] === '00')][2]).click(); await sleep(500);
  await tt.mouse.click(5, 300); await sleep(300);
  s = await snapshot(tt, {interactive: true}); await tt.locator(s.tree.match(/textbox "2026-[\d-]+" \[ref=(e\d+)\]/)[1]).click(); await sleep(800);
  return {ok: true, step: 'date-picker-open'};
};

// TikTok Studio picker changed (12/4): date/time are comboboxes. ttPrepare2 sets date+time fully.
globalThis.ttPrepare2 = async (p) => {
  if (await ttWho() !== 'puzzlegarden_kr') return {ok: false, step: 'account'};
  await tt.goto('https://www.tiktok.com/tiktokstudio/upload'); await sleep(5000); await tt.bringToFront();
  await tt.locator('input[type=file]').first().setInputFiles(path.join(ART, p.file));
  for (let i = 0; i < 40; i++) { await sleep(2000); if (/업로드됨/.test(await tt.evaluate(() => document.body.innerText))) break; }
  let s = await snapshot(tt, {interactive: true}); const ok = s.tree.match(/button "확인" \[ref=(e\d+)\]/); if (ok) await tt.locator(ok[1]).click().catch(() => {});
  const ed = tt.locator('[contenteditable="true"]').first(); await ed.click(); await tt.keyboard.press('Control+A'); await tt.keyboard.press('Delete'); await tt.keyboard.insertText(ttCap(p)); await sleep(500);
  s = await snapshot(tt, {interactive: true}); await tt.locator(s.tree.match(/radio "예약" \[ref=(e\d+)\]/)[1]).click(); await sleep(1500);
  const hh = String(p.hour ?? 19).padStart(2, '0');
  s = await snapshot(tt, {interactive: true}); await tt.locator(s.tree.match(/combobox "Select time" \[ref=(e\d+)\]/)[1]).click(); await sleep(700);
  s = await snapshot(tt, {interactive: true});
  await tt.locator(s.tree.match(new RegExp('option "Hours ' + hh + '" \\[ref=(e\\d+)\\]'))[1]).click(); await sleep(400);
  await tt.locator(s.tree.match(/option "Minutes 00" \[ref=(e\d+)\]/)[1]).click(); await sleep(400); await tt.keyboard.press('Escape'); await sleep(400);
  s = await snapshot(tt, {interactive: true}); await tt.locator(s.tree.match(/combobox "Select date" \[ref=(e\d+)\]/)[1]).click(); await sleep(700);
  const [Y, M, D] = p.date.split('-').map(Number);
  s = await snapshot(tt, {interactive: true}); const dm = s.tree.match(new RegExp('button "' + Y + '년 ' + M + '월 ' + D + '일 [^"]*" \\[ref=(e\\d+)\\]'));
  if (!dm) return {ok: false, step: 'day'}; await tt.locator(dm[1]).click(); await sleep(600);
  s = await snapshot(tt, {interactive: true});
  const shown = (s.tree.match(/combobox "Select (?:date|time)" \[ref=e\d+\][^\n]*\n\s+- img\n\s+- text: "[^"]+"/g) || []).map(x => x.match(/text: "([^"]+)"/)[1]);
  if (shown[0] !== Y + '년 ' + M + '월 ' + D + '일' || shown[1] !== hh + ':00') return {ok: false, step: 'verify', shown};
  return {ok: true, shown};
};
