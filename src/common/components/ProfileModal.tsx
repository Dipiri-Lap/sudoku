import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Edit2, Check, Lock, Star, ChevronDown, Palette } from 'lucide-react'; // Lock은 아바타 탭에서 사용
const CoinImg = ({ size = 14 }: { size?: number }) => <img src="/coin_Icon.png" alt="coin" style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0 }} />;
import { updateProfileInfo, getUserProfile, unlockAvatar, getTopRankings, getUserRank, updateActiveTitle, updateAvatarFrame, unlockFrame } from '../../services/rankingService';
import type { UserProfile as UserProfileType } from '../../services/rankingService';
import { SORTED_AVATAR_FRAMES, IS_LOCAL_ENV, findFrame, frameStyle, frameClass, isFrameFree } from '../data/avatarFrames';
import { getIconUrl } from '../../features/queens/context/QueensIconContext';
import { Trophy, Users } from 'lucide-react';
import { useCoins } from '../../context/CoinContext';
import { useChallenges } from '../../context/ChallengeContext';
import { ALL_CHALLENGES, CHALLENGE_MAP, type Challenge, type GameKey } from '../../data/challenges';
import { useSudokuProgress } from '../../context/SudokuProgressContext';
import { useWordSortProgress } from '../../context/WordSortProgressContext';
import { useWordSortHardProgress } from '../../context/WordSortHardProgressContext';
import { useQueensProgress } from '../../context/QueensProgressContext';
import { useSnapSpotProgress } from '../../context/SnapSpotProgressContext';
import { useCrossumProgress } from '../../features/cross-math/stage/progress';
import { useArrowProgress } from '../../features/arrow-puzzle/hooks/useArrowProgress';
import { useJigsawProgress } from '../../features/jigsaw/hooks/useJigsawProgress';
import { useDailyPuzzle } from '../../context/DailyPuzzleContext';
import { challengeTitle, challengeEmoji, challengeTitleText, challengeCondition, frameName } from '../utils/localizedData';

interface ProfileModalProps {
    uid: string;
    currentNickname: string;
    currentPhotoURL: string | null;
    onClose: () => void;
    onSaveSuccess: (newNickname: string, newPhotoURL: string | null) => void;
    onActiveTitleChange?: (titleId: string | null) => void;
    onAvatarFrameChange?: (frameId: string) => void;
}

// 1-40 local avatar IDs (코인으로 해제 가능)
const AVATAR_SEEDS = Array.from({ length: 40 }, (_, i) => String(i + 1));
// 41~ 도전과제 보상 전용 아바타. 획득하기 전에는 목록에 나타나지 않는다.
const REWARD_AVATAR_SEEDS = ['41', '42', '43', '44', '45', '46'];
const MAX_AVATAR_ID = 46;

export const getAvatarUrl = (seed: string) => {
    if (seed.startsWith('http') || seed.startsWith('/')) return seed;
    const num = parseInt(seed, 10);
    const validSeed = (!isNaN(num) && num >= 1 && num <= MAX_AVATAR_ID) ? seed : '1';
    return `/assets/profiles/${validSeed}.png`;
};

/**
 * 게임 표시 이름(common 의 games.<id>.name). Record<GameKey, ...> 이라 게임을 추가하면
 * 여기에 안 넣었을 때 타입 에러로 잡힌다 (예전엔 else 로 흘러 워드스택으로 표시됐다).
 */
const GAME_NAME_KEY = {
    sudoku: 'games.sudoku.name',
    'word-sort': 'games.wordSort.name',
    queens: 'games.queens.name',
    snapspot: 'games.snapspot.name',
    crossum: 'games.crossMath.name',
    arrow: 'games.arrowPuzzle.name',
    jigsaw: 'games.jigsaw.name',
    daily: 'games.daily.name',
} as const satisfies Record<GameKey, string>;

type RewardItem = { kind: 'avatar' | 'frame' | 'cardBack' | 'crown'; id: string };

/** 도전과제가 주는 아이템 보상(아바타·테두리·카드 뒷면) 목록 */
const rewardItems = (c: Challenge): RewardItem[] => [
    ...(c.reward.avatar ? [{ kind: 'avatar' as const, id: c.reward.avatar }] : []),
    ...(c.reward.frame ? [{ kind: 'frame' as const, id: c.reward.frame }] : []),
    ...(c.reward.cardBack ? [{ kind: 'cardBack' as const, id: c.reward.cardBack }] : []),
    ...(c.reward.crown ? [{ kind: 'crown' as const, id: c.reward.crown }] : []),
];


