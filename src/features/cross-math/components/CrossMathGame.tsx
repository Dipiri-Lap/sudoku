import { isAdFree } from '../../../utils/adFree';
import i18n from '../../../i18n';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  Lightbulb,
  Undo2,
  ZoomIn,
  House,
  ArrowRight,
  Volume2,
  Music,
  Settings,
  Palette,
  X,
} from 'lucide-react';
import {
  DIFFICULTY_CONFIGS,
  type Difficulty,
  type CrossMathLevel,
  type GridCell,
  type Operator,
} from '../utils/generator';
import { loadStage, prefetchStage } from '../stage/loader';
import { stageLevel, TOTAL_STAGES, isOperatorMilestone, isFogMilestone } from '../stage/schedule';
import { useCrossumProgress, useCrossumStars, starsFor } from '../stage/progress';
import { extractEquations, evaluate, crossingEquations, cascadeFog, type BoardEquation } from '../stage/board';
import { useCoins } from '../../../context/CoinContext';
import { logEvent } from '../../../firebase';
import {
  playSfx, warmUpSfx, startBgm, stopBgm, pauseBgm, resumeBgm,
  getBgmVolume, getSfxVolume, setBgmVolume, setSfxVolume,
} from '../utils/sound';
import { useCrossumTheme } from '../stage/theme';
import CrossumThemeModal from './CrossumThemeModal';
import '../styles/CrossMath.css';
import '../styles/CrossMathThemes.css';
import { showNextAd } from '../../../utils/nextAdBreak';

interface Tile {
  id: number;
  /** 숫자 타일이면 수, 기호 관문의 기호 타일이면 연산자 */
  value: number | Operator;
}

const OP_ORDER: Operator[] = ['+', '-', '×', '÷'];
const isOpTile = (t: Tile) => typeof t.value === 'string';

/** 칸 종류와 타일 종류가 맞아야 놓을 수 있다 — 숫자 칸에 기호, 기호 칸에 숫자는 안 된다 */
function tileFits(cell: GridCell | undefined, tile: Tile): boolean {
  if (!cell?.isBlank) return false;
  return (cell.type === 'op') === isOpTile(tile);
}

/** 타일 크기는 고정하고 자릿수가 많을 때 글자 크기만 줄인다. */
function digitClass(value: number | string): string {
  const len = String(value).length;
  if (len >= 4) return 'cm-d4';
  if (len === 3) return 'cm-d3';
  return '';
}

/** 다른 게임의 모드 선택 버튼과 같은 스타일/호버 동작 */
const modeBtnStyle = (delay: string): React.CSSProperties => ({
  '--delay': delay,
  width: '100%',
  borderRadius: 16,
  objectFit: 'cover',
  cursor: 'pointer',
  display: 'block',
  boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
  transition: 'all 0.2s ease',
} as React.CSSProperties);

const hoverOn = (e: React.MouseEvent<HTMLElement>) => {
  e.currentTarget.style.transform = 'translateY(-4px)';
  e.currentTarget.style.boxShadow = '0 12px 20px rgba(0,0,0,0.2)';
};
const hoverOff = (e: React.MouseEvent<HTMLElement>) => {
  e.currentTarget.style.transform = '';
  e.currentTarget.style.boxShadow = '0 4px 6px rgba(0,0,0,0.1)';
};

/** 힌트 1회 비용 */
const HINT_COST = 50;

/** 규칙 설명용 미니 수식 — 'B' 는 빈칸 */
function MiniRow({ cells }: { cells: string[] }) {
  const isOp = (v: string) => ['+', '-', '×', '÷', '='].includes(v);
  return (
    <div className="cm-rule-row">
      {cells.map((v, i) => (
        <span key={i} className={`cm-rule-cell ${v === 'B' ? 'cm-rule-blank' : isOp(v) ? 'cm-rule-op' : ''}`}>
          {v === 'B' ? '' : v}
        </span>
      ))}
    </div>
  );
}

const RULES = [
  {
    label: '규칙 1',
    title: '빈칸을 채워 식을 완성',
    desc: '아래 숫자 타일을 골라 빈칸에 넣습니다. 탭해서 놓거나 끌어다 놓아도 됩니다. 쓰이지 않는 함정 타일도 섞여 있어요.',
    visual: <MiniRow cells={['12', '+', 'B', '=', '19']} />,
  },
  {
    label: '규칙 2',
    title: '가로와 세로가 함께 맞아야 함',
    desc: '한 숫자가 가로 식과 세로 식에 동시에 쓰입니다. 한 칸을 정하면 이어진 칸이 연쇄적으로 풀려요.',
    visual: <MiniRow cells={['B', '×', '3', '=', '24']} />,
  },
  {
    label: '규칙 3',
    title: '숫자가 넷인 식도 등장',
    desc: '501스테이지부터는 세 수를 계산하는 긴 식이 섞여 나옵니다. 왼쪽부터 차례로 계산해요.',
    visual: <MiniRow cells={['7', '+', 'B', '-', '4', '=', '11']} />,
  },
  {
    label: '규칙 4',
    title: '기호 관문',
    desc: '25·75번째 관문에서는 숫자 대신 기호 칸이 비어 있어요. + − × ÷ 타일을 넣어 식을 완성하세요.',
    visual: <MiniRow cells={['6', 'B', '4', '=', '24']} />,
  },
  {
    label: '규칙 5',
    title: '안개 관문',
    desc: '50번째 관문은 보드 일부가 안개에 가려져 있어요. 식을 완성하면 그 식과 이어진 식의 안개가 걷힙니다.',
    visual: <MiniRow cells={['3', '+', 'B', '=', '☁']} />,
  },
  {
    label: '별',
    title: '틀리지 않고 깨면 별 3개',
    desc: '식을 틀리게 완성하거나 힌트를 쓸 때마다 별이 줄어요. 0번이면 ★3, 1~2번이면 ★2, 그 이상이면 ★1.',
    visual: <MiniRow cells={['★', '★', '★']} />,
  },
];

/** 방금 놓은 칸의 상하좌우 이웃이면 바깥으로 밀리는 클래스를 준다 */
function nudgeClass(placedKey: string, key: string): string {
  const [pr, pc] = placedKey.split(',').map(Number);
  const [r, c] = key.split(',').map(Number);
  if (r === pr && c === pc - 1) return 'cm-cell-nudge-l';
  if (r === pr && c === pc + 1) return 'cm-cell-nudge-r';
  if (c === pc && r === pr - 1) return 'cm-cell-nudge-u';
  if (c === pc && r === pr + 1) return 'cm-cell-nudge-d';
  return '';
}

/** 풀 한 줄의 타일 수. 오답 타일까지 24장을 넘으면 9장으로 늘려 3줄을 유지한다. */
const poolCols = (n: number) => (n > 24 ? 9 : 8);
const MIN_CELL_PX = 16;
const MAX_CELL_PX = 54;
interface View { scale: number; x: number; y: number }

