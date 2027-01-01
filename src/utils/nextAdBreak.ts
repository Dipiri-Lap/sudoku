/**
 * 스테이지를 깬 뒤 "다음"으로 넘어갈 때 전면 광고(adBreak type 'next')를 띄우고, 끝나면 onDone 을 부른다.
 *
 * 광고를 보고 닫았는데 SDK 가 adBreakDone 을 안 불러 주는 경우가 있다(특히 모바일).
 * 그러면 다음 스테이지로 안 넘어가고, 다시 눌러도 이전 광고가 "진행 중"이라 새 호출이 무시돼 멈춰 버린다.
 * 그래서 adBreakDone 외에도 아래 경우에 한 번만 onDone 을 부른다.
 *  - afterAd(광고 닫힘) 직후
 *  - 광고가 떴다가 페이지로 돌아온 뒤(focus/visibilitychange) 잠시 후
 *  - 광고가 뜨지 않은 채 일정 시간이 지나면
 *  - 콜백을 기다리는 중에 버튼을 다시 누르면 즉시
 */
let pendingFinish: (() => void) | null = null;

/** 처음 온 사람이 바로 나가지 않도록, 기기마다 처음 몇 번은 전면 광고 없이 넘어간다(모든 게임 합산). */
export const AD_FREE_BREAKS = 3;
export const AD_FREE_KEY = 'next_ad_free_used';

function takeAdFreeBreak(): boolean {
    try {
        const used = Number(localStorage.getItem(AD_FREE_KEY)) || 0;
        if (used >= AD_FREE_BREAKS) return false;
        localStorage.setItem(AD_FREE_KEY, String(used + 1));
        return true;
    } catch {
        return false;
    }
}

export function showNextAd(name: string, onDone: () => void) {
    if (import.meta.env.DEV || !window.adBreak) { onDone(); return; }

    // 이전 광고의 완료 콜백이 안 와서 멈춘 상태 — 기다리지 말고 바로 진행
    if (pendingFinish) { pendingFinish(); return; }

    if (takeAdFreeBreak()) { onDone(); return; }

    let done = false;
    let adShown = false;
    const timers: number[] = [];

    const onReturn = () => {
        if (adShown && document.visibilityState === 'visible') timers.push(window.setTimeout(finish, 1500));
    };
    function finish() {
        if (done) return;
        done = true;
        timers.forEach(clearTimeout);
        window.removeEventListener('focus', onReturn);
        document.removeEventListener('visibilitychange', onReturn);
        if (pendingFinish === finish) pendingFinish = null;
        onDone();
    }
    pendingFinish = finish;

    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    // 광고가 안 뜨는데 콜백도 없으면 3초 뒤 진행
    timers.push(window.setTimeout(() => { if (!adShown) finish(); }, 3000));

    try {
        window.adBreak({
            type: 'next',
            name,
            beforeAd: () => { adShown = true; },
            afterAd: () => { timers.push(window.setTimeout(finish, 300)); },
            adBreakDone: finish,
        });
    } catch {
        finish();
    }
}
