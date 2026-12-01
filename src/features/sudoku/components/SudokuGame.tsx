import React, { useEffect, useState, useRef } from 'react';
import confetti from 'canvas-confetti';
import { useNavigate, useLocation } from 'react-router-dom';
import { useGame } from '../context/SudokuContext';
import Board from './Board';
import Controls from './Controls';
import BeginnerTutorialModal from './BeginnerTutorialModal';
import type { Difficulty } from '../../../engine/generator';
import { Play, Pause, ChevronLeft, ArrowRight, Trophy, Heart, House, Palette } from 'lucide-react';
import { useSudokuTheme, ALL_THEME_CLASSES } from '../context/SudokuThemeContext';
import SudokuThemeModal from './SudokuThemeModal';
import '../styles/themes-extra.css';
import { auth, logEvent } from '../../../firebase';
import { getUserProfile, saveRecord, updateProfileInfo } from '../../../services/rankingService';
import { useCoins } from '../../../context/CoinContext';
import { HINT_COST } from './Controls';
import { useSudokuProgress } from '../../../context/SudokuProgressContext';
import { useDailyPuzzle, DAILY_REWARD_COIN, DAILY_REWARD_PUZZLE_POWER } from '../../../context/DailyPuzzleContext';
import { getDailyPuzzle, todayKey } from '../../daily/data/loader';
import DailyPushPrompt from '../../daily/components/DailyPushPrompt';
import { challengeTitle } from '../../../common/utils/localizedData';
import { CalendarDays } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import i18n from '../../../i18n';
import { localeHref } from '../../../i18n/locale';