/**
 * 배율을 바꾸되 화면상의 한 점(px, py)이 제자리에 남도록 이동량을 보정한다.
 * transform-origin 이 0 0 이라 화면좌표 = 콘텐츠좌표 * scale + offset 이고,
 * 그 점을 고정하려면 offset' = p - (p - offset) * (newScale / scale) 이다.
 */
function zoomAt(v: View, nextScale: number, px = 0, py = 0, box?: { w: number; h: number }): View {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale));
  const k = scale / v.scale;
  const x = px - (px - v.x) * k;
  const y = py - (py - v.y) * k;
  return clampView({ scale, x, y }, box);
}

/** 확대한 내용 바깥의 빈 공간이 보이지 않도록 이동량을 가둔다 */
function clampView(v: View, box?: { w: number; h: number }): View {
  if (!box || v.scale <= 1) return { scale: v.scale, x: 0, y: 0 };
  const minX = box.w - box.w * v.scale;
  const minY = box.h - box.h * v.scale;
  return {
    scale: v.scale,
    x: Math.min(0, Math.max(minX, v.x)),
    y: Math.min(0, Math.max(minY, v.y)),
  };
}

const MIN_SCALE = 1;
const MAX_SCALE = 3;
/** 확대 버튼을 눌렀을 때의 배율 */
const BUTTON_SCALE = 2;
/** 스테이지 클리어 보상 — 워드스택과 동일 */
const STAGE_CLEAR_COIN = 10;
const STAGE_CLEAR_PUZZLE_POWER = 1;

