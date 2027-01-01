import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ verify: vi.fn(), request: vi.fn(), logEvent: vi.fn() }));
vi.mock('@portone/browser-sdk/v2', () => ({ requestPayment: h.request }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => h.verify }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn() }));
vi.mock('../firebase', () => ({ auth: { currentUser: { uid: 'u'.repeat(28) } }, db: {}, functions: {}, logEvent: h.logEvent }));

function storage() {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
const item = { pack: 'ad_free', orderName: 'x', amount: 9900, paymentId: 'adfree-1' };
const granted = { data: { product: 'ad_free', coins: 0, adFree: true, alreadyProcessed: false } };

describe('결제 흐름', () => {
    const location = { search: '', pathname: '/', origin: 'https://puzzles.test', reload: vi.fn() };
    beforeEach(() => {
        vi.resetModules();
        h.verify.mockReset(); h.request.mockReset(); h.logEvent.mockReset(); location.reload.mockReset();
        location.search = '';
        vi.stubGlobal('localStorage', storage());
        vi.stubGlobal('sessionStorage', storage());
        vi.stubGlobal('window', { location, history: { state: null, replaceState: vi.fn() }, adBreak: () => {} });
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('검증되면 광고를 끄고 구매 이벤트를 한 번 보낸다', async () => {
        h.request.mockResolvedValue({ paymentId: 'adfree-1' });
        h.verify.mockResolvedValue(granted);
        const { startPurchase } = await import('./payments');
        expect((await startPurchase(item)).status).toBe('granted');
        expect(h.request.mock.calls[0][0]).toMatchObject({ totalAmount: 9900, redirectUrl: 'https://puzzles.test/?purchase=1' });
        expect(localStorage.getItem('ad_free')).toBe('1');
        expect(window.adBreak).toBeUndefined();
        expect(h.logEvent).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem('pending_payment')).toBeNull();
    });

    it('취소하면 서버를 부르지 않는다', async () => {
        h.request.mockResolvedValue({ code: 'FAILURE', message: '취소' });
        const { startPurchase } = await import('./payments');
        expect(await startPurchase(item)).toEqual({ status: 'cancelled', message: '취소' });
        expect(h.verify).not.toHaveBeenCalled();
        expect(localStorage.getItem('ad_free')).toBeNull();
    });

    it('검증이 실패한 결제는 남겨 두었다가 다음 접속 때 지급한다', async () => {
        h.request.mockResolvedValue({ paymentId: 'adfree-1' });
        h.verify.mockRejectedValueOnce({ code: 'functions/internal' }).mockResolvedValueOnce(granted);
        const { startPurchase, settlePendingPurchase } = await import('./payments');
        expect((await startPurchase(item)).status).toBe('unverified');
        await settlePendingPurchase();
        expect(h.verify).toHaveBeenLastCalledWith({ paymentId: 'adfree-1' });
        expect(localStorage.getItem('ad_free')).toBe('1');
        expect(location.reload).toHaveBeenCalledTimes(1);
    });

    it('모바일에서 돌아오면 주소의 결제 건을 마무리한다', async () => {
        location.search = '?purchase=1&paymentId=coin-500-1';
        h.verify.mockResolvedValue({ data: { coins: 500, alreadyProcessed: false } });
        const { settlePendingPurchase, takeSettledOutcome } = await import('./payments');
        await settlePendingPurchase();
        expect(takeSettledOutcome()).toMatchObject({ status: 'granted', result: { coins: 500 } });
        expect(takeSettledOutcome()).toBeNull();
        expect(window.history.replaceState).toHaveBeenCalledWith(null, '', '/');
        expect(localStorage.getItem('ad_free')).toBeNull();
    });

    it('끝내지 않은 결제는 30분 뒤 잊고, 평소에는 서버를 부르지 않는다', async () => {
        const { settlePendingPurchase } = await import('./payments');
        await settlePendingPurchase();
        expect(h.verify).not.toHaveBeenCalled();
        h.verify.mockRejectedValue({ code: 'functions/failed-precondition' });
        localStorage.setItem('pending_payment', JSON.stringify({ ...item, at: Date.now() }));
        await settlePendingPurchase();
        expect(localStorage.getItem('pending_payment')).not.toBeNull();
        localStorage.setItem('pending_payment', JSON.stringify({ ...item, at: Date.now() - 31 * 60_000 }));
        await settlePendingPurchase();
        expect(localStorage.getItem('pending_payment')).toBeNull();
    });
});
