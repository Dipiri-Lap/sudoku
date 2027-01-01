import * as PortOne from '@portone/browser-sdk/v2';
import { httpsCallable } from 'firebase/functions';
import { auth, functions, logEvent } from '../firebase';
import { setAdFreeLocal } from './adFree';

const PORTONE_STORE_ID = 'store-5fe3aecd-4b34-4afd-8010-c04757231e1a';
const PORTONE_CHANNEL_KEY = 'channel-key-67141cfa-6abd-40c7-8646-ea2e64b082ef'; // 실연동(퍼즐가든) 채널

/** 결제창을 띄우기 직전에 적어 두는 값. 모바일은 페이지가 통째로 이동하므로 돌아와서 이걸로 이어 간다. */
const PENDING_KEY = 'pending_payment';
/** 결제창에서 돌아왔다는 표시(redirectUrl 에 붙인다) */
const RETURN_PARAM = 'purchase';
/** 결제를 끝내지 않고 나간 건은 이만큼 지나면 잊는다 */
const UNPAID_TTL_MS = 30 * 60 * 1000;
/** 서버 오류 등으로 확인하지 못한 건은 이만큼 다시 시도한다 */
const RETRY_TTL_MS = 24 * 60 * 60 * 1000;

export interface PurchaseItem {
    /** GA4 pack 값 겸 구분용 이름 */
    pack: string;
    orderName: string;
    amount: number;
    paymentId: string;
}

interface PendingPayment { paymentId: string; amount: number; pack: string; at: number }

export interface VerifyResult {
    coins: number;
    alreadyProcessed: boolean;
    product?: string;
    adFree?: boolean;
}

export type PurchaseOutcome =
    | { status: 'granted'; result: VerifyResult }
    | { status: 'cancelled'; message?: string }
    | { status: 'unverified' };

function readPending(): PendingPayment | null {
    try {
        const p = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null');
        return p && typeof p.paymentId === 'string' ? p : null;
    } catch {
        return null;
    }
}
function writePending(p: PendingPayment | null): void {
    try {
        if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p));
        else localStorage.removeItem(PENDING_KEY);
    } catch { /* 저장소를 못 쓰면 돌아온 주소의 paymentId 로만 이어 간다 */ }
}

/** 서버(Cloud Functions)가 PortOne 에 실제 결제 여부를 확인한 뒤에만 지급한다. */
async function verify(paymentId: string, pending: PendingPayment | null): Promise<VerifyResult> {
    const call = httpsCallable<{ paymentId: string }, VerifyResult>(
        functions, 'verifyPortOnePayment', { timeout: 20000 },
    );
    const { data } = await call({ paymentId });
    writePending(null);
    if (data.adFree) setAdFreeLocal(true);

    // GA4 표준 전자상거래 이벤트. Google Ads 전환으로 그대로 가져다 쓴다.
    // 서버 검증을 통과한 첫 번째에만 보낸다 - 취소·실패·중복 확인이 매출로 잡히면 안 된다.
    if (!data.alreadyProcessed && pending) {
        logEvent('purchase', {
            transaction_id: paymentId,
            value: pending.amount,
            currency: 'KRW',
            coins: data.coins,
            pack: pending.pack,
        });
    }
    return data;
}

