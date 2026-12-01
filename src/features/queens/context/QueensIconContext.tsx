import React, { createContext, useContext, useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../../../firebase';
import i18n from '../../../i18n';
import { useCoins } from '../../../context/CoinContext';
import { useChallenges } from '../../../context/ChallengeContext';
import { ALL_CHALLENGES } from '../../../data/challenges';
import { IS_LOCAL_ENV } from '../../../common/data/avatarFrames';

export type IconGrade = 'common' | 'rare' | 'epic' | 'legendary';

export const GRADE_CONFIG: Record<IconGrade, { label: string; color: string; cost: number }> = {
    common:    { label: i18n.t('queens:grade.common'),  color: '#94a3b8', cost: 0   },
    rare:      { label: i18n.t('queens:grade.rare'),  color: '#3b82f6', cost: 100 },
    epic:      { label: i18n.t('queens:grade.epic'),  color: '#a855f7', cost: 200 },
    legendary: { label: i18n.t('queens:grade.legendary'),  color: '#f59e0b', cost: 300 },
};

export interface QueensIconDesign {
    id: string;
    grade: IconGrade;
    /** 도전과제(오늘의 퍼즐 월간 보상 등) 전용. 코인으로 살 수 없고, 받기 전에는 상점에 보이지 않는다 */
    rewardOnly?: boolean;
}

export function getIconUrl(id: string): string {
    return `/assets/crown-quest/crown-icon/${id}.png`;
}

// 1~12: free / 13~24: rare / 25~36: epic / 37~48: legendary
export const queenIconDesigns: QueensIconDesign[] = [
    ...Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1),  grade: 'common'    as IconGrade })),
    ...Array.from({ length: 12 }, (_, i) => ({ id: String(i + 13), grade: 'rare'       as IconGrade })),
    ...Array.from({ length: 12 }, (_, i) => ({ id: String(i + 25), grade: 'epic'       as IconGrade })),
    ...Array.from({ length: 12 }, (_, i) => ({ id: String(i + 37), grade: 'legendary'  as IconGrade })),
    // 49~: 보상 전용 — 49 오늘의 퍼즐 2026년 12월(무지개 여왕)
    { id: '49', grade: 'legendary', rewardOnly: true },
];

export const FREE_ICON_IDS = queenIconDesigns
    .filter(d => d.grade === 'common' && !d.rewardOnly)
    .map(d => d.id);

const LS_UNLOCKED_KEY = 'queens_unlockedIcons';
const LS_SELECTED_KEY = 'queens_selectedIcon';

interface QueensIconContextValue {
    unlockedIcons: string[];
    selectedIconId: string;
    selectedIcon: QueensIconDesign;
    hasUnlocked: (id: string) => boolean;
    unlockIcon: (id: string) => Promise<boolean>;
    selectIcon: (id: string) => void;
}

const QueensIconContext = createContext<QueensIconContextValue | null>(null);

export const useQueensIcon = () => {
    const ctx = useContext(QueensIconContext);
    if (!ctx) throw new Error('useQueensIcon must be used within QueensIconProvider');
    return ctx;
};

