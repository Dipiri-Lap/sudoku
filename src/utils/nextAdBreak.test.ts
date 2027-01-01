import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AD_FREE_BREAKS, AD_FREE_KEY, showNextAd } from './nextAdBreak';

describe('showNextAd', () => {
    const adBreak = vi.fn((o: { adBreakDone?: () => void }) => o.adBreakDone?.());

    beforeEach(() => {
        vi.stubEnv('DEV', false);
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => void store.set(k, v),
        });
        vi.stubGlobal('window', Object.assign(new EventTarget(), { adBreak, setTimeout }));
        vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
        adBreak.mockClear();
    });
    afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

    it('처음 몇 번은 광고 없이 바로 넘어가고, 그다음부터 광고를 요청한다', () => {
        const onDone = vi.fn();
        for (let i = 0; i < AD_FREE_BREAKS; i++) showNextAd('t', onDone);
        expect(adBreak).not.toHaveBeenCalled();
        expect(onDone).toHaveBeenCalledTimes(AD_FREE_BREAKS);

        showNextAd('t', onDone);
        expect(adBreak).toHaveBeenCalledTimes(1);
        expect(onDone).toHaveBeenCalledTimes(AD_FREE_BREAKS + 1);
    });

    it('다시 접속해도 이미 쓴 횟수를 기억한다', () => {
        localStorage.setItem(AD_FREE_KEY, String(AD_FREE_BREAKS));
        showNextAd('t', vi.fn());
        expect(adBreak).toHaveBeenCalledTimes(1);
    });
});
