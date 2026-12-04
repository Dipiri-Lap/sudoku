import React, { Suspense, lazy, useEffect } from 'react';
import { Routes, Route, Navigate, useMatch, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { isKo, isGameAvailable } from './i18n/locale';
import LanguageVersionBanner from './common/components/LanguageVersionBanner';
import { HelmetProvider } from 'react-helmet-async';
import LandingPage from './common/components/LandingPage';
import SudokuModeSelect from './features/sudoku/components/SudokuModeSelect';
import SudokuGame from './features/sudoku/components/SudokuGame';
import DifficultySelect from './features/sudoku/components/DifficultySelect';
import { GameProvider as SudokuProvider } from './features/sudoku/context/SudokuContext';
import WordSortGame from './features/word-sort/components/WordSortGame';
import WordSortModeSelect from './features/word-sort/components/WordSortModeSelect';
import TileMatchGame from './features/tile-match/components/TileMatchGame';
import SnapSpotGame from './features/snapspot/components/SnapSpotGame';
import SnapSpotModeSelect from './features/snapspot/components/SnapSpotModeSelect';
import QueensGame from './features/queens/components/QueensGame';
import QueensModeSelect from './features/queens/components/QueensModeSelect';
import ArrowPuzzleGame from './features/arrow-puzzle/components/ArrowPuzzleGame';
import ArrowLevelEditor from './features/arrow-puzzle/components/ArrowLevelEditor';
import SnakeEscapeGame from './features/snake-escape/components/SnakeEscapeGame';
import WormEscapeGame from './features/worm-escape/components/WormEscapeGame';
import NonogramGame from './features/nonogram/components/NonogramGame';
import DiffTool from './features/diff-tool/DiffTool';
import CrosswordGame from './features/crossword/components/CrosswordGame';
import CrossMathGame from './features/cross-math/components/CrossMathGame';
import RoyalMatchGame from './features/royal-match/components/RoyalMatchGame';
// 텃밭 3매치(Pop Garden)는 1000판 데이터·PixiJS 이펙트까지 덩치가 커서, 들어갈 때만 불러온다.
// 메인 번들에 넣으면 PWA 캐시 한도(5MB)를 넘어 배포 빌드가 실패한다.
// 타이틀 → 로비 → 플레이 껍데기(shell)가 게임 화면을 감싼다.
const PopGardenApp = lazy(() => import('./features/jewel-kingdom/shell/PopGardenApp'));
const jewelKingdom = (
  <Suspense fallback={null}>
    <PopGardenApp />
  </Suspense>
);
import GardenMap from './features/garden/components/GardenMap';
import JigsawGame from './features/jigsaw/components/JigsawGame';
import SeekGame from './features/seek/components/SeekGame';
import DailyPuzzleCalendar from './features/daily/components/DailyPuzzleCalendar';
import DailyPlay from './features/daily/components/DailyPlay';
import GuideIndex from './features/guide/components/GuideIndex';
import GuideDetail from './features/guide/components/GuideDetail';

import AdminPage from './features/admin/AdminPage';
import { WordSortProvider } from './features/word-sort/context/WordSortContext';
import { CardBackProvider } from './features/word-sort/context/CardBackContext';
import { CoinProvider } from './context/CoinContext';
import { SudokuProgressProvider } from './context/SudokuProgressContext';
import { WordSortProgressProvider } from './context/WordSortProgressContext';
import { WordSortHardProgressProvider } from './context/WordSortHardProgressContext';
import { QueensProgressProvider } from './context/QueensProgressContext';
import { SnapSpotProgressProvider } from './context/SnapSpotProgressContext';
import { QueensIconProvider } from './features/queens/context/QueensIconContext';
import { SnapSpotMarkerProvider } from './features/snapspot/context/SnapSpotMarkerContext';
import { SudokuThemeProvider } from './features/sudoku/context/SudokuThemeContext';
import { ChallengeProvider } from './context/ChallengeContext';
import { DailyPuzzleProvider } from './context/DailyPuzzleContext';
import { UserInitProvider, useUserInit } from './context/UserInitContext';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, signInAnonymously, setAnalyticsUserProperties } from './firebase';
import './index.css';