export const QueensIconProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const { spendCoins } = useCoins();
    const { isChallengeCompleted } = useChallenges();

    const [selectedIconId, setSelectedIconId] = useState<string>(() =>
        localStorage.getItem(LS_SELECTED_KEY) || '1'
    );

    const [unlockedIcons, setUnlockedIcons] = useState<string[]>(() => {
        const stored = localStorage.getItem(LS_UNLOCKED_KEY);
        try {
            const parsed = stored ? JSON.parse(stored) : [];
            if (!Array.isArray(parsed)) return [...FREE_ICON_IDS];
            return Array.from(new Set([...FREE_ICON_IDS, ...parsed]));
        } catch {
            return [...FREE_ICON_IDS];
        }
    });

    const syncedRef = useRef(false);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, async (user) => {
            if (!user || syncedRef.current) return;
            syncedRef.current = true;
            try {
                const userRef = doc(db, 'users', user.uid);
                const snap = await getDoc(userRef);
                const cloudUnlocked: string[] = snap.exists() ? (snap.data().unlockedQueensIcons || []) : [];

                let localUnlocked: string[] = [];
                try { localUnlocked = JSON.parse(localStorage.getItem(LS_UNLOCKED_KEY) || '[]'); } catch {}

                const merged = Array.from(new Set([...FREE_ICON_IDS, ...localUnlocked, ...cloudUnlocked]));
                setUnlockedIcons(merged);
                localStorage.setItem(LS_UNLOCKED_KEY, JSON.stringify(merged));

                const cloudSelected: string | null = snap.exists() ? (snap.data().selectedQueensIcon ?? null) : null;
                if (cloudSelected && (merged.includes(cloudSelected) || queenIconDesigns.some(d => d.id === cloudSelected && d.rewardOnly))) {
                    setSelectedIconId(cloudSelected);
                    localStorage.setItem(LS_SELECTED_KEY, cloudSelected);
                }

                const payload: Record<string, unknown> = {};
                if (!merged.every(id => cloudUnlocked.includes(id))) payload.unlockedQueensIcons = merged;
                if (!cloudSelected) payload.selectedQueensIcon = localStorage.getItem(LS_SELECTED_KEY) || '1';
                if (Object.keys(payload).length > 0) await setDoc(userRef, payload, { merge: true });
            } catch (err) {
                console.error('Failed to sync queens icons', err);
            }
        });
        return unsubscribe;
    }, []);

    // 보상 전용 왕관은 따로 저장하지 않고, 그 보상을 주는 도전과제를 완료했는지로 판단한다 (기기를 바꿔도 따라온다)
    const isRewardIconEarned = useCallback((id: string) => {
        const source = Object.values(ALL_CHALLENGES).flat().find(c => c.reward.crown === id);
        return !!source && isChallengeCompleted(source.id);
    }, [isChallengeCompleted]);

    const hasUnlocked = useCallback((id: string) => {
        if (unlockedIcons.includes(id)) return true;
        const design = queenIconDesigns.find(d => d.id === id);
        return !!design?.rewardOnly && (IS_LOCAL_ENV || isRewardIconEarned(id));
    }, [unlockedIcons, isRewardIconEarned]);

    const selectIcon = useCallback((id: string) => {
        if (!hasUnlocked(id)) return;
        setSelectedIconId(id);
        localStorage.setItem(LS_SELECTED_KEY, id);
        const user = auth.currentUser;
        if (user) {
            setDoc(doc(db, 'users', user.uid), { selectedQueensIcon: id }, { merge: true })
                .catch(console.error);
        }
    }, [hasUnlocked]);

    const unlockIcon = async (id: string): Promise<boolean> => {
        if (hasUnlocked(id)) return true;
        const design = queenIconDesigns.find(d => d.id === id);
        // 보상 전용 왕관은 코인으로 살 수 없다
        if (!design || design.rewardOnly) return false;
        const cost = GRADE_CONFIG[design.grade].cost;

        if (cost > 0) {
            const success = await spendCoins(cost);
            if (!success) return false;
        }

        const newUnlocked = [...unlockedIcons, id];
        setUnlockedIcons(newUnlocked);
        localStorage.setItem(LS_UNLOCKED_KEY, JSON.stringify(newUnlocked));

        const user = auth.currentUser;
        if (user) {
            setDoc(doc(db, 'users', user.uid), { unlockedQueensIcons: newUnlocked }, { merge: true })
                .catch(console.error);
        }
        selectIcon(id);
        return true;
    };

    const selectedIcon = queenIconDesigns.find(d => d.id === selectedIconId) ?? queenIconDesigns[0];

    return (
        <QueensIconContext.Provider value={{ unlockedIcons, selectedIconId, selectedIcon, hasUnlocked, unlockIcon, selectIcon }}>
            {children}
        </QueensIconContext.Provider>
    );
};
