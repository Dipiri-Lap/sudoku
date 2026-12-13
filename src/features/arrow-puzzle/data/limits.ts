/**
 * 지금 플레이할 수 있는 애로우웨이 스테이지 수.
 *
 * 생성한 스테이지 1000개를 모두 공개한다. 전체 원본은 stages.full.json 이고(앱이 불러오지 않는다),
 * 앱은 scripts/split-arrow-stages.mjs 로 나눈 100개 묶음(data/stages/*.json)을 stageLoader.ts 로 필요할 때만 받는다.
 * 스테이지를 더 만들면 새 묶음을 stageLoader.ts 에 추가하고(공개 전이면 DEV 조건), 공개할 때 이 값을 올린다.
 * 도전과제도 이 값을 넘는 목표는 숨긴다.
 */
export const ARROW_MAX_STAGE = 1000;
