import React, { useState, useEffect, useCallback } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '../../firebase';
import { collection, collectionGroup, getDoc, getDocs, query, where, orderBy, limit } from 'firebase/firestore';
import { db } from '../../firebase';
import { ALL_CHALLENGES } from '../../data/challenges';
import { signInWithGoogle } from '../../services/authService';

type AdminDocType = 'profile' | 'sudoku' | 'challenges' | 'wordsort';
const adminGetUserData = httpsCallable<{ targetUid: string }, {
    profile: UserDoc | null;
    sudoku: SudokuProgressDoc | null;
    challenges: ChallengesDoc | null;
    wordsort: WordSortProgressDoc | null;
}>(functions, 'adminGetUserData');
const adminSaveUserData = httpsCallable<{ targetUid: string; docType: AdminDocType; data: object }, { ok: boolean }>(
    functions,
    'adminSaveUserData'
);
const adminGetPayments = httpsCallable<{ targetUid: string }, { payments: PaymentRow[] }>(
    functions,
    'adminGetPayments'
);
const refundPortOnePayment = httpsCallable<{ paymentId: string }, { refundedCoins: number; refundedAmount: number }>(
    functions,
    'refundPortOnePayment'
);
const adminMigrateLegacyCoins = httpsCallable<void, { migratedCount: number }>(
    functions,
    'adminMigrateLegacyCoins'
);
interface RecalcResult {
    dryRun: boolean;
    scanned: number;
    changed: number;
    totalDelta: number;
    samples: Array<{ uid: string; before: number; after: number }>;
}
const adminRecalcPuzzlePower = httpsCallable<{ dryRun: boolean }, RecalcResult>(
    functions,
    'adminRecalcPuzzlePower'
);
interface StageRecalcResult {
    dryRun: boolean;
    scanned: number;
    candidates: number;
    changed: number;
    raised: number;
    lowered: number;
    totalDelta: number;
    samples: Array<{ uid: string; before: number; after: number; stagePP: number; challengePP: number }>;
    truncated?: boolean;
}
const adminRecalcStagePuzzlePower = httpsCallable<{ dryRun: boolean }, StageRecalcResult>(
    functions,
    'adminRecalcStagePuzzlePower'
);
interface RebalanceResult {
    dryRun: boolean;
    totalFakes: number;
    threshold: number;
    overBefore: number;
    overAfter: number;
    changed: number;
    range: { min: number; max: number };
    samples: Array<{ uid: string; before: number; after: number }>;
}
const adminRebalanceFakeUsers = httpsCallable<
    { dryRun: boolean; threshold: number; min: number },
    RebalanceResult
>(functions, 'adminRebalanceFakeUsers');

const ADMIN_EMAIL = 'ehrbs50@gmail.com';

// ── Types ────────────────────────────────────────────────────────────────────

interface UserDoc {
    uid: string;
    nickname: string;
    photoURL: string;
    coins: number;
    freeCoins?: number;
    paidCoins?: number;
    puzzlePower: number;
    unlockedAvatars: string[];
    activeTitle: string | null;
    bestTimes: Record<string, number>;
    unlockedWordSortBacks: string[];
    selectedWordSortBack: string;
    createdAt?: string;
}

interface PaymentRow {
    paymentId: string;
    amount: number;
    coins: number;
    product?: string;
    refunded: boolean;
    refundedCoins: number;
    refundedAmount: number;
    processedAt: number | null;
    refundedAt: number | null;
}

// 레거시 단일 coins 필드와 신규 freeCoins/paidCoins 필드를 모두 지원
const totalCoins = (d: { coins?: number; freeCoins?: number; paidCoins?: number }): number =>
    (d.freeCoins !== undefined || d.paidCoins !== undefined)
        ? (d.freeCoins ?? 0) + (d.paidCoins ?? 0)
        : (d.coins ?? 0);

interface TopStageEntry {
    uid: string;
    nickname: string;
    stage: number;
}

const GAME_PROGRESS_CONFIGS = [
    { label: '스도쿠', collectionName: 'sudokuProgress', field: 'sudokuStageProgress' },
    { label: '워드소트', collectionName: 'wordSortProgress', field: 'clearedLevel' },
    { label: '워드소트 (하드)', collectionName: 'wordSortHardProgress', field: 'clearedLevel' },
    { label: '퀸즈', collectionName: 'queensProgress', field: 'clearedLevel' },
    { label: '스냅스팟', collectionName: 'snapspotProgress', field: 'clearedStage' },
] as const;

async function fetchTopStage(collectionName: string, field: string): Promise<TopStageEntry | null> {
    const q = query(collectionGroup(db, collectionName), orderBy(field, 'desc'), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) return null;

    const topDoc = snap.docs[0];
    const stage = topDoc.data()[field] ?? 0;
    const userRef = topDoc.ref.parent.parent;
    const uid = userRef?.id ?? 'unknown';
    let nickname = uid.slice(0, 8);
    if (userRef) {
        const userSnap = await getDoc(userRef);
        nickname = userSnap.data()?.nickname ?? nickname;
    }
    return { uid, nickname, stage };
}

interface SudokuProgressDoc {
    sudokuStageProgress: number;
    beginnerProgress: number;
    bestTimes: Record<string, number>;
    nickname?: string;
}

interface ChallengesDoc {
    clearedIds: string[];
    claimedIds: string[];
    puzzlePower: number;
    mainDocSyncedPP: number;
}

interface WordSortProgressDoc {
    clearedLevel: number;
}

interface UserRow {
    uid: string;
    nickname: string;
    coins: number;
    puzzlePower: number;
}

const ALL_CHALLENGE_LIST = [
    ...ALL_CHALLENGES['sudoku'],
    ...ALL_CHALLENGES['word-sort'],
];

const SUDOKU_DIFFICULTIES = ['Easy', 'Medium', 'Hard', 'Expert', 'Master'];

// ── Styles ───────────────────────────────────────────────────────────────────

