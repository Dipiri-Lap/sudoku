import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { paidCoinsEnabled } from '../../i18n/locale';
import { X, Play, Store, MonitorCheck, Lightbulb, MonitorSmartphone, CircleCheck, Gift } from 'lucide-react';
import './CoinShopModal.css';
import i18n from '../../i18n';
import { fetchAdFree, isAdFree, setAdFreeLocal } from '../../utils/adFree';
import { reloadWithoutAds, startPurchase, type PurchaseOutcome } from '../../utils/payments';
const CoinImg = ({ size = 16 }: { size?: number }) => <img src="/coin_Icon.png" alt="coin" style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0 }} />;
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { useCoins } from '../../context/CoinContext';
import { auth, db } from '../../firebase';

const COIN_PACKAGES = [
    { coins: 500,   price: '₩2,200',  amount: 2200,  label: null,     img: '/500coin.png' },
    { coins: 1200,  price: '₩4,400',  amount: 4400,  label: '베스트', img: '/1200coin.png' },
    { coins: 3500,  price: '₩11,000', amount: 11000, label: null,     img: '/3500coin.png' },
    { coins: 10000, price: '₩25,000', amount: 25000, label: null,     img: '/10000coin.png' },
] as const;

/**
 * 첫 구매 전용 특가. ₩4,400짜리와 같은 1,200코인을 ₩2,000에 준다(55% 할인).
 * 금액이 일반 패키지와 겹치면 서버가 구분하지 못하므로 일반 금액과 다르게 잡아야 한다.
 * 이득이 한눈에 보여야 첫 결제를 넘기므로 일부러 최고 할인보다도 싸게 잡았고,
 * 그래서 계정당 1회로 막는다(실제 차단은 서버에서 한다).
 */
const STARTER_PACK = { coins: 1200, price: '₩2,000', amount: 2000 } as const;

/** 광고 제거(평생, 1회 결제). 서버의 AD_FREE_AMOUNT 와 같아야 한다. */
const AD_FREE_PRICE = 9900;

const AD_COOLDOWN_MS = 30 * 60 * 1000; // 30분
const AD_STORAGE_KEY = 'lastAdWatchTime';

interface CoinShopModalProps {
    onClose: () => void;
    showToast: (msg: string) => void;
    onRequireLogin: () => void;
}