const ProfileModal: React.FC<ProfileModalProps> = ({
    uid,
    currentNickname,
    currentPhotoURL,
    onClose,
    onSaveSuccess,
    onActiveTitleChange,
    onAvatarFrameChange,
}) => {
    const { t } = useTranslation('modals');
    const { t: tc } = useTranslation('common');
    const gameLabel = (g: GameKey) => tc(GAME_NAME_KEY[g]);
    const rewardKindLabel = (k: RewardItem['kind']) => t(`profile.rewardKind.${k}`);
    const { coins, spendCoins } = useCoins();
    const [nickname, setNickname] = useState(currentNickname);
    const [isEditing, setIsEditing] = useState(false);
    const [selectedPhoto, setSelectedPhoto] = useState<string | null>(currentPhotoURL);
    /** 도전과제 보상 아이템 미리보기 팝업 */
    const [rewardPreview, setRewardPreview] = useState<{ challenge: Challenge; item: RewardItem } | null>(null);
    const [unlockedAvatars, setUnlockedAvatars] = useState<string[]>(['1', '2', '3', '4', '5', '6', '7', '8']);
    const [pendingUnlockAvatar, setPendingUnlockAvatar] = useState<string | null>(null);
    const [activeTitle, setActiveTitle] = useState<string | null>(null);
    const [avatarFrame, setAvatarFrame] = useState<string | null>(null);
    const [unlockedFrames, setUnlockedFrames] = useState<string[]>([]);
    const [pendingUnlockFrame, setPendingUnlockFrame] = useState<string | null>(null);
    const [displayPP, setDisplayPP] = useState<number>(0);

    const challenges = useChallenges();
    const { stageProgress, beginnerProgress } = useSudokuProgress();
    const { wordSortProgress } = useWordSortProgress();
    const { wordSortHardProgress } = useWordSortHardProgress();
    const { queensProgress } = useQueensProgress();
    const { snapSpotProgress } = useSnapSpotProgress();
    const { stageProgress: crossumProgress } = useCrossumProgress();
    const { progress: arrowProgress } = useArrowProgress();
    const { progress: jigsawProgress, stars: jigsawStars } = useJigsawProgress();
    const { clearedDates: dailyClearedDates } = useDailyPuzzle();

    /** Returns { current, target } for the challenge's progress bar */
    const getProgress = (challenge: Challenge): { current: number; target: number } => {
        const { source, target } = challenge.progressConfig;
        switch (source) {
            case 'regular_stage':
                return { current: Math.min(stageProgress - 1, target), target };
            case 'beginner_stage':
                return { current: Math.min(beginnerProgress, target), target };
            case 'word_sort_stage':
                return { current: Math.min(wordSortProgress, target), target };
            case 'word_sort_hard_stage':
                return { current: Math.min(wordSortHardProgress, target), target };
            case 'queens_stage':
                return { current: Math.min(queensProgress, target), target };
            case 'snapspot_stage':
                return { current: Math.min(snapSpotProgress, target), target };
            case 'crossum_stage':
                // crossumProgress 는 '도전 중인 스테이지' 라 클리어 수는 -1
                return { current: Math.min(crossumProgress - 1, target), target };
            case 'arrow_stage':
                return { current: Math.min(arrowProgress, target), target };
            case 'jigsaw_stage':
                return { current: Math.min(jigsawProgress, target), target };
            case 'jigsaw_stars':
                return { current: Math.min(jigsawStars, target), target };
            case 'daily_month': {
                const month = challenge.progressConfig.month ?? '';
                const count = [...dailyClearedDates].filter(d => d.startsWith(month)).length;
                return { current: Math.min(count, target), target };
            }
            case 'time_attack': {
                const cleared = challenges.isChallengeCleared(challenge.id) || challenges.isChallengeCompleted(challenge.id);
                return { current: cleared ? 1 : 0, target: 1 };
            }
        }
    };

    /** True when condition is met but reward not yet claimed */
    const isReadyToClaim = (challenge: Challenge): boolean => {
        if (challenges.isChallengeCompleted(challenge.id)) return false;
        const { source } = challenge.progressConfig;
        if (source === 'time_attack') return challenges.isChallengeCleared(challenge.id);
        const { current, target } = getProgress(challenge);
        return current >= target;
    };

    const hasUnclaimed = Object.values(ALL_CHALLENGES).flat().some(c => isReadyToClaim(c));

    // 월간 칭호(오늘의 퍼즐)는 달성하기 전에는 목록에 드러나지 않는다. 달이 계속 추가되므로
    // 진행도 없이 달성한 것(수령 대기 포함)만 보여 준다.
    /** 보상 아이템 그림. 테두리는 지금 내 아바타에 씌운 모습으로 보여준다 */
    const renderRewardVisual = (item: RewardItem, size: number, withAvatar = true) => {
        const myAvatar = selectedPhoto || '/assets/profiles/1.png';
        if (item.kind === 'frame') {
            const bw = Math.max(2, Math.round(size / 24));
            return (
                <div className={frameClass(item.id)} style={{
                    width: size, height: size, borderRadius: Math.round(size * 0.22),
                    ...frameStyle(item.id, bw, withAvatar ? '#cbd5e1' : 'rgba(255,255,255,0.06)', undefined, Math.round(size * 0.22)),
                    overflow: 'hidden', boxSizing: 'border-box',
                }}>
                    {withAvatar && <img src={myAvatar} alt="" onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/assets/profiles/1.png'; }} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
                </div>
            );
        }
        if (item.kind === 'crown') {
            // 왕관 아이콘은 투명 배경이라 어두운 칸 위에 꽉 채우지 않고 얹는다
            return (
                <div style={{
                    width: size, height: size, borderRadius: Math.round(size * 0.22),
                    background: 'linear-gradient(160deg, #3b3570, #241f4d)', border: '2px solid rgba(255,255,255,0.15)',
                    display: 'grid', placeItems: 'center', boxSizing: 'border-box',
                }}>
                    <img src={getIconUrl(item.id)} alt="" style={{ width: '82%', height: '82%', objectFit: 'contain' }} />
                </div>
            );
        }
        const src = item.kind === 'avatar' ? getAvatarUrl(item.id) : `/assets/word-sort/${item.id}.webp`;
        return (
            <img src={src} alt="" style={{
                width: size, height: size, objectFit: 'cover', display: 'block',
                borderRadius: Math.round(size * 0.22),
                border: '2px solid rgba(255,255,255,0.15)', boxSizing: 'border-box',
            }} />
        );
    };

    const visibleChallenges = Object.entries(ALL_CHALLENGES).map(([game, list]) => [
        game,
        game === 'daily' ? list.filter(c => challenges.isChallengeCompleted(c.id) || isReadyToClaim(c)) : list,
    ] as [string, Challenge[]]);

    // Tab & Ranking state
    const [activeTab, setActiveTab] = useState<'avatar' | 'frame' | 'ranking' | 'challenge'>('avatar');
    const [expandedGames, setExpandedGames] = useState<Set<string>>(new Set());
    const toggleGame = (game: string) => setExpandedGames(prev => {
        const next = new Set(prev);
        next.has(game) ? next.delete(game) : next.add(game);
        return next;
    });
    const [topRankings, setTopRankings] = useState<UserProfileType[]>([]);
    const [userRank, setUserRank] = useState<string>('');
    const [isLoadingRankings, setIsLoadingRankings] = useState(false);

    // Mouse drag scroll state
    const scrollRef = useRef<HTMLDivElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [startX, setStartX] = useState(0);
    const [startY, setStartY] = useState(0);
    const [scrollLeft, setScrollLeft] = useState(0);
    const [scrollTop, setScrollTop] = useState(0);

    const handleMouseDown = (e: React.MouseEvent) => {
        if (!scrollRef.current) return;
        setIsDragging(true);
        setStartX(e.pageX - scrollRef.current.offsetLeft);
        setStartY(e.pageY - scrollRef.current.offsetTop);
        setScrollLeft(scrollRef.current.scrollLeft);
        setScrollTop(scrollRef.current.scrollTop);
    };

    const handleMouseLeave = () => {
        setIsDragging(false);
    };

    const handleMouseUp = () => {
        setIsDragging(false);
    };

    const handleMouseMove = (e: React.MouseEvent) => {
        if (!isDragging || !scrollRef.current) return;
        e.preventDefault();
        const x = e.pageX - scrollRef.current.offsetLeft;
        const y = e.pageY - scrollRef.current.offsetTop;
        const walkX = (x - startX) * 1.5; // Scroll speed
        const walkY = (y - startY) * 1.5;
        scrollRef.current.scrollLeft = scrollLeft - walkX;
        scrollRef.current.scrollTop = scrollTop - walkY;
    };

    useEffect(() => {
        const fetchProfile = async () => {
            const profile = await getUserProfile(uid);
            if (profile.unlockedAvatars) {
                setUnlockedAvatars(profile.unlockedAvatars);
            }
            setAvatarFrame(profile.avatarFrame ?? null);
            setUnlockedFrames(profile.unlockedFrames ?? []);
            if (profile.activeTitle !== undefined) {
                setActiveTitle(profile.activeTitle ?? null);
            }

            setDisplayPP(profile.puzzlePower || 0);
            const r = await getUserRank(profile.puzzlePower || 0);
            setUserRank(r);
        };
        fetchProfile();
    }, [uid]);

    const handleSetFrame = async (id: string) => {
        setAvatarFrame(id);
        onAvatarFrameChange?.(id);
        try {
            await updateAvatarFrame(uid, id);
        } catch (e) {
            console.error('Failed to save avatar frame:', e);
        }
    };

    // 보상 테두리는 아바타처럼 도전과제 조건을 채우면(보상 수령 전이라도) 나타나고 쓸 수 있다.
    const isRewardFrameEarned = (frameId: string): boolean => {
        const source = Object.values(ALL_CHALLENGES).flat().find(c => c.reward.frame === frameId);
        return !!source && (challenges.isChallengeCompleted(source.id) || isReadyToClaim(source));
    };

    const isFrameUnlocked = (id: string): boolean => {
        const f = findFrame(id);
        return isFrameFree(f) || unlockedFrames.includes(id)
            // 보상 테두리는 로컬에서는 조건 없이 고를 수 있다(확인용)
            || (!!f.rewardOnly && (IS_LOCAL_ENV || isRewardFrameEarned(id)));
    };

    const handleFrameClick = async (id: string) => {
        const f = findFrame(id);
        if (f.rewardOnly && isFrameUnlocked(id) && !unlockedFrames.includes(id) && isRewardFrameEarned(id)) {
            // 조건을 채웠지만 아직 계정에 기록되지 않았다면 지금 기록한다
            try {
                await unlockFrame(uid, id);
                setUnlockedFrames(prev => [...prev, id]);
            } catch (e) {
                console.error('Failed to grant reward frame:', e);
                return;
            }
        }
        if (isFrameUnlocked(id)) {
            handleSetFrame(id);
        } else {
            setPendingUnlockFrame(id);
        }
    };

    const handleConfirmUnlockFrame = async () => {
        if (!pendingUnlockFrame) return;
        const id = pendingUnlockFrame;
        const cost = findFrame(id).price ?? 0;
        const success = await spendCoins(cost);
        if (!success) {
            alert(t('profile.alert.notEnoughCoins'));
            setPendingUnlockFrame(null);
            return;
        }
        try {
            await unlockFrame(uid, id);
            setUnlockedFrames(prev => [...prev, id]);
            setPendingUnlockFrame(null);
            await handleSetFrame(id);
        } catch (e) {
            console.error('Failed to unlock frame:', e);
            alert(t('profile.alert.unlockError'));
        }
    };

    const handleSetTitle = async (id: string | null) => {
        setActiveTitle(id);
        onActiveTitleChange?.(id);
        await updateActiveTitle(uid, id);
    };

    useEffect(() => {
        if (activeTab === 'ranking') {
            const fetchRankings = async () => {
                setIsLoadingRankings(true);
                const rankings = await getTopRankings(100);
                setTopRankings(rankings);
                setIsLoadingRankings(false);
            };
            fetchRankings();
        }
    }, [activeTab]);

    // 보상 아바타는 해당 도전과제 조건을 채우면(보상 수령 전이라도) 바로 나타나고 쓸 수 있다.
    const isRewardAvatarEarned = (avatarId: string): boolean => {
        const source = Object.values(ALL_CHALLENGES).flat().find(c => c.reward.avatar === avatarId);
        return !!source && (challenges.isChallengeCompleted(source.id) || isReadyToClaim(source));
    };
    const isAvatarUnlocked = (avatarId: string): boolean =>
        unlockedAvatars.includes(avatarId)
        // 보상 아바타는 로컬에서는 조건 없이 고를 수 있다(확인용)
        || (REWARD_AVATAR_SEEDS.includes(avatarId) && (IS_LOCAL_ENV || isRewardAvatarEarned(avatarId)));

    const handleAvatarClick = async (avatarId: string) => {
        const url = getAvatarUrl(avatarId);

        if (REWARD_AVATAR_SEEDS.includes(avatarId) && isRewardAvatarEarned(avatarId) && !unlockedAvatars.includes(avatarId)) {
            try {
                await unlockAvatar(uid, avatarId);
                setUnlockedAvatars(prev => [...prev, avatarId]);
            } catch (e) {
                console.error('Failed to grant reward avatar:', e);
                return;
            }
        }

        if (isAvatarUnlocked(avatarId)) {
            setSelectedPhoto(url);
            await updateProfileInfo(uid, { nickname: nickname.trim(), photoURL: url || undefined });
            onSaveSuccess(nickname.trim(), url);
            return;
        }

        setPendingUnlockAvatar(avatarId);
    };

    const handleNicknameSave = async () => {
        if (!nickname.trim()) return;
        setIsEditing(false);
        try {
            await updateProfileInfo(uid, { nickname: nickname.trim(), photoURL: selectedPhoto || undefined });
            onSaveSuccess(nickname.trim(), selectedPhoto);
        } catch (e) {
            console.error('Failed to update nickname:', e);
        }
    };

    const handleConfirmUnlock = async () => {
        if (!pendingUnlockAvatar) return;

        const avatarId = pendingUnlockAvatar;
        const url = getAvatarUrl(avatarId);
        const cost = 100;

        const success = await spendCoins(cost);
        if (success) {
            try {
                await unlockAvatar(uid, avatarId);
                setUnlockedAvatars(prev => [...prev, avatarId]);
                setSelectedPhoto(url);
                setPendingUnlockAvatar(null);
                await updateProfileInfo(uid, { nickname: nickname.trim(), photoURL: url || undefined });
                onSaveSuccess(nickname.trim(), url);
            } catch (e) {
                console.error('Failed to unlock avatar:', e);
                alert(t('profile.alert.unlockError'));
            }
        } else {
            alert(t('profile.alert.notEnoughCoins'));
            setPendingUnlockAvatar(null);
        }
    };

    return (
        <>
        <style>{`
            @keyframes shimmer {
                0%   { transform: skewX(-20deg) translateX(-200%); }
                100% { transform: skewX(-20deg) translateX(600%); }
            }
        `}</style>
        <div style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 3000,
            padding: '1rem'
        }}>
            <div style={{
                backgroundColor: '#64748b',
                borderRadius: '16px',
                width: '100%',
                maxWidth: '400px',
                height: '650px',
                position: 'relative',
                boxShadow: '0 10px 25px rgba(0,0,0,0.3)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden'
            }}>
                {/* Header */}
                <div style={{
                    padding: '1rem',
                    textAlign: 'center',
                    borderBottom: '1px solid rgba(255,255,255,0.1)',
                    position: 'relative',
                    flexShrink: 0
                }}>
                    <h2 style={{ margin: 0, color: 'white', fontSize: '1.2rem', textShadow: '0 2px 4px rgba(0,0,0,0.3)' }}>{t('profile.title')}</h2>
                    <button
                        onClick={onClose}
                        style={{
                            position: 'absolute',
                            right: '1rem',
                            top: '50%',
                            transform: 'translateY(-50%)',
                            background: 'transparent',
                            border: 'none',
                            color: '#ef4444',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                        }}
                    >
                        <X size={24} style={{ filter: 'drop-shadow(0 2px 2px rgba(0,0,0,0.2))' }} />
                    </button>
                </div>

                {/* Content Area */}
                <div style={{
                    padding: '1.5rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '1.2rem',
                    flex: 1,
                    overflow: 'hidden' // Main area doesn't scroll
                }}>

                    {/* Top Row: Current Avatar & Nickname Edit */}
                    <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexShrink: 0 }}>
                        <div className={frameClass(avatarFrame)} style={{
                            width: '70px',
                            height: '70px',
                            borderRadius: '16px',
                            ...frameStyle(avatarFrame, 3, '#cbd5e1', '0 4px 10px rgba(0,0,0,0.2)', 16),
                            overflow: 'hidden',
                            flexShrink: 0,
                        }}>
                            <img
                                src={selectedPhoto || '/assets/profiles/1.png'}
                                alt="Current"
                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                        </div>

                        <div style={{ flex: 1, position: 'relative' }}>
                            <div style={{ color: '#e2e8f0', fontSize: '0.8rem', marginBottom: '4px', fontWeight: 'bold' }}>{t('profile.nickname')}</div>
                            {isEditing ? (
                                <div style={{ display: 'flex', gap: '0.4rem' }}>
                                    <input
                                        type="text"
                                        value={nickname}
                                        onChange={e => setNickname(e.target.value)}
                                        maxLength={12}
                                        autoFocus
                                        style={{
                                            flex: 1,
                                            padding: '0.5rem 0.8rem',
                                            borderRadius: '8px',
                                            border: 'none',
                                            backgroundColor: '#334155',
                                            color: 'white',
                                            fontSize: '1rem',
                                            outline: 'none',
                                            boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.2)',
                                            width: '100%'
                                        }}
                                    />
                                    <button
                                        onClick={handleNicknameSave}
                                        style={{
                                            background: '#22c55e',
                                            border: 'none',
                                            borderRadius: '8px',
                                            color: 'white',
                                            cursor: 'pointer',
                                            padding: '0.5rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center'
                                        }}
                                    >
                                        <Check size={18} />
                                    </button>
                                </div>
                            ) : (
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    backgroundColor: '#334155',
                                    padding: '0.5rem 0.8rem',
                                    borderRadius: '8px',
                                    boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.2)'
                                }}>
                                    <span style={{ color: 'white', fontSize: '1.1rem', fontWeight: 600 }}>
                                        {nickname}
                                    </span>
                                    <button
                                        onClick={() => setIsEditing(true)}
                                        style={{
                                            background: '#22c55e',
                                            border: 'none',
                                            borderRadius: '8px',
                                            color: 'white',
                                            cursor: 'pointer',
                                            padding: '0.4rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center'
                                        }}
                                    >
                                        <Edit2 size={14} />
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Tabs */}
                    <div style={{
                        display: 'flex',
                        background: '#1e293b',
                        borderRadius: '12px',
                        padding: '4px',
                        gap: '4px',
                        flexShrink: 0
                    }}>
                        {([
                            { key: 'avatar',    icon: <Edit2 size={14} />,  label: t('profile.tabs.avatar') },
                            { key: 'frame',     icon: <Palette size={14} />, label: t('profile.tabs.frame') },
                            { key: 'ranking',   icon: <Trophy size={14} />, label: t('profile.tabs.ranking') },
                            { key: 'challenge', icon: <Star size={14} />,   label: t('profile.tabs.challenge') },
                        ] as const).map(({ key, icon, label }) => (
                            <button
                                key={key}
                                onClick={() => setActiveTab(key)}
                                style={{
                                    flex: 1,
                                    padding: '0.55rem 0.1rem',
                                    border: 'none',
                                    borderRadius: '8px',
                                    background: activeTab === key ? '#475569' : 'transparent',
                                    color: activeTab === key ? 'white' : '#94a3b8',
                                    cursor: 'pointer',
                                    fontSize: '0.7rem',
                                    fontWeight: 'bold',
                                    whiteSpace: 'nowrap',
                                    minWidth: 0,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '3px',
                                    transition: 'all 0.2s'
                                }}
                            >
                                {icon}{label}
                                {key === 'challenge' && hasUnclaimed && (
                                    <span style={{
                                        width: '14px', height: '14px', borderRadius: '50%',
                                        background: '#ef4444', color: 'white',
                                        fontSize: '0.6rem', fontWeight: '900',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        flexShrink: 0
                                    }}>!</span>
                                )}
                            </button>
                        ))}
                    </div>

                    {activeTab === 'avatar' ? (
                        <>
                            {/* Coins Info */}
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '0.7rem 1rem',
                                backgroundColor: '#1e293b',
                                borderRadius: '12px',
                                border: '1px solid rgba(255,255,255,0.1)',
                                flexShrink: 0
                            }}>
                                <span style={{ color: '#94a3b8', fontSize: '0.85rem' }}>{t('coinShop.owned')}</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                    <CoinImg size={16} />
                                    <span style={{ color: '#fde047', fontWeight: 'bold', fontSize: '1rem' }}>{coins.toLocaleString()}</span>
                                </div>
                            </div>

                            {/* Avatar Grid - ONLY THIS AREA SCROLLS */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', flex: 1, minHeight: 0 }}>
                                <div style={{ color: '#e2e8f0', fontSize: '0.9rem', fontWeight: 'bold', flexShrink: 0 }}>{t('profile.chooseAvatar')}</div>
                                <div 
                                    ref={scrollRef}
                                    onMouseDown={handleMouseDown}
                                    onMouseLeave={handleMouseLeave}
                                    onMouseUp={handleMouseUp}
                                    onMouseMove={handleMouseMove}
                                    style={{
                                        backgroundColor: '#475569',
                                        borderRadius: '16px',
                                        padding: '1rem',
                                        overflowY: 'auto',
                                        cursor: isDragging ? 'grabbing' : 'grab',
                                        userSelect: 'none',
                                        flex: 1,
                                        scrollBehavior: isDragging ? 'auto' : 'smooth'
                                    }}
                                >
                                    <div style={{
                                        display: 'grid',
                                        gridTemplateColumns: 'repeat(4, 1fr)',
                                        gap: '0.8rem',
                                    }}>
                                        {[...AVATAR_SEEDS, ...REWARD_AVATAR_SEEDS.filter(isAvatarUnlocked)].map((seed) => {
                                            const url = getAvatarUrl(seed);
                                            const isSelected = selectedPhoto === url;
                                            const isUnlocked = isAvatarUnlocked(seed);

                                            return (
                                                <div
                                                    key={seed}
                                                    onClick={() => !isDragging && handleAvatarClick(seed)}
                                                    style={{
                                                        position: 'relative',
                                                        aspectRatio: '1',
                                                        borderRadius: '12px',
                                                        overflow: 'hidden',
                                                        backgroundColor: '#cbd5e1',
                                                        cursor: 'pointer',
                                                        border: isSelected ? '3px solid #4ade80' : 'none',
                                                        transition: 'transform 0.1s',
                                                        transform: isSelected ? 'scale(1.05)' : 'scale(1)',
                                                        filter: isUnlocked ? 'none' : 'grayscale(0.8) brightness(0.7)'
                                                    }}
                                                >
                                                    <img draggable={false} src={url} alt={seed} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />

                                                    {!isUnlocked && (
                                                        <div style={{
                                                            position: 'absolute',
                                                            inset: 0,
                                                            display: 'flex',
                                                            flexDirection: 'column',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            background: 'rgba(0,0,0,0.3)',
                                                            gap: '2px'
                                                        }}>
                                                            <Lock size={16} color="white" />
                                                            <span style={{ color: 'white', fontSize: '0.6rem', fontWeight: 'bold' }}>100</span>
                                                        </div>
                                                    )}

                                                    {isSelected && isUnlocked && (
                                                        <div style={{
                                                            position: 'absolute',
                                                            bottom: '2px',
                                                            right: '2px',
                                                            background: '#4ade80',
                                                            borderRadius: '50%',
                                                            padding: '2px',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            border: '2px solid #475569'
                                                        }}>
                                                            <Check size={12} color="white" strokeWidth={4} />
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        </>
                    ) : activeTab === 'frame' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', flex: 1, minHeight: 0 }}>
                            <div style={{ color: '#e2e8f0', fontSize: '0.9rem', fontWeight: 'bold', flexShrink: 0 }}>{t('profile.chooseFrame')}</div>
                            <div style={{
                                backgroundColor: '#475569',
                                borderRadius: '16px',
                                padding: '1rem',
                                overflowY: 'auto',
                                flex: 1,
                            }}>
                                <div style={{
                                    display: 'grid',
                                    gridTemplateColumns: 'repeat(4, 1fr)',
                                    gap: '0.8rem',
                                }}>
                                    {SORTED_AVATAR_FRAMES.filter(f => !f.rewardOnly || isFrameUnlocked(f.id)).map(f => {
                                        const isSelected = findFrame(avatarFrame).id === f.id;
                                        const unlocked = isFrameUnlocked(f.id);
                                        return (
                                            <div
                                                key={f.id}
                                                onClick={() => handleFrameClick(f.id)}
                                                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                                            >
                                                <div className={frameClass(f.id)} style={{
                                                    position: 'relative',
                                                    width: '100%',
                                                    aspectRatio: '1',
                                                    borderRadius: '12px',
                                                    overflow: 'hidden',
                                                    ...frameStyle(f.id, 4, '#334155', isSelected ? '0 0 0 3px #4ade80' : undefined, 12),
                                                    filter: unlocked ? 'none' : 'brightness(0.65)',
                                                    transition: 'transform 0.1s',
                                                    transform: isSelected ? 'scale(1.05)' : 'scale(1)',
                                                }}>
                                                    {!unlocked && (
                                                        <div style={{
                                                            position: 'absolute', inset: 0,
                                                            display: 'flex', flexDirection: 'column',
                                                            alignItems: 'center', justifyContent: 'center',
                                                            gap: '2px'
                                                        }}>
                                                            <Lock size={16} color="white" />
                                                            <span style={{ color: 'white', fontSize: '0.6rem', fontWeight: 'bold' }}>{f.price}</span>
                                                        </div>
                                                    )}
                                                    {isSelected && (
                                                        <div style={{
                                                            position: 'absolute',
                                                            bottom: '2px',
                                                            right: '2px',
                                                            background: '#4ade80',
                                                            borderRadius: '50%',
                                                            padding: '2px',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            border: '2px solid #475569'
                                                        }}>
                                                            <Check size={12} color="white" strokeWidth={4} />
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    ) : activeTab === 'challenge' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', flex: 1, minHeight: 0 }}>
                            {/* Puzzle Power summary */}
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '0.7rem 1rem',
                                backgroundColor: '#1e293b',
                                borderRadius: '12px',
                                flexShrink: 0
                            }}>
                                <span style={{ color: '#94a3b8', fontSize: '0.85rem' }}>{t('profile.puzzlePower')}</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                    <Star size={14} color="#f59e0b" fill="#f59e0b" />
                                    <span style={{ color: '#f59e0b', fontWeight: 'bold', fontSize: '1rem' }}>
                                        {displayPP.toLocaleString()}
                                    </span>
                                </div>
                            </div>

                            {/* Challenge list */}
                            <div
                                ref={scrollRef}
                                onMouseDown={handleMouseDown}
                                onMouseLeave={handleMouseLeave}
                                onMouseUp={handleMouseUp}
                                onMouseMove={handleMouseMove}
                                style={{
                                    backgroundColor: '#475569',
                                    borderRadius: '16px',
                                    padding: '0.6rem',
                                    overflowY: 'auto',
                                    cursor: isDragging ? 'grabbing' : 'grab',
                                    userSelect: 'none',
                                    flex: 1,
                                }}
                            >
                                {visibleChallenges.map(([game, list]) =>
                                    list.length === 0 ? null : (
                                        <div key={game}>
                                            {/* Game section header (toggle) */}
                                            <button
                                                onClick={() => toggleGame(game)}
                                                style={{
                                                    width: '100%',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    padding: '0.5rem 0.4rem',
                                                    background: 'none',
                                                    border: 'none',
                                                    cursor: 'pointer',
                                                    color: '#94a3b8',
                                                }}
                                            >
                                                <ChevronDown size={14} style={{ transition: 'transform 0.2s', transform: expandedGames.has(game) ? 'rotate(0deg)' : 'rotate(-90deg)', flexShrink: 0 }} />
                                                <span style={{ fontSize: '0.72rem', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                                                    {GAME_NAME_KEY[game as GameKey] ? gameLabel(game as GameKey) : game}
                                                    {game !== 'daily' && (
                                                        <span style={{ marginLeft: '5px', fontSize: '0.65rem', color: '#64748b' }}>
                                                            ({list.filter(c => challenges.isChallengeCompleted(c.id)).length}/{list.length})
                                                        </span>
                                                    )}
                                                </span>
                                            </button>
                                            {expandedGames.has(game) && (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '0.4rem' }}>
                                                {list.map((challenge) => {
                                                    const completed = challenges.isChallengeCompleted(challenge.id);
                                                    const cleared = isReadyToClaim(challenge);
                                                    const { current, target } = getProgress(challenge);
                                                    const emoji = challengeEmoji(challenge);
                                                    const titleText = challengeTitleText(challenge);
                                                    const done = cleared || completed;
                                                    return (
                                                        <div
                                                            key={challenge.id}
                                                            style={{
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                gap: '10px',
                                                                padding: '0.7rem 0.75rem',
                                                                borderRadius: '12px',
                                                                backgroundColor: completed
                                                                    ? 'rgba(34,197,94,0.07)'
                                                                    : cleared
                                                                        ? 'rgba(251,191,36,0.08)'
                                                                        : 'rgba(0,0,0,0.18)',
                                                                border: completed
                                                                    ? '1px solid rgba(34,197,94,0.22)'
                                                                    : cleared
                                                                        ? '1px solid rgba(251,191,36,0.32)'
                                                                        : '1px solid transparent',
                                                            }}
                                                        >
                                                            {/* Emoji icon */}
                                                            <div style={{
                                                                width: '46px',
                                                                height: '46px',
                                                                borderRadius: '12px',
                                                                backgroundColor: completed
                                                                    ? 'rgba(34,197,94,0.18)'
                                                                    : cleared
                                                                        ? 'rgba(251,191,36,0.18)'
                                                                        : 'rgba(255,255,255,0.07)',
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'center',
                                                                flexShrink: 0,
                                                                fontSize: '1.5rem',
                                                                filter: done ? 'none' : 'grayscale(0.7) opacity(0.5)',
                                                            }}>
                                                                {emoji}
                                                            </div>

                                                            {/* Middle: title / condition / progress */}
                                                            <div style={{ flex: 1, minWidth: 0 }}>
                                                                <div style={{
                                                                    color: completed ? '#86efac' : cleared ? '#fde047' : '#e2e8f0',
                                                                    fontSize: '0.83rem',
                                                                    fontWeight: 'bold',
                                                                    whiteSpace: 'nowrap',
                                                                    overflow: 'hidden',
                                                                    textOverflow: 'ellipsis',
                                                                }}>
                                                                    {titleText}
                                                                </div>
                                                                <div style={{ color: '#94a3b8', fontSize: '0.68rem', marginTop: '2px', lineHeight: 1.3 }}>
                                                                    {challengeCondition(challenge)}
                                                                </div>
                                                                {/* Progress bar */}
                                                                {challenge.progressConfig.source !== 'daily_month' && <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginTop: '5px' }}>
                                                                    <div style={{
                                                                        flex: 1,
                                                                        height: '4px',
                                                                        borderRadius: '2px',
                                                                        backgroundColor: 'rgba(255,255,255,0.08)',
                                                                    }}>
                                                                        <div style={{
                                                                            height: '100%',
                                                                            borderRadius: '2px',
                                                                            width: `${Math.min((current / target) * 100, 100)}%`,
                                                                            backgroundColor: completed ? '#4ade80' : '#fbbf24',
                                                                            transition: 'width 0.4s ease',
                                                                        }} />
                                                                    </div>
                                                                    <span style={{ fontSize: '0.62rem', color: '#64748b', flexShrink: 0 }}>
                                                                        {current}/{target}
                                                                    </span>
                                                                </div>}
                                                            </div>

                                                            {/* Item rewards (avatar / frame / card back) — tap to preview */}
                                                            {rewardItems(challenge).length > 0 && (
                                                                <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                                                                    {rewardItems(challenge).map((item) => (
                                                                        <button
                                                                            key={item.kind + item.id}
                                                                            onClick={() => setRewardPreview({ challenge, item })}
                                                                            title={t('profile.rewardPreview', { kind: rewardKindLabel(item.kind) })}
                                                                            style={{
                                                                                position: 'relative', padding: '5px', border: 'none',
                                                                                background: 'transparent', cursor: 'pointer',
                                                                                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px',
                                                                            }}
                                                                        >
                                                                            <div style={{ filter: completed || cleared ? 'none' : 'brightness(0.85) saturate(0.75)' }}>
                                                                                {renderRewardVisual(item, 34, false)}
                                                                            </div>
                                                                            <span style={{
                                                                                position: 'absolute', right: '0px', top: '0px',
                                                                                width: '15px', height: '15px', borderRadius: '50%',
                                                                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                                                fontSize: '0.55rem',
                                                                                background: completed ? '#22c55e' : cleared ? '#f59e0b' : '#475569',
                                                                                border: '1.5px solid #1e293b', color: 'white',
                                                                            }}>
                                                                                {completed ? <Check size={9} strokeWidth={4} /> : cleared ? '!' : <Lock size={8} strokeWidth={3} />}
                                                                            </span>
                                                                            <span style={{ fontSize: '0.55rem', color: completed ? '#86efac' : cleared ? '#fde047' : '#64748b', fontWeight: 'bold' }}>
                                                                                {rewardKindLabel(item.kind)}
                                                                            </span>
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                            )}

                                                            {/* Reward box / action */}
                                                            {completed ? (
                                                                <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', minWidth: '62px' }}>
                                                                    <button
                                                                        onClick={() => handleSetTitle(activeTitle === challenge.id ? null : challenge.id)}
                                                                        style={{
                                                                            width: '100%',
                                                                            padding: '0.35rem 0.4rem',
                                                                            borderRadius: '8px',
                                                                            border: activeTitle === challenge.id
                                                                                ? '1px solid rgba(251,191,36,0.6)'
                                                                                : '1px solid rgba(255,255,255,0.12)',
                                                                            background: activeTitle === challenge.id
                                                                                ? 'linear-gradient(135deg, rgba(245,158,11,0.35), rgba(251,191,36,0.2))'
                                                                                : 'rgba(255,255,255,0.06)',
                                                                            color: activeTitle === challenge.id ? '#fde047' : '#94a3b8',
                                                                            cursor: 'pointer',
                                                                            fontSize: '0.6rem',
                                                                            fontWeight: 'bold',
                                                                            display: 'flex',
                                                                            flexDirection: 'column',
                                                                            alignItems: 'center',
                                                                            gap: '2px',
                                                                        }}
                                                                    >
                                                                        {activeTitle === challenge.id
                                                                            ? <><span>🏷</span><span>{t('profile.challenge.inUse')}</span></>
                                                                            : <><Check size={12} color="#4ade80" strokeWidth={3} /><span style={{ color: '#4ade80' }}>{t('profile.challenge.setTitle')}</span></>
                                                                        }
                                                                    </button>
                                                                </div>
                                                            ) : cleared ? (
                                                                <button
                                                                    onClick={async () => {
                                                                        const c = await challenges.claimReward(challenge.id);
                                                                        if (!c) return;
                                                                        setDisplayPP(p => p + c.reward.puzzle_power);
                                                                        const avatarId = c.reward.avatar;
                                                                        if (avatarId) {
                                                                            try {
                                                                                await unlockAvatar(uid, avatarId);
                                                                                setUnlockedAvatars(prev => prev.includes(avatarId) ? prev : [...prev, avatarId]);
                                                                            } catch (e) {
                                                                                console.error('Failed to grant reward avatar:', e);
                                                                            }
                                                                        }
                                                                        const frameId = c.reward.frame;
                                                                        if (frameId) {
                                                                            try {
                                                                                await unlockFrame(uid, frameId);
                                                                                setUnlockedFrames(prev => prev.includes(frameId) ? prev : [...prev, frameId]);
                                                                            } catch (e) {
                                                                                console.error('Failed to grant reward frame:', e);
                                                                            }
                                                                        }
                                                                    }}
                                                                    style={{
                                                                        flexShrink: 0,
                                                                        padding: '0.45rem 0.6rem',
                                                                        borderRadius: '10px',
                                                                        border: '1px solid rgba(251,191,36,0.5)',
                                                                        background: 'linear-gradient(160deg, rgba(245,158,11,0.35), rgba(251,191,36,0.2))',
                                                                        cursor: 'pointer',
                                                                        display: 'flex',
                                                                        flexDirection: 'column',
                                                                        alignItems: 'flex-start',
                                                                        gap: '3px',
                                                                        minWidth: '62px',
                                                                        boxShadow: '0 0 8px rgba(251,191,36,0.15)',
                                                                    }}
                                                                >
                                                                    {challenge.reward.puzzle_power > 0 && (
                                                                        <span style={{ fontSize: '0.65rem', color: '#fde047', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                                            <Star size={10} fill="#fde047" color="#fde047" />{t('profile.challenge.puzzlePowerPlus', { n: challenge.reward.puzzle_power })}
                                                                        </span>
                                                                    )}
                                                                    <span style={{ fontSize: '0.65rem', color: '#fde047', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                                        <CoinImg size={10} />{t('profile.challenge.coinPlus', { n: challenge.reward.coin })}
                                                                    </span>
                                                                    <span style={{ fontSize: '0.58rem', color: '#fbbf24', marginTop: '1px', alignSelf: 'center' }}>{t('profile.challenge.claim')}</span>
                                                                </button>
                                                            ) : (
                                                                <div style={{
                                                                    flexShrink: 0,
                                                                    padding: '0.45rem 0.6rem',
                                                                    borderRadius: '10px',
                                                                    backgroundColor: 'rgba(0,0,0,0.2)',
                                                                    border: '1px solid rgba(255,255,255,0.06)',
                                                                    display: 'flex',
                                                                    flexDirection: 'column',
                                                                    alignItems: 'flex-start',
                                                                    justifyContent: 'center',
                                                                    gap: '3px',
                                                                    minWidth: '62px',
                                                                }}>
                                                                    <span style={{ fontSize: '0.65rem', color: '#475569', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                                        <Star size={10} fill="#475569" color="#475569" />{t('profile.challenge.puzzlePowerPlus', { n: challenge.reward.puzzle_power })}
                                                                    </span>
                                                                    <span style={{ fontSize: '0.65rem', color: '#475569', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                                        <CoinImg size={10} />{t('profile.challenge.coinPlus', { n: challenge.reward.coin })}
                                                                    </span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                            )}
                                        </div>
                                    )
                                )}
                            </div>
                        </div>
                    ) : (
                        <>
                            {/* Current User Ranking Info */}
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '0.8rem 1.2rem',
                                backgroundColor: '#1e293b',
                                borderRadius: '12px',
                                border: '1px solid rgba(59, 130, 246, 0.3)',
                                flexShrink: 0
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <div className={frameClass(avatarFrame)} style={{
                                        width: '32px',
                                        height: '32px',
                                        borderRadius: '8px',
                                        overflow: 'hidden',
                                        ...frameStyle(avatarFrame, 2, '#cbd5e1', undefined, 8)
                                    }}>
                                        <img src={selectedPhoto || '/assets/profiles/1.png'} alt="Me" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                    </div>
                                    <span style={{ fontSize: '0.9rem', color: 'white', fontWeight: 'bold' }}>{t('profile.ranking.myRank')}</span>
                                </div>
                                <div style={{ textAlign: 'right' }}>
                                    <div style={{ fontSize: '1rem', color: '#3b82f6', fontWeight: '900' }}>#{userRank}</div>
                                </div>
                            </div>

                            {/* Global Ranking - ONLY THIS AREA SCROLLS */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', flex: 1, minHeight: 0 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                                    <div style={{ color: '#e2e8f0', fontSize: '0.9rem', fontWeight: 'bold' }}>{t('profile.ranking.top100')}</div>
                                    <div style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                        <Users size={12} /> {t('profile.ranking.players', { count: topRankings.length })}
                                    </div>
                                </div>
                                <div 
                                    ref={scrollRef}
                                    onMouseDown={handleMouseDown}
                                    onMouseLeave={handleMouseLeave}
                                    onMouseUp={handleMouseUp}
                                    onMouseMove={handleMouseMove}
                                    style={{
                                        backgroundColor: '#475569',
                                        borderRadius: '16px',
                                        padding: '0.5rem',
                                        overflowY: 'auto',
                                        cursor: isDragging ? 'grabbing' : 'grab',
                                        userSelect: 'none',
                                        flex: 1,
                                        scrollBehavior: isDragging ? 'auto' : 'smooth'
                                    }}
                                >
                                    {isLoadingRankings ? (
                                        <div style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8' }}>{t('profile.ranking.loading')}</div>
                                    ) : (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                            {(() => {
                                                // 동점 처리: 같은 puzzlePower는 같은 등수, 다음 등수는 건너뜀
                                                const ranks: number[] = [];
                                                let currentRank = 1;
                                                for (let i = 0; i < topRankings.length; i++) {
                                                    if (i > 0 && topRankings[i].puzzlePower !== topRankings[i - 1].puzzlePower) {
                                                        currentRank = i + 1;
                                                    }
                                                    ranks.push(currentRank);
                                                }
                                                return topRankings.map((user, index) => {
                                                const rank = ranks[index];
                                                const isMe = user.uid === uid;
                                                const avatar = user.photoURL ? getAvatarUrl(user.photoURL) : '/assets/profiles/1.png';
                                                const opacity = Math.max(0.06, 1 - (index / topRankings.length) * 0.82);
                                                const barColor = rank === 1
                                                    ? `rgba(253,224,71,${(0.35 * opacity).toFixed(2)})`
                                                    : rank === 2
                                                        ? `rgba(226,232,240,${(0.28 * opacity).toFixed(2)})`
                                                        : rank === 3
                                                            ? `rgba(251,146,60,${(0.32 * opacity).toFixed(2)})`
                                                            : isMe
                                                                ? `rgba(59,130,246,${(0.30 * opacity).toFixed(2)})`
                                                                : `rgba(148,163,184,${(0.18 * opacity).toFixed(2)})`;

                                                return (
                                                    <div
                                                        key={user.uid}
                                                        style={{
                                                            position: 'relative',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '12px',
                                                            padding: '0.6rem 0.8rem',
                                                            borderRadius: '10px',
                                                            backgroundColor: isMe ? 'rgba(59, 130, 246, 0.08)' : 'transparent',
                                                            border: isMe ? '1px solid rgba(59, 130, 246, 0.3)' : '1px solid transparent',
                                                            overflow: 'hidden'
                                                        }}
                                                    >
                                                        {/* Background bar */}
                                                        <div style={{
                                                            position: 'absolute', left: 0, top: 0, bottom: 0,
                                                            width: '100%',
                                                            background: barColor,
                                                            borderRadius: '10px',
                                                            pointerEvents: 'none',
                                                            overflow: 'hidden'
                                                        }}>
                                                            {/* shimmer 주석처리
                                                            {rank <= 3 && (
                                                                <div style={{
                                                                    position: 'absolute', top: '-50%', bottom: '-50%',
                                                                    width: '25%',
                                                                    background: rank === 1
                                                                        ? 'linear-gradient(90deg, transparent, rgba(255,220,50,0.7), transparent)'
                                                                        : rank === 2
                                                                            ? 'linear-gradient(90deg, transparent, rgba(220,230,255,0.6), transparent)'
                                                                            : 'linear-gradient(90deg, transparent, rgba(255,160,80,0.6), transparent)',
                                                                    animation: 'shimmer 2.2s ease-in-out infinite',
                                                                    animationDelay: rank === 1 ? '0s' : rank === 2 ? '0.5s' : '1s'
                                                                }} />
                                                            )}
                                                            */}
                                                        </div>
                                                        <div style={{
                                                            width: '24px',
                                                            fontSize: rank <= 3 ? '1.5rem' : '0.85rem',
                                                            fontWeight: '900',
                                                            color: '#94a3b8',
                                                            textAlign: 'center',
                                                            marginLeft: rank <= 3 ? '-6px' : '0'
                                                        }}>
                                                            {rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : rank}
                                                        </div>
                                                        <div className={frameClass(isMe ? avatarFrame : user.avatarFrame)} style={{
                                                            width: '36px',
                                                            height: '36px',
                                                            borderRadius: '8px',
                                                            overflow: 'hidden',
                                                            flexShrink: 0,
                                                            ...frameStyle(isMe ? avatarFrame : user.avatarFrame, 2, '#cbd5e1', undefined, 8)
                                                        }}>
                                                            <img draggable={false} src={avatar} alt={user.nickname} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                                        </div>
                                                        <div style={{ flex: 1, minWidth: 0 }}>
                                                            <div style={{
                                                                color: 'white',
                                                                fontSize: '0.9rem',
                                                                fontWeight: 'bold',
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                gap: '5px',
                                                                overflow: 'hidden'
                                                            }}>
                                                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.nickname}</span>
                                                                {isMe && <span style={{ fontSize: '0.7rem', color: '#3b82f6', flexShrink: 0 }}>{t('profile.ranking.me')}</span>}
                                                                {user.activeTitle && CHALLENGE_MAP[user.activeTitle] && (
                                                                    <span style={{ fontSize: '0.6rem', fontWeight: 700, color: '#fde047', background: 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.3)', borderRadius: '3px', padding: '0 4px', flexShrink: 0, whiteSpace: 'nowrap' }}>
                                                                        {challengeTitle(CHALLENGE_MAP[user.activeTitle])}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div style={{ color: '#94a3b8', fontSize: '0.75rem' }}>
                                                                {t('profile.ranking.puzzlePower', { n: user.puzzlePower.toLocaleString() })}
                                                            </div>
                                                        </div>
                                                        <div style={{ color: '#ef4444', fontWeight: '900', fontSize: '0.85rem' }}>
                                                            {user.puzzlePower}
                                                        </div>
                                                    </div>
                                                );
                                            });
                                            })()}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </>
                    )}
                </div>

            </div>

            {/* 테두리 해제 확인창 */}
            {pendingUnlockFrame && (() => {
                const f = findFrame(pendingUnlockFrame);
                const cost = f.price ?? 0;
                return (
                    <div style={{
                        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 11000
                    }}>
                        <div style={{
                            background: '#3a3c5a', borderRadius: '16px', padding: '1.5rem',
                            textAlign: 'center', width: '240px', boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                            color: 'white'
                        }}>
                            <div className={frameClass(f.id)} style={{
                                width: '72px', height: '72px', borderRadius: '14px',
                                overflow: 'hidden', margin: '0 auto 0.75rem',
                                ...frameStyle(f.id, 4, '#334155', '0 4px 12px rgba(0,0,0,0.3)', 14)
                            }} />
                            <div style={{ fontWeight: '700', fontSize: '1rem', marginBottom: '0.5rem' }}>{t('profile.unlockFrameTitle', { name: frameName(f) })}</div>
                            <div style={{ fontSize: '0.88rem', color: 'rgba(255,255,255,0.75)', marginBottom: '0.75rem', lineHeight: 1.8 }}>
                                {t('profile.unlockPrefix')}
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontWeight: '700', color: '#fde047' }}>
                                    <CoinImg size={15} />{cost}
                                </span>{t('profile.unlockSuffix')}
                            </div>
                            {coins < cost && (
                                <div style={{ fontSize: '0.78rem', color: '#ff6b6b', marginBottom: '0.6rem' }}>
                                    {t('profile.notEnoughCoins', { coins })}
                                </div>
                            )}
                            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                                <button
                                    onClick={() => setPendingUnlockFrame(null)}
                                    style={{ padding: '0.45rem 1.1rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: 'white', cursor: 'pointer', fontSize: '0.9rem' }}
                                >{t('profile.cancel')}</button>
                                <button
                                    onClick={handleConfirmUnlockFrame}
                                    disabled={coins < cost}
                                    style={{ padding: '0.45rem 1.1rem', borderRadius: '8px', border: 'none', background: coins >= cost ? 'linear-gradient(135deg, #f6d365, #fda085)' : 'rgba(255,255,255,0.15)', color: 'white', fontWeight: '700', cursor: coins >= cost ? 'pointer' : 'not-allowed', fontSize: '0.9rem' }}
                                >{t('profile.ok')}</button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Custom Unlock Confirmation Modal */}
            {rewardPreview && (() => {
                const { challenge: pc, item } = rewardPreview;
                const done = challenges.isChallengeCompleted(pc.id);
                const ready = !done && isReadyToClaim(pc);
                const { current, target } = getProgress(pc);
                const name = item.kind === 'frame' ? frameName(findFrame(item.id))
                    : item.kind === 'avatar' ? t('profile.exclusiveAvatar') : t('profile.exclusiveCardBack');
                return (
                    <div
                        onClick={() => setRewardPreview(null)}
                        style={{
                            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 11000,
                        }}
                    >
                        <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                                background: '#3a3c5a', borderRadius: '16px', padding: '1.6rem 1.4rem 1.2rem',
                                textAlign: 'center', width: '250px', boxShadow: '0 8px 32px rgba(0,0,0,0.5)', color: 'white',
                            }}
                        >
                            <div style={{ display: 'flex', justifyContent: 'center', margin: '0.4rem 0 1rem' }}>
                                {renderRewardVisual(item, 104)}
                            </div>
                            <div style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 'bold' }}>
                                {gameLabel(pc.game)} · {rewardKindLabel(item.kind)}
                            </div>
                            <div style={{ fontWeight: 800, fontSize: '1.05rem', margin: '4px 0 8px' }}>{name}</div>
                            <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.75)', lineHeight: 1.6 }}>
                                {challengeTitle(pc)}
                                <br />
                                {t('profile.rewardCondition', { condition: challengeCondition(pc) })}
                            </div>
                            {item.kind === 'frame' && (
                                <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '6px' }}>{t('profile.frameOnAvatar')}</div>
                            )}
                            <div style={{
                                marginTop: '0.9rem', padding: '0.45rem', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 'bold',
                                background: done ? 'rgba(34,197,94,0.18)' : ready ? 'rgba(245,158,11,0.25)' : 'rgba(255,255,255,0.07)',
                                color: done ? '#86efac' : ready ? '#fde047' : '#cbd5e1',
                            }}>
                                {done ? t('profile.rewardDone') : ready ? t('profile.rewardReady') : t('profile.rewardProgress', { current, target })}
                            </div>
                            <button
                                onClick={() => setRewardPreview(null)}
                                style={{ marginTop: '0.8rem', padding: '0.45rem 1.4rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: 'white', cursor: 'pointer', fontSize: '0.85rem' }}
                            >{t('profile.close')}</button>
                        </div>
                    </div>
                );
            })()}
            {pendingUnlockAvatar && (
                <div style={{
                    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 11000
                }}>
                    <div style={{
                        background: '#3a3c5a', borderRadius: '16px', padding: '1.5rem',
                        textAlign: 'center', width: '240px', boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                        color: 'white'
                    }}>
                        <div style={{
                            width: '72px', height: '72px', borderRadius: '14px',
                            overflow: 'hidden', margin: '0 auto 0.75rem',
                            border: '3px solid rgba(255,255,255,0.2)',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
                        }}>
                            <img src={getAvatarUrl(pendingUnlockAvatar)} alt="avatar" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        </div>
                        <div style={{ fontWeight: '700', fontSize: '1rem', marginBottom: '0.5rem' }}>{t('profile.unlock')}</div>
                        <div style={{ fontSize: '0.88rem', color: 'rgba(255,255,255,0.75)', marginBottom: '0.75rem', lineHeight: 1.8 }}>
                            {t('profile.unlockPrefix')}
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontWeight: '700', color: '#fde047' }}>
                                <CoinImg size={15} />100
                            </span>{t('profile.unlockSuffix')}
                        </div>
                        {coins < 100 && (
                            <div style={{ fontSize: '0.78rem', color: '#ff6b6b', marginBottom: '0.6rem' }}>
                                {t('profile.notEnoughCoins', { coins })}
                            </div>
                        )}
                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                            <button
                                onClick={() => setPendingUnlockAvatar(null)}
                                style={{ padding: '0.45rem 1.1rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: 'white', cursor: 'pointer', fontSize: '0.9rem' }}
                            >{t('profile.cancel')}</button>
                            <button
                                onClick={handleConfirmUnlock}
                                disabled={coins < 100}
                                style={{ padding: '0.45rem 1.1rem', borderRadius: '8px', border: 'none', background: coins >= 100 ? 'linear-gradient(135deg, #f6d365, #fda085)' : 'rgba(255,255,255,0.15)', color: 'white', fontWeight: '700', cursor: coins >= 100 ? 'pointer' : 'not-allowed', fontSize: '0.9rem' }}
                            >{t('profile.ok')}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
        </>
    );
};

export default ProfileModal;
