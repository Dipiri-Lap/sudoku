import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ChevronLeft, Lightbulb, RotateCcw, LayoutGrid, ZoomOut } from 'lucide-react';
import {
    SEEK_STAGES,
    HINT_PENALTY_SEC,
    MAX_MISSES,
    loadProgress,
    loadStars,
    parTime,
    saveProgress,
    saveStars,
    starsFor,
    type SeekBox,
    type SeekTarget,
} from '../data/stages';
import '../styles/Seek.css';

/* ---------- sound ---------- */
let audioCtx: AudioContext | null = null;
function blip(freqs: number[], type: OscillatorType = 'triangle', dur = 0.09, vol = 0.18) {
    try {
        audioCtx ??= new AudioContext();
        const ctx = audioCtx;
        freqs.forEach((f, i) => {
            const t = ctx.currentTime + i * dur * 0.8;
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.type = type;
            o.frequency.value = f;
            g.gain.setValueAtTime(vol, t);
            g.gain.exponentialRampToValueAtTime(0.001, t + dur * 1.6);
            o.connect(g).connect(ctx.destination);
            o.start(t);
            o.stop(t + dur * 1.7);
        });
    } catch {
        /* audio unavailable */
    }
}
const sfx = {
    hit: () => blip([660, 880, 1320]),
    miss: () => blip([220, 160], 'square', 0.08, 0.08),
    win: () => blip([523, 659, 784, 1046, 1318], 'triangle', 0.12),
    lose: () => blip([392, 330, 262, 196], 'triangle', 0.16, 0.14),
};