const SudokuGame: React.FC = () => {
    const { t } = useTranslation('sudoku');
    const { t: tc } = useTranslation('common');
    const { state, dispatch } = useGame();
    const navigate = useNavigate();
    const location = useLocation();
    const { addCoins, coins } = useCoins();
    const { stageProgress, saveBeginnerProgress, bigProgress } = useSudokuProgress();
    const { clearDaily, clearedDates, unlockedDates, monthReward, clearMonthReward } = useDailyPuzzle();
    const hasAwardedCoins = useRef(false);
    const { activeTheme, previewThemeId, previewEndsAt, stopPreview } = useSudokuTheme();
    const [showThemeModal, setShowThemeModal] = useState(false);

    useEffect(() => {
        ALL_THEME_CLASSES.forEach(cls => document.documentElement.classList.remove(cls));
        if (activeTheme.cssClass) document.documentElement.classList.add(activeTheme.cssClass);
        return () => {
            ALL_THEME_CLASSES.forEach(cls => document.documentElement.classList.remove(cls));
        };
    }, [activeTheme.cssClass]);

    // 게임 화면을 떠나면 미리 써보기도 끝낸다
    useEffect(() => () => stopPreview(), [stopPreview]);

    // 미리 써보기 남은 시간(초)
    const [previewLeft, setPreviewLeft] = useState(0);
    useEffect(() => {
        if (!previewEndsAt) return;
        const tick = () => setPreviewLeft(Math.max(0, Math.ceil((previewEndsAt - Date.now()) / 1000)));
        tick();
        const id = setInterval(tick, 250);
        return () => clearInterval(id);
    }, [previewEndsAt]);

    // ── 전설 테마 클리어 연출: 결과 창을 잠깐 미루고 그 사이에 테마 전용 연출을 보여 준다 ──
    const LEGEND_FX_MS = 2200;
    const isLegendary = activeTheme.grade === 'legendary';
    const [clearFxDone, setClearFxDone] = useState(true);
    const boardDone = state.isWinner
        && state.animatingRows.length === 0
        && state.animatingCols.length === 0
        && state.animatingSectors.length === 0;
    useEffect(() => {
        if (!state.isWinner) { setClearFxDone(true); document.documentElement.classList.remove('sd-clear'); }
    }, [state.isWinner]);
    const clearFxTimer = useRef<number | null>(null);
    useEffect(() => () => {
        document.documentElement.classList.remove('sd-clear');
        if (clearFxTimer.current) clearTimeout(clearFxTimer.current);
    }, []);

    const handleNextWithAd = (url: string) => {
        if (import.meta.env.DEV || !window.adBreak) { navigate(url); return; }
        window.adBreak({ type: 'next', name: 'level-complete', adBreakDone: () => navigate(url) });
    };

    const [showBeginnerTutorial, setShowBeginnerTutorial] = useState(false);
    const [tutorialBoardSize, setTutorialBoardSize] = useState<6 | 9>(6);

    useEffect(() => {
        if (!location.pathname.includes('/beginner')) return;
        const level = parseInt(new URLSearchParams(location.search).get('level') || '0', 10);
        if (level === 1 && (import.meta.env.DEV || !localStorage.getItem('beginner_tutorial_6x6_shown'))) {
            setTutorialBoardSize(6);
            setShowBeginnerTutorial(true);
        } else if (level === 3 && (import.meta.env.DEV || !localStorage.getItem('beginner_tutorial_9x9_shown'))) {
            setTutorialBoardSize(9);
            setShowBeginnerTutorial(true);
        }
    }, [location.pathname, location.search]);

    // Ranking State
    const [inputNickname, setInputNickname] = useState('');
    const [isNewRecord, setIsNewRecord] = useState(false);
    const hasSavedRecord = useRef(false);
    const hasPlayedConfetti = useRef(false);

    useEffect(() => {
        // Reset saved record flag when game starts/restarts
        if (!state.isWinner) {
            hasSavedRecord.current = false;
            hasAwardedCoins.current = false;
            hasPlayedConfetti.current = false;
            setIsNewRecord(false);
        }
    }, [state.isWinner]);

    useEffect(() => {
        const modalVisible = state.isWinner
            && state.animatingRows.length === 0
            && state.animatingCols.length === 0
            && state.animatingSectors.length === 0;
        if (!modalVisible || hasPlayedConfetti.current) return;
        hasPlayedConfetti.current = true;

        if (isLegendary) {
            setClearFxDone(false);
            document.documentElement.classList.add('sd-clear');
            if (activeTheme.id === 'gold') {
                // 판이 금괴로 굳는 동안 양쪽 아래에서 금화가 솟구친다
                const coin = confetti.shapeFromText({ text: '🪙', scalar: 2.2 });
                const shot = (x: number, angle: number) => confetti({
                    particleCount: 26, angle, spread: 50, origin: { x, y: 1 }, startVelocity: 62, gravity: 1.4,
                    shapes: [coin], scalar: 2.2, ticks: 240, flat: true,
                });
                setTimeout(() => { shot(0.08, 65); shot(0.92, 115); }, 500);
                setTimeout(() => { shot(0.2, 75); shot(0.8, 105); }, 950);
                setTimeout(() => confetti({ particleCount: 90, spread: 120, origin: { x: 0.5, y: 0.35 }, colors: ['#f5c542', '#ffe9a8', '#d4ad3b', '#fff6d8'], scalar: 0.8, gravity: 0.6, ticks: 260, shapes: ['circle'] }), 1400);
            } else {
                // 새벽: 해가 완전히 떠오르고(햇살은 CSS), 따뜻한 빛 알갱이가 천천히 내려앉는다
                setTimeout(() => confetti({ particleCount: 70, spread: 160, origin: { x: 0.5, y: 0.3 }, colors: ['#fff1dc', '#ffd889', '#ffb38a'], scalar: 0.7, gravity: 0.35, drift: 0.2, ticks: 320, shapes: ['circle'] }), 900);
            }
            // 의존값이 바뀌어도 취소되지 않게 ref 로 들고 간다(취소되면 결과 창이 영영 안 뜸)
            clearFxTimer.current = window.setTimeout(() => setClearFxDone(true), LEGEND_FX_MS);
            return;
        }

        const colors = ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#f9a825', '#ab47bc'];
        confetti({ particleCount: 220, spread: 100, origin: { x: 0.5, y: 0.05 }, colors, gravity: 2.0, scalar: 1.1, startVelocity: 45 });
    }, [state.isWinner, state.animatingRows.length, state.animatingCols.length, state.animatingSectors.length]);

    useEffect(() => {
        if (state.isWinner && !hasAwardedCoins.current) {
            hasAwardedCoins.current = true;
            const clearMode = { TimeAttack: 'time_attack', Stage: 'stage', Beginner: 'beginner', BigSize: 'big_size', Daily: 'daily' }[state.gameMode];
            logEvent('stage_clear', { game: 'sudoku', mode: clearMode, level: state.currentLevel ?? 0, difficulty: state.difficulty });
            // 오늘의 퍼즐은 보상 체계가 따로다(코인 100 + 퍼즐력 10).
            // 일반 클리어 보상과 겹쳐 주지 않는다.
            if (state.gameMode === 'Daily') {
                clearMonthReward();
                if (state.currentDate) clearDaily(state.currentDate);
            } else if (state.gameMode !== 'TimeAttack') {
                addCoins(10);
                if (auth.currentUser) {
                    import('../../../services/rankingService').then(m => m.incrementPuzzlePower(auth.currentUser!.uid)).catch(console.error);
                }
            }
            if (state.gameMode === 'Beginner' && state.currentLevel !== null) {
                saveBeginnerProgress(state.currentLevel);
                if (state.currentLevel === 5) {
                    localStorage.setItem('beginner_all_cleared', '1');
                }
            }
            if (state.gameMode === 'BigSize' && state.currentLevel !== null) {
                if (state.currentLevel === 200) {
                    localStorage.setItem('big_all_cleared', '1');
                }
            }
        }
    }, [state.isWinner, addCoins, state.gameMode, state.currentDate, clearDaily, clearMonthReward]);

    useEffect(() => {
        const unsubscribe = auth.onAuthStateChanged(async (user) => {
            if (user) {
                try {
                    const profile = await getUserProfile(user.uid);
                    setInputNickname(profile.nickname);
                } catch (error) {
                    console.error("Failed to fetch user profile:", error);
                }
            }
        });
        return () => unsubscribe();
    }, [state.gameMode, state.difficulty]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Ignore if active element is an input (like nickname field)
            if (document.activeElement instanceof HTMLInputElement ||
                document.activeElement instanceof HTMLTextAreaElement) {
                return;
            }

            if (state.isPaused || state.isGameOver || state.isWinner) return;

            const { selectedCell } = state;

            // Number keys (1-9)
            if (e.key >= '1' && e.key <= '9' && selectedCell) {
                const num = parseInt(e.key);
                if (state.isNoteMode) {
                    dispatch({ type: 'TOGGLE_NOTE', row: selectedCell.row, col: selectedCell.col, value: num });
                } else {
                    dispatch({ type: 'SET_CELL', row: selectedCell.row, col: selectedCell.col, value: num });
                }
                return;
            }

            // Erasure (Backspace or Delete)
            if ((e.key === 'Backspace' || e.key === 'Delete') && selectedCell) {
                dispatch({ type: 'SET_CELL', row: selectedCell.row, col: selectedCell.col, value: null });
                return;
            }

            // Navigation (Arrow Keys)
            if (e.key.startsWith('Arrow')) {
                e.preventDefault(); // Prevent scrolling
                let { row, col } = selectedCell || { row: 0, col: 0 };

                if (!selectedCell) {
                    dispatch({ type: 'SELECT_CELL', row: 0, col: 0 });
                    return;
                }

                const maxIdx = state.boardSize - 1;
                switch (e.key) {
                    case 'ArrowUp': row = Math.max(0, row - 1); break;
                    case 'ArrowDown': row = Math.min(maxIdx, row + 1); break;
                    case 'ArrowLeft': col = Math.max(0, col - 1); break;
                    case 'ArrowRight': col = Math.min(maxIdx, col + 1); break;
                }
                dispatch({ type: 'SELECT_CELL', row, col });
                return;
            }

            // Specialized Shortcuts
            const key = e.key.toLowerCase();
            if (key === 'n') {
                dispatch({ type: 'TOGGLE_NOTE_MODE' });
            } else if (key === 'u') {
                dispatch({ type: 'UNDO' });
            } else if (key === 'h' && state.gameMode !== 'Daily') {
                // 예전에는 여기서 바로 무작위 힌트를 줬는데 코인을 안 받았다.
                // 지금은 모드만 켜고, 코인은 칸을 고를 때 빠진다.
                if (state.hintMode) {
                    dispatch({ type: 'SET_HINT_MODE', on: false });
                } else if (state.hintCredit || coins >= HINT_COST) {
                    dispatch({ type: 'SET_HINT_MODE', on: true });
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [state.selectedCell, state.isNoteMode, state.isPaused, state.isGameOver, state.isWinner, state.gameMode, state.hintMode, state.hintCredit, coins, dispatch]);

    useEffect(() => {
        const handleWin = async () => {
            if (state.isWinner && state.gameMode === 'TimeAttack' && auth.currentUser && !hasSavedRecord.current) {
                hasSavedRecord.current = true;
                const result = await saveRecord(auth.currentUser.uid, state.difficulty, state.timer);
                setIsNewRecord(result.isNewRecord);
            }
        };
        handleWin();
    }, [state.isWinner, state.gameMode, state.difficulty, state.timer]);

    // 오늘의 퍼즐: 월별 청크를 비동기로 읽어 온 뒤 보드를 세운다.
    useEffect(() => {
        if (!location.pathname.startsWith('/daily')) return;
        const date = new URLSearchParams(location.search).get('date') || todayKey();
        if (state.gameMode === 'Daily' && state.currentDate === date) return;

        // 오늘 문제, 이미 푼 문제, 코인으로 해제한 문제만 연다. (개발 중에는 앞으로 올 날짜도 허용)
        const allowed = (import.meta.env.DEV && date >= todayKey()) || date === todayKey() || clearedDates.has(date) || unlockedDates.has(date);
        if (!allowed) {
            navigate('/daily', { replace: true });
            return;
        }

        let cancelled = false;
        getDailyPuzzle(date).then(puzzle => {
            if (cancelled) return;
            // 스도쿠가 아닌 달(워드스택·크라운 퀘스트)의 문제는 여기서 열지 않는다
            if (!puzzle || (puzzle.game !== undefined && puzzle.game !== 'sudoku')) {
                navigate('/daily', { replace: true });
                return;
            }
            dispatch({
                type: 'START_DAILY',
                date,
                board: puzzle.board.map(r => [...r]),
                solution: puzzle.solution.map(r => [...r]),
                difficulty: puzzle.difficulty,
            });
        });
        return () => { cancelled = true; };
    }, [location.pathname, location.search, state.gameMode, state.currentDate, clearedDates, unlockedDates, dispatch, navigate]);

    useEffect(() => {
        if (location.pathname.startsWith('/daily')) return;
        const params = new URLSearchParams(location.search);
        const mode = params.get('mode');
        const levelStr = params.get('level');
        const level = levelStr ? parseInt(levelStr) : null;

        // Fallback initialization: only run if the board is completely empty (e.g., direct URL access or refresh)
        const isGameEmpty = state.solution[0][0] === null;

        // Beginner mode (from /sudoku/beginner?level=N)
        if (location.pathname.includes('/beginner') && level !== null) {
            if (level !== state.currentLevel || state.gameMode !== 'Beginner') {
                dispatch({ type: 'START_BEGINNER', level });
            }
            return;
        }

        // Big Size mode (from /sudoku/big?level=N)
        if (location.pathname.includes('/big') && level !== null) {
            if (level !== state.currentLevel || state.gameMode !== 'BigSize') {
                if (level > bigProgress) {
                    alert(i18n.t('sudoku:game.levelLocked', { level: bigProgress }));
                    navigate('/sudoku/big?level=' + bigProgress, { replace: true });
                    return;
                }
                dispatch({ type: 'START_BIG', level });
            }
            return;
        }

        if (mode === 'stage' && level !== null && level !== state.currentLevel) {
            // Progression Guard: Prevent skipping levels via URL
            if (level > stageProgress) {
                alert(i18n.t('sudoku:game.levelLocked', { level: stageProgress }));
                navigate('/sudoku/stage?mode=stage&level=' + stageProgress, { replace: true });
                return;
            }

            dispatch({ type: 'START_STAGE', level });
            return;
        }

        if (isGameEmpty) {
            if (mode === 'stage' && level !== null) {
                // Progression Guard for initial load as well
                if (level > stageProgress) {
                    alert(i18n.t('sudoku:game.levelLocked', { level: stageProgress }));
                    navigate('/sudoku/stage?mode=stage&level=' + stageProgress, { replace: true });
                    return;
                }
                dispatch({ type: 'START_STAGE', level });
            } else if (!location.pathname.includes('/beginner') && !location.pathname.includes('/big')) {
                const diffParam = params.get('difficulty') as Difficulty || 'Easy';
                dispatch({ type: 'START_GAME', difficulty: diffParam });
            }
        }
    }, [dispatch, location.pathname, location.search, state.solution]);

    const formatTime = (seconds: number) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    const handleDifficultyChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const newDifficulty = e.target.value as Difficulty;
        navigate(`/sudoku/time-attack/play?difficulty=${newDifficulty}`);
    };

    const handleBack = () => {
        if (state.gameMode === 'Daily') {
            navigate('/daily');
        } else if (state.gameMode === 'TimeAttack') {
            navigate('/sudoku/time-attack');
        } else {
            navigate('/sudoku');
        }
    };

    const isBigSize = state.gameMode === 'BigSize';


    const handleNicknameUpdate = async () => {
        if (auth.currentUser && inputNickname.trim()) {
            await updateProfileInfo(auth.currentUser.uid, { nickname: inputNickname });
            alert(t('game.nicknameChanged'));
        }
    };

    return (
        <div className="sudoku-container">
            <header className="game-header">
                {/* Nav bar */}
                <div className="game-nav">
                    <div className="game-nav-left">
                        <button className="nav-icon-btn" onClick={handleBack}>
                            <ChevronLeft size={22} />
                        </button>
                        {/* <div className="nav-icon-btn" style={{ color: '#f4c430' }}>
                            <Trophy size={20} />
                        </div> */}
                    </div>
                    <div className="game-nav-right">
                        <button className="nav-icon-btn" onClick={() => setShowThemeModal(true)} title={t('game.changeTheme')}>
                            <Palette size={18} />
                        </button>
                    </div>
                </div>
                {/* Info bar */}
                <div className="game-info-bar">
                    <div className="info-left">
                        {state.gameMode === 'Daily' ? (
                            <div className="level-badge">
                                <CalendarDays size={13} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
                                {state.currentDate && t('game.dailyDate', { month: Number(state.currentDate.slice(5, 7)), day: Number(state.currentDate.slice(8)) })}
                            </div>
                        ) : (state.gameMode === 'Stage' || state.gameMode === 'Beginner' || state.gameMode === 'BigSize') ? (
                            <div className="level-badge">
                                {state.gameMode === 'Beginner' ? t('game.beginnerLevel', { level: state.currentLevel }) : `Level ${state.currentLevel}`}
                                {state.gameMode === 'Beginner' && state.boardSize === 6 && (
                                    <span style={{ fontSize: '0.65rem', marginLeft: '4px', opacity: 0.8 }}>6×6</span>
                                )}
                                {state.gameMode === 'BigSize' && (
                                    <span style={{ fontSize: '0.65rem', marginLeft: '4px', opacity: 0.8 }}>16×16</span>
                                )}
                            </div>
                        ) : (
                            <select className="difficulty-select" value={state.difficulty} onChange={handleDifficultyChange}>
                                <option value="Easy">{tc('difficulty.easy')}</option>
                                <option value="Medium">{tc('difficulty.medium')}</option>
                                <option value="Hard">{tc('difficulty.hard')}</option>
                                <option value="Expert">{tc('difficulty.expert')}</option>
                                <option value="Master">{tc('difficulty.master')}</option>
                            </select>
                        )}
                    </div>
                    <div className="info-center">
                        <div className="mistake-icons">
                            {[0, 1, 2].map(i => (
                                <Heart key={i} size={18} className={i < state.mistakes ? 'mistake-icon used' : 'mistake-icon'} fill={i < state.mistakes ? 'none' : 'currentColor'} />
                            ))}
                        </div>
                    </div>
                    <div className="info-right">
                        <span className="header-value">{formatTime(state.timer)}</span>
                        <button className="pause-btn" onClick={() => dispatch({ type: 'TOGGLE_PAUSE' })}>
                            {state.isPaused ? <Play size={18} fill="currentColor" /> : <Pause size={18} fill="currentColor" />}
                        </button>
                    </div>
                </div>
            </header>

            {showBeginnerTutorial && (
                <BeginnerTutorialModal
                    boardSize={tutorialBoardSize}
                    onClose={() => {
                        localStorage.setItem(tutorialBoardSize === 6 ? 'beginner_tutorial_6x6_shown' : 'beginner_tutorial_9x9_shown', '1');
                        setShowBeginnerTutorial(false);
                    }}
                />
            )}

            <main style={{ position: 'relative' }}>
                <Board />
                {state.isPaused && (
                    <div className="modal-overlay">
                        <div className="modal-content">
                            <h2>{t('game.paused')}</h2>
                            <button className="primary-btn" onClick={() => dispatch({ type: 'TOGGLE_PAUSE' })}>
                                {t('game.resume')}
                            </button>
                        </div>
                    </div>
                )}
            </main>

            <footer>
                <Controls />
            </footer>

            {state.isGameOver && (
                <div style={{
                    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex',
                    flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 1000
                }}>
                    <div style={{ fontSize: '3.5rem', marginBottom: '0.5rem' }}>💀</div>
                    <h2 style={{ fontSize: '2.2rem', color: '#e74c3c', marginBottom: '0.5rem', fontWeight: 'bold', letterSpacing: '2px' }}>GAME OVER</h2>
                    <div style={{ fontSize: '0.95rem', color: 'rgba(255,255,255,0.6)', marginBottom: '2rem' }}>
                        {t('game.mistakes', { count: state.mistakes })}
                    </div>
                    <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
                        <a
                            href={localeHref(state.gameMode === 'Daily' ? '/daily' : state.gameMode === 'TimeAttack' ? '/sudoku/time-attack' : '/sudoku')}
                            style={{
                                padding: '0.75rem 1.8rem', fontSize: '1rem', borderRadius: '30px',
                                border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.05)',
                                color: 'rgba(255,255,255,0.8)', fontWeight: '600', cursor: 'pointer',
                                textDecoration: 'none', display: 'inline-block'
                            }}
                        >
                            {t('game.back')}
                        </a>
                        <a
                            href={localeHref(state.gameMode === 'Daily'
                                ? `/daily/play?date=${state.currentDate}`
                                : state.gameMode === 'BigSize'
                                ? `/sudoku/big?level=${state.currentLevel}`
                                : state.gameMode === 'Stage'
                                    ? `/sudoku/stage?mode=stage&level=${state.currentLevel}`
                                    : `/sudoku/time-attack/play?difficulty=${state.difficulty}`)}
                            style={{
                                padding: '0.75rem 2.2rem', fontSize: '1rem', borderRadius: '30px',
                                border: 'none', background: 'linear-gradient(135deg, #e74c3c, #c0392b)',
                                color: 'white', fontWeight: 'bold', cursor: 'pointer',
                                boxShadow: '0 4px 15px rgba(231,76,60,0.4)',
                                textDecoration: 'none', display: 'inline-block'
                            }}
                        >
                            {t('game.retry')}
                        </a>
                    </div>
                </div>
            )}

            {previewThemeId && !boardDone && (
                <div className="st-try-banner">
                    <span>{t('themeModal.tryBanner', { name: activeTheme.name, sec: previewLeft })}</span>
                    <button className="buy" onClick={() => setShowThemeModal(true)}>{t('themeModal.tryBuy')}</button>
                    <button className="end" onClick={stopPreview}>{t('themeModal.tryEnd')}</button>
                </div>
            )}

            {boardDone && clearFxDone && (
                <div className="modal-overlay">
                    <div className="modal-content animate-fade-in">
                        {/* Header */}
                        <div className="modal-header">
                            <h2>{state.gameMode === 'Daily' ? t('game.dailyComplete') : t('game.congrats')}</h2>
                        </div>
                        {/* Body */}
                        <div className="modal-body">
                            {isNewRecord && (
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', color: '#fbbf24' }}>
                                    <Trophy size={40} fill="currentColor" />
                                    <span style={{ fontWeight: 700, fontSize: '0.95rem', marginTop: '0.3rem', color: '#fbbf24' }}>{t('game.newRecord')}</span>
                                </div>
                            )}
                            <div style={{ fontSize: '1rem', color: '#94a3b8', fontWeight: 600 }}>
                                {t('game.timeLabel')}<span style={{ color: '#e2e8f0' }}>{formatTime(state.timer)}</span>
                            </div>
                            {state.gameMode === 'Daily' && (
                                <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#fef9e7', border: '1px solid #f4c430', borderRadius: '20px', padding: '0.4rem 0.9rem', fontWeight: 700, color: '#b8860b', fontSize: '0.95rem' }}>
                                        🪙 +{DAILY_REWARD_COIN}
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#eef2ff', border: '1px solid #6366f1', borderRadius: '20px', padding: '0.4rem 0.9rem', fontWeight: 700, color: '#4338ca', fontSize: '0.95rem' }}>
                                        {t('game.puzzlePower', { n: DAILY_REWARD_PUZZLE_POWER })}
                                    </div>
                                </div>
                            )}
                            {state.gameMode === 'Daily' && monthReward && (
                                <div style={{ background: 'linear-gradient(135deg, #fef3c7, #fde68a)', border: '1px solid #f59e0b', borderRadius: 14, padding: '0.6rem 0.9rem', textAlign: 'center', color: '#92400e', fontWeight: 800, fontSize: '0.9rem', lineHeight: 1.5 }}>
                                    {t('game.monthComplete', { title: challengeTitle(monthReward) })}<br />
                                    <span style={{ fontWeight: 700, fontSize: '0.82rem' }}>
                                        🪙 +{monthReward.reward.coin}{monthReward.reward.avatar ? t('game.rewardAvatar') : ''}{monthReward.reward.frame ? t('game.rewardFrame') : ''}{monthReward.reward.cardBack ? t('game.rewardCardBack') : ''}
                                    </span>
                                </div>
                            )}
                            {state.gameMode === 'Daily' && <DailyPushPrompt />}
                            {state.gameMode !== 'TimeAttack' && state.gameMode !== 'Daily' && (
                                <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#fef9e7', border: '1px solid #f4c430', borderRadius: '20px', padding: '0.4rem 0.9rem', fontWeight: 700, color: '#b8860b', fontSize: '0.95rem' }}>
                                        🪙 +10
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#eef2ff', border: '1px solid #6366f1', borderRadius: '20px', padding: '0.4rem 0.9rem', fontWeight: 700, color: '#4338ca', fontSize: '0.95rem' }}>
                                        {t('game.puzzlePower', { n: 1 })}
                                    </div>
                                </div>
                            )}
                            {state.gameMode === 'TimeAttack' && isNewRecord && (
                                <div style={{ width: '100%' }}>
                                    <div style={{ fontSize: '0.85rem', marginBottom: '0.4rem', display: 'flex', justifyContent: 'space-between', color: '#94a3b8' }}>
                                        <span>{t('game.nickname')}</span>
                                        <span style={{ color: inputNickname.length > 10 ? '#ef4444' : '#94a3b8' }}>{inputNickname.length}/10</span>
                                    </div>
                                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                                        <input
                                            type="text"
                                            maxLength={10}
                                            value={inputNickname}
                                            onChange={(e) => setInputNickname(e.target.value)}
                                            style={{ flex: 1, padding: '0.5rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'white', color: '#1e293b' }}
                                        />
                                        <button onClick={handleNicknameUpdate} style={{ padding: '0.5rem 0.9rem', borderRadius: '8px', border: 'none', background: '#64748b', color: 'white', cursor: 'pointer', fontWeight: 600 }}>
                                            {t('game.change')}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                        {/* Footer */}
                        <div className="modal-footer" style={{ flexDirection: 'row', gap: '0.5rem' }}>
                            <a href={localeHref(state.gameMode === 'Daily' ? '/' : '/sudoku')} className="modal-home-btn" style={{ textDecoration: 'none' }}>
                                <House size={22} />
                            </a>
                            {state.gameMode === 'Daily' ? (
                                <button
                                    onClick={() => navigate('/daily')}
                                    className="primary-btn bonus-btn"
                                    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flex: 1 }}
                                >
                                    <CalendarDays size={20} /> {t('game.toCalendar')}
                                </button>
                            ) : state.gameMode === 'BigSize' ? (
                                state.currentLevel !== null && state.currentLevel < 200 ? (
                                    <button
                                        onClick={() => handleNextWithAd(`/sudoku/big?level=${state.currentLevel! + 1}`)}
                                        className="primary-btn bonus-btn"
                                        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flex: 1 }}
                                    >
                                        {t('game.nextLevel')} <ArrowRight size={20} />
                                    </button>
                                ) : (
                                    <button onClick={() => navigate('/sudoku')} className="primary-btn" style={{ textAlign: 'center', flex: 1 }}>
                                        {t('game.doneHome')}
                                    </button>
                                )
                            ) : state.gameMode === 'Stage' ? (
                                <button
                                    onClick={() => handleNextWithAd(state.currentLevel ? `/sudoku/stage?mode=stage&level=${state.currentLevel + 1}` : '/sudoku')}
                                    className="primary-btn bonus-btn"
                                    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flex: 1 }}
                                >
                                    {t('game.nextLevel')} <ArrowRight size={20} />
                                </button>
                            ) : state.gameMode === 'Beginner' ? (
                                state.currentLevel !== null && state.currentLevel < 5 ? (
                                    <button
                                        onClick={() => handleNextWithAd(`/sudoku/beginner?level=${state.currentLevel! + 1}`)}
                                        className="primary-btn bonus-btn"
                                        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flex: 1 }}
                                    >
                                        {t('game.nextStage')} <ArrowRight size={20} />
                                    </button>
                                ) : (
                                    <button onClick={() => navigate('/sudoku')} className="primary-btn" style={{ textAlign: 'center', flex: 1 }}>
                                        {t('game.doneHome')}
                                    </button>
                                )
                            ) : (
                                <button onClick={() => navigate('/sudoku/time-attack')} className="primary-btn" style={{ textAlign: 'center', flex: 1 }}>
                                    {t('game.ok')}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {showThemeModal && <SudokuThemeModal onClose={() => setShowThemeModal(false)} />}
        </div>
    );
};

export default SudokuGame;