const S = {
    page: {
        display: 'flex', height: '100vh', fontFamily: 'monospace',
        fontSize: '13px', background: '#0f172a', color: '#e2e8f0',
    } as React.CSSProperties,
    gatePage: {
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100vh', fontFamily: 'monospace', fontSize: '13px',
        background: '#0f172a', color: '#e2e8f0',
    } as React.CSSProperties,
    gateBox: {
        textAlign: 'center' as const, padding: '24px 32px',
        border: '1px solid #1e293b', borderRadius: '10px', background: '#1e293b',
    },
    sidebar: {
        width: '260px', flexShrink: 0, borderRight: '1px solid #1e293b',
        display: 'flex', flexDirection: 'column' as const, overflow: 'hidden',
    },
    sidebarHeader: {
        padding: '12px', borderBottom: '1px solid #1e293b',
        background: '#1e293b', fontWeight: 700, fontSize: '14px',
    },
    searchBox: {
        width: '100%', boxSizing: 'border-box' as const,
        padding: '8px 10px', background: '#0f172a', border: 'none',
        borderBottom: '1px solid #1e293b', color: '#e2e8f0',
        fontFamily: 'monospace', fontSize: '12px', outline: 'none',
    },
    userList: { flex: 1, overflowY: 'auto' as const },
    userRow: (selected: boolean): React.CSSProperties => ({
        padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid #1e293b',
        background: selected ? '#334155' : 'transparent',
        borderLeft: selected ? '3px solid #3b82f6' : '3px solid transparent',
    }),
    main: { flex: 1, display: 'flex', flexDirection: 'column' as const, minWidth: 0 },
    topbar: {
        padding: '10px 16px', background: '#1e293b', borderBottom: '1px solid #334155',
        display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' as const,
        wordBreak: 'break-all' as const,
    },
    tabs: {
        display: 'flex', flexWrap: 'wrap' as const, borderBottom: '1px solid #1e293b', background: '#0f172a',
    },
    tab: (active: boolean): React.CSSProperties => ({
        padding: '10px 18px', cursor: 'pointer', borderBottom: active ? '2px solid #3b82f6' : '2px solid transparent',
        color: active ? '#3b82f6' : '#94a3b8', fontWeight: active ? 700 : 400,
        whiteSpace: 'nowrap' as const,
    }),
    content: { flex: 1, overflowY: 'auto' as const, padding: '20px' },
    section: { marginBottom: '24px' },
    sectionTitle: {
        fontWeight: 700, fontSize: '12px', color: '#64748b',
        textTransform: 'uppercase' as const, letterSpacing: '0.05em',
        marginBottom: '10px', borderBottom: '1px solid #1e293b', paddingBottom: '6px',
    },
    fieldRow: {
        display: 'flex', flexWrap: 'wrap' as const, alignItems: 'center', gap: '8px',
        marginBottom: '8px',
    },
    label: { minWidth: '180px', flexShrink: 0, color: '#94a3b8' },
    input: {
        flex: 1, minWidth: '220px', padding: '5px 8px', background: '#1e293b', border: '1px solid #334155',
        color: '#e2e8f0', fontFamily: 'monospace', fontSize: '12px',
        borderRadius: '4px', outline: 'none',
    },
    btn: (color?: string): React.CSSProperties => ({
        padding: '5px 12px', border: 'none', borderRadius: '4px', cursor: 'pointer',
        fontFamily: 'monospace', fontSize: '12px', fontWeight: 700,
        background: color ?? '#3b82f6', color: 'white',
    }),
    btnSmall: (color?: string): React.CSSProperties => ({
        padding: '3px 8px', border: 'none', borderRadius: '3px', cursor: 'pointer',
        fontFamily: 'monospace', fontSize: '11px',
        background: color ?? '#334155', color: '#e2e8f0',
    }),
    tag: (active: boolean, color?: string): React.CSSProperties => ({
        padding: '2px 8px', borderRadius: '12px', fontSize: '11px', cursor: 'pointer',
        background: active ? (color ?? '#3b82f6') : '#1e293b',
        color: active ? 'white' : '#64748b',
        border: `1px solid ${active ? (color ?? '#3b82f6') : '#334155'}`,
    }),
    toast: {
        position: 'fixed' as const, bottom: '20px', right: '20px',
        background: '#22c55e', color: 'white', padding: '10px 16px',
        borderRadius: '8px', fontWeight: 700, zIndex: 9999,
    },
    errorToast: {
        position: 'fixed' as const, bottom: '20px', right: '20px',
        background: '#ef4444', color: 'white', padding: '10px 16px',
        borderRadius: '8px', fontWeight: 700, zIndex: 9999,
    },
};

// ── Component ────────────────────────────────────────────────────────────────