const AppContent: React.FC = () => {
  const { isInitialized } = useUserInit();
  // 사용자 데이터를 쓰지 않는 화면은 초기화를 기다리지 않는다.
  // 헤드리스 브라우저(시각 회귀 테스트)에서는 Firebase 익명 로그인이 끝나지 않아
  // 아래 게이트에서 영영 멈춘다. 진행도를 저장하게 되면 이 목록에서 빼야 한다.
  const standaloneJewel = useMatch('/jewel-kingdom');
  const standaloneNonogram = useMatch('/nonogram');
  const standaloneSeek = useMatch('/seek');
  const standaloneGuide = useMatch('/guide/*');
  const { pathname } = useLocation();
  const { t } = useTranslation();

  // 해외판(/en/..., /ja/..., /de/... 등)은 INTL_AVAILABLE_GAMES 에 든 게임만 연다. 나머지는 그 언어 홈(/en/, /ja/ ...)으로.
  // 오늘의 퍼즐(/daily)은 isDailyAvailable() — 이번 달(로컬 날짜) 게임이 그 목록에 있을 때만 — 을 따른다(isGameAvailable 안에서 처리).
  // 한국어는 이 분기를 타지 않는다.
  if (!isKo) {
    const firstSegment = pathname.split('/')[1] ?? '';
    if (firstSegment !== '' && firstSegment !== 'queen' && !isGameAvailable(firstSegment)) {
      return <Navigate to="/" replace />;
    }
  }

  // 게임 설명은 정적 콘텐츠라 사용자 데이터 초기화를 기다릴 필요가 없다.
  if (standaloneGuide) {
    return (
      <Routes>
        <Route path="/guide" element={<GuideIndex />} />
        <Route path="/guide/:gameId" element={<GuideDetail />} />
      </Routes>
    );
  }
  if (standaloneJewel) return jewelKingdom;
  if (standaloneNonogram) return <NonogramGame />;
  // 숨은그림찾기(프로토타입)는 서버 데이터를 쓰지 않아 로그인 초기화를 기다리지 않는다.
  if (standaloneSeek) return <SeekGame />;

  if (!isInitialized) {
    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100vh',
        gap: '1.5rem',
        color: '#666'
      }}>
        <div className="loading-spinner" style={{
          width: '40px',
          height: '40px',
          border: '3px solid #f3f3f3',
          borderTop: '3px solid #4a90e2',
          borderRadius: '50%',
          animation: 'spin 1s linear infinite'
        }} />
        <p style={{ fontWeight: 600 }}>{t('app.initializing')}</p>
        <style>{`
          @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    );
  }

  return (
    <CoinProvider>
      <ChallengeProvider>
      <DailyPuzzleProvider>
      <SudokuProgressProvider>
      <WordSortProgressProvider>
      <WordSortHardProgressProvider>
      <SnapSpotProgressProvider>
      <QueensProgressProvider>
      <QueensIconProvider>
      <SnapSpotMarkerProvider>
      <CardBackProvider>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route
            path="/sudoku/*"
            element={
              <SudokuThemeProvider>
              <SudokuProvider>
                <Routes>
                  <Route index element={<SudokuModeSelect />} />
                  <Route path="time-attack" element={<DifficultySelect />} />
                  <Route path="time-attack/play" element={<SudokuGame />} />
                  <Route path="stage" element={<SudokuGame />} />
                  <Route path="beginner" element={<SudokuGame />} />
                  <Route path="big" element={<SudokuGame />} />
                </Routes>
              </SudokuProvider>
              </SudokuThemeProvider>
            }
          />
          <Route
            path="/word-sort/*"
            element={
              <WordSortProvider>
                <Routes>
                  <Route index element={<WordSortModeSelect />} />
                  <Route path="play" element={<WordSortGame />} />
                </Routes>
              </WordSortProvider>
            }
          />
          <Route
            path="/daily/*"
            element={
              <SudokuThemeProvider>
              <SudokuProvider>
                <Routes>
                  <Route index element={<DailyPuzzleCalendar />} />
                  <Route path="play" element={<DailyPlay />} />
                </Routes>
              </SudokuProvider>
              </SudokuThemeProvider>
            }
          />
          <Route path="/tile-match" element={<TileMatchGame />} />
          <Route path="/snapspot" element={<SnapSpotModeSelect />} />
          <Route path="/snapspot/normal" element={<SnapSpotGame mode="stage" />} />
          <Route path="/snapspot/time-attack" element={<SnapSpotGame mode="time-attack" />} />
          <Route path="/snapspot/arcade" element={<SnapSpotGame mode="arcade" />} />
          <Route path="/queen" element={<Navigate to="/queens" replace />} />
          <Route path="/queens" element={<QueensModeSelect />} />
          <Route path="/queens/play" element={<QueensGame />} />
          <Route path="/arrow-puzzle" element={<ArrowPuzzleGame />} />
          <Route path="/snake-escape" element={<SnakeEscapeGame />} />
          <Route path="/worm-escape" element={<WormEscapeGame />} />
          <Route path="/nonogram" element={<NonogramGame />} />
          <Route path="/crossword" element={<CrosswordGame />} />
          <Route path="/cross-math" element={<CrossMathGame />} />
          <Route path="/royal-match" element={<RoyalMatchGame />} />
          <Route path="/jewel-kingdom" element={jewelKingdom} />
          {window.location.hostname === 'localhost' && (
            <Route path="/garden" element={<GardenMap />} />
          )}
          <Route path="/jigsaw" element={<JigsawGame />} />
          <Route path="/seek" element={<SeekGame />} />
          {window.location.hostname === 'localhost' && (
            <Route path="/arrow-level-editor" element={<ArrowLevelEditor />} />
          )}

          {window.location.hostname === 'localhost' && (
            <Route path="/admin" element={<AdminPage />} />
          )}
          {window.location.hostname === 'localhost' && (
            <Route path="/diff-tool" element={<DiffTool />} />
          )}
        </Routes>
      </CardBackProvider>
      </SnapSpotMarkerProvider>
      </QueensIconProvider>
      </QueensProgressProvider>
      </SnapSpotProgressProvider>
      </WordSortHardProgressProvider>
      </WordSortProgressProvider>
      </SudokuProgressProvider>
      </DailyPuzzleProvider>
      </ChallengeProvider>
    </CoinProvider>
  );
};

const App: React.FC = () => {
  useEffect(() => {
    // 홈 화면에 설치한 채로 실행 중인지. iOS 는 설치 '순간'을 알 방법이 없어서
    // (beforeinstallprompt/appinstalled 미지원) 실행 형태로 대신 센다.
    // 설치 유저와 브라우저 유저의 리텐션·결제율을 GA4 에서 갈라 보려는 것.
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    setAnalyticsUserProperties({ app_mode: isStandalone ? 'standalone' : 'browser' });
  }, []);

  useEffect(() => {
    const ua = navigator.userAgent;
    const isKakao = /KAKAOTALK/i.test(ua);
    const isAndroid = /Android/i.test(ua);
    if (isKakao && isAndroid) {
      const url = window.location.href.replace(/^https?:\/\//, '');
      window.location.href = `intent://${url}#Intent;scheme=https;package=com.android.chrome;end`;
      return;
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        // 로그인 상태가 없을 때만 익명 로그인
        signInAnonymously(auth).catch((error) => {
          console.error('Firebase Auth Error:', error.code, error.message);
        });
      }
    });
    return unsubscribe;
  }, []);

  return (
    <HelmetProvider>
      <div className="app-container">
        <UserInitProvider>
          <AppContent />
        </UserInitProvider>
        <LanguageVersionBanner />
      </div>
    </HelmetProvider>
  );
};

export default App;
