import sudokuChallenges from './sudoku-challenges.json';
import wordSortChallenges from './word-sort-challenges.json';
import queensChallenges from './queens-challenges.json';
import snapspotChallenges from './snapspot-challenges.json';
import crossumChallenges from './crossum-challenges.json';
import arrowChallenges from './arrow-challenges.json';
import { ARROW_MAX_STAGE } from '../features/arrow-puzzle/data/limits';
import dailyChallenges from './daily-challenges.json';
import jigsawChallenges from './jigsaw-challenges.json';

export type ChallengeType = 'STAGE' | 'TIME_ATTACK';

export type GameKey = 'sudoku' | 'word-sort' | 'queens' | 'snapspot' | 'crossum' | 'arrow' | 'jigsaw' | 'daily';

export type ProgressSource = 'regular_stage' | 'beginner_stage' | 'time_attack' | 'word_sort_stage' | 'word_sort_hard_stage' | 'queens_stage' | 'snapspot_stage' | 'crossum_stage' | 'arrow_stage' | 'jigsaw_stage' | 'jigsaw_stars' | 'daily_month';

export interface ChallengeProgressConfig {
    source: ProgressSource;
    /** Number of stages (or 1 for binary) required to complete this challenge */
    target: number;
    /** daily_month 전용: 클리어 수를 셀 달 (YYYY-MM) */
    month?: string;
}

export interface ChallengeReward {
    puzzle_power: number;
    coin: number;
    /** 보상으로 함께 지급하는 아바타 id (public/assets/profiles/{id}.png) */
    avatar?: string;
    /** 보상으로 함께 지급하는 테두리 id (src/common/data/avatarFrames.ts) */
    frame?: string;
    /** 보상으로 함께 지급하는 워드스택 카드 뒷면 id (public/assets/word-sort/{id}.webp). 도전과제를 완료하면 따로 저장하지 않아도 바로 쓸 수 있다 */
    cardBack?: string;
    /** 보상으로 함께 지급하는 크라운 퀘스트 왕관 아이콘 id (public/assets/crown-quest/crown-icon/{id}.png). 카드 뒷면처럼 도전과제 완료 여부로 판정한다 */
    crown?: string;
}

export interface Challenge {
    id: string;
    type: ChallengeType;
    game: GameKey;
    title: string;
    condition: string;
    progressConfig: ChallengeProgressConfig;
    reward: ChallengeReward;
}

export const SUDOKU_CHALLENGES: Challenge[] = sudokuChallenges as Challenge[];
export const WORD_SORT_CHALLENGES: Challenge[] = wordSortChallenges as Challenge[];
export const QUEENS_CHALLENGES: Challenge[] = queensChallenges as Challenge[];
export const SNAPSPOT_CHALLENGES: Challenge[] = snapspotChallenges as Challenge[];
export const CROSSUM_CHALLENGES: Challenge[] = crossumChallenges as Challenge[];
// 공개 스테이지 수(ARROW_MAX_STAGE)를 넘는 목표는 달성할 수 없으므로 숨긴다
export const ARROW_CHALLENGES: Challenge[] = (arrowChallenges as Challenge[]).filter(
    (c) => (c.progressConfig?.target ?? 0) <= ARROW_MAX_STAGE
);
export const DAILY_CHALLENGES: Challenge[] = dailyChallenges as Challenge[];
export const JIGSAW_CHALLENGES: Challenge[] = jigsawChallenges as Challenge[];

/** 게임별 도전과제 목록 — 게임 추가 시 여기에 등록 */
export const ALL_CHALLENGES: Record<GameKey, Challenge[]> = {
    sudoku: SUDOKU_CHALLENGES,
    'word-sort': WORD_SORT_CHALLENGES,
    queens: QUEENS_CHALLENGES,
    snapspot: SNAPSPOT_CHALLENGES,
    crossum: CROSSUM_CHALLENGES,
    arrow: ARROW_CHALLENGES,
    jigsaw: JIGSAW_CHALLENGES,
    daily: DAILY_CHALLENGES,
};

/** id → Challenge 빠른 조회 */
export const CHALLENGE_MAP: Record<string, Challenge> = Object.fromEntries(
    Object.values(ALL_CHALLENGES)
        .flat()
        .map((c) => [c.id, c])
);