const AdminPage: React.FC = () => {
    const [authUser, setAuthUser] = useState<User | null>(null);
    const [authChecked, setAuthChecked] = useState(false);
    const [loggingIn, setLoggingIn] = useState(false);
    const [loginError, setLoginError] = useState<string | null>(null);

    useEffect(() => {
        const unsub = onAuthStateChanged(auth, (user) => {
            setAuthUser(user);
            setAuthChecked(true);
        });
        return unsub;
    }, []);

    const handleAdminLogin = async () => {
        setLoggingIn(true);
        setLoginError(null);
        try {
            await signInWithGoogle();
        } catch (err) {
            console.error('Admin login error:', err);
            const code = (err as { code?: string })?.code;
            if (code === 'auth/popup-blocked') {
                setLoginError('팝업이 차단되었습니다. 브라우저 팝업 허용 후 다시 시도해 주세요.');
            } else if (code === 'auth/popup-closed-by-user') {
                setLoginError(null);
            } else {
                setLoginError(`로그인에 실패했습니다. (${code ?? String(err)})`);
            }
        } finally {
            setLoggingIn(false);
        }
    };

    const isAdmin = authUser?.email === ADMIN_EMAIL;

    const [searchInput, setSearchInput] = useState('');
    const [searchResults, setSearchResults] = useState<UserRow[]>([]);
    const [searching, setSearching] = useState(false);
    const [selectedUid, setSelectedUid] = useState<string | null>(null);
    const [tab, setTab] = useState<'profile' | 'sudoku' | 'wordsort' | 'challenges' | 'payments'>('profile');
    const [loading, setLoading] = useState(false);
    const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
    const [migrating, setMigrating] = useState(false);
    const [recalcRunning, setRecalcRunning] = useState(false);
    const [recalcResult, setRecalcResult] = useState<RecalcResult | null>(null);
    const [stageRecalcRunning, setStageRecalcRunning] = useState(false);
    const [stageRecalcResult, setStageRecalcResult] = useState<StageRecalcResult | null>(null);
    const [rebalRunning, setRebalRunning] = useState(false);
    const [rebalResult, setRebalResult] = useState<RebalanceResult | null>(null);
    const [rebalThreshold, setRebalThreshold] = useState('300');
    const [topStages, setTopStages] = useState<Record<string, TopStageEntry | null>>({});
    const [topStagesLoading, setTopStagesLoading] = useState(false);

    // Data states
    const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
    const [sudokuDoc, setSudokuDoc] = useState<SudokuProgressDoc | null>(null);
    const [challengesDoc, setChallengesDoc] = useState<ChallengesDoc | null>(null);
    const [wordSortDoc, setWordSortDoc] = useState<WordSortProgressDoc | null>(null);
    const [payments, setPayments] = useState<PaymentRow[]>([]);
    const [paymentsLoading, setPaymentsLoading] = useState(false);
    const [refundingId, setRefundingId] = useState<string | null>(null);

    // Edit states (local drafts)
    const [editUser, setEditUser] = useState<Partial<UserDoc>>({});
    const [editSudoku, setEditSudoku] = useState<Partial<SudokuProgressDoc>>({});
    const [editChallenges, setEditChallenges] = useState<Partial<ChallengesDoc>>({});
    const [editWordSort, setEditWordSort] = useState<Partial<WordSortProgressDoc>>({});

    const showToast = useCallback((msg: string, ok = true) => {
        setToast({ msg, ok });
        setTimeout(() => setToast(null), 2500);
    }, []);

    // 레거시 coins -> freeCoins 일괄 마이그레이션 (서버 일괄 실행, 반복 실행해도 안전)
    const handleMigrateLegacyCoins = async () => {
        if (!window.confirm('freeCoins가 없는 모든 유저의 레거시 coins를 무료 코인으로 일괄 이전합니다. 진행할까요?')) return;
        setMigrating(true);
        try {
            const result = await adminMigrateLegacyCoins();
            showToast(`${result.data.migratedCount}명 마이그레이션 완료`);
            if (selectedUid) loadUser(selectedUid);
        } catch (e) {
            showToast(`마이그레이션 실패: ${String(e)}`, false);
        } finally {
            setMigrating(false);
        }
    };

    // 도전과제 퍼즐력 재계산 — 먼저 dryRun 으로 규모를 확인하고, 확인 후에만 반영한다
    const handleRecalcPuzzlePower = async (dryRun: boolean) => {
        if (!dryRun) {
            const d = recalcResult;
            if (!d || d.dryRun !== true) {
                showToast('먼저 "규모 확인"을 실행하세요.', false);
                return;
            }
            if (!window.confirm(`${d.changed}명의 퍼즐력을 조정합니다 (합계 ${d.totalDelta}). 진행할까요?`)) return;
        }
        setRecalcRunning(true);
        try {
            const result = await adminRecalcPuzzlePower({ dryRun });
            setRecalcResult(result.data);
            showToast(dryRun
                ? `확인 완료 — ${result.data.changed}명 변경 예정 (합계 ${result.data.totalDelta})`
                : `반영 완료 — ${result.data.changed}명 조정`);
        } catch (e) {
            // FirebaseError 는 code 를 봐야 원인이 보인다.
            // 배포 안 된 콜러블은 404 가 HttpsError 로 해석되지 않아 'internal' 로만 나온다.
            const err = e as { code?: string; message?: string };
            const code = err.code ?? '';
            const hint = code === 'functions/internal' || code === 'internal'
                ? ' (함수가 배포되지 않았을 수 있습니다)'
                : '';
            showToast(`실패: ${code || 'error'} ${err.message ?? String(e)}${hint}`, false);
            console.error('adminRecalcPuzzlePower 실패:', e);
        } finally {
            setRecalcRunning(false);
        }
    };

    // 스테이지 진행도 기준 퍼즐력 재계산 — 퍼즐력 = 클리어한 판 수 + 도전과제 퍼즐력
    const handleRecalcStagePP = async (dryRun: boolean) => {
        if (!dryRun) {
            const d = stageRecalcResult;
            if (!d || d.dryRun !== true) {
                showToast('먼저 "규모 확인"을 실행하세요.', false);
                return;
            }
            if (!window.confirm(
                `${d.changed}명의 퍼즐력을 다시 계산합니다.
올라감 ${d.raised}명 / 내려감 ${d.lowered}명 (합계 ${d.totalDelta}). 진행할까요?`
            )) return;
        }
        setStageRecalcRunning(true);
        try {
            const result = await adminRecalcStagePuzzlePower({ dryRun });
            setStageRecalcResult(result.data);
            showToast(dryRun
                ? `확인 완료 — ${result.data.changed}명 변경 예정 (합계 ${result.data.totalDelta})`
                : `반영 완료 — ${result.data.changed}명 조정`);
        } catch (e) {
            const err = e as { code?: string; message?: string };
            const code = err.code ?? '';
            const hint = code === 'functions/internal' || code === 'internal'
                ? ' (함수가 배포되지 않았을 수 있습니다)'
                : '';
            showToast(`실패: ${code || 'error'} ${err.message ?? String(e)}${hint}`, false);
            console.error('adminRecalcStagePuzzlePower 실패:', e);
        } finally {
            setStageRecalcRunning(false);
        }
    };

    // 가짜 유저 상위권 퍼즐력 재조정 (서버에서 처리 — 보안 규칙상 브라우저는 남의 문서를 못 씀)
    const handleRebalanceFakes = async (dryRun: boolean) => {
        const threshold = parseInt(rebalThreshold, 10);
        if (!Number.isFinite(threshold) || threshold <= 1) {
            showToast('기준 점수를 확인하세요.', false);
            return;
        }
        if (!dryRun) {
            if (!rebalResult?.dryRun) {
                showToast('먼저 "미리보기"를 실행하세요.', false);
                return;
            }
            if (!window.confirm(`${rebalResult.threshold} 이상인 가짜 유저 ${rebalResult.changed}명을 ${rebalResult.range.min}~${rebalResult.range.max}로 재배치합니다. 진행할까요?`)) return;
        }
        setRebalRunning(true);
        try {
            const r = await adminRebalanceFakeUsers({ dryRun, threshold, min: Math.max(1, Math.round(threshold / 2)) });
            setRebalResult(r.data);
            showToast(dryRun
                ? `미리보기 — ${r.data.threshold} 이상 ${r.data.overBefore}명 → ${r.data.overAfter}명`
                : `재배치 완료 — ${r.data.changed}명`);
        } catch (e) {
            const err = e as { code?: string; message?: string };
            showToast(`실패: ${err.code ?? 'error'} ${err.message ?? String(e)}`, false);
            console.error('adminRebalanceFakeUsers 실패:', e);
        } finally {
            setRebalRunning(false);
        }
    };

    // Search users by nickname prefix
    const handleSearch = async () => {
        const term = searchInput.trim();
        if (!term) return;
        setSearching(true);
        try {
            const q = query(
                collection(db, 'users'),
                where('nickname', '>=', term),
                where('nickname', '<=', term + '\uf8ff'),
                orderBy('nickname'),
            );
            const snap = await getDocs(q);
            setSearchResults(snap.docs.map(d => {
                const data = d.data();
                return { uid: d.id, nickname: data.nickname ?? d.id.slice(0, 8), coins: totalCoins(data), puzzlePower: data.puzzlePower ?? 0 };
            }));
        } finally {
            setSearching(false);
        }
    };

    // Load selected user's all subcollection data (관리자 전용 Cloud Function 경유)
    const loadUser = useCallback(async (uid: string) => {
        setSelectedUid(uid);
        setLoading(true);
        try {
            const result = await adminGetUserData({ targetUid: uid });
            const { profile, sudoku, challenges, wordsort } = result.data;

            const u: UserDoc = profile ?? {
                uid, nickname: '', photoURL: '1', coins: 0, freeCoins: 0, paidCoins: 0, puzzlePower: 0,
                unlockedAvatars: [], activeTitle: null, bestTimes: {},
                unlockedWordSortBacks: [], selectedWordSortBack: '1',
            };
            const s: SudokuProgressDoc = sudoku ?? { sudokuStageProgress: 0, beginnerProgress: 0, bestTimes: {} };
            const c: ChallengesDoc = challenges ?? { clearedIds: [], claimedIds: [], puzzlePower: 0, mainDocSyncedPP: 0 };
            const w: WordSortProgressDoc = wordsort ?? { clearedLevel: 0 };

            setUserDoc(u);
            setSudokuDoc(s);
            setChallengesDoc(c);
            setWordSortDoc(w);
            setEditUser({});
            setEditSudoku({});
            setEditChallenges({});
            setEditWordSort({});
            setPayments([]);
        } catch (e) {
            showToast(`권한 오류: ${String(e)}`, false);
        } finally {
            setLoading(false);
        }
    }, [showToast]);

    // Load payment history for the selected user (관리자 전용 Cloud Function 경유)
    const loadPayments = useCallback(async (uid: string) => {
        setPaymentsLoading(true);
        try {
            const result = await adminGetPayments({ targetUid: uid });
            setPayments(result.data.payments);
        } catch (e) {
            showToast(`결제 내역 조회 오류: ${String(e)}`, false);
        } finally {
            setPaymentsLoading(false);
        }
    }, [showToast]);

    useEffect(() => {
        if (tab === 'payments' && selectedUid) {
            loadPayments(selectedUid);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tab, selectedUid]);

    // 게임별 스테이지 최고 기록 (admin 로그인 후 한 번 조회)
    useEffect(() => {
        if (!isAdmin) return;
        setTopStagesLoading(true);
        Promise.all(
            GAME_PROGRESS_CONFIGS.map(async (cfg) => {
                const entry = await fetchTopStage(cfg.collectionName, cfg.field).catch(() => null);
                return [cfg.label, entry] as const;
            })
        ).then((results) => {
            setTopStages(Object.fromEntries(results));
        }).finally(() => setTopStagesLoading(false));
    }, [isAdmin]);

    const handleRefund = async (paymentId: string) => {
        if (!selectedUid) return;
        if (!window.confirm('이 결제를 환불 처리하시겠습니까? PortOne 결제취소가 함께 진행됩니다.')) return;
        setRefundingId(paymentId);
        try {
            const result = await refundPortOnePayment({ paymentId });
            showToast(`환불 완료: ${result.data.refundedCoins}코인 / ${result.data.refundedAmount.toLocaleString()}원`);
            await loadPayments(selectedUid);
            await loadUser(selectedUid);
        } catch (e) {
            showToast(`환불 실패: ${String(e)}`, false);
        } finally {
            setRefundingId(null);
        }
    };

    // ── Save helpers (관리자 전용 Cloud Function 경유) ───────────────────────────

    const saveUser = async () => {
        if (!selectedUid || !userDoc) return;
        try {
            const merged = { ...userDoc, ...editUser };
            await adminSaveUserData({ targetUid: selectedUid, docType: 'profile', data: merged });
            setUserDoc(merged);
            setEditUser({});
            setSearchResults(prev => prev.map(u => u.uid === selectedUid
                ? { ...u, nickname: merged.nickname, coins: totalCoins(merged), puzzlePower: merged.puzzlePower }
                : u));
            showToast('프로필 저장 완료');
        } catch (e) { showToast(String(e), false); }
    };

    const saveSudoku = async () => {
        if (!selectedUid || !sudokuDoc) return;
        try {
            const merged = { ...sudokuDoc, ...editSudoku };
            await adminSaveUserData({ targetUid: selectedUid, docType: 'sudoku', data: merged });
            setSudokuDoc(merged);
            setEditSudoku({});
            showToast('스도쿠 저장 완료');
        } catch (e) { showToast(String(e), false); }
    };

    const saveChallenges = async () => {
        if (!selectedUid || !challengesDoc) return;
        try {
            const merged = { ...challengesDoc, ...editChallenges };
            await adminSaveUserData({ targetUid: selectedUid, docType: 'challenges', data: merged });
            setChallengesDoc(merged);
            setEditChallenges({});
            showToast('챌린지 저장 완료');
        } catch (e) { showToast(String(e), false); }
    };

    const saveWordSort = async () => {
        if (!selectedUid || !wordSortDoc) return;
        try {
            const merged = { ...wordSortDoc, ...editWordSort };
            await adminSaveUserData({ targetUid: selectedUid, docType: 'wordsort', data: merged });
            setWordSortDoc(merged);
            setEditWordSort({});
            showToast('워드소트 저장 완료');
        } catch (e) { showToast(String(e), false); }
    };

    // ── Computed values ───────────────────────────────────────────────────────

    const curUser = userDoc ? { ...userDoc, ...editUser } : null;
    const curSudoku = sudokuDoc ? { ...sudokuDoc, ...editSudoku } : null;
    const curChallenges = challengesDoc ? { ...challengesDoc, ...editChallenges } : null;
    const curWordSort = wordSortDoc ? { ...wordSortDoc, ...editWordSort } : null;

    // ── Toggle helpers ────────────────────────────────────────────────────────

    const toggleAvatar = (id: string) => {
        if (!curUser) return;
        const cur = curUser.unlockedAvatars ?? [];
        setEditUser(prev => ({
            ...prev,
            unlockedAvatars: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id],
        }));
    };

    const toggleWordSortBack = (id: string) => {
        if (!curUser) return;
        const cur = curUser.unlockedWordSortBacks ?? [];
        setEditUser(prev => ({
            ...prev,
            unlockedWordSortBacks: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id],
        }));
    };

    const toggleChallengeCleared = (id: string) => {
        if (!curChallenges) return;
        const cur = curChallenges.clearedIds ?? [];
        setEditChallenges(prev => ({
            ...prev,
            clearedIds: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id],
        }));
    };

    const toggleChallengeClaimed = (id: string) => {
        if (!curChallenges) return;
        const cur = curChallenges.claimedIds ?? [];
        setEditChallenges(prev => ({
            ...prev,
            claimedIds: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id],
        }));
    };

    // ── Auth gate ─────────────────────────────────────────────────────────────

    if (!authChecked) {
        return <div style={S.gatePage}>확인 중...</div>;
    }

    if (!isAdmin) {
        return (
            <div style={S.gatePage}>
                <div style={S.gateBox}>
                    <div style={{ fontWeight: 700, fontSize: '16px', marginBottom: '8px' }}>🔒 관리자 전용 페이지</div>
                    {authUser && !authUser.isAnonymous && (
                        <div style={{ color: '#f87171', fontSize: '12px', marginBottom: '12px' }}>
                            {authUser.email} 계정은 접근 권한이 없습니다.
                        </div>
                    )}
                    <button style={S.btn()} onClick={handleAdminLogin} disabled={loggingIn}>
                        {loggingIn ? '로그인 중...' : 'Google로 로그인'}
                    </button>
                    {loginError && (
                        <div style={{ color: '#f87171', fontSize: '12px', marginTop: '10px' }}>{loginError}</div>
                    )}
                </div>
            </div>
        );
    }

    // ── Render ────────────────────────────────────────────────────────────────

    return (
        <div style={S.page}>
            {/* Sidebar */}
            <div style={S.sidebar}>
                <div style={{ ...S.sidebarHeader, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>🛠 Admin</span>
                    <button
                        style={S.btnSmall('#7c3aed')}
                        disabled={migrating}
                        onClick={handleMigrateLegacyCoins}
                        title="freeCoins가 없는 유저의 레거시 coins를 무료 코인으로 일괄 이전"
                    >
                        {migrating ? '처리 중...' : '코인 마이그레이션'}
                    </button>
                </div>

                {/* 도전과제 퍼즐력 재계산 */}
                <div style={{ padding: '10px 12px', borderBottom: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 12, color: '#94a3b8', fontWeight: 700 }}>퍼즐력 재계산</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                        <button
                            style={S.btnSmall('#0ea5e9')}
                            disabled={recalcRunning}
                            onClick={() => handleRecalcPuzzlePower(true)}
                            title="아무것도 바꾸지 않고 영향 규모만 집계합니다"
                        >
                            {recalcRunning ? '처리 중...' : '규모 확인'}
                        </button>
                        <button
                            style={S.btnSmall(recalcResult?.dryRun ? '#dc2626' : '#475569')}
                            disabled={recalcRunning || !recalcResult?.dryRun}
                            onClick={() => handleRecalcPuzzlePower(false)}
                            title="집계 결과를 확인한 뒤에만 활성화됩니다"
                        >
                            반영
                        </button>
                    </div>
                    {recalcResult && (
                        <div style={{ fontSize: 11, color: '#cbd5e1', lineHeight: 1.6 }}>
                            <div>{recalcResult.dryRun ? '미리보기' : '반영됨'} · 조회 {recalcResult.scanned}명</div>
                            <div>변경 {recalcResult.changed}명 · 합계 {recalcResult.totalDelta}</div>
                            {recalcResult.samples.length > 0 && (
                                <div style={{ marginTop: 4, color: '#94a3b8' }}>
                                    {recalcResult.samples.map(sm => (
                                        <div key={sm.uid}>{sm.uid.slice(0, 10)} : {sm.before} → {sm.after}</div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* 스테이지 진행도 기준 퍼즐력 재계산 */}
                <div style={{ padding: '10px 12px', borderBottom: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 12, color: '#94a3b8', fontWeight: 700 }}>스테이지 퍼즐력 재계산</div>
                    <div style={{ fontSize: 10, color: '#64748b', lineHeight: 1.5 }}>
                        퍼즐력 = 클리어한 판 수(스도쿠 일반·입문·대형 + 워드스택 일반·하드 + 퀸즈 + 스냅스팟 + 크로썸) + 도전과제 퍼즐력
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                        <button
                            style={S.btnSmall('#0ea5e9')}
                            disabled={stageRecalcRunning}
                            onClick={() => handleRecalcStagePP(true)}
                            title="아무것도 바꾸지 않고 영향 규모만 집계합니다"
                        >
                            {stageRecalcRunning ? '처리 중...' : '규모 확인'}
                        </button>
                        <button
                            style={S.btnSmall(stageRecalcResult?.dryRun ? '#dc2626' : '#475569')}
                            disabled={stageRecalcRunning || !stageRecalcResult?.dryRun}
                            onClick={() => handleRecalcStagePP(false)}
                            title="집계 결과를 확인한 뒤에만 활성화됩니다"
                        >
                            반영
                        </button>
                    </div>
                    {stageRecalcResult && (
                        <div style={{ fontSize: 11, color: '#cbd5e1', lineHeight: 1.6 }}>
                            <div>{stageRecalcResult.dryRun ? '미리보기' : '반영됨'} · 진행도 문서 {stageRecalcResult.scanned}건 · 대상 {stageRecalcResult.candidates}명</div>
                            <div>변경 {stageRecalcResult.changed}명 (▲{stageRecalcResult.raised} / ▼{stageRecalcResult.lowered}) · 합계 {stageRecalcResult.totalDelta}</div>
                            {stageRecalcResult.samples.length > 0 && (
                                <div style={{
                                    marginTop: 4,
                                    maxHeight: 280,
                                    overflowY: 'auto',
                                    border: '1px solid #1e293b',
                                    borderRadius: 6,
                                    padding: '4px 6px',
                                    background: '#0b1220',
                                }}>
                                    <div style={{ color: '#64748b', fontSize: 10, marginBottom: 2 }}>
                                        변화가 큰 순 · {stageRecalcResult.samples.length}명
                                        {stageRecalcResult.truncated && ' (일부만 표시)'}
                                    </div>
                                    {stageRecalcResult.samples.map(sm => {
                                        const up = sm.after > sm.before;
                                        return (
                                            <div key={sm.uid} style={{ display: 'flex', gap: 4, alignItems: 'baseline' }}>
                                                <span style={{ color: '#64748b', width: 78, flexShrink: 0 }}>{sm.uid.slice(0, 10)}</span>
                                                <span style={{ color: up ? '#4ade80' : '#f87171', flexShrink: 0 }}>
                                                    {sm.before} → {sm.after}
                                                </span>
                                                <span style={{ color: '#475569' }}>(판 {sm.stagePP} + 과제 {sm.challengePP})</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* 가짜 유저 상위권 재조정 */}
                <div style={{ padding: '10px 12px', borderBottom: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 12, color: '#94a3b8', fontWeight: 700 }}>가짜 유저 재조정</div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input
                            value={rebalThreshold}
                            onChange={e => setRebalThreshold(e.target.value)}
                            style={{ width: 48, padding: '3px 6px', background: '#0f172a', border: '1px solid #334155', color: '#e2e8f0', borderRadius: 4, fontSize: 12 }}
                            title="이 점수 이상인 가짜 유저를 전부 그 아래로 내립니다"
                        />
                        <span style={{ fontSize: 11, color: '#64748b' }}>이상</span>
                        <button
                            style={S.btnSmall('#0ea5e9')}
                            disabled={rebalRunning}
                            onClick={() => handleRebalanceFakes(true)}
                        >
                            {rebalRunning ? '처리 중...' : '미리보기'}
                        </button>
                        <button
                            style={S.btnSmall(rebalResult?.dryRun ? '#dc2626' : '#475569')}
                            disabled={rebalRunning || !rebalResult?.dryRun}
                            onClick={() => handleRebalanceFakes(false)}
                        >
                            반영
                        </button>
                    </div>
                    {rebalResult && (
                        <div style={{ fontSize: 11, color: '#cbd5e1', lineHeight: 1.6 }}>
                            <div>{rebalResult.dryRun ? '미리보기' : '반영됨'} · 가짜 {rebalResult.totalFakes}명</div>
                            <div>{rebalResult.threshold} 이상 {rebalResult.overBefore} → {rebalResult.overAfter}명</div>
                            <div>재배치 {rebalResult.changed}명 → {rebalResult.range.min}~{rebalResult.range.max}</div>
                            <div style={{ marginTop: 4, color: '#94a3b8' }}>
                                {rebalResult.samples.map(sm => (
                                    <div key={sm.uid}>{sm.uid} : {sm.before} → {sm.after}</div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
                <div style={{ display: 'flex', borderBottom: '1px solid #1e293b' }}>
                    <input
                        style={{ ...S.searchBox, borderBottom: 'none', flex: 1 }}
                        placeholder="닉네임 검색..."
                        value={searchInput}
                        onChange={e => setSearchInput(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleSearch()}
                    />
                    <button
                        onClick={handleSearch}
                        disabled={searching}
                        style={{ ...S.btn(), borderRadius: 0, padding: '0 12px', flexShrink: 0 }}
                    >{searching ? '...' : '검색'}</button>
                </div>
                <div style={S.userList}>
                    {searchResults.length === 0 && (
                        <div style={{ padding: '16px 12px', color: '#334155', fontSize: '12px' }}>
                            닉네임을 입력 후 검색하세요
                        </div>
                    )}
                    {searchResults.map(u => (
                        <div
                            key={u.uid}
                            style={S.userRow(u.uid === selectedUid)}
                            onClick={() => loadUser(u.uid)}
                        >
                            <div style={{ fontWeight: 700, color: '#e2e8f0' }}>{u.nickname}</div>
                            <div style={{ color: '#64748b', fontSize: '11px' }}>
                                {u.uid.slice(0, 16)}... · 🪙{u.coins} · ⚡{u.puzzlePower}
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* Main */}
            <div style={S.main}>
                <div style={S.topbar}>
                    <span style={{ fontWeight: 700, fontSize: '14px' }}>
                        {selectedUid
                            ? `${curUser?.nickname ?? '...'} — ${selectedUid}`
                            : '유저를 선택하세요'}
                    </span>
                    {loading && <span style={{ color: '#64748b' }}>로딩 중...</span>}
                </div>

                {selectedUid && !loading && (
                    <>
                        <div style={S.tabs}>
                            {(['profile', 'sudoku', 'wordsort', 'challenges', 'payments'] as const).map(t => (
                                <div key={t} style={S.tab(tab === t)} onClick={() => setTab(t)}>
                                    {{ profile: '프로필', sudoku: '스도쿠', wordsort: '워드소트', challenges: '챌린지', payments: '결제/환불' }[t]}
                                </div>
                            ))}
                        </div>

                        <div style={S.content}>

                            {/* ── Profile Tab ── */}
                            {tab === 'profile' && curUser && (
                                <>
                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>기본 정보</div>

                                        {([
                                            ['nickname', '닉네임', 'text'],
                                            ['freeCoins', '무료 코인', 'number'],
                                            ['paidCoins', '유료 코인 (환불 대상)', 'number'],
                                            ['puzzlePower', '퍼즐 파워', 'number'],
                                            ['photoURL', '아바타 ID (photoURL)', 'text'],
                                            ['activeTitle', '활성 타이틀 ID', 'text'],
                                        ] as [keyof UserDoc, string, string][]).map(([key, label, type]) => (
                                            <div key={key} style={S.fieldRow}>
                                                <span style={S.label}>{label}</span>
                                                <input
                                                    style={S.input}
                                                    type={type}
                                                    value={type === 'number' ? String(curUser[key] ?? 0) : String(curUser[key] ?? '')}
                                                    onChange={e => setEditUser(prev => ({
                                                        ...prev,
                                                        [key]: type === 'number' ? Number(e.target.value) : e.target.value || null,
                                                    }))}
                                                />
                                            </div>
                                        ))}
                                    </div>

                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>잠금해제된 아바타 (1–40)</div>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                            {Array.from({ length: 40 }, (_, i) => String(i + 1)).map(id => (
                                                <span
                                                    key={id}
                                                    style={S.tag((curUser.unlockedAvatars ?? []).includes(id))}
                                                    onClick={() => toggleAvatar(id)}
                                                >{id}</span>
                                            ))}
                                        </div>
                                        <div style={{ marginTop: '6px', color: '#64748b', fontSize: '11px' }}>
                                            클릭으로 토글 · 파란색 = 잠금해제됨
                                        </div>
                                    </div>

                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>타임어택 베스트 기록 (초)</div>
                                        {SUDOKU_DIFFICULTIES.map(diff => (
                                            <div key={diff} style={S.fieldRow}>
                                                <span style={S.label}>{diff}</span>
                                                <input
                                                    style={S.input}
                                                    type="number"
                                                    placeholder="없음"
                                                    value={curUser.bestTimes?.[diff] ?? ''}
                                                    onChange={e => {
                                                        const val = e.target.value === '' ? undefined : Number(e.target.value);
                                                        const next = { ...(curUser.bestTimes ?? {}) };
                                                        if (val === undefined) delete next[diff]; else next[diff] = val;
                                                        setEditUser(prev => ({ ...prev, bestTimes: next }));
                                                    }}
                                                />
                                            </div>
                                        ))}
                                    </div>

                                    <button style={S.btn()} onClick={saveUser}>프로필 저장</button>
                                </>
                            )}

                            {/* ── Sudoku Tab ── */}
                            {tab === 'sudoku' && curSudoku && (
                                <>
                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>스테이지 진행</div>

                                        {([
                                            ['sudokuStageProgress', '일반 스테이지 진행도', 'number'],
                                            ['beginnerProgress', '입문 스테이지 진행도 (max 5)', 'number'],
                                        ] as [keyof SudokuProgressDoc, string, string][]).map(([key, label]) => (
                                            <div key={key} style={S.fieldRow}>
                                                <span style={S.label}>{label}</span>
                                                <input
                                                    style={S.input}
                                                    type="number"
                                                    value={String(curSudoku[key] ?? 0)}
                                                    onChange={e => setEditSudoku(prev => ({ ...prev, [key]: Number(e.target.value) }))}
                                                />
                                            </div>
                                        ))}
                                    </div>

                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>서브컬렉션 베스트 기록 (sudokuProgress/data)</div>
                                        {SUDOKU_DIFFICULTIES.map(diff => (
                                            <div key={diff} style={S.fieldRow}>
                                                <span style={S.label}>{diff}</span>
                                                <input
                                                    style={S.input}
                                                    type="number"
                                                    placeholder="없음"
                                                    value={curSudoku.bestTimes?.[diff] ?? ''}
                                                    onChange={e => {
                                                        const val = e.target.value === '' ? undefined : Number(e.target.value);
                                                        const next = { ...(curSudoku.bestTimes ?? {}) };
                                                        if (val === undefined) delete next[diff]; else next[diff] = val;
                                                        setEditSudoku(prev => ({ ...prev, bestTimes: next }));
                                                    }}
                                                />
                                            </div>
                                        ))}
                                    </div>

                                    <button style={S.btn()} onClick={saveSudoku}>스도쿠 저장</button>
                                </>
                            )}

                            {/* ── Word Sort Tab ── */}
                            {tab === 'wordsort' && curWordSort && curUser && (
                                <>
                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>워드소트 진행</div>
                                        <div style={S.fieldRow}>
                                            <span style={S.label}>클리어 레벨</span>
                                            <input
                                                style={S.input}
                                                type="number"
                                                value={curWordSort.clearedLevel ?? 0}
                                                onChange={e => setEditWordSort(prev => ({ ...prev, clearedLevel: Number(e.target.value) }))}
                                            />
                                        </div>
                                    </div>

                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>잠금해제된 카드백 (1–20)</div>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                            {Array.from({ length: 20 }, (_, i) => String(i + 1)).map(id => (
                                                <span
                                                    key={id}
                                                    style={S.tag((curUser.unlockedWordSortBacks ?? []).includes(id), '#8b5cf6')}
                                                    onClick={() => toggleWordSortBack(id)}
                                                >{id}</span>
                                            ))}
                                        </div>
                                        <div style={{ marginTop: '6px', color: '#64748b', fontSize: '11px' }}>
                                            클릭으로 토글 · 보라색 = 잠금해제됨
                                        </div>
                                    </div>

                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>선택된 카드백</div>
                                        <div style={S.fieldRow}>
                                            <span style={S.label}>selectedWordSortBack</span>
                                            <input
                                                style={S.input}
                                                type="text"
                                                value={curUser.selectedWordSortBack ?? '1'}
                                                onChange={e => setEditUser(prev => ({ ...prev, selectedWordSortBack: e.target.value }))}
                                            />
                                        </div>
                                    </div>

                                    <div style={{ display: 'flex', gap: '8px' }}>
                                        <button style={S.btn()} onClick={saveWordSort}>워드소트 진행 저장</button>
                                        <button style={S.btn('#8b5cf6')} onClick={saveUser}>카드백 저장 (프로필)</button>
                                    </div>
                                </>
                            )}

                            {/* ── Challenges Tab ── */}
                            {tab === 'challenges' && curChallenges && (
                                <>
                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>챌린지 수치</div>
                                        {([
                                            ['puzzlePower', '챌린지 퍼즐파워 합계'],
                                            ['mainDocSyncedPP', '메인 doc 싱크된 PP'],
                                        ] as [keyof ChallengesDoc, string][]).map(([key, label]) => (
                                            <div key={key} style={S.fieldRow}>
                                                <span style={S.label}>{label}</span>
                                                <input
                                                    style={S.input}
                                                    type="number"
                                                    value={String(curChallenges[key] ?? 0)}
                                                    onChange={e => setEditChallenges(prev => ({ ...prev, [key]: Number(e.target.value) }))}
                                                />
                                            </div>
                                        ))}
                                    </div>

                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>챌린지 상태 (cleared = 조건 달성, claimed = 보상 수령)</div>
                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                            {ALL_CHALLENGE_LIST.map(ch => {
                                                const cleared = (curChallenges.clearedIds ?? []).includes(ch.id);
                                                const claimed = (curChallenges.claimedIds ?? []).includes(ch.id);
                                                return (
                                                    <div key={ch.id} style={{
                                                        padding: '8px 10px', background: '#1e293b',
                                                        borderRadius: '6px', border: '1px solid #334155',
                                                    }}>
                                                        <div style={{ fontWeight: 700, marginBottom: '4px', fontSize: '12px' }}>
                                                            {ch.title}
                                                        </div>
                                                        <div style={{ color: '#64748b', fontSize: '11px', marginBottom: '6px' }}>
                                                            {ch.id} · {ch.game}
                                                        </div>
                                                        <div style={{ display: 'flex', gap: '6px' }}>
                                                            <span
                                                                style={S.tag(cleared, '#f59e0b')}
                                                                onClick={() => toggleChallengeCleared(ch.id)}
                                                            >달성</span>
                                                            <span
                                                                style={S.tag(claimed, '#22c55e')}
                                                                onClick={() => toggleChallengeClaimed(ch.id)}
                                                            >수령</span>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <button style={S.btn()} onClick={saveChallenges}>챌린지 저장</button>
                                </>
                            )}

                            {/* ── Payments Tab ── */}
                            {tab === 'payments' && (
                                <>
                                    <div style={S.section}>
                                        <div style={S.sectionTitle}>
                                            결제 내역 {curUser && `(현재 유료 코인: ${curUser.paidCoins ?? 0})`}
                                        </div>
                                        {paymentsLoading && <div style={{ color: '#64748b' }}>불러오는 중...</div>}
                                        {!paymentsLoading && payments.length === 0 && (
                                            <div style={{ color: '#334155', fontSize: '12px' }}>결제 내역이 없습니다</div>
                                        )}
                                        {!paymentsLoading && payments.map(p => (
                                            <div key={p.paymentId} style={{
                                                padding: '10px 12px', background: '#1e293b',
                                                borderRadius: '6px', border: '1px solid #334155',
                                                marginBottom: '8px',
                                            }}>
                                                <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '4px' }}>
                                                    {p.paymentId}
                                                </div>
                                                <div style={{ fontSize: '12px', marginBottom: '4px' }}>
                                                    {p.product === 'ad_free' ? '광고 제거' : `🪙${p.coins.toLocaleString()}`} · {p.amount.toLocaleString()}원
                                                    {p.processedAt && ` · ${new Date(p.processedAt).toLocaleString()}`}
                                                </div>
                                                {p.refunded ? (
                                                    <div style={{ fontSize: '12px', color: '#f59e0b' }}>
                                                        환불 완료: 🪙{p.refundedCoins.toLocaleString()} / {p.refundedAmount.toLocaleString()}원
                                                        {p.refundedAt && ` (${new Date(p.refundedAt).toLocaleString()})`}
                                                    </div>
                                                ) : (
                                                    <button
                                                        style={S.btnSmall('#ef4444')}
                                                        disabled={refundingId === p.paymentId}
                                                        onClick={() => handleRefund(p.paymentId)}
                                                    >
                                                        {refundingId === p.paymentId ? '처리 중...' : '환불 처리'}
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                    </>
                )}

                {!selectedUid && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
                        <div style={S.sectionTitle}>게임별 스테이지 최고 기록</div>
                        {topStagesLoading && <div style={{ color: '#64748b' }}>불러오는 중...</div>}
                        {!topStagesLoading && (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '10px' }}>
                                {GAME_PROGRESS_CONFIGS.map(cfg => {
                                    const entry = topStages[cfg.label];
                                    return (
                                        <div key={cfg.label} style={{
                                            padding: '12px', background: '#1e293b',
                                            borderRadius: '8px', border: '1px solid #334155',
                                        }}>
                                            <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '6px' }}>{cfg.label}</div>
                                            {entry ? (
                                                <>
                                                    <div
                                                        style={{ fontWeight: 700, color: '#3b82f6', cursor: 'pointer' }}
                                                        onClick={() => loadUser(entry.uid)}
                                                    >
                                                        {entry.nickname}
                                                    </div>
                                                    <div style={{ fontSize: '12px', color: '#e2e8f0', marginTop: '2px' }}>
                                                        스테이지 {entry.stage}
                                                    </div>
                                                </>
                                            ) : (
                                                <div style={{ color: '#334155', fontSize: '12px' }}>기록 없음</div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        <div style={{ marginTop: '24px', color: '#334155' }}>
                            ← 왼쪽에서 유저를 검색해 선택하세요
                        </div>
                    </div>
                )}
            </div>

            {toast && (
                <div style={toast.ok ? S.toast : S.errorToast}>{toast.msg}</div>
            )}
        </div>
    );
};

export default AdminPage;
