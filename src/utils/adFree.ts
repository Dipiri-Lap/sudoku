import type { User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';

/**
 * 광고 제거 이용권.
 *
 * 원본은 서버만 쓰는 Firestore entitlements/{uid} 이고, 여기 localStorage 값은 그 사본이다.
 * index.html 이 로그인 확인을 기다리지 않고 광고 스크립트를 불러올지 정해야 해서 사본을 둔다.
 * 키 이름은 index.html 과 같아야 한다.
 */
export const AD_FREE_LS_KEY = 'ad_free';

export function isAdFree(): boolean {
    try {
        return localStorage.getItem(AD_FREE_LS_KEY) === '1';
    } catch {
        return false;
    }
}

export function setAdFreeLocal(on: boolean): void {
    try {
        if (on) localStorage.setItem(AD_FREE_LS_KEY, '1');
        else localStorage.removeItem(AD_FREE_LS_KEY);
    } catch { /* 저장소를 못 쓰면 다음 접속 때 다시 맞춘다 */ }
    // 이미 불러온 광고 스크립트는 되돌릴 수 없지만, 전면·보상형 광고는 지금부터 막을 수 있다.
    // 배너는 다음 화면 이동(게임 카드는 전체 이동이다)부터 사라진다.
    if (on) window.adBreak = undefined;
}

/** 서버 기준으로 이용권이 있는지 읽는다. 읽지 못하면 예외를 던진다. */
export async function fetchAdFree(uid: string): Promise<boolean> {
    const snap = await getDoc(doc(db, 'entitlements', uid));
    return snap.data()?.adFree === true;
}

/** 로그인 상태가 정해질 때마다 사본을 서버 값에 맞춘다(다른 기기 로그인, 환불, 계정 전환). */
export async function syncAdFree(user: User): Promise<void> {
    // 이용권은 로그인한 계정에만 팔기 때문에 익명 계정은 읽어 볼 필요가 없다.
    if (user.isAnonymous) { setAdFreeLocal(false); return; }
    try {
        setAdFreeLocal(await fetchAdFree(user.uid));
    } catch (e) {
        // 오프라인 등으로 못 읽었으면 구매자에게 광고가 다시 뜨지 않게 기존 값을 그대로 둔다.
        console.error('광고 제거 이용권 확인 실패:', e);
    }
}