const CrossMathGame: React.FC = () => {
  const navigate = useNavigate();

  type Screen = 'mode' | 'generating' | 'playing';
  const [screen, setScreen] = useState<Screen>('mode');
  /** 스테이지 모드로 플레이 중일 때의 번호. 자유 모드면 null */
  const [stage, setStage] = useState<number | null>(null);
  const { stageProgress, clearStage } = useCrossumProgress();
  const { totalStars, recordStars } = useCrossumStars();
  /** 이번 판의 감점 — 틀린 식 완성 1회, 힌트 1회마다 1점 */
  const [penalty, setPenalty] = useState(0);
  const stars = starsFor(penalty);
  const isDev = typeof window !== 'undefined' && window.location.hostname === 'localhost';
  const [testStage, setTestStage] = useState('1');
  const [aboutOpen, setAboutOpen] = useState(false);

  const { coins, spendCoins, addCoins } = useCoins();
  /** 힌트 안내 창 — confirm(코인 사용) / ad(광고 시청) / insufficient(코인 부족) */
  const [hintPrompt, setHintPrompt] = useState<'confirm' | 'ad' | 'insufficient' | null>(null);
  const [adWatching, setAdWatching] = useState(false);
  const [pendingShowAd, setPendingShowAd] = useState<(() => void) | null>(null);
  /** 광고는 한 판에 한 번만 — 워드스택과 같은 규칙 */
  const [adUsedThisStage, setAdUsedThisStage] = useState(false);
  /** 힌트 대기 상태 — 빈칸이 하이라이트되고, 고른 칸이 정답으로 채워진다 */
  const [hintMode, setHintMode] = useState(false);
  /** 광고로 얻어둔 무료 힌트 1회 (아직 안 쓴 것) */
  const [adHintCredit, setAdHintCredit] = useState(false);

  /**
   * 풀 타일 드래그. Pointer Events 하나로 마우스·터치를 함께 처리한다.
   * 살짝 눌렀다 뗀 경우는 드래그가 아니라 기존의 '탭해서 선택'으로 넘긴다.
   */
  const [drag, setDrag] = useState<{ tile: Tile; x: number; y: number; overKey: string | null } | null>(null);
  const dragStartRef = useRef<{ tile: Tile; x: number; y: number; moved: boolean } | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null);
  const [level, setLevel] = useState<CrossMathLevel | null>(null);
  // 풀의 표시 순서는 레벨을 불러올 때 한 번만 정하고 바꾸지 않는다.
  // 타일을 뺐다 넣어도 자리가 튀지 않도록, 보이는 목록은 여기서 파생시킨다.
  const [poolOrder, setPoolOrder] = useState<Tile[]>([]);
  const [placements, setPlacements] = useState<Record<string, Tile>>({});
  const [selectedTileId, setSelectedTileId] = useState<number | null>(null);
  /** 먼저 고른 빈칸. 숫자 → 칸, 칸 → 숫자 두 순서 모두 지원하기 위한 것 */
  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * 보드 확대/이동 상태. 배율은 CSS transform 으로만 적용해 격자를 다시 그리지 않는다.
   * x, y 는 컨테이너 좌표계 기준 이동량이고 transform-origin 은 0 0 이다.
   */
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const zoomed = view.scale > 1;
  /** 놓은 순서. 되돌리기가 마지막 것부터 빼낸다 */
  const [history, setHistory] = useState<string[]>([]);
  /** 보상을 이미 지급한 스테이지 — 중복 지급 방지 */
  const awardedRef = useRef<number | null>(null);

  /** 방금 놓은 칸 — 착지 애니메이션과 이웃 밀림에 쓰고 잠시 뒤 지운다 */
  const runStageRef = useRef<((n: number) => Promise<void>) | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showThemes, setShowThemes] = useState(false);
  const { themeId, theme, hasUnlocked, selectTheme, unlockTheme } = useCrossumTheme();
  const [bgmVol, setBgmVol] = useState(getBgmVolume);
  const [sfxVol, setSfxVol] = useState(getSfxVolume);
  const [lastPlaced, setLastPlaced] = useState<string | null>(null);
  /** 막 완성된 줄의 칸별 지연(ms). 왼쪽부터 번져나가게 한다 */
  const [flash, setFlash] = useState<Record<string, number>>({});
  /** 안개 관문 — 지금 보이는 칸. 한 번 걷힌 안개는 타일을 빼도 다시 끼지 않는다 */
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  /** 방금 안개가 걷힌 칸 — 걷히는 연출용, 잠시 뒤 지운다 */
  const [unfogged, setUnfogged] = useState<Set<string>>(new Set());
  const prevSolvedRef = useRef<Set<string>>(new Set());

  /**
   * 배경음은 플레이 화면에서만.
   * 'generating' 은 스테이지를 넘길 때 잠깐 거치는 화면이라 여기서 끄면 곡이 매번 끊긴다.
   * 모드 화면으로 나갈 때만 정지한다.
   */
  useEffect(() => {
    if (screen === 'playing') startBgm();
    else if (screen === 'mode') stopBgm();
  }, [screen]);
  useEffect(() => () => stopBgm(), []);

  // 모드 선택 화면에서만 공통 배경(퍼즐 타일)을 쓴다 — 다른 게임의 모드 선택과 동일
  useEffect(() => {
    if (screen !== 'mode') return;
    document.body.classList.add('landing-bg');
    return () => { document.body.classList.remove('landing-bg'); };
  }, [screen]);

  // 보드가 실제로 쓸 수 있는 영역을 직접 측정한다.
  // 상단바/액션바 높이를 상수로 추측하지 않으므로 창 크기·회전·글꼴 변화에 그대로 따라간다.
  const boardViewportRef = useRef<HTMLDivElement>(null);
  const [boardBox, setBoardBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = boardViewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect;
      setBoardBox(prev =>
        Math.abs(prev.w - width) < 0.5 && Math.abs(prev.h - height) < 0.5
          ? prev
          : { w: width, h: height }
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [screen]);

  const cellMap = useMemo(() => {
    const m = new Map<string, GridCell>();
    if (level) for (const c of level.cells) m.set(`${c.row},${c.col}`, c);
    return m;
  }, [level]);

  // 기호 관문에서는 연산자 칸도 빈칸이다
  const blankCells = useMemo(
    () => (level ? level.cells.filter(c => c.isBlank) : []),
    [level]
  );

  /** 아직 안 채운 빈칸 수 — 훅 안에서도 써야 해서 여기서 계산한다 */
  const remainingBlanks = useMemo(
    () => blankCells.filter(c => !placements[`${c.row},${c.col}`]).length,
    [blankCells, placements]
  );

  /** 풀에 섞인 함정 타일 수 — 빈칸을 다 채워도 이만큼은 풀에 남는다 */
  const trapCount = Math.max(0, poolOrder.length - blankCells.length);

  const placedIds = useMemo(
    () => new Set(Object.values(placements).map(t => t.id)),
    [placements]
  );

  const pool = useMemo(() => poolOrder.filter(t => !placedIds.has(t.id)), [poolOrder, placedIds]);

  const equations = useMemo(() => (level ? extractEquations(level) : []), [level]);

  /**
   * 칸별 표시 상태.
   *  solved — 식이 다 채워졌고 계산도 맞음 → 줄 전체를 녹색
   *  broken — 식이 다 채워졌는데 계산이 틀림 → 빨강
   *  (그 외 놓인 타일은 판정 보류 상태로, 풀 타일과 같은 녹색 계열)
   *
   * 판정 기준은 "원래 정답과 같은지"가 아니라 "식이 실제로 성립하는지"다.
   * 원래 정답이 아니어도 식만 맞으면 맞는 것으로 본다.
   */
  const cellState = useMemo(() => {
    const valueAt = (k: string): number | undefined => {
      const cell = cellMap.get(k);
      if (!cell) return undefined;
      if (!cell.isBlank) return cell.value;
      const v = placements[k]?.value;
      return typeof v === 'number' ? v : undefined;
    };
    /** 비어 있는 기호 칸은 정답이 아니라 플레이어가 놓은 기호로 판정한다 */
    const opAt = (k: string): Operator | undefined => {
      const cell = cellMap.get(k);
      if (!cell) return undefined;
      if (!cell.isBlank) return cell.operator;
      const v = placements[k]?.value;
      return typeof v === 'string' ? v : undefined;
    };

    const solved = new Set<string>();
    /** 완성된 식 — 빈칸이 없는 식은 처음부터 완성. 안개를 걷는 기준이다 */
    const complete = new Set<BoardEquation>();
    const broken = new Set<string>();
    let allValid = equations.length > 0;

    for (const eq of equations) {
      const values = eq.numKeys.map(valueAt);
      const ops = eq.opKeys.map(opAt);
      if (values.some(v => v === undefined) || ops.some(o => o === undefined)) { allValid = false; continue; }
      const nums = values as number[];
      const ok = evaluate(nums.slice(0, -1), ops as Operator[]) === nums[nums.length - 1];
      if (!ok) allValid = false;

      // 빈칸이 하나도 없는 식은 처음부터 완성 상태다. 색을 입히면 아무것도 안 했는데
      // 녹색이 떠 있어서 오해를 준다. 플레이어가 채워야 하는 식만 표시한다.
      const ownBlanks = eq.cellKeys.filter(k => cellMap.get(k)?.isBlank);
      if (ok) complete.add(eq);
      if (ownBlanks.length === 0) continue;

      // 맞으면 줄 전체를 녹색으로, 틀리면 플레이어가 놓은 칸만 빨갛게.
      // 주어진 숫자나 연산자까지 빨개지면 마치 문제가 잘못된 것처럼 보인다.
      if (ok) for (const k of eq.cellKeys) solved.add(k);
      else for (const k of ownBlanks) broken.add(k);
    }
    return { solved, broken, allValid, complete };
  }, [equations, cellMap, placements]);

  const isWinner = useMemo(
    // 빈칸을 모두 채웠고 모든 식이 성립하면 승리.
    // 정답표와 대조하지 않으므로, 같은 타일로 만든 다른 정답도 인정된다.
    () => blankCells.length > 0 && blankCells.every(c => placements[`${c.row},${c.col}`]) && cellState.allValid,
    [blankCells, placements, cellState]
  );

  const loadLevel = useCallback((lvl: CrossMathLevel) => {
    setLevel(lvl);
    const blanks = lvl.cells.filter(c => c.isBlank);
    // 오답 타일(decoys)도 같은 풀에 섞는다 — 정렬 후에는 정답과 구분되지 않는다
    const values: (number | Operator)[] = [
      ...blanks.map(c => (c.type === 'op' ? c.operator! : c.value!)),
      ...(lvl.decoys ?? []),
      ...(lvl.opDecoys ?? []),
    ];
    // 숫자는 내림차순, 기호는 그 뒤에 + − × ÷ 순 — 정답 위치가 드러나지 않으면서 순서가 고정된다
    const rank = (v: number | Operator) => (typeof v === 'number' ? -v : 100000 + OP_ORDER.indexOf(v));
    setPoolOrder(
      values
        .map((value, i) => ({ id: i, value }))
        .sort((a, b) => rank(a.value) - rank(b.value))
    );
    setPenalty(0);
    setRevealed(new Set(lvl.cells.filter(c => !c.fog).map(c => `${c.row},${c.col}`)));
    setUnfogged(new Set());
    setPlacements({});
    setSelectedTileId(null);
    setSelectedCellKey(null);
    setView({ scale: 1, x: 0, y: 0 });
    setHistory([]);
    setAdUsedThisStage(false);
    setHintPrompt(null);
    setHintMode(false);
    setAdHintCredit(false);
  }, []);

  const crossing = useMemo(() => crossingEquations(equations), [equations]);
  const hasFog = useMemo(() => !!level?.cells.some(c => c.fog), [level]);

  /** 식이 완성될 때마다 교차하는 식의 안개를 걷는다 (빈칸 없는 식은 판을 열자마자 걷는다) */
  useEffect(() => {
    if (!hasFog) return;
    const next = cascadeFog(equations, crossing, revealed, eq => cellState.complete.has(eq));
    if (next.size === revealed.size) return;
    setUnfogged(new Set([...next].filter(k => !revealed.has(k))));
    setRevealed(next);
  }, [hasFog, equations, crossing, cellState.complete, revealed]);

  useEffect(() => {
    if (unfogged.size === 0) return;
    const t = setTimeout(() => setUnfogged(new Set()), 700);
    return () => clearTimeout(t);
  }, [unfogged]);

  /** 방금 완성된 줄을 찾아 왼쪽(위)부터 차례로 번지게 한다 */
  useEffect(() => {
    const prev = prevSolvedRef.current;
    const now = cellState.solved;
    const justSolved = equations.filter(
      eq => eq.cellKeys.every(k => now.has(k)) && !eq.cellKeys.every(k => prev.has(k))
    );
    prevSolvedRef.current = new Set(now);
    if (justSolved.length === 0) return;

    const next: Record<string, number> = {};
    for (const eq of justSolved) {
      eq.cellKeys.forEach((k, i) => {
        next[k] = Math.min(next[k] ?? Infinity, i * 40);
      });
    }
    setFlash(next);
    if (!isWinner) playSfx('complete');
    const t = setTimeout(() => setFlash({}), 700);
    return () => clearTimeout(t);
  }, [cellState.solved, equations, isWinner]);

  /** 줄을 다 채웠는데 계산이 틀렸을 때 */
  const prevBrokenRef = useRef(0);
  useEffect(() => {
    const n = cellState.broken.size;
    if (n > prevBrokenRef.current) {
      playSfx('fail');
      setPenalty(p => p + 1);
    }
    prevBrokenRef.current = n;
  }, [cellState.broken]);

  // 스테이지를 깨면 진행도를 한 칸 올린다. 렌더 중 상태를 바꾸지 않도록 effect에서 처리한다.
  useEffect(() => {
    if (!isWinner || stage === null) return;
    clearStage(stage);
    recordStars(stage, stars);

    // 한 판에 한 번만 지급한다. 워드스택과 같은 보상량.
    if (awardedRef.current === stage) return;
    awardedRef.current = stage;
    logEvent('stage_clear', { game: 'crossum', mode: 'stage', level: stage });
    void addCoins(STAGE_CLEAR_COIN);
    navigator.vibrate?.([20, 40, 30]);
    // 클리어 연출 동안에는 배경음을 잠시 내린다. 다음 스테이지에서 이어서 재생된다.
    pauseBgm();
    playSfx('clear');
    import('canvas-confetti').then(({ default: confetti }) => {
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 }, disableForReducedMotion: true });
    });
    import('../../../firebase').then(({ auth }) => {
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      import('../../../services/rankingService').then(m =>
        m.incrementPuzzlePower(uid).catch(console.error)
      );
    });
  }, [isWinner, stage, clearStage, addCoins, recordStars, stars]);

  /** 스테이지를 깬 뒤 다음으로 넘어갈 때 — 전면 광고를 한 번 띄운다 */
  const goNextStage = useCallback((n: number) => {
    const proceed = () => { resumeBgm(); void runStageRef.current?.(n); };
    showNextAd('crossum-stage-complete', proceed);
  }, []);

  const runStage = useCallback(async (n: number) => {
    logEvent('game_play', { game: 'crossum', mode: 'stage' });
    warmUpSfx();
    // 새 번호를 먼저 넣으면 이전 판의 '승리' 상태가 그대로 남아 클리어 처리가 한 번 더 돈다
    // (클리어음 재생 + 코인·퍼즐력 중복 지급). 판을 먼저 비운다.
    setPlacements({});
    setLevel(null);
    setStage(n);
    setDifficulty(`lv${stageLevel(n)}` as Difficulty);
    setScreen('generating');
    setError(null);
    try {
      loadLevel(await loadStage(n));
      setScreen('playing');
      prefetchStage(n + 1); // 다음 묶음을 미리 받아 둔다
    } catch (e) {
      setError(e instanceof Error ? e.message : '스테이지를 불러오지 못했습니다.');
      setScreen('mode');
    }
  }, [loadLevel]);

  // goNextStage 가 runStage 보다 먼저 선언되므로 ref 로 연결한다.
  // 렌더 중 ref 를 건드리지 않도록 effect 에서 최신 함수를 넣는다.
  useEffect(() => { runStageRef.current = runStage; }, [runStage]);

  /** 빈칸에 타일을 놓고 선택 상태를 모두 푼다 */
  const place = useCallback((key: string, tile: Tile) => {
    // 숫자 칸에 기호를, 기호 칸에 숫자를 놓으려 하면 무시한다
    if (!tileFits(cellMap.get(key), tile)) { playSfx('select'); return; }
    setPlacements(prev => ({ ...prev, [key]: tile }));
    // 짧을수록 날카롭게 느껴진다
    navigator.vibrate?.(15);
    playSfx('insert');
    setLastPlaced(key);
    setHistory(prev => [...prev.filter(k => k !== key), key]);
    setSelectedTileId(null);
    setSelectedCellKey(null);
  }, [cellMap]);

  useEffect(() => {
    if (!lastPlaced) return;
    const t = setTimeout(() => setLastPlaced(null), 260);
    return () => clearTimeout(t);
  }, [lastPlaced]);

  const handleTileClick = useCallback((tile: Tile) => {
    // 빈칸을 먼저 골라 둔 상태면 바로 놓는다 (칸 → 숫자 순서)
    if (selectedCellKey !== null) {
      place(selectedCellKey, tile);
      return;
    }
    playSfx('select');
    setSelectedTileId(prev => (prev === tile.id ? null : tile.id));
  }, [selectedCellKey, place]);

  /** 셀에서 타일을 빼낸다. 풀은 placements에서 파생되므로 따로 되돌릴 필요가 없다. */
  const takeBack = useCallback((key: string) => {
    setPlacements(prev => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setHistory(prev => prev.filter(k => k !== key));
    playSfx('remove');
  }, []);

  /** 마지막에 놓은 타일을 빼낸다 */
  const handleUndo = useCallback(() => {
    const last = history[history.length - 1];
    if (last) takeBack(last);
  }, [history, takeBack]);

  /**
   * 고른 빈칸을 정답으로 채운다.
   * 정답 값의 타일이 풀에 없으면(다른 칸에 잘못 놓아둔 경우) 그 칸에서 회수해 온다.
   */
  const revealCell = useCallback((key: string) => {
    const cell = cellMap.get(key);
    const answer = cell?.type === 'op' ? cell.operator : cell?.value;
    if (answer === undefined) return false;

    const fromPool = pool.find(t => t.value === answer);
    if (fromPool) {
      place(key, fromPool);
      return true;
    }
    const misplaced = Object.entries(placements).find(([k, t]) => k !== key && t.value === answer);
    if (!misplaced) return false;
    setPlacements(prev => {
      const next = { ...prev };
      delete next[misplaced[0]];
      next[key] = misplaced[1];
      return next;
    });
    setHistory(prev => [...prev.filter(k => k !== misplaced[0] && k !== key), key]);
    setSelectedTileId(null);
    setSelectedCellKey(null);
    return true;
  }, [cellMap, pool, placements, place]);

  /** 힌트 대기 상태에서 빈칸을 골랐을 때 */
  const applyHintTo = useCallback(async (key: string) => {
    if (adHintCredit) {
      if (revealCell(key)) { setAdHintCredit(false); setHintMode(false); setPenalty(p => p + 1); }
      return;
    }
    if (!(await spendCoins(HINT_COST))) {
      setHintMode(false);
      setHintPrompt('insufficient');
      return;
    }
    if (revealCell(key)) setPenalty(p => p + 1);
    setHintMode(false);
  }, [adHintCredit, revealCell, spendCoins]);

  /** 보드 위 포인터들 — 1개면 이동(팬), 2개면 핀치 줌 */
  const boardPointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ dist: number; cx: number; cy: number } | null>(null);
  /** 팬이 일어났으면 뒤따르는 셀 클릭을 무시한다 */
  const panMovedRef = useRef(false);

  const boardPoint = useCallback((e: { clientX: number; clientY: number }) => {
    const r = boardViewportRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  }, []);

  const handleBoardWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const p = boardPoint(e);
    // deltaY 가 음수면 위로 굴린 것 = 확대
    const factor = Math.exp(-e.deltaY * 0.0015);
    setView(v => zoomAt(v, v.scale * factor, p.x, p.y, boardBox));
  }, [boardPoint, boardBox]);

  const handleBoardPointerDown = useCallback((e: React.PointerEvent) => {
    boardPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    panMovedRef.current = false;
    if (boardPointers.current.size === 2) {
      const [a, b] = [...boardPointers.current.values()];
      pinchRef.current = {
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
      };
    }
  }, []);

  /** 실제로 끌기 시작한 순간에만 캡처한다 — pointerdown 에서 캡처하면 click 이 이 요소로 옮겨가 셀 클릭이 죽는다 */
  const capturePan = useCallback((e: React.PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    if (!el.hasPointerCapture(e.pointerId)) el.setPointerCapture(e.pointerId);
  }, []);

  const handleBoardPointerMove = useCallback((e: React.PointerEvent) => {
    const pts = boardPointers.current;
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 두 손가락 — 벌린 만큼 확대하고 중심 이동만큼 함께 옮긴다
    if (pts.size >= 2 && pinchRef.current) {
      const [a, b] = [...pts.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const start = pinchRef.current;
      if (start.dist > 0) {
        panMovedRef.current = true;
        capturePan(e);
        const p = boardPoint({ clientX: cx, clientY: cy });
        const ratio = dist / start.dist;
        setView(v => {
          const zoomed2 = zoomAt(v, v.scale * ratio, p.x, p.y, boardBox);
          return clampView(
            { scale: zoomed2.scale, x: zoomed2.x + (cx - start.cx), y: zoomed2.y + (cy - start.cy) },
            boardBox
          );
        });
      }
      pinchRef.current = { dist, cx, cy };
      return;
    }

    // 한 손가락 — 확대된 상태에서만 이동
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    if (!panMovedRef.current && Math.hypot(dx, dy) < 1) return;
    setView(v => {
      if (v.scale <= 1) return v;
      return clampView({ scale: v.scale, x: v.x + dx, y: v.y + dy }, boardBox);
    });
    if (view.scale > 1) { panMovedRef.current = true; capturePan(e); }
  }, [boardPoint, boardBox, view.scale, capturePan]);

  const handleBoardPointerUp = useCallback((e: React.PointerEvent) => {
    boardPointers.current.delete(e.pointerId);
    if (boardPointers.current.size < 2) pinchRef.current = null;
  }, []);

  const DRAG_THRESHOLD = 6;

  /** 화면 좌표 아래에 있는 '비어 있는 빈칸'의 키를 찾는다 */
  const dropTargetAt = useCallback((x: number, y: number): string | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-cell]') as HTMLElement | null;
    const key = el?.dataset.cell;
    return key && !placements[key] ? key : null;
  }, [placements]);

  const handleTilePointerDown = useCallback((e: React.PointerEvent, tile: Tile) => {
    if (hintMode) return;
    dragStartRef.current = { tile, x: e.clientX, y: e.clientY, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }, [hintMode]);

  const handleTilePointerMove = useCallback((e: React.PointerEvent) => {
    const start = dragStartRef.current;
    if (!start) return;
    if (!start.moved) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_THRESHOLD) return;
      start.moved = true;
      setSelectedTileId(null);
      setSelectedCellKey(null);
    }
    const over = dropTargetAt(e.clientX, e.clientY);
    // 종류가 안 맞는 칸(숫자 칸 ↔ 기호 타일)은 놓을 곳으로 표시하지 않는다
    setDrag({ tile: start.tile, x: e.clientX, y: e.clientY, overKey: over && tileFits(cellMap.get(over), start.tile) ? over : null });
  }, [dropTargetAt, cellMap]);

  const handleTilePointerUp = useCallback((e: React.PointerEvent) => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    setDrag(null);
    if (!start) return;

    // 움직이지 않았으면 탭으로 본다. click 이벤트에 맡기면 드래그 직후의
    // 합성 click 과 구분이 안 돼서, 여기서 직접 처리한다.
    if (!start.moved) { handleTileClick(start.tile); return; }

    const key = dropTargetAt(e.clientX, e.clientY);
    if (key) place(key, start.tile);
  }, [dropTargetAt, place, handleTileClick]);

  const handleCellClick = useCallback((key: string) => {
    if (panMovedRef.current) return;   // 화면을 끌어 옮긴 직후의 클릭은 무시
    // 힌트 대기 중에는 빈칸만 반응한다
    if (hintMode) {
      if (!placements[key]) void applyHintTo(key);
      return;
    }
    if (placements[key]) {
      takeBack(key);
      setSelectedCellKey(null);
      return;
    }
    // 숫자를 먼저 골라 둔 상태면 바로 놓는다 (숫자 → 칸 순서)
    if (selectedTileId !== null) {
      const tile = pool.find(t => t.id === selectedTileId);
      if (tile) place(key, tile);
      return;
    }
    // 아무것도 고르지 않았으면 이 칸을 골라 둔다
    playSfx('select');
    setSelectedCellKey(prev => (prev === key ? null : key));
  }, [hintMode, applyHintTo, placements, pool, selectedTileId, takeBack, place]);

  /** 워드스택과 동일: 코인이 있으면 확인 후 차감, 없으면 광고 시청(판당 1회) */
  const handleWatchAd = useCallback((onSuccess: () => void) => {
    if (adWatching) return;

    const proceed = () => {
      setAdUsedThisStage(true);
      setHintPrompt(null);
      onSuccess();
    };

    if (import.meta.env.DEV || !window.adBreak) {
      setAdWatching(true);
      setTimeout(() => { proceed(); setAdWatching(false); }, 1000);
      return;
    }

    window.adBreak({
      type: 'reward',
      name: 'crossum-hint',
      beforeReward: (showAdFn: () => void) => { setPendingShowAd(() => showAdFn); },
      beforeAd: () => { setAdWatching(true); setPendingShowAd(null); },
      afterAd: () => { setAdWatching(false); },
      adViewed: proceed,
      adDismissed: () => { alert('광고를 끝까지 시청해야 힌트를 쓸 수 있어요.'); },
      adBreakDone: (info: { status: string }) => {
        setAdWatching(false);
        setPendingShowAd(null);
        if (info.status === 'noAdPreloaded') alert('현재 준비된 광고가 없습니다. 잠시 후 시도해주세요.');
      },
    });
  }, [adWatching]);

  const handleHint = useCallback(() => {
    if (hintMode) { setHintMode(false); return; }   // 다시 누르면 취소
    if (remainingBlanks === 0) return;
    if (adHintCredit) { setHintMode(true); return; } // 광고로 받아둔 무료 1회
    if (coins < HINT_COST) {
      setHintPrompt(adUsedThisStage ? 'insufficient' : 'ad');
      return;
    }
    setHintPrompt('confirm');
  }, [hintMode, adHintCredit, coins, adUsedThisStage, remainingBlanks]);

  // 코인은 실제로 칸을 고르는 순간에 빠져나간다 — 켜두고 취소해도 손해가 없다.
  const confirmHintWithCoins = useCallback(() => {
    setHintPrompt(null);
    setHintMode(true);
  }, []);

  // ── 모드 선택 화면 ────────────────────────────────────────────────────────
  // 다른 게임(스도쿠 등)의 모드 선택과 같은 공통 껍데기를 쓴다.
  // landing-bg + .mode-select-page / .mode-header / .mode-grid

  if (screen === 'mode') {
    return (
      <div className="mode-select-page">
        <header className="mode-header">
          <button className="back-btn" onClick={() => navigate('/')}>
            <ChevronLeft size={24} />
          </button>
          <h1>크로썸</h1>
        </header>

        {error && <div className="cm-error">{error}</div>}

        <div className="mode-grid">
          {/* 스테이지 모드 */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
            <img
              src="/images/crossum/stage.webp"
              alt="스테이지 모드"
              className="animate-fade-in"
              style={modeBtnStyle('0.1s')}
              onClick={() => runStage(stageProgress)}
              onMouseEnter={hoverOn}
              onMouseLeave={hoverOff}
            />
            <span style={{ fontSize: '0.88rem', color: '#fda085', fontWeight: 700 }}>
              {stageProgress > 1
                ? `Level ${stageProgress}/${TOTAL_STAGES} 이어하기`
                : `Level 1/${TOTAL_STAGES} 시작하기`}
            </span>
            {totalStars > 0 && (
              <span style={{ fontSize: '0.82rem', color: '#f5b301', fontWeight: 700 }}>★ {totalStars}</span>
            )}
          </div>

        </div>

        <details className="cm-about" onToggle={e => setAboutOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>
            <span className={`cm-about-arrow ${aboutOpen ? 'cm-about-arrow-open' : ''}`}>▶</span>
            크로썸 게임이란?
          </summary>
          <div className="cm-about-body">
            <p className="cm-about-lead">
              크로썸은 십자말풀이처럼 <strong>가로·세로로 얽힌 수식</strong>의 빈칸을 숫자 타일로 채우는 계산 퍼즐이에요.
              어려운 암산이 필요한 게임이 아니라, <strong>어느 칸부터 풀 수 있는지 찾아내는 것</strong>이 핵심입니다.
              스테이지가 올라갈수록 격자가 넓어지고 곱셈·나눗셈이 차례로 등장해요.
            </p>
            {RULES.map(rule => (
              <div key={rule.label} className="cm-rule-card">
                <div className="cm-rule-visual">{rule.visual}</div>
                <div>
                  <div className="cm-rule-label">{rule.label}</div>
                  <div className="cm-rule-title">{rule.title}</div>
                  <div className="cm-rule-desc">{rule.desc}</div>
                </div>
              </div>
            ))}
            <p className="cm-about-tip">
              💡 <strong>숫자 없이 부호만 있는 줄</strong>은 어느 스테이지에서나 나옵니다. 그 줄만 봐서는 풀 수 없고,
              교차하는 다른 식으로 한 칸씩 확정해 나가야 해요. 25스테이지마다 오는 관문에서는 이런 줄이 특히 많이 나옵니다.
            </p>
          </div>
        </details>

        {isDev && (
          <div className="cm-devbox">
            <h4>테스트용 스테이지 바로가기</h4>
            <div className="cm-devbox-row">
              <input
                type="number"
                value={testStage}
                onChange={e => setTestStage(e.target.value)}
                placeholder="번호"
                min={1}
                max={TOTAL_STAGES}
              />
              <button
                onClick={() => {
                  const n = parseInt(testStage, 10);
                  if (n >= 1 && n <= TOTAL_STAGES) runStage(n);
                }}
              >
                플레이
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── 생성 중 화면 ──────────────────────────────────────────────────────────

  if (screen === 'generating' || !level) {
    const cfg = difficulty ? DIFFICULTY_CONFIGS[difficulty] : null;
    return (
      <div className={`cm-page ${theme.cssClass}`}>
        <div className="cm-generating">
          <div className="cm-spinner" style={cfg ? ({ borderTopColor: cfg.color } as React.CSSProperties) : undefined} />
          <p>{stage !== null ? `스테이지 ${stage} 불러오는 중…` : '불러오는 중…'}</p>
        </div>
      </div>
    );
  }

  // ── 플레이 화면 ───────────────────────────────────────────────────────────

  const cfg = difficulty ? DIFFICULTY_CONFIGS[difficulty] : null;

  // 측정한 영역의 가로·세로 중 더 빡빡한 쪽에 맞춰 한 칸 크기를 정한다 → 항상 통째로 들어간다.
  const measured = boardBox.w > 0 && boardBox.h > 0;
  const fitCellPx = measured
    ? Math.max(
        MIN_CELL_PX,
        Math.min(
          MAX_CELL_PX,
          Math.floor((boardBox.w - (level.cols - 1)) / level.cols),
          Math.floor((boardBox.h - (level.rows - 1)) / level.rows)
        )
      )
    : 0;
  const cellPx = fitCellPx;
  const fontPx = Math.max(11, Math.floor(cellPx * 0.46));

  return (
    <div className={`cm-page ${theme.cssClass}`}>
      <header className="cm-topbar">
        <div className="cm-topbar-side">
          <button
            className="cm-icon-btn"
            onClick={() => setScreen('mode')}
            aria-label="모드 선택으로"
          >
            <ChevronLeft size={20} />
          </button>
        </div>

        <span className="cm-topbar-title">
          {stage !== null ? `스테이지 ${stage}` : 'Crossum'}
          <span className="cm-stars-live" aria-label={`별 ${stars}개`}>
            {[1, 2, 3].map(i => (
              <span key={i} className={i <= stars ? 'cm-star-on' : 'cm-star-off'}>★</span>
            ))}
          </span>
        </span>

        <div className="cm-topbar-side cm-topbar-side-right">
          <button
            className="cm-icon-btn"
            onClick={() => setShowThemes(true)}
            aria-label="테마"
            title="테마"
          >
            <Palette size={18} />
          </button>
          <button
            className="cm-icon-btn"
            onClick={() => setShowSettings(true)}
            aria-label="설정"
            title="설정"
          >
            <Settings size={18} />
          </button>
        </div>
      </header>

      {stage !== null && isOperatorMilestone(stage) && (
        <div className="cm-variant-banner">기호 관문 · 빈 기호 칸에 + − × ÷ 타일을 넣으세요</div>
      )}
      {stage !== null && isFogMilestone(stage) && (
        <div className="cm-variant-banner">안개 관문 · 식을 완성하면 안개가 걷혀요</div>
      )}

      <section className="cm-board-panel">
        <div
          className="cm-board-viewport"
          ref={boardViewportRef}
          onWheel={handleBoardWheel}
          onPointerDown={handleBoardPointerDown}
          onPointerMove={handleBoardPointerMove}
          onPointerUp={handleBoardPointerUp}
          onPointerCancel={handleBoardPointerUp}
        >
          <div
            className={`cm-board-scroll ${zoomed ? 'cm-board-scroll-zoomed' : ''}`}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          >
          {measured && (
          <div
            className="cm-board"
            style={{
              gridTemplateColumns: `repeat(${level.cols}, ${cellPx}px)`,
              gridTemplateRows: `repeat(${level.rows}, ${cellPx}px)`,
              fontSize: `${fontPx}px`,
            }}
          >
            {Array.from({ length: level.rows * level.cols }, (_, idx) => {
              const r = Math.floor(idx / level.cols);
              const c = idx % level.cols;
              const key = `${r},${c}`;
              const cell = cellMap.get(key);
              if (!cell) return <div key={idx} className="cm-cell cm-cell-empty" />;
              // 안개 속 칸 — 무엇이 있는지 보이지 않고 놓을 수도 없다 (data-cell 이 없어 드롭 대상도 아님)
              if (cell.fog && !revealed.has(key)) return <div key={idx} className="cm-cell cm-cell-fog" aria-label="안개" />;

              // 방금 놓은 칸과 그 이웃에 반응을 준다. 놓인 칸만 움직이면 밋밋하다.
              const fxCls = [
                unfogged.has(key) ? 'cm-cell-unfog' : '',
                lastPlaced === key ? 'cm-cell-pop' : '',
                lastPlaced && nudgeClass(lastPlaced, key),
                flash[key] !== undefined ? 'cm-cell-flash' : '',
              ].filter(Boolean).join(' ');
              const fxStyle = flash[key] !== undefined
                ? ({ '--cm-flash-delay': `${flash[key]}ms` } as React.CSSProperties)
                : undefined;

              // 완성된 줄은 빨강(틀림)이 녹색(맞음)보다 우선한다 — 가로·세로에 동시에 속할 수 있다
              const lineCls = cellState.broken.has(key)
                ? 'cm-cell-broken'
                : cellState.solved.has(key)
                  ? 'cm-cell-solved'
                  : '';

              if (cell.type === 'op' && !cell.isBlank) {
                return <div key={idx} className={`cm-cell cm-cell-op ${lineCls} ${fxCls}`} style={fxStyle}>{cell.operator}</div>;
              }
              if (cell.type === 'eq') {
                return <div key={idx} className={`cm-cell cm-cell-eq ${lineCls} ${fxCls}`} style={fxStyle}>=</div>;
              }
              if (cell.type === 'num' && !cell.isBlank) {
                return (
                  <div key={idx} className={`cm-cell cm-cell-given ${lineCls} ${fxCls} ${digitClass(cell.value!)}`} style={fxStyle}>
                    {cell.value}
                  </div>
                );
              }
              const placed = placements[key];
              const filled = placed !== undefined;
              // 아직 줄이 완성되지 않았으면 맞고 틀림을 판정하지 않고 '놓인 상태'로만 보여준다
              const cls = filled
                ? lineCls || 'cm-cell-placed'
                : `cm-cell-slot ${hintMode ? 'cm-cell-hintable' : ''} ${selectedCellKey === key ? 'cm-cell-picked' : ''} ${drag?.overKey === key ? 'cm-cell-dropover' : ''}`;
              return (
                <div
                  key={idx}
                  data-cell={key}
                  className={`cm-cell cm-cell-blank ${cell.type === 'op' ? 'cm-cell-opslot' : ''} ${cls} ${fxCls} ${filled ? digitClass(placed.value) : ''}`}
                  style={fxStyle}
                  onClick={() => handleCellClick(key)}
                >
                  {filled ? placed.value : ''}
                  {lastPlaced === key && <span className="cm-impact-ring" aria-hidden="true" />}
                </div>
              );
            })}
          </div>
          )}
          </div>
        </div>

        {isWinner && (
          <div className="cm-clear-overlay">
            <div className="cm-clear-card">
              <div className="cm-clear-stars" aria-label={`별 ${stars}개`}>
                {[1, 2, 3].map(i => (
                  <span
                    key={i}
                    className={i <= stars ? 'cm-star-on' : 'cm-star-off'}
                    style={{ '--cm-star-delay': `${i * 140}ms` } as React.CSSProperties}
                  >★</span>
                ))}
              </div>
              <h2>{stars === 3 ? '완벽해요!' : '클리어!'}</h2>
              <p>스테이지 {stage} · Lv.{cfg?.level} {cfg?.label}</p>

              {trapCount > 0 && (
                <p className="cm-clear-trap">남은 {trapCount}장은 함정 타일이었어요</p>
              )}

              <div className="cm-reward-row">
                <span className="cm-reward cm-reward-coin">🪙 +{STAGE_CLEAR_COIN}</span>
                <span className="cm-reward cm-reward-power">⚡ 퍼즐력 +{STAGE_CLEAR_PUZZLE_POWER}</span>
              </div>

              <div className="cm-clear-btns">
                <button className="cm-btn-home" onClick={() => setScreen('mode')} aria-label="홈으로">
                  <House size={22} />
                </button>
                <button
                  className="cm-btn-primary"
                  onClick={() => stage !== null && goNextStage(stage + 1)}
                  disabled={stage === null || stage >= TOTAL_STAGES}
                >
                  다음 스테이지 <ArrowRight size={20} />
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="cm-pool-panel">
        {/*
          함정 타일이 있다는 걸 플레이 화면에서 늘 보여준다. 안내가 없으면 클리어 순간 풀에 타일이
          남아 있는 걸 보고 "다 풀지도 않았는데 넘어갔다"고 느낀다 (실제 문의가 있었다).
        */}
        {trapCount > 0 && (
          <div className="cm-pool-note">
            함정 타일 <strong>{trapCount}장</strong> 포함 · 모두 쓰지 않아도 돼요
          </div>
        )}
        {/* 보드에 놓인 타일도 빈 자리로 남겨둔다 — 풀 높이가 변하지 않으므로 보드 크기가 흔들리지 않는다 */}
        <div className="cm-pool" style={{ gridTemplateColumns: `repeat(${poolCols(poolOrder.length)}, minmax(0, 1fr))` }}>
          {poolOrder.map(tile => {
            if (placedIds.has(tile.id)) return <span key={tile.id} className="cm-tile-hole" aria-hidden="true" />;
            return (
              <button
                key={tile.id}
                className={`cm-tile ${isOpTile(tile) ? 'cm-tile-op' : ''} ${isWinner ? 'cm-tile-trap' : ''} ${digitClass(tile.value)} ${selectedTileId === tile.id ? 'cm-tile-selected' : ''} ${drag?.tile.id === tile.id ? 'cm-tile-dragging' : ''}`}
                onPointerDown={e => handleTilePointerDown(e, tile)}
                onPointerMove={handleTilePointerMove}
                onPointerUp={handleTilePointerUp}
                onPointerCancel={() => { dragStartRef.current = null; setDrag(null); }}
                onClick={e => { if (e.detail === 0) handleTileClick(tile); }}
              >
                {tile.value}
              </button>
            );
          })}
        </div>
      </section>

      <nav className="cm-actionbar">
        <button className="cm-action-btn" onClick={handleUndo} disabled={history.length === 0}>
          <Undo2 size={22} />
          <span>되돌리기</span>
        </button>
        <button
          className={`cm-action-btn ${zoomed ? 'cm-action-btn-on' : ''}`}
          onClick={() => setView(v => (v.scale > 1 ? { scale: 1, x: 0, y: 0 } : zoomAt(v, BUTTON_SCALE, boardBox.w / 2, boardBox.h / 2, boardBox)))}
        >
          <ZoomIn size={22} />
          <span>{zoomed ? '축소' : '확대'}</span>
        </button>
        <button
          className={`cm-action-btn cm-action-btn-accent ${hintMode ? 'cm-action-btn-on' : ''}`}
          onClick={handleHint}
          disabled={remainingBlanks === 0}
        >
          <Lightbulb size={22} />
          <span>{hintMode ? '취소' : '힌트'}</span>
        </button>
        {hintMode && <span className="cm-hint-guide">채울 칸을 고르세요</span>}
      </nav>

      {drag && (
        <div className={`cm-drag-ghost ${isOpTile(drag.tile) ? 'cm-tile-op' : ''} ${digitClass(drag.tile.value)}`} style={{ left: drag.x, top: drag.y }}>
          {drag.tile.value}
        </div>
      )}

      {showSettings && (
        <div className="cm-modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="cm-modal cm-settings" onClick={e => e.stopPropagation()}>
            <button className="cm-settings-close" onClick={() => setShowSettings(false)} aria-label="닫기">
              <X size={20} />
            </button>
            <h3>설정</h3>

            <div className="cm-vol-row">
              <span className="cm-vol-icon"><Music size={18} /></span>
              <span className="cm-vol-name">배경음</span>
              <span className="cm-vol-value">{Math.round(bgmVol * 100)}%</span>
            </div>
            <input
              className="cm-vol-slider"
              type="range" min={0} max={1} step={0.05}
              value={bgmVol}
              onChange={e => {
                const v = parseFloat(e.target.value);
                setBgmVol(v);
                setBgmVolume(v);
              }}
            />

            <div className="cm-vol-row">
              <span className="cm-vol-icon"><Volume2 size={18} /></span>
              <span className="cm-vol-name">효과음</span>
              <span className="cm-vol-value">{Math.round(sfxVol * 100)}%</span>
            </div>
            <input
              className="cm-vol-slider"
              type="range" min={0} max={1} step={0.05}
              value={sfxVol}
              onChange={e => {
                const v = parseFloat(e.target.value);
                setSfxVol(v);
                setSfxVolume(v);
                // 움직이는 즉시 크기를 귀로 확인할 수 있게 한 번 들려준다
                if (v > 0) playSfx('insert');
              }}
            />
          </div>
        </div>
      )}

      {showThemes && (
        <CrossumThemeModal
          themeId={themeId}
          coins={coins}
          hasUnlocked={hasUnlocked}
          selectTheme={selectTheme}
          unlockTheme={unlockTheme}
          onClose={() => setShowThemes(false)}
        />
      )}

      {hintPrompt && (
        <div className="cm-modal-backdrop" onClick={() => !adWatching && setHintPrompt(null)}>
          <div className="cm-modal" onClick={e => e.stopPropagation()}>
            {hintPrompt === 'confirm' && (
              <>
                <h3>힌트 사용</h3>
                <p>코인 {HINT_COST}개를 사용해 빈칸 하나를 채웁니다.</p>
                <p className="cm-modal-sub">보유 코인 {coins}개</p>
                <div className="cm-modal-btns">
                  <button className="cm-btn-secondary" onClick={() => setHintPrompt(null)}>취소</button>
                  <button className="cm-btn-primary" onClick={confirmHintWithCoins}>사용</button>
                </div>
              </>
            )}

            {hintPrompt === 'ad' && (
              <>
                <h3>코인 부족</h3>
                <p>{isAdFree()
                  ? i18n.t('common:adFree.claimDesc')
                  : `광고를 시청하고 코인 ${HINT_COST}개를 획득해 바로 사용하시겠습니까?`}</p>
                <p className="cm-modal-sub">보유 코인 {coins}개 · 필요 {HINT_COST}개</p>
                <div className="cm-modal-btns">
                  <button className="cm-btn-secondary" onClick={() => setHintPrompt(null)} disabled={adWatching}>
                    취소
                  </button>
                  <button
                    className="cm-btn-primary"
                    disabled={adWatching}
                    onClick={() =>
                      pendingShowAd
                        ? pendingShowAd()
                        : handleWatchAd(() => { setAdHintCredit(true); setHintMode(true); })
                    }
                  >
                    {adWatching ? '로딩…' : isAdFree() ? i18n.t('common:adFree.claim') : '광고 시청'}
                  </button>
                </div>
              </>
            )}

            {hintPrompt === 'insufficient' && (
              <>
                <h3>코인이 부족해요</h3>
                <p>{isAdFree() ? i18n.t('common:adFree.used') : '이번 판에서는 광고를 이미 시청했습니다.'}</p>
                <p className="cm-modal-sub">보유 코인 {coins}개 · 필요 {HINT_COST}개</p>
                <div className="cm-modal-btns">
                  <button className="cm-btn-primary" onClick={() => setHintPrompt(null)}>확인</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

    </div>
  );
};

export default CrossMathGame;