const CoinShopModal: React.FC<CoinShopModalProps> = ({ onClose, showToast, onRequireLogin }) => {
    const { t } = useTranslation('modals');
    const { coins, addCoins, applyServerGrant } = useCoins();
    const [adCooldownLeft, setAdCooldownLeft] = useState(0);
    const [adWatching, setAdWatching] = useState(false);
    const [pendingShowAd, setPendingShowAd] = useState<(() => void) | null>(null);
    // null = 아직 모름(깜빡임 방지로 그동안 배너를 숨긴다)
    const [starterPackUsed, setStarterPackUsed] = useState<boolean | null>(null);
    const [adFree, setAdFree] = useState(isAdFree);
    const [loggedIn, setLoggedIn] = useState(false);

    useEffect(() => {
        // auth.currentUser 를 한 번만 읽으면 로그인 처리가 끝나기 전에 상점을 연
        // 사용자에게는 배너가 영영 안 보인다. 상태를 구독해야 한다.
        let cancelled = false;
        const unsubscribe = onAuthStateChanged(auth, user => {
            if (cancelled) return;
            setLoggedIn(!!user && !user.isAnonymous);
            if (!user) { setStarterPackUsed(true); return; }
            getDoc(doc(db, 'users', user.uid))
                .then(snap => { if (!cancelled) setStarterPackUsed(snap.data()?.starterPackUsed === true); })
                // 못 읽었으면 숨긴다 - 서버가 어차피 막으므로 실패할 결제를 띄우는 것보다 낫다.
                .catch(() => { if (!cancelled) setStarterPackUsed(true); });
        });
        return () => { cancelled = true; unsubscribe(); };
    }, []);

    const getAdCooldownLeft = useCallback(() => {
        const last = Number(localStorage.getItem(AD_STORAGE_KEY) || 0);
        return Math.max(0, last + AD_COOLDOWN_MS - Date.now());
    }, []);

    useEffect(() => {
        setAdCooldownLeft(getAdCooldownLeft());
        const timer = setInterval(() => setAdCooldownLeft(getAdCooldownLeft()), 1000);
        return () => clearInterval(timer);
    }, [getAdCooldownLeft]);

    const formatCooldown = (ms: number) => {
        const totalSec = Math.ceil(ms / 1000);
        const m = Math.floor(totalSec / 60).toString().padStart(2, '0');
        const s = (totalSec % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    };

    const handleWatchAd = () => {
        if (adCooldownLeft > 0 || adWatching) return;

        // 개발 환경: 광고 API 없으면 시뮬레이션
        if (import.meta.env.DEV || !window.adBreak) {
            setAdWatching(true);
            setTimeout(async () => {
                await addCoins(50);
                localStorage.setItem(AD_STORAGE_KEY, String(Date.now()));
                setAdCooldownLeft(AD_COOLDOWN_MS);
                setAdWatching(false);
                showToast(t(import.meta.env.DEV ? 'coinShop.toast.earnedDev' : 'coinShop.toast.earned'));
            }, 1500);
            return;
        }

        window.adBreak({
            type: 'reward',
            name: 'coin-reward',
            beforeReward: (showAdFn: () => void) => {
                setPendingShowAd(() => showAdFn);
            },
            beforeAd: () => {
                setAdWatching(true);
                setPendingShowAd(null);
            },
            afterAd: () => {
                setAdWatching(false);
            },
            adViewed: async () => {
                await addCoins(50);
                localStorage.setItem(AD_STORAGE_KEY, String(Date.now()));
                setAdCooldownLeft(AD_COOLDOWN_MS);
                showToast(t('coinShop.toast.earned'));
            },
            adDismissed: () => {
                showToast(t('coinShop.toast.adDismissed'));
            },
            adBreakDone: (info: { status: string }) => {
                setAdWatching(false);
                setPendingShowAd(null);
                if (info.status === 'noAdPreloaded') {
                    showToast(t('coinShop.toast.noAd'));
                }
            },
        });
    };

    const handleConfirmAd = () => {
        if (pendingShowAd) pendingShowAd();
    };

    const [purchasing, setPurchasing] = useState(false);

    /** 결제 결과 공통 처리. 지급까지 끝났으면 true */
    const handleOutcome = (outcome: PurchaseOutcome): outcome is Extract<PurchaseOutcome, { status: 'granted' }> => {
        if (outcome.status === 'cancelled') showToast(outcome.message || t('coinShop.toast.paymentCancelled'));
        if (outcome.status === 'unverified') showToast(t('coinShop.toast.verifyLater'));
        return outcome.status === 'granted';
    };

    const handlePurchase = async (pkg: { coins: number; amount: number }) => {
        if (purchasing) return;
        setPurchasing(true);
        try {
            const outcome = await startPurchase({
                pack: pkg.amount === STARTER_PACK.amount ? 'starter' : `coin_${pkg.coins}`,
                orderName: `퍼즐가든 코인 ${pkg.coins.toLocaleString()}개`,
                amount: pkg.amount,
                paymentId: `coin-${pkg.coins}-${Date.now()}`,
            });
            if (!handleOutcome(outcome)) return;
            // 다른 탭이 먼저 확인한 결제라면 잔액은 다음 동기화 때 맞춰진다(여기서 더하면 두 번 더해진다)
            if (!outcome.result.alreadyProcessed) applyServerGrant(outcome.result.coins);
            if (pkg.amount === STARTER_PACK.amount) setStarterPackUsed(true);
            showToast(t('coinShop.toast.granted', { coins: outcome.result.coins.toLocaleString() }));
            onClose();
        } catch (e) {
            console.error('Payment error:', e);
            showToast(t('coinShop.toast.verifyError'));
        } finally {
            setPurchasing(false);
        }
    };

    const handleBuyAdFree = async () => {
        if (purchasing) return;
        const user = auth.currentUser;
        // 익명 계정에 팔면 브라우저 기록을 지우는 순간 이용권을 잃는다
        if (!user || user.isAnonymous) { onRequireLogin(); return; }
        setPurchasing(true);
        try {
            // 이미 산 계정이면 결제창을 열지 않는다. 확인하지 못하면 결제도 하지 않는다.
            if (await fetchAdFree(user.uid)) { setAdFreeLocal(true); setAdFree(true); return; }
            const outcome = await startPurchase({
                pack: 'ad_free',
                orderName: '퍼즐가든 광고 제거',
                amount: AD_FREE_PRICE,
                paymentId: `adfree-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            });
            if (handleOutcome(outcome)) reloadWithoutAds();
        } catch (e) {
            console.error('Payment error:', e);
            showToast(t('coinShop.toast.verifyError'));
        } finally {
            setPurchasing(false);
        }
    };


    return (
        <div className="coin-shop-overlay" onClick={onClose}>
            <div className="coin-shop" role="dialog" aria-modal="true" aria-label={t('coinShop.title')} onClick={e => e.stopPropagation()}>
                <div className="coin-shop-header">
                    <h2><Store aria-hidden size={23} />{t('coinShop.title')}</h2>
                    <button className="coin-shop-close" onClick={onClose} aria-label={t('coinShop.close')}>
                        <X size={21} strokeWidth={3} />
                    </button>
                </div>
                <div className="coin-shop-body">
                    <div className="coin-shop-balance">
                        {t('coinShop.owned')}
                        <strong><CoinImg size={23} />{coins.toLocaleString()}</strong>
                    </div>

                    {paidCoinsEnabled && starterPackUsed === false && (
                        <button className="coin-shop-starter" onClick={() => handlePurchase(STARTER_PACK)} disabled={purchasing}>
                            <span className="coin-shop-starter-info">
                                <strong><CoinImg size={19} />{STARTER_PACK.coins.toLocaleString()}</strong>
                                <span>{STARTER_PACK.price} <s>₩4,400</s></span>
                                <small>{t('coinShop.starterDiscount')}</small>
                            </span>
                        </button>
                    )}

                    {paidCoinsEnabled && (
                        <section className="coin-shop-pass">
                            <div className="coin-shop-banner">
                                <h3>{adFree ? t('coinShop.adFree.active') : t('coinShop.adFree.title')}</h3>
                                {!adFree && <span>{t('coinShop.adFree.once')}</span>}
                            </div>
                            {adFree ? (
                                <p><CircleCheck size={18} />{t('coinShop.adFree.activeDesc')}</p>
                            ) : (
                                <>
                                    <ul>
                                        {([['b1', MonitorCheck], ['b2', Lightbulb], ['b3', MonitorSmartphone]] as const).map(([key, Icon]) => (
                                            <li key={key}><Icon size={17} />{t(`coinShop.adFree.${key}`)}</li>
                                        ))}
                                    </ul>
                                    <button className="coin-shop-action" onClick={handleBuyAdFree} disabled={purchasing} aria-busy={purchasing}>
                                        ₩{AD_FREE_PRICE.toLocaleString()}{!loggedIn && ` · ${t('coinShop.adFree.login')}`}
                                    </button>
                                </>
                            )}
                        </section>
                    )}

                    {paidCoinsEnabled && (
                        <section>
                            <h3 className="coin-shop-heading"><CoinImg size={20} />{t('coinShop.buyTitle')}</h3>
                            <div className="coin-shop-grid">
                                {COIN_PACKAGES.map(pkg => (
                                    <button key={pkg.coins} className="coin-shop-pack" onClick={() => handlePurchase(pkg)} disabled={purchasing}>
                                        {pkg.label && <span className="coin-shop-best">BEST</span>}
                                        <strong>{pkg.coins.toLocaleString()}</strong>
                                        <img src={pkg.img} alt={`${pkg.coins} coins`} />
                                        <span className="coin-shop-action">{pkg.price}</span>
                                    </button>
                                ))}
                            </div>
                        </section>
                    )}

                    <section className="coin-shop-free">
                        <h3 className="coin-shop-heading"><Gift size={20} />{t('coinShop.freeTitle')}</h3>
                        <div className="coin-shop-reward">
                            <div>
                                <strong>{adFree ? <><CoinImg size={18} />50</> : t('coinShop.watchAdTitle')}</strong>
                                <small>
                                    {adCooldownLeft > 0
                                        ? (adFree
                                            ? i18n.t('common:adFree.nextIn', { time: formatCooldown(adCooldownLeft) })
                                            : t('coinShop.nextAdIn', { time: formatCooldown(adCooldownLeft) }))
                                        : t('coinShop.availableNow')}
                                </small>
                            </div>
                            <button className="coin-shop-action" onClick={pendingShowAd ? handleConfirmAd : handleWatchAd} disabled={adWatching || adCooldownLeft > 0}>
                                {adWatching ? t('coinShop.loading') : pendingShowAd ? <><Play size={13} fill="currentColor" /> {t('coinShop.watchAd')}</> : adFree ? i18n.t('common:adFree.claim') : <><Play size={13} fill="currentColor" /> {t('coinShop.watch')}</>}
                            </button>
                        </div>
                    </section>
                    <button className="coin-shop-dismiss" onClick={onClose}>{t('coinShop.close')}</button>
                </div>
            </div>
        </div>
    );
};

export default CoinShopModal;
