"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dailyPuzzlePushHourly = exports.syncMyPuzzlePower = exports.adminRecalcStagePuzzlePower = exports.adminRebalanceFakeUsers = exports.adminRecalcPuzzlePower = exports.adminMigrateLegacyCoins = exports.refundPortOnePayment = exports.adminGetPayments = exports.adminSaveUserData = exports.adminGetUserData = exports.mergeGuestPaidCoins = exports.verifyPortOnePayment = void 0;
const https_1 = require("firebase-functions/v2/https");
const params_1 = require("firebase-functions/params");
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const firebase_functions_1 = require("firebase-functions");
const dailyPushSender_1 = require("./dailyPushSender");
(0, app_1.initializeApp)();
const db = (0, firestore_1.getFirestore)();
const PORTONE_API_SECRET = (0, params_1.defineSecret)("PORTONE_API_SECRET");
const ADMIN_EMAIL = "ehrbs50@gmail.com";
function assertAdmin(request) {
    if (request.auth?.token?.email !== ADMIN_EMAIL) {
        throw new https_1.HttpsError("permission-denied", "관리자만 사용할 수 있습니다.");
    }
}
// 결제 금액(원) -> 지급 코인. 클라이언트가 보낸 금액이 아니라
// PortOne에서 실제로 조회한 결제 금액을 기준으로 지급 코인을 결정한다.
const AMOUNT_TO_COINS = {
    1100: 500, // 예전 스타터 팩(₩1,100) - 이미 열려 있는 옛 화면의 결제가 실패하지 않게 남겨 둔다. 계정당 1회만
    2000: 1200, // 스타터 팩 - 계정당 1회만
    2200: 500,
    4400: 1200,
    11000: 3500,
    25000: 10000,
};
/**
 * 첫 구매 전용 특가. ₩4,400짜리(1,200코인)를 ₩2,000에 주므로 반복 구매를 허용하면
 * 아무도 다른 패키지를 사지 않는다. 그래서 계정당 1회로 막는다.
 * 스타터 금액은 일반 패키지 금액(2,200·4,400…)과 겹치지 않아야 서버가 금액만으로 구분할 수 있다.
 *
 * 검사는 반드시 지급 트랜잭션 안에서 해야 한다. 밖에서 확인하면 동시에 두 번
 * 결제했을 때 둘 다 통과한다.
 */
const STARTER_PACK_AMOUNTS = [1100, 2000];
/** 광고 제거(평생, 1회 결제). 코인 패키지 금액과 겹치지 않아야 금액만으로 구분할 수 있다. */
const AD_FREE_AMOUNT = 9900;
const AD_FREE_PRODUCT = "ad_free";
/**
 * 광고 제거 이용권 지급. users/{uid} 는 본인이 쓸 수 있는 문서라 여기 두면 위조할 수 있어서,
 * 서버만 쓰는 entitlements/{uid} 에 둔다.
 */