/** 결제창을 띄운다. PC 는 결과가 바로 돌아오고, 모바일은 페이지가 이동했다가 settlePendingPurchase 로 이어진다. */
export async function startPurchase(item: PurchaseItem): Promise<PurchaseOutcome> {
    const uid = auth.currentUser?.uid ?? 'guest';
    const pending: PendingPayment = {
        paymentId: item.paymentId, amount: item.amount, pack: item.pack, at: Date.now(),
    };
    writePending(pending);

    let response: Awaited<ReturnType<typeof PortOne.requestPayment>>;
    try {
        response = await PortOne.requestPayment({
            storeId: PORTONE_STORE_ID,
            channelKey: PORTONE_CHANNEL_KEY,
            paymentId: item.paymentId,
            orderName: item.orderName,
            totalAmount: item.amount,
            currency: 'CURRENCY_KRW',
            payMethod: 'CARD',
            customer: { customerId: uid.slice(0, 20) },
            redirectUrl: `${window.location.origin}/?${RETURN_PARAM}=1`,
        });
    } catch (e) {
        // 결제창이 뜨기 전에 난 오류라 결제된 것이 없다
        writePending(null);
        throw e;
    }

    if (!response || response.code) {
        writePending(null);
        return { status: 'cancelled', message: response?.message };
    }

    try {
        return { status: 'granted', result: await verify(response.paymentId, pending) };
    } catch (e) {
        console.error('결제 검증 실패:', e);
        return { status: 'unverified' }; // pending 을 남겨 다음 접속 때 다시 확인한다
    }
}

const AD_FREE_DONE_KEY = 'ad_free_done';

/** 이미 떠 있는 배너까지 없애려면 광고 스크립트 없이 다시 열어야 한다. 완료 문구는 다시 열린 뒤 보여 준다. */
export function reloadWithoutAds(): void {
    try { sessionStorage.setItem(AD_FREE_DONE_KEY, '1'); } catch { /* 문구만 생략된다 */ }
    window.location.reload();
}

export function takeAdFreeDone(): boolean {
    try {
        const done = sessionStorage.getItem(AD_FREE_DONE_KEY) === '1';
        sessionStorage.removeItem(AD_FREE_DONE_KEY);
        return done;
    } catch {
        return false;
    }
}

let settledOutcome: PurchaseOutcome | null = null;

/** 홈 화면이 뜰 때 한 번만 꺼내 안내 문구로 쓴다. */
export function takeSettledOutcome(): PurchaseOutcome | null {
    const o = settledOutcome;
    settledOutcome = null;
    return o;
}

/**
 * 끝맺지 못한 결제를 마무리한다. 모바일 결제창에서 돌아왔을 때와,
 * 결제는 됐는데 검증 전에 창이 닫혔거나 서버 확인이 실패했을 때를 함께 처리한다.
 * 어떤 경우에도 예외를 던지지 않는다(앱 시작을 막으면 안 된다).
 */
export async function settlePendingPurchase(): Promise<void> {
    const params = new URLSearchParams(window.location.search);
    const returned = params.get(RETURN_PARAM) === '1';
    const code = params.get('code');
    const message = params.get('message') ?? undefined;
    const returnedId = returned ? params.get('paymentId') : null;
    if (returned) {
        // 새로고침·공유 때 같은 처리가 반복되지 않게 주소를 정리한다
        window.history.replaceState(window.history.state, '', window.location.pathname);
    }

    const pending = readPending();
    if (returned && code) {
        writePending(null);
        // 주소만으로 아무 문구나 띄울 수 없게, 실제로 결제를 시작한 브라우저에서만 사유를 보여 준다
        settledOutcome = { status: 'cancelled', message: pending ? message : undefined };
        return;
    }

    const paymentId = returnedId ?? pending?.paymentId;
    if (!paymentId) return;
    const age = pending ? Date.now() - pending.at : 0;
    if (age > RETRY_TTL_MS) { writePending(null); return; }

    try {
        const result = await verify(paymentId, pending?.paymentId === paymentId ? pending : null);
        // 이미 처리된 결제를 나중에 다시 확인한 것이면 조용히 넘어간다
        if (result.adFree && !result.alreadyProcessed) reloadWithoutAds();
        else if (returned || !result.alreadyProcessed) settledOutcome = { status: 'granted', result };
    } catch (e) {
        const errCode = (e as { code?: string })?.code;
        // 결제를 끝내지 않은 건. 다른 탭에서 결제하는 중일 수 있어 잠시 남겨 둔다.
        if (errCode === 'functions/failed-precondition' && age > UNPAID_TTL_MS) writePending(null);
        if (returned) settledOutcome = { status: 'unverified' };
        console.error('결제 마무리 실패:', e);
    }
}