function fmtTime(sec: number) {
    const s = Math.max(0, Math.floor(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function Heart({ on }: { on: boolean }) {
    return (
        <svg className={`sk-heart${on ? ' is-on' : ''}`} viewBox="0 0 24 24" width="24" height="24" aria-hidden>
            <path d="M12 21s-7.5-4.6-9.6-9.1C.9 8.6 2.9 4.5 6.7 4.5c2.2 0 3.6 1.2 5.3 3.1 1.7-1.9 3.1-3.1 5.3-3.1 3.8 0 5.8 4.1 4.3 7.4C19.5 16.4 12 21 12 21z" />
        </svg>
    );
}

const MAX_ZOOM = 4;
const HINTS_PER_STAGE = 3;
/** hit area grows by this fraction of the image on each side (fat fingers) */
const HIT_PAD = 0.012;
const TAP_SLOP = 8;
/** how many targets the bottom tray shows at once */
const TRAY_SLOTS = 5;
const FLY_MS = 620;

function shuffled(n: number): number[] {
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

type Pt = { x: number; y: number };
interface View { s: number; tx: number; ty: number }
interface Miss { id: number; x: number; y: number }
interface Flyer { ti: number; from: Pt; to: Pt }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** the scene covers the viewport at zoom 1; ar = image height / width (1 for square scenes) */
function worldDims(w: number, h: number, ar = 1) {
    return h / w > ar ? { W: h / ar, H: h } : { W: w, H: w * ar };
}

function clampView(v: View, w: number, h: number, ar = 1): View {
    const s = clamp(v.s, 1, MAX_ZOOM);
    const d = worldDims(w, h, ar);
    return { s, tx: clamp(v.tx, w - d.W * s, 0), ty: clamp(v.ty, h - d.H * s, 0) };
}

function centeredView(w: number, h: number, ar = 1): View {
    const d = worldDims(w, h, ar);
    return { s: 1, tx: (w - d.W) / 2, ty: (h - d.H) / 2 };
}

function boxArea(b: SeekBox) {
    return (b[2] - b[0]) * (b[3] - b[1]);
}

function pct(v: number, size: number) {
    return `${(v / size) * 100}%`;
}

export default function SeekGame() {
    const navigate = useNavigate();
    const editMode = import.meta.env.DEV && new URLSearchParams(window.location.search).has('edit');

    const [stageIdx, setStageIdx] = useState(() => {
        const want = new URLSearchParams(window.location.search).get('stage');
        const i = want ? SEEK_STAGES.findIndex(s => s.id === want) : -1;
        return i >= 0 ? i : loadProgress();
    });
    /** stage-select screen; skipped when a stage is given in the URL */
    const [picking, setPicking] = useState(() => !editMode && !new URLSearchParams(window.location.search).get('stage'));
    const stage = SEEK_STAGES[stageIdx];
    const stageH = stage.height ?? stage.size;
    const ar = stageH / stage.size;
    const arRef = useRef(ar);
    useLayoutEffect(() => {
        arRef.current = ar;
    }, [ar]);

    /** target index → index of the box that was tapped */
    const [found, setFound] = useState<Record<number, number>>({});
    const [misses, setMisses] = useState(0);
    const [hintsUsed, setHintsUsed] = useState(0);
    const [hintIdx, setHintIdx] = useState<number | null>(null);
    const [missMarks, setMissMarks] = useState<Miss[]>([]);
    const [justFound, setJustFound] = useState<number | null>(null);
    const [shake, setShake] = useState(0);
    const [won, setWon] = useState(false);
    const failed = misses >= MAX_MISSES;
    const [result, setResult] = useState<{ sec: number; stars: number } | null>(null);
    const [bestStars, setBestStars] = useState(() => loadStars());
    const par = useMemo(() => parTime(stage), [stage]);
    /* play time: counts only while the round is running and the page is visible */
    const [elapsedMs, setElapsedMs] = useState(0);
    const playing = !won && !failed && !editMode && !picking;
    useEffect(() => {
        if (!playing) return;
        let last = performance.now();
        const id = window.setInterval(() => {
            const now = performance.now();
            const dt = Math.min(now - last, 1000); // capture before the updater runs (it may run later)
            last = now;
            if (document.visibilityState === 'visible') setElapsedMs(e => e + dt);
        }, 250);
        return () => window.clearInterval(id);
    }, [playing, stageIdx]);
    const shownSec = elapsedMs / 1000 + hintsUsed * HINT_PENALTY_SEC;
    /** tray queue order (shuffled per round) and targets already collected into the tray */
    const [order, setOrder] = useState(() => shuffled(stage.targets.length));
    const [collected, setCollected] = useState<Record<number, true>>({});
    const [flyers, setFlyers] = useState<Flyer[]>([]);
    const slotRefs = useRef(new Map<number, HTMLDivElement>());
    const traySlots = useMemo(() => order.filter(ti => !collected[ti]).slice(0, TRAY_SLOTS), [order, collected]);

    const total = stage.targets.length;
    const foundCount = Object.keys(found).length;

    /* ---------- viewport (pan / pinch zoom) ---------- */
    const vpRef = useRef<HTMLDivElement>(null);
    const [vp, setVp] = useState({ w: 360, h: 360 });
    const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });
    const viewRef = useRef(view);
    useLayoutEffect(() => {
        viewRef.current = view;
    }, [view]);
    const world = worldDims(vp.w, vp.h, ar);
    const resetView = useCallback(() => {
        const el = vpRef.current;
        if (el) setView(centeredView(el.clientWidth, el.clientHeight, arRef.current));
    }, []);

    useLayoutEffect(() => {
        const el = vpRef.current;
        if (!el) return;
        let last = { w: 0, h: 0 };
        const measure = () => {
            const w = el.clientWidth;
            const h = el.clientHeight;
            if (!w || !h || (w === last.w && h === last.h)) return;
            last = { w, h };
            setVp(last);
            setView(centeredView(w, h, arRef.current));
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [picking]); // the scene elements only exist once a stage is open

    /* the viewport takes the image's aspect ratio, fitted inside the free space (whole image visible) */
    const wrapRef = useRef<HTMLDivElement>(null);
    const [wrap, setWrap] = useState({ w: 0, h: 0 });
    useLayoutEffect(() => {
        const el = wrapRef.current;
        if (!el) return;
        const measure = () => setWrap(prev => (prev.w === el.clientWidth && prev.h === el.clientHeight ? prev : { w: el.clientWidth, h: el.clientHeight }));
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [picking]); // the scene elements only exist once a stage is open
    const fit = wrap.w && wrap.h ? (wrap.h / wrap.w > ar ? { w: wrap.w, h: wrap.w * ar } : { w: wrap.h / ar, h: wrap.h }) : null;

    const pointers = useRef(new Map<number, Pt>());
    const gesture = useRef<{
        start: Pt;
        view: View;
        moved: boolean;
        pinched: boolean;
        pinch?: { dist: number; mid: Pt; view: View };
    } | null>(null);

    /* ---------- edit mode (dev: annotate boxes) ---------- */
    const [drawBox, setDrawBox] = useState<SeekBox | null>(null);
    const [editTargets, setEditTargets] = useState<SeekTarget[]>([]);

    const toImage = useCallback(
        (cx: number, cy: number): Pt => {
            const rect = vpRef.current!.getBoundingClientRect();
            const v = viewRef.current;
            const k = stage.size / worldDims(rect.width, rect.height, arRef.current).W;
            return { x: ((cx - rect.left - v.tx) / v.s) * k, y: ((cy - rect.top - v.ty) / v.s) * k };
        },
        [stage.size],
    );

    const handleTap = useCallback(
        (cx: number, cy: number) => {
            if (won || failed) return;
            const p = toImage(cx, cy);
            const pad = stage.size * HIT_PAD;
            let best: { ti: number; bi: number; area: number } | null = null;
            let hitHidden = false;
            stage.targets.forEach((t, ti) => {
                if (found[ti] !== undefined) return;
                if (!traySlots.includes(ti)) {
                    if (t.boxes.some(b => p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3])) hitHidden = true;
                    return;
                }
                t.boxes.forEach((b, bi) => {
                    if (p.x >= b[0] - pad && p.x <= b[2] + pad && p.y >= b[1] - pad && p.y <= b[3] + pad) {
                        const area = boxArea(b);
                        if (!best || area < best.area) best = { ti, bi, area };
                    }
                });
            });
            if (best) {
                const { ti, bi } = best as { ti: number; bi: number };
                sfx.hit();
                navigator.vibrate?.(20);
                setFound(f => ({ ...f, [ti]: bi }));
                setJustFound(ti);
                if (hintIdx === ti) setHintIdx(null);
                // the object flies from the tap point into its tray slot, then the slot is refilled
                const slot = slotRefs.current.get(ti)?.getBoundingClientRect();
                const to = slot ? { x: slot.left + slot.width / 2, y: slot.top + slot.height / 2 } : { x: cx, y: cy };
                setFlyers(fs => [...fs, { ti, from: { x: cx, y: cy }, to }]);
                window.setTimeout(() => {
                    setFlyers(fs => fs.filter(f => f.ti !== ti));
                    setCollected(c => ({ ...c, [ti]: true }));
                }, FLY_MS);
            } else if (!hitHidden) {
                sfx.miss();
                navigator.vibrate?.([30, 40, 30]);
                setMisses(m => m + 1);
                setShake(s => s + 1);
                const id = Date.now() + Math.random();
                setMissMarks(ms => [...ms, { id, x: p.x, y: p.y }]);
                window.setTimeout(() => setMissMarks(ms => ms.filter(m => m.id !== id)), 650);
            }
        },
        [won, failed, toImage, stage, found, hintIdx, traySlots],
    );

    const onPointerDown = (e: React.PointerEvent) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pts = [...pointers.current.values()];
        if (pts.length === 1) {
            gesture.current = { start: pts[0], view: viewRef.current, moved: false, pinched: false };
            if (editMode) {
                const p = toImage(e.clientX, e.clientY);
                setDrawBox([p.x, p.y, p.x, p.y]);
            }
        } else if (pts.length === 2 && gesture.current) {
            const [a, b] = pts;
            gesture.current.pinched = true;
            gesture.current.pinch = {
                dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
                mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
                view: viewRef.current,
            };
            setDrawBox(null);
        }
    };

    const onPointerMove = (e: React.PointerEvent) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const g = gesture.current;
        if (!g) return;
        const pts = [...pointers.current.values()];
        const rect = vpRef.current!.getBoundingClientRect();
        if (pts.length >= 2 && g.pinch) {
            const [a, b] = pts;
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            const v0 = g.pinch.view;
            const s = clamp((v0.s * dist) / g.pinch.dist, 1, MAX_ZOOM);
            // keep the image point under the first midpoint under the current midpoint
            const ix = (g.pinch.mid.x - rect.left - v0.tx) / v0.s;
            const iy = (g.pinch.mid.y - rect.top - v0.ty) / v0.s;
            setView(clampView({ s, tx: mid.x - rect.left - ix * s, ty: mid.y - rect.top - iy * s }, rect.width, rect.height, arRef.current));
            return;
        }
        const dx = e.clientX - g.start.x;
        const dy = e.clientY - g.start.y;
        if (!g.moved && Math.hypot(dx, dy) > TAP_SLOP) g.moved = true;
        if (editMode && !g.pinched) {
            const p0 = toImage(g.start.x, g.start.y);
            const p1 = toImage(e.clientX, e.clientY);
            setDrawBox([Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.max(p0.x, p1.x), Math.max(p0.y, p1.y)]);
            return;
        }
        if (g.moved && !g.pinched) {
            setView(clampView({ s: g.view.s, tx: g.view.tx + dx, ty: g.view.ty + dy }, rect.width, rect.height, arRef.current));
        }
    };

    const onPointerUp = (e: React.PointerEvent) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.delete(e.pointerId);
        const g = gesture.current;
        if (pointers.current.size > 0) {
            // one finger of a pinch lifted: continue panning from the remaining finger
            if (g) {
                const rest = [...pointers.current.values()][0];
                g.start = rest;
                g.view = viewRef.current;
                g.pinch = undefined;
            }
            return;
        }
        gesture.current = null;
        if (!g) return;
        if (editMode) {
            const b = drawBox;
            setDrawBox(null);
            if (b && !g.pinched && b[2] - b[0] > 6 && b[3] - b[1] > 6) {
                const name = window.prompt('오브젝트 이름 (같은 이름이면 박스가 추가됨)');
                if (name) {
                    const rb = b.map(Math.round) as SeekBox;
                    setEditTargets(ts => {
                        const i = ts.findIndex(t => t.name === name);
                        if (i < 0) return [...ts, { name, boxes: [rb] }];
                        return ts.map((t, j) => (j === i ? { ...t, boxes: [...t.boxes, rb] } : t));
                    });
                }
            }
            return;
        }
        if (!g.moved && !g.pinched) handleTap(e.clientX, e.clientY);
    };

    const onWheel = (e: React.WheelEvent) => {
        const rect = vpRef.current!.getBoundingClientRect();
        const v = viewRef.current;
        const s = clamp(v.s * Math.exp(-e.deltaY * 0.0015), 1, MAX_ZOOM);
        const ix = (e.clientX - rect.left - v.tx) / v.s;
        const iy = (e.clientY - rect.top - v.ty) / v.s;
        setView(clampView({ s, tx: e.clientX - rect.left - ix * s, ty: e.clientY - rect.top - iy * s }, rect.width, rect.height, arRef.current));
    };

    // block page scroll / browser zoom while the wheel is over the scene
    useEffect(() => {
        const el = vpRef.current;
        if (!el) return;
        const stop = (ev: WheelEvent) => ev.preventDefault();
        el.addEventListener('wheel', stop, { passive: false });
        return () => el.removeEventListener('wheel', stop);
    }, [picking]); // the scene elements only exist once a stage is open

    /* ---------- hint ---------- */
    const showHint = () => {
        if (won || failed || hintsUsed >= HINTS_PER_STAGE) return;
        const left = traySlots.filter(i => found[i] === undefined);
        if (!left.length) return;
        const ti = left[Math.floor(Math.random() * left.length)];
        setHintsUsed(h => h + 1);
        setHintIdx(ti);
        // bring the target into view at a modest zoom
        const b = stage.targets[ti].boxes[0];
        const k = world.W / stage.size;
        const s = Math.max(viewRef.current.s, 1.6);
        const cx = ((b[0] + b[2]) / 2) * k;
        const cy = ((b[1] + b[3]) / 2) * k;
        setView(clampView({ s, tx: vp.w / 2 - cx * s, ty: vp.h / 2 - cy * s }, vp.w, vp.h, ar));
        blip([880, 1175], 'sine', 0.1, 0.12);
    };

    /* ---------- win ---------- */
    useEffect(() => {
        if (justFound === null) return;
        const t = window.setTimeout(() => setJustFound(null), 600);
        return () => window.clearTimeout(t);
    }, [justFound]);

    // the clock stops at the last find, not after the fly-in animation
    const finishSecRef = useRef(0);
    useEffect(() => {
        if (foundCount === total) finishSecRef.current = shownSec;
    }, [foundCount, total, shownSec]);
    useEffect(() => {
        if (editMode || won || failed || foundCount < total) return;
        const t = window.setTimeout(() => {
            const sec = finishSecRef.current;
            const stars = starsFor(sec, par);
            setResult({ sec, stars });
            setWon(true);
            sfx.win();
            saveStars(stage.id, stars);
            saveProgress(stageIdx);
            setBestStars(loadStars());
            resetView();
        }, FLY_MS + 400);
        return () => window.clearTimeout(t);
    }, [foundCount, total, won, failed, editMode, stage.id, stageIdx, par, resetView]);

    useEffect(() => {
        if (!failed) return;
        sfx.lose();
        navigator.vibrate?.(200);
    }, [failed]);

    const restart = (idx = stageIdx) => {
        setStageIdx(idx);
        arRef.current = (SEEK_STAGES[idx].height ?? SEEK_STAGES[idx].size) / SEEK_STAGES[idx].size;
        setOrder(shuffled(SEEK_STAGES[idx].targets.length));
        setCollected({});
        setFlyers([]);
        setFound({});
        setMisses(0);
        setHintsUsed(0);
        setHintIdx(null);
        setMissMarks([]);
        setWon(false);
        setResult(null);
        setElapsedMs(0);
        resetView();
    };

    const openStage = (idx: number) => {
        restart(idx);
        setPicking(false);
        window.history.replaceState(null, '', `?stage=${SEEK_STAGES[idx].id}`);
    };
    const goPicker = () => {
        setBestStars(loadStars());
        setPicking(true);
        window.history.replaceState(null, '', window.location.pathname);
    };

    const ringFor = (b: SeekBox, cls: string, key: string | number) => {
        const w = b[2] - b[0];
        const h = b[3] - b[1];
        const grow = 0.12;
        return (
            <div
                key={key}
                className={cls}
                style={{
                    left: pct(b[0] - w * grow, stage.size),
                    top: pct(b[1] - h * grow, stageH),
                    width: pct(w * (1 + grow * 2), stage.size),
                    height: pct(h * (1 + grow * 2), stageH),
                }}
            />
        );
    };

    const editJson = useMemo(
        () =>
            editTargets
                .map(t => `            { name: '${t.name}', boxes: [${t.boxes.map(b => `[${b.join(', ')}]`).join(', ')}] },`)
                .join('\n'),
        [editTargets],
    );

    if (picking) {
        const cleared = loadProgress();
        return (
            <div className="sk-root" style={{ '--bg': '#f0a93b' } as React.CSSProperties}>
                <Helmet>
                    <title>Tiny Seek</title>
                </Helmet>
                <div className="sk-pattern" />
                <div className="sk-pick">
                    <div className="sk-top">
                        <button className="sk-ghost-btn" onClick={() => navigate('/')} aria-label="홈">
                            <ChevronLeft size={30} strokeWidth={3.2} />
                        </button>
                        <span className="sk-pick-title">Tiny Seek</span>
                        <span className="sk-pick-count">{SEEK_STAGES.length}판</span>
                    </div>
                    <div className="sk-pick-grid">
                        {SEEK_STAGES.map((st, i) => {
                            const stars = bestStars[st.id] ?? 0;
                            return (
                                <button
                                    key={st.id}
                                    className={`sk-pick-card${i === cleared ? ' is-next' : ''}`}
                                    style={{ '--bg': st.bg } as React.CSSProperties}
                                    onClick={() => openStage(i)}
                                >
                                    <span className="sk-pick-thumb">
                                        <img src={st.image} alt="" loading="lazy" draggable={false} />
                                        <span className="sk-pick-num">{i + 1}</span>
                                    </span>
                                    <span className="sk-pick-name">{st.title}</span>
                                    <span className="sk-pick-meta">
                                        <span className="sk-pick-stars">
                                            {[1, 2, 3].map(k => (
                                                <svg key={k} className={`sk-star${k <= stars ? ' is-on' : ''}`} viewBox="0 0 24 24" width="18" height="18">
                                                    <path d="M12 2.2l2.9 6.2 6.8.8-5 4.6 1.3 6.7L12 17.2l-6 3.3 1.3-6.7-5-4.6 6.8-.8z" />
                                                </svg>
                                            ))}
                                        </span>
                                        <span>{st.targets.length}개</span>
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="sk-root" style={{ '--bg': stage.bg } as React.CSSProperties}>
            <Helmet>
                <title>Tiny Seek</title>
            </Helmet>
            <div className="sk-pattern" />
            <div className="sk-screen">
                {/* HUD */}
                <div className="sk-top">
                    <button className="sk-ghost-btn" onClick={goPicker} aria-label="스테이지 선택">
                        <ChevronLeft size={30} strokeWidth={3.2} />
                    </button>
                    <span key={misses} className={`sk-hearts${misses ? ' is-hit' : ''}`}>
                        {Array.from({ length: MAX_MISSES }, (_, i) => (
                            <Heart key={i} on={i < MAX_MISSES - misses} />
                        ))}
                    </span>
                    <span className={`sk-timer${shownSec > par ? ' is-over' : ''}`}>
                        {fmtTime(shownSec)}
                        {hintsUsed > 0 && (
                            <span key={hintsUsed} className="sk-penalty">
                                +{HINT_PENALTY_SEC}초
                            </span>
                        )}
                    </span>
                    <button
                        className="sk-hint-btn"
                        onClick={showHint}
                        disabled={won || failed || hintsUsed >= HINTS_PER_STAGE}
                        aria-label="힌트"
                    >
                        <Lightbulb size={22} strokeWidth={2.8} />
                        <span className="sk-hint-badge">{HINTS_PER_STAGE - hintsUsed}</span>
                    </button>
                </div>

                {/* scene */}
                <div className="sk-scene-wrap" ref={wrapRef}>
                    <div
                        ref={vpRef}
                        className={`sk-viewport${editMode ? ' is-edit' : ''}`}
                        style={fit ? { width: fit.w, height: fit.h } : undefined}
                        onPointerDown={onPointerDown}
                        onPointerMove={onPointerMove}
                        onPointerUp={onPointerUp}
                        onPointerCancel={onPointerUp}
                        onWheel={onWheel}
                    >
                        <div
                            key={shake}
                            className={`sk-shake${shake ? ' is-shaking' : ''}`}
                        >
                            <div
                                className="sk-world"
                                style={{
                                    width: world.W,
                                    height: world.H,
                                    transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`,
                                    '--s': view.s,
                                } as React.CSSProperties}
                            >
                                <img className="sk-img" src={stage.image} alt={stage.title} draggable={false} />
                                {Object.entries(found).map(([ti, bi]) =>
                                    ringFor(stage.targets[+ti].boxes[bi], `sk-ring${+ti === justFound ? ' is-new' : ''}`, `f${ti}`),
                                )}
                                {hintIdx !== null && found[hintIdx] === undefined &&
                                    ringFor(stage.targets[hintIdx].boxes[0], 'sk-hint-ring', `h${hintIdx}`)}
                                {missMarks.map(m => (
                                    <div key={m.id} className="sk-miss" style={{ left: pct(m.x, stage.size), top: pct(m.y, stageH) }}>
                                        ✕
                                    </div>
                                ))}
                                {editMode && (
                                    <>
                                        {stage.targets.flatMap((t, ti) =>
                                            t.boxes.map((b, bi) => ringFor(b, 'sk-edit-box is-ref', `r${ti}-${bi}`)),
                                        )}
                                        {editTargets.flatMap((t, ti) =>
                                            t.boxes.map((b, bi) => ringFor(b, 'sk-edit-box', `e${ti}-${bi}`)),
                                        )}
                                        {drawBox && ringFor(drawBox, 'sk-edit-box is-drawing', 'draw')}
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                    {view.s > 1.01 && (
                        <button
                            className="sk-zoom-out"
                            style={fit ? { right: (wrap.w - fit.w) / 2 + 10, bottom: (wrap.h - fit.h) / 2 + 12 } : undefined}
                            onClick={resetView}
                            aria-label="처음 보기"
                        >
                            <ZoomOut size={20} strokeWidth={3} />
                        </button>
                    )}
                </div>

                {/* targets tray */}

                {/* bottom tray: a few targets at a time, refilled as they are collected */}
                <div className="sk-tray">
                    {Array.from({ length: TRAY_SLOTS }, (_, k) => {
                        const ti = traySlots[k];
                        if (ti === undefined) return <div key={`empty${k}`} className="sk-slot is-empty" />;
                        const isFound = found[ti] !== undefined;
                        const t = stage.targets[ti];
                        return (
                            <div
                                key={ti}
                                ref={el => {
                                    if (el) slotRefs.current.set(ti, el);
                                    else slotRefs.current.delete(ti);
                                }}
                                className={`sk-slot${isFound ? ' is-found' : ''}${ti === hintIdx && !isFound ? ' is-hint' : ''}`}
                            >
                                <div className="sk-slot-icon">
                                    <img src={`/images/seek/${stage.id}/${ti}.png`} alt="" draggable={false} />
                                </div>
                                <span className="sk-slot-name">{t.name}</span>
                            </div>
                        );
                    })}
                </div>

                {editMode && (
                    <div className="sk-edit-panel">
                        <b>편집 모드</b> — 드래그로 박스를 그리고 이름을 입력하세요. 회색 점선은 기존 데이터.
                        <textarea readOnly value={editJson} rows={8} onFocus={e => e.currentTarget.select()} />
                        <button onClick={() => navigator.clipboard?.writeText(editJson)}>JSON 복사</button>
                        <button onClick={() => setEditTargets(ts => ts.slice(0, -1))}>마지막 삭제</button>
                    </div>
                )}
            </div>

            {flyers.map(f => (
                <img
                    key={f.ti}
                    className="sk-flyer"
                    src={`/images/seek/${stage.id}/${f.ti}.png`}
                    alt=""
                    style={{
                        left: f.to.x,
                        top: f.to.y,
                        '--dx': `${f.from.x - f.to.x}px`,
                        '--dy': `${f.from.y - f.to.y}px`,
                        animationDuration: `${FLY_MS}ms`,
                    } as React.CSSProperties}
                />
            ))}

            {failed && !won && (
                <div className="sk-win">
                    <div className="sk-win-card is-fail">
                        <div className="sk-win-title">아쉬워요!</div>
                        <div className="sk-fail-hearts">
                            {Array.from({ length: MAX_MISSES }, (_, i) => (
                                <Heart key={i} on={false} />
                            ))}
                        </div>
                        <div className="sk-win-sub">
                            {foundCount}/{total}개 찾음 · 실수 {MAX_MISSES}번이면 다시 도전해야 해요
                        </div>
                        <div className="sk-win-btns">
                            <button className="sk-flat-btn" onClick={goPicker} aria-label="스테이지 선택">
                                <LayoutGrid size={24} strokeWidth={3} />
                            </button>
                            <button className="sk-flat-btn is-wide" onClick={() => restart()}>
                                <RotateCcw size={22} strokeWidth={3} /> 다시
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {won && (
                <div className="sk-win">
                    <div className="sk-win-card">
                        <div className="sk-win-title">다 찾았다!</div>
                        <div className="sk-win-stars">
                            {[1, 2, 3].map(i => (
                                <svg key={i} className={`sk-star${i <= (result?.stars ?? 0) ? ' is-on' : ''}`} style={{ animationDelay: `${0.15 * i}s` }} viewBox="0 0 24 24" width="62" height="62">
                                    <path d="M12 2.2l2.9 6.2 6.8.8-5 4.6 1.3 6.7L12 17.2l-6 3.3 1.3-6.7-5-4.6 6.8-.8z" />
                                </svg>
                            ))}
                        </div>
                        <div className="sk-win-sub">
                            기록 {fmtTime(result?.sec ?? 0)}
                            {hintsUsed > 0 && ` (힌트 +${hintsUsed * HINT_PENALTY_SEC}초)`} · 별 3개 기준 {fmtTime(par)}
                            {(bestStars[stage.id] ?? 0) > (result?.stars ?? 0) && ` · 최고 ★${bestStars[stage.id]}`}
                        </div>
                        <div className="sk-win-btns">
                            <button className="sk-flat-btn" onClick={goPicker} aria-label="스테이지 선택">
                                <LayoutGrid size={24} strokeWidth={3} />
                            </button>
                            {stageIdx + 1 < SEEK_STAGES.length ? (
                                <button className="sk-flat-btn is-wide" onClick={() => restart(stageIdx + 1)}>
                                    다음
                                </button>
                            ) : (
                                <button className="sk-flat-btn is-wide" onClick={() => restart()}>
                                    <RotateCcw size={22} strokeWidth={3} /> 다시
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