async function grantAdFree(uid, paymentId) {
    const paymentRef = db.collection("processedPayments").doc(paymentId);
    const entitlementRef = db.collection("entitlements").doc(uid);
    return db.runTransaction(async (tx) => {
        const [existing, entitlement] = await Promise.all([tx.get(paymentRef), tx.get(entitlementRef)]);
        if (existing.exists) {
            if (existing.data()?.uid !== uid) {
                throw new https_1.HttpsError("permission-denied", "다른 계정에서 처리된 결제입니다.");
            }
            return {
                product: AD_FREE_PRODUCT, coins: 0, alreadyProcessed: true,
                adFree: entitlement.data()?.adFree === true,
            };
        }
        tx.set(paymentRef, {
            uid,
            paymentId,
            amount: AD_FREE_AMOUNT,
            coins: 0,
            product: AD_FREE_PRODUCT,
            processedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        // 이미 이용권이 있는데 또 결제했다면 결제 기록만 남긴다(관리자 페이지에서 환불할 수 있게).
        if (entitlement.data()?.adFree !== true) {
            tx.set(entitlementRef, {
                adFree: true,
                paymentId,
                grantedAt: firestore_1.FieldValue.serverTimestamp(),
            });
        }
        return { product: AD_FREE_PRODUCT, coins: 0, alreadyProcessed: false, adFree: true };
    });
}
/** 광고 제거 환불 뒤 이용권 회수. 같은 사람이 두 번 결제했다면 남은 결제로 이용권을 유지한다. */
async function revokeAdFree(uid, paymentId) {
    const paymentRef = db.collection("processedPayments").doc(paymentId);
    const entitlementRef = db.collection("entitlements").doc(uid);
    await db.runTransaction(async (tx) => {
        const payments = await tx.get(db.collection("processedPayments").where("uid", "==", uid).where("product", "==", AD_FREE_PRODUCT));
        const other = payments.docs.find((d) => d.id !== paymentId && d.data().refunded !== true);
        if (other)
            tx.set(entitlementRef, { paymentId: other.id }, { merge: true });
        else
            tx.delete(entitlementRef);
        tx.set(paymentRef, {
            refunded: true,
            refundedCoins: 0,
            refundedAmount: AD_FREE_AMOUNT,
            refundedAt: firestore_1.FieldValue.serverTimestamp(),
        }, { merge: true });
    });
}
exports.verifyPortOnePayment = (0, https_1.onCall)({ secrets: [PORTONE_API_SECRET] }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError("unauthenticated", "로그인이 필요합니다.");
    }
    const paymentId = request.data?.paymentId;
    if (!paymentId || typeof paymentId !== "string") {
        throw new https_1.HttpsError("invalid-argument", "paymentId가 필요합니다.");
    }
    const paymentRes = await fetch(`https://api.portone.io/payments/${encodeURIComponent(paymentId)}`, { headers: { Authorization: `PortOne ${PORTONE_API_SECRET.value()}` } });
    if (!paymentRes.ok) {
        throw new https_1.HttpsError("internal", "PortOne 결제 조회에 실패했습니다.");
    }
    const payment = (await paymentRes.json());
    if (payment.status !== "PAID") {
        throw new https_1.HttpsError("failed-precondition", `결제가 완료되지 않았습니다 (status: ${payment.status})`);
    }
    // 결제 요청 시 심어둔 customerId(uid 앞 20자)와 실제 결제자가 일치하는지 확인
    const expectedCustomerId = uid.slice(0, 20);
    const actualCustomerId = payment.customer?.id;
    if (actualCustomerId && actualCustomerId !== expectedCustomerId) {
        throw new https_1.HttpsError("permission-denied", "결제자 정보가 일치하지 않습니다.");
    }
    const paidAmount = payment.amount?.total;
    if (paidAmount === AD_FREE_AMOUNT)
        return grantAdFree(uid, paymentId);
    const coinsToGrant = paidAmount !== undefined ? AMOUNT_TO_COINS[paidAmount] : undefined;
    if (!coinsToGrant) {
        throw new https_1.HttpsError("invalid-argument", "알 수 없는 결제 금액입니다.");
    }
    const paymentRef = db.collection("processedPayments").doc(paymentId);
    const userRef = db.collection("users").doc(uid);
    const isStarterPack = paidAmount !== undefined && STARTER_PACK_AMOUNTS.includes(paidAmount);
    const result = await db.runTransaction(async (tx) => {
        const existing = await tx.get(paymentRef);
        if (existing.exists) {
            return { alreadyProcessed: true, coins: existing.data()?.coins ?? 0 };
        }
        // 트랜잭션 안에서 읽고 같은 트랜잭션에서 표시해야 두 번 사지 못한다.
        if (isStarterPack) {
            const userSnap = await tx.get(userRef);
            if (userSnap.data()?.starterPackUsed === true) {
                throw new https_1.HttpsError("failed-precondition", "스타터 팩은 계정당 한 번만 구매할 수 있습니다.");
            }
        }
        tx.set(paymentRef, {
            uid,
            paymentId,
            amount: paidAmount,
            coins: coinsToGrant,
            processedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        tx.set(userRef, isStarterPack
            ? { paidCoins: firestore_1.FieldValue.increment(coinsToGrant), starterPackUsed: true }
            : { paidCoins: firestore_1.FieldValue.increment(coinsToGrant) }, { merge: true });
        return { alreadyProcessed: false, coins: coinsToGrant };
    });
    return result;
});
/**
 * 게스트(익명)로 산 유료 코인을, 이미 있던 구글 계정으로 로그인할 때 옮겨 준다.
 *
 * 유료 코인은 서버만 늘릴 수 있어서 클라이언트가 직접 옮길 수 없다.
 * 게스트 계정의 주인인지는 로그인 전에 받아 둔 게스트 ID 토큰으로 확인한다.
 */
exports.mergeGuestPaidCoins = (0, https_1.onCall)(async (request) => {
    const uid = request.auth?.uid;
    if (!uid || request.auth?.token.firebase?.sign_in_provider === "anonymous") {
        throw new https_1.HttpsError("unauthenticated", "로그인이 필요합니다.");
    }
    const guestToken = request.data?.guestToken;
    if (!guestToken || typeof guestToken !== "string") {
        throw new https_1.HttpsError("invalid-argument", "guestToken이 필요합니다.");
    }
    const guest = await (0, auth_1.getAuth)().verifyIdToken(guestToken).catch(() => null);
    if (!guest || guest.firebase?.sign_in_provider !== "anonymous" || guest.uid === uid) {
        throw new https_1.HttpsError("permission-denied", "게스트 계정을 확인할 수 없습니다.");
    }
    const guestRef = db.collection("users").doc(guest.uid);
    const userRef = db.collection("users").doc(uid);
    return db.runTransaction(async (tx) => {
        const [guestSnap, payments] = await Promise.all([
            tx.get(guestRef),
            tx.get(db.collection("processedPayments").where("uid", "==", guest.uid)),
        ]);
        if (payments.empty)
            return { moved: 0 };
        // 실제로 결제한 코인보다 많이 옮기지 않는다
        const bought = payments.docs
            .filter((d) => d.data().refunded !== true)
            .reduce((sum, d) => sum + (Number(d.data().coins) || 0), 0);
        const moved = Math.max(0, Math.min(Number(guestSnap.data()?.paidCoins) || 0, bought));
        const usedStarter = payments.docs.some((d) => STARTER_PACK_AMOUNTS.includes(d.data().amount));
        tx.set(guestRef, { paidCoins: 0 }, { merge: true });
        tx.set(userRef, { paidCoins: firestore_1.FieldValue.increment(moved), ...(usedStarter ? { starterPackUsed: true } : {}) }, { merge: true });
        // 환불이 새 계정의 코인에서 빠지도록 결제 기록의 주인도 옮긴다
        for (const d of payments.docs)
            tx.set(d.ref, { uid, guestUid: guest.uid }, { merge: true });
        return { moved };
    });
});
const ADMIN_DOC_PATHS = {
    profile: (uid) => db.doc(`users/${uid}`),
    sudoku: (uid) => db.doc(`users/${uid}/sudokuProgress/data`),
    challenges: (uid) => db.doc(`users/${uid}/challenges/data`),
    wordsort: (uid) => db.doc(`users/${uid}/wordSortProgress/data`),
};
exports.adminGetUserData = (0, https_1.onCall)(async (request) => {
    assertAdmin(request);
    const targetUid = request.data?.targetUid;
    if (!targetUid || typeof targetUid !== "string") {
        throw new https_1.HttpsError("invalid-argument", "targetUid가 필요합니다.");
    }
    const [profile, sudoku, challenges, wordsort] = await Promise.all([
        ADMIN_DOC_PATHS.profile(targetUid).get(),
        ADMIN_DOC_PATHS.sudoku(targetUid).get(),
        ADMIN_DOC_PATHS.challenges(targetUid).get(),
        ADMIN_DOC_PATHS.wordsort(targetUid).get(),
    ]);
    return {
        profile: profile.exists ? profile.data() : null,
        sudoku: sudoku.exists ? sudoku.data() : null,
        challenges: challenges.exists ? challenges.data() : null,
        wordsort: wordsort.exists ? wordsort.data() : null,
    };
});
exports.adminSaveUserData = (0, https_1.onCall)(async (request) => {
    assertAdmin(request);
    const targetUid = request.data?.targetUid;
    const docType = request.data?.docType;
    const data = request.data?.data;
    if (!targetUid || typeof targetUid !== "string") {
        throw new https_1.HttpsError("invalid-argument", "targetUid가 필요합니다.");
    }
    if (typeof docType !== "string" || !(docType in ADMIN_DOC_PATHS)) {
        throw new https_1.HttpsError("invalid-argument", "유효하지 않은 docType입니다.");
    }
    if (typeof data !== "object" || data === null) {
        throw new https_1.HttpsError("invalid-argument", "data가 필요합니다.");
    }
    await ADMIN_DOC_PATHS[docType](targetUid).set(data, { merge: true });
    return { ok: true };
});
// ── 관리자 전용: 결제 내역 조회 / 환불 처리 ─────────────────────────────────
exports.adminGetPayments = (0, https_1.onCall)(async (request) => {
    assertAdmin(request);
    const targetUid = request.data?.targetUid;
    if (!targetUid || typeof targetUid !== "string") {
        throw new https_1.HttpsError("invalid-argument", "targetUid가 필요합니다.");
    }
    const snap = await db
        .collection("processedPayments")
        .where("uid", "==", targetUid)
        .orderBy("processedAt", "desc")
        .get();
    return {
        payments: snap.docs.map((d) => {
            const data = d.data();
            return {
                paymentId: d.id,
                amount: data.amount ?? 0,
                coins: data.coins ?? 0,
                product: data.product ?? "coin",
                refunded: data.refunded ?? false,
                refundedCoins: data.refundedCoins ?? 0,
                refundedAmount: data.refundedAmount ?? 0,
                processedAt: data.processedAt?.toMillis?.() ?? null,
                refundedAt: data.refundedAt?.toMillis?.() ?? null,
            };
        }),
    };
});
exports.refundPortOnePayment = (0, https_1.onCall)({ secrets: [PORTONE_API_SECRET] }, async (request) => {
    assertAdmin(request);
    const paymentId = request.data?.paymentId;
    if (!paymentId || typeof paymentId !== "string") {
        throw new https_1.HttpsError("invalid-argument", "paymentId가 필요합니다.");
    }
    const paymentRef = db.collection("processedPayments").doc(paymentId);
    const paymentSnap = await paymentRef.get();
    if (!paymentSnap.exists) {
        throw new https_1.HttpsError("not-found", "결제 내역을 찾을 수 없습니다.");
    }
    const payment = paymentSnap.data();
    if (payment.refunded) {
        throw new https_1.HttpsError("failed-precondition", "이미 환불 처리된 결제입니다.");
    }
    const uid = payment.uid;
    const originalAmount = payment.amount;
    const originalCoins = payment.coins;
    // 광고 제거는 코인과 달리 쓴 만큼 빼는 개념이 없어 전액 환불하고 이용권을 회수한다.
    if (payment.product === AD_FREE_PRODUCT) {
        const res = await fetch(`https://api.portone.io/payments/${encodeURIComponent(paymentId)}/cancel`, {
            method: "POST",
            headers: {
                Authorization: `PortOne ${PORTONE_API_SECRET.value()}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ reason: "관리자 환불 처리 (광고 제거)" }),
        });
        if (!res.ok) {
            throw new https_1.HttpsError("internal", `PortOne 결제취소 실패: ${await res.text()}`);
        }
        await revokeAdFree(uid, paymentId);
        return { refundedCoins: 0, refundedAmount: originalAmount };
    }
    const userRef = db.collection("users").doc(uid);
    const userSnap = await userRef.get();
    const currentPaidCoins = userSnap.data()?.paidCoins ?? 0;
    // 이미 사용된 만큼은 환불 대상에서 제외 (남아있는 유료 코인만큼만)
    const refundableCoins = Math.min(originalCoins, currentPaidCoins);
    if (refundableCoins <= 0) {
        throw new https_1.HttpsError("failed-precondition", "환불 가능한 코인이 남아있지 않습니다 (이미 모두 사용됨).");
    }
    const isFullRefund = refundableCoins === originalCoins;
    const refundAmount = isFullRefund
        ? originalAmount
        : Math.round((originalAmount * refundableCoins) / originalCoins);
    const cancelRes = await fetch(`https://api.portone.io/payments/${encodeURIComponent(paymentId)}/cancel`, {
        method: "POST",
        headers: {
            Authorization: `PortOne ${PORTONE_API_SECRET.value()}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(isFullRefund
            ? { reason: "관리자 환불 처리" }
            : { reason: "관리자 환불 처리 (부분)", amount: refundAmount }),
    });
    if (!cancelRes.ok) {
        const errText = await cancelRes.text();
        throw new https_1.HttpsError("internal", `PortOne 결제취소 실패: ${errText}`);
    }
    await db.runTransaction(async (tx) => {
        const freshUserSnap = await tx.get(userRef);
        const freshPaidCoins = freshUserSnap.data()?.paidCoins ?? 0;
        const actualDeduct = Math.min(refundableCoins, freshPaidCoins);
        tx.set(userRef, { paidCoins: firestore_1.FieldValue.increment(-actualDeduct) }, { merge: true });
        tx.set(paymentRef, {
            refunded: true,
            refundedCoins: refundableCoins,
            refundedAmount: refundAmount,
            refundedAt: firestore_1.FieldValue.serverTimestamp(),
        }, { merge: true });
    });
    return { refundedCoins: refundableCoins, refundedAmount: refundAmount };
});
// ── 관리자 전용: 레거시 coins -> freeCoins 일괄 마이그레이션 ──────────────────
// paidCoins만 생기고 freeCoins 마이그레이션이 스킵됐던 유저들을 서버에서
// 일괄로 바로잡는다. freeCoins가 이미 있는 유저는 건드리지 않아 반복 실행해도 안전하다.
exports.adminMigrateLegacyCoins = (0, https_1.onCall)(async (request) => {
    assertAdmin(request);
    const snap = await db.collection("users").get();
    const targets = snap.docs.filter((d) => {
        const data = d.data();
        return data.freeCoins === undefined && typeof data.coins === "number";
    });
    const BATCH_SIZE = 400;
    for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        const batch = db.batch();
        for (const d of targets.slice(i, i + BATCH_SIZE)) {
            batch.set(d.ref, { freeCoins: d.data().coins }, { merge: true });
        }
        await batch.commit();
    }
    return { migratedCount: targets.length };
});
/**
 * 도전과제 퍼즐력 재계산.
 *
 * 퍼즐력은 '수령한 도전과제 보상의 합'과 같으므로 claimedIds 에서 다시 계산할 수 있다.
 * 보상을 전부 10으로 통일하면서, 이미 옛 보상을 받은 사용자의 값을 내리기 위한 것이다.
 * 여러 번 실행해도 같은 결과가 나온다(멱등).
 *
 * dryRun 기본값은 true — 먼저 몇 명이 얼마나 바뀌는지 확인하고 나서 {dryRun:false} 로 실행한다.
 */
const PUZZLE_POWER_PER_CHALLENGE = 10;
// src/data/*-challenges.json 의 id 목록. 도전과제를 추가·삭제하면 여기도 갱신해야 한다.
const VALID_CHALLENGE_IDS = new Set([
    "stage_001", "stage_005", "stage_5", "stage_10", "stage_25", "stage_50",
    "stage_100", "stage_200", "stage_300", "stage_400", "stage_500", "stage_1000",
    "word_st_1", "word_st_10", "word_st_25", "word_st_50", "word_st_75", "word_st_100",
    "word_st_150", "word_st_200", "word_st_250", "word_st_300", "word_hard_1", "word_hard_50",
    "word_hard_100", "word_hard_150", "word_hard_200", "cq_1", "cq_10", "cq_25",
    "cq_50", "cq_100", "cq_200", "cq_300", "cq_400", "cq_500",
    "cq_600", "cq_700", "cq_800", "cq_900",
    "cq_1000", "ss_1", "ss_10", "ss_30", "ss_50", "ss_100",
    "ss_200", "ss_300", "ss_500",
    "crossum_stage_5", "crossum_stage_10", "crossum_stage_25", "crossum_stage_50", "crossum_stage_100",
    "crossum_stage_300", "crossum_stage_500", "crossum_stage_700", "crossum_stage_1000",
    "arrow_stage_5", "arrow_stage_10", "arrow_stage_25", "arrow_stage_50", "arrow_stage_100",
    "arrow_stage_300", "arrow_stage_500", "arrow_stage_700", "arrow_stage_1000",
    "jigsaw_stage_5", "jigsaw_stage_10", "jigsaw_stage_25", "jigsaw_stage_50", "jigsaw_stage_100",
    "jigsaw_stage_300", "jigsaw_stage_500", "jigsaw_stage_700", "jigsaw_stage_1000",
    "jigsaw_stars_10", "jigsaw_stars_30", "jigsaw_stars_75", "jigsaw_stars_150", "jigsaw_stars_300",
    "jigsaw_stars_600", "jigsaw_stars_1000", "jigsaw_stars_1500", "jigsaw_stars_3000",
]);
exports.adminRecalcPuzzlePower = (0, https_1.onCall)({ timeoutSeconds: 540, memory: "512MiB" }, async (request) => {
    assertAdmin(request);
    const dryRun = request.data?.dryRun !== false;
    try {
        // 사용자마다 하위 문서를 하나씩 읽으면 왕복이 사용자 수만큼 생겨 60초를 넘긴다.
        // challenges 하위 컬렉션을 collectionGroup 으로 한 번에 가져온다.
        const challengeDocs = await db.collectionGroup("challenges").get();
        let changed = 0;
        let totalDelta = 0;
        const samples = [];
        const updates = [];
        for (const snap of challengeDocs.docs) {
            const userRef = snap.ref.parent.parent;
            if (!userRef)
                continue;
            const data = snap.data() ?? {};
            const claimed = data.claimedIds ?? [];
            const syncedPP = data.mainDocSyncedPP ?? 0;
            const validCount = claimed.filter((id) => VALID_CHALLENGE_IDS.has(id)).length;
            const newPP = validCount * PUZZLE_POWER_PER_CHALLENGE;
            const delta = newPP - syncedPP;
            if (delta === 0 && data.puzzlePower === newPP)
                continue;
            changed++;
            totalDelta += delta;
            if (samples.length < 10) {
                samples.push({ uid: userRef.id, before: syncedPP, after: newPP });
            }
            updates.push({ uid: userRef.id, ref: snap.ref, newPP, delta });
        }
        if (!dryRun) {
            const BATCH_SIZE = 200;
            for (let i = 0; i < updates.length; i += BATCH_SIZE) {
                const batch = db.batch();
                for (const u of updates.slice(i, i + BATCH_SIZE)) {
                    batch.set(u.ref, { puzzlePower: u.newPP, mainDocSyncedPP: u.newPP }, { merge: true });
                    if (u.delta !== 0) {
                        batch.set(db.collection("users").doc(u.uid), { puzzlePower: firestore_1.FieldValue.increment(u.delta) }, { merge: true });
                    }
                }
                await batch.commit();
            }
        }
        return { dryRun, scanned: challengeDocs.size, changed, totalDelta, samples };
    }
    catch (e) {
        // 그냥 던지면 클라이언트에 'internal' 로만 보여 원인을 알 수 없다.
        const msg = e instanceof Error ? e.message : String(e);
        console.error("adminRecalcPuzzlePower 실패:", e);
        throw new https_1.HttpsError("internal", `재계산 실패: ${msg}`);
    }
});
/**
 * 가짜 유저 퍼즐력 재조정.
 *
 * 보안 규칙상 브라우저에서는 남의 users 문서를 쓸 수 없어 서버에서 처리한다.
 * threshold 이상인 가짜 유저를 모두 골라 [min, threshold-1] 범위에 순위를 유지한 채 고르게 배분한다.
 * dryRun 기본값은 true.
 */
exports.adminRebalanceFakeUsers = (0, https_1.onCall)({ timeoutSeconds: 300, memory: "512MiB" }, async (request) => {
    assertAdmin(request);
    const dryRun = request.data?.dryRun !== false;
    const threshold = request.data?.threshold ?? 300;
    const min = request.data?.min ?? 150;
    const max = threshold - 1;
    if (min > max) {
        throw new https_1.HttpsError("invalid-argument", `min(${min}) 이 상한(${max}) 보다 큽니다.`);
    }
    try {
        const snap = await db.collection("users")
            .where("uid", ">=", "fake_user_")
            .where("uid", "<=", "fake_user_")
            .get();
        const fakes = snap.docs
            .map((d) => ({ uid: d.id, pp: d.data().puzzlePower ?? 0 }))
            .sort((a, b) => b.pp - a.pp);
        // 임계값 이상인 유저 전부가 대상
        const targets = fakes.filter((f) => f.pp >= threshold);
        const planned = targets.map((t, i) => ({
            uid: t.uid,
            before: t.pp,
            after: targets.length <= 1
                ? max
                : Math.round(max - (i / (targets.length - 1)) * (max - min)),
        }));
        if (!dryRun) {
            const BATCH_SIZE = 400;
            for (let i = 0; i < planned.length; i += BATCH_SIZE) {
                const batch = db.batch();
                for (const p of planned.slice(i, i + BATCH_SIZE)) {
                    batch.set(db.collection("users").doc(p.uid), { puzzlePower: p.after }, { merge: true });
                }
                await batch.commit();
            }
        }
        return {
            dryRun,
            totalFakes: fakes.length,
            threshold,
            overBefore: targets.length,
            overAfter: planned.filter((p) => p.after >= threshold).length,
            changed: planned.length,
            range: { min, max },
            samples: planned.slice(0, 10),
        };
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("adminRebalanceFakeUsers 실패:", e);
        throw new https_1.HttpsError("internal", `재배치 실패: ${msg}`);
    }
});
/**
 * 스테이지 진행도 기준 퍼즐력 재계산.
 *
 * 퍼즐력 지급이 로그인 상태에서만 일어나기 때문에, 비로그인으로 진행하다가
 * 나중에 로그인한 사용자는 진행도만 앞서 있고 퍼즐력이 그만큼 쌓여 있지 않다.
 * 진행도 문서를 근거로 퍼즐력 = 클리어한 스테이지 수 + 도전과제 퍼즐력 로 다시 맞춘다.
 *
 * 여러 번 실행해도 같은 결과가 나온다(멱등). dryRun 기본값은 true.
 */
/** 진행도 서브컬렉션 이름 → 그 문서에서 '클리어한 판 수'를 뽑는 함수 */
const STAGE_PROGRESS_SOURCES = [
    {
        collection: "sudokuProgress",
        // 스도쿠 일반 스테이지는 옛 저장 위치가 따로 있어 sudokuRegularCleared 에서 처리한다.
        // beginnerProgress 는 클리어한 판의 번호(=개수) 그대로,
        // sudokuBigProgress 는 '도전 중인 판' 이라 -1.
        cleared: (d) => Math.max(0, Number(d.beginnerProgress) || 0) +
            Math.max(0, (Number(d.sudokuBigProgress) || 1) - 1),
    },
    { collection: "wordSortProgress", cleared: (d) => Math.max(0, Number(d.clearedLevel) || 0) },
    { collection: "wordSortHardProgress", cleared: (d) => Math.max(0, Number(d.clearedLevel) || 0) },
    { collection: "queensProgress", cleared: (d) => Math.max(0, Number(d.clearedLevel) || 0) },
    { collection: "snapspotProgress", cleared: (d) => Math.max(0, Number(d.clearedStage) || 0) },
    {
        collection: "crossumProgress",
        cleared: (d) => Math.max(0, (Number(d.stageProgress) || 1) - 1),
    },
    // 애로우웨이는 클리어한 최고 스테이지 번호(=개수)를 그대로 저장한다.
    { collection: "arrowProgress", cleared: (d) => Math.max(0, Number(d.clearedStage) || 0) },
    // Tiny Pieces(직소)도 클리어 수를 그대로 저장한다.
    { collection: "jigsawProgress", cleared: (d) => Math.max(0, Number(d.clearedStage) || 0) },
];
/**
 * 스도쿠 일반 스테이지 진행도는 저장 위치가 세 군데다.
 *  - users/{uid}/sudokuProgress/data.sudokuStageProgress  (현재 위치)
 *  - users/{uid}.sudokuStageProgress                      (예전 위치. 서브컬렉션 문서가 없으면 여기를 읽는다)
 *  - users/{uid}.guestProgress.sudoku_stage_progress      (게스트 데이터 이관본)
 * 한 곳만 보면 오래된 사용자의 진행도를 통째로 놓쳐 퍼즐력이 깎인다. 가장 앞선 값을 쓴다.
 */
function sudokuRegularCleared(progressData, userData) {
    const candidates = [
        Number(progressData?.sudokuStageProgress),
        Number(userData?.sudokuStageProgress),
        Number(userData?.guestProgress?.sudoku_stage_progress),
    ].filter((n) => Number.isFinite(n) && n > 0);
    if (candidates.length === 0)
        return 0;
    return Math.max(0, Math.max(...candidates) - 1);
}
/**
 * 전체 사용자의 퍼즐력을 다시 계산한다.
 * 서브컬렉션을 사용자마다 읽으면 왕복이 사용자 수만큼 생기므로 collectionGroup 으로 한 번에 훑는다.
 */
async function recomputeAllPuzzlePower(userDocs) {
    const stagePP = new Map();
    const challengePP = new Map();
    /** 서브컬렉션에 들어 있는 스도쿠 일반 진행도 (옛 위치와 비교해 큰 쪽을 쓴다) */
    const sudokuProgressDocs = new Map();
    const snaps = await Promise.all([
        ...STAGE_PROGRESS_SOURCES.map((s) => db.collectionGroup(s.collection).get()),
        db.collectionGroup("challenges").get(),
    ]);
    STAGE_PROGRESS_SOURCES.forEach((source, i) => {
        for (const doc of snaps[i].docs) {
            const uid = doc.ref.parent.parent?.id;
            if (!uid || uid.startsWith("fake_user_"))
                continue;
            const data = doc.data() ?? {};
            if (source.collection === "sudokuProgress")
                sudokuProgressDocs.set(uid, data);
            stagePP.set(uid, (stagePP.get(uid) ?? 0) + source.cleared(data));
        }
    });
    // 스도쿠 일반 스테이지는 서브컬렉션에 없을 수도 있으므로 사용자 문서까지 보고 더한다
    for (const uid of new Set([...userDocs.keys(), ...sudokuProgressDocs.keys()])) {
        if (uid.startsWith("fake_user_"))
            continue;
        const cleared = sudokuRegularCleared(sudokuProgressDocs.get(uid), userDocs.get(uid));
        if (cleared > 0)
            stagePP.set(uid, (stagePP.get(uid) ?? 0) + cleared);
    }
    for (const doc of snaps[snaps.length - 1].docs) {
        const uid = doc.ref.parent.parent?.id;
        if (!uid || uid.startsWith("fake_user_"))
            continue;
        const claimed = doc.data()?.claimedIds ?? [];
        const valid = claimed.filter((id) => VALID_CHALLENGE_IDS.has(id)).length;
        challengePP.set(uid, valid * PUZZLE_POWER_PER_CHALLENGE);
    }
    const users = new Map();
    for (const uid of new Set([...stagePP.keys(), ...challengePP.keys()])) {
        const s = stagePP.get(uid) ?? 0;
        const c = challengePP.get(uid) ?? 0;
        users.set(uid, { uid, stagePP: s, challengePP: c, newPP: s + c });
    }
    return { users, scanned: snaps.reduce((n, s) => n + s.size, 0) };
}
exports.adminRecalcStagePuzzlePower = (0, https_1.onCall)({ timeoutSeconds: 540, memory: "512MiB" }, async (request) => {
    assertAdmin(request);
    const dryRun = request.data?.dryRun !== false;
    try {
        // 현재 값과 옛 저장 위치는 users 문서를 통째로 한 번만 읽어 확인한다
        // (사용자마다 읽으면 왕복이 사용자 수만큼 생긴다)
        const userSnap = await db.collection("users")
            .select("puzzlePower", "sudokuStageProgress", "guestProgress")
            .get();
        const userDocs = new Map(userSnap.docs.map((d) => [d.id, d.data()]));
        const current = new Map(userSnap.docs.map((d) => [d.id, d.data().puzzlePower ?? 0]));
        const { users, scanned } = await recomputeAllPuzzlePower(userDocs);
        let raised = 0;
        let lowered = 0;
        let totalDelta = 0;
        const planned = [];
        // 미리보기에서 전부 확인할 수 있게 변경 대상을 모두 담는다.
        // 응답 크기 제한(10MB)에 걸리지 않도록 상한만 둔다.
        const SAMPLE_LIMIT = 2000;
        const samples = [];
        for (const u of users.values()) {
            if (!current.has(u.uid))
                continue; // 프로필 문서가 없는 유령 진행도는 건너뛴다
            const before = current.get(u.uid) ?? 0;
            if (before === u.newPP)
                continue;
            if (u.newPP > before)
                raised++;
            else
                lowered++;
            totalDelta += u.newPP - before;
            planned.push(u);
            if (samples.length < SAMPLE_LIMIT) {
                samples.push({
                    uid: u.uid, before, after: u.newPP,
                    stagePP: u.stagePP, challengePP: u.challengePP,
                });
            }
        }
        if (!dryRun) {
            const BATCH_SIZE = 200;
            for (let i = 0; i < planned.length; i += BATCH_SIZE) {
                const batch = db.batch();
                for (const u of planned.slice(i, i + BATCH_SIZE)) {
                    batch.set(db.collection("users").doc(u.uid), { puzzlePower: u.newPP }, { merge: true });
                    // 클라이언트는 (도전과제 PP - mainDocSyncedPP) 만큼을 다시 더한다.
                    // 여기서 맞춰 두지 않으면 다음 로그인 때 중복으로 더해진다.
                    batch.set(db.collection("users").doc(u.uid).collection("challenges").doc("data"), { mainDocSyncedPP: u.challengePP }, { merge: true });
                }
                await batch.commit();
            }
        }
        return {
            dryRun,
            scanned,
            candidates: users.size,
            changed: planned.length,
            raised,
            lowered,
            totalDelta,
            // 변화가 큰 순으로 보여 준다 — 이상한 값이 있으면 위쪽에 걸린다
            samples: samples.sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before)),
            truncated: planned.length > SAMPLE_LIMIT,
        };
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("adminRecalcStagePuzzlePower 실패:", e);
        throw new https_1.HttpsError("internal", `스테이지 퍼즐력 재계산 실패: ${msg}`);
    }
});
/**
 * 본인 퍼즐력 재동기화.
 *
 * 퍼즐력은 판을 깰 때마다 +1 씩 더해지지만 로그인 상태에서만 더해진다.
 * 비로그인으로 진행한 뒤 로그인하거나 기기를 옮기면 진행도만 앞서고 퍼즐력이 모자라므로,
 * 로그인할 때 진행도를 근거로 한 번 맞춰 준다. 관리자 일괄 재계산과 같은 규칙을 쓴다.
 */
exports.syncMyPuzzlePower = (0, https_1.onCall)(async (request) => {
    const uid = request.auth?.uid;
    if (!uid)
        throw new https_1.HttpsError("unauthenticated", "로그인이 필요합니다.");
    if (uid.startsWith("fake_user_"))
        return { changed: false };
    const userRef = db.collection("users").doc(uid);
    const challengeRef = userRef.collection("challenges").doc("data");
    const [userSnap, challengeSnap, ...progressSnaps] = await Promise.all([
        userRef.get(),
        challengeRef.get(),
        ...STAGE_PROGRESS_SOURCES.map((s) => userRef.collection(s.collection).doc("data").get()),
    ]);
    if (!userSnap.exists)
        return { changed: false };
    let stagePP = 0;
    STAGE_PROGRESS_SOURCES.forEach((source, i) => {
        const snap = progressSnaps[i];
        if (snap.exists)
            stagePP += source.cleared(snap.data() ?? {});
    });
    const sudokuSnap = progressSnaps[STAGE_PROGRESS_SOURCES.findIndex((s) => s.collection === "sudokuProgress")];
    stagePP += sudokuRegularCleared(sudokuSnap?.exists ? sudokuSnap.data() : undefined, userSnap.data());
    const claimed = challengeSnap.exists ? (challengeSnap.data()?.claimedIds ?? []) : [];
    const challengePP = claimed.filter((id) => VALID_CHALLENGE_IDS.has(id)).length * PUZZLE_POWER_PER_CHALLENGE;
    const newPP = stagePP + challengePP;
    const before = userSnap.data()?.puzzlePower ?? 0;
    if (before === newPP)
        return { changed: false, puzzlePower: newPP };
    await userRef.set({ puzzlePower: newPP }, { merge: true });
    // 클라이언트가 (도전과제 PP - mainDocSyncedPP) 를 다시 더하지 않도록 함께 맞춘다
    await challengeRef.set({ mainDocSyncedPP: challengePP }, { merge: true });
    return { changed: true, before, puzzlePower: newPP, stagePP, challengePP };
});
// ─────────────────────────────────────────────────────────────
// 오늘의 퍼즐 웹 푸시 알림 (발송 로직: dailyPushSender.ts, 문구 판단: dailyPush.ts)
//  - 매시 정각(UTC)에 돌면서, 토큰에 저장된 시간대(tz)로 그 사용자의 로컬 시각을 본다.
//  - 로컬 아침 8시: 오늘(로컬 날짜) 아직 안 푼 사람에게 "오늘의 퍼즐이 열렸어요"
//  - 로컬 밤 9시: 연속 기록이 있는데 오늘 아직 안 푼 사람에게만 "기록이 끊겨요"
//  - 문구는 토큰의 lang(ko/en/ja/de/es/fr/pt/zh)으로 쓴다.
// ─────────────────────────────────────────────────────────────
exports.dailyPuzzlePushHourly = (0, scheduler_1.onSchedule)({ schedule: "0 * * * *", timeZone: "Etc/UTC", timeoutSeconds: 540, memory: "512MiB" }, async () => {
    const now = new Date();
    // 시간대 필드가 없는 토큰(예전 토큰, 옛 앱 캐시가 새로 저장한 토큰)을 한국 시간·한국어로 채운다.
    // 첫 실행은 전체, 그 뒤로는 지난 실행 이후 저장된 토큰만 읽는다.
    const filled = await (0, dailyPushSender_1.fillMissingPushTokenFields)(db, now);
    if (filled.updated > 0)
        firebase_functions_1.logger.info("dailyPuzzlePush fill defaults", filled);
    const morning = await (0, dailyPushSender_1.sendDailyPushSlot)(db, "morning", now);
    const evening = await (0, dailyPushSender_1.sendDailyPushSlot)(db, "evening", now);
    firebase_functions_1.logger.info("dailyPuzzlePushHourly", { morning, evening });
});
