import { lazy, Suspense } from 'react';
import { useRoute, go } from './lib/router';
import { Icon, type IconName } from './ui/Icon';
import { Loading } from './ui/kit';
import { useData } from './data/useAtlas';
import { AtlasHome } from './screens/AtlasHome';
import { Play } from './screens/Play';
import { Daily } from './screens/Daily';
import { Craft } from './screens/Craft';
import { Settings } from './screens/Settings';
import { Setup } from './screens/Setup';
import { useUpdateReady, applyUpdate } from './pwa';
import { CrashGuard } from './ui/Crash';

const GameHost = lazy(() => import('./screens/GameHost'));

const TABS: { key: string; label: string; icon: IconName }[] = [
  { key: '', label: 'Atlas', icon: 'globe' },
  { key: 'play', label: 'Play', icon: 'play' },
  { key: 'daily', label: 'Daily', icon: 'daily' },
  { key: 'craft', label: 'Craft', icon: 'craft' },
];

export function App() {
  const { path } = useRoute();
  const data = useData();
  const updateReady = useUpdateReady();
  const top = path[0] ?? '';
  const isTab = TABS.some((t) => t.key === top);
  const tab = isTab ? top : top === 'setup' || top === 'game' ? 'play' : '';

  let body;
  if (!data) body = <Loading />;
  else if (top === 'play') body = <Play />;
  else if (top === 'daily') body = <Daily />;
  else if (top === 'craft') body = <Craft />;
  else if (top === 'settings') body = <Settings />;
  else if (top === 'setup') body = <Setup id={path[1]} />;
  else if (top === 'game') body = null;
  else body = <AtlasHome />;

  return (
    <div className="app">
      <CrashGuard key={top} onBack={() => go('play', true)}>{body}</CrashGuard>
      {(isTab || top === 'setup') && (
        <nav className="tabbar" aria-label="Sections">
          {TABS.map((t) => (
            <button key={t.key} className={'tab' + (tab === t.key ? ' on' : '')} aria-current={tab === t.key ? 'page' : undefined} onClick={() => go(t.key, true)}>
              <span className="pill">
                <Icon name={t.icon} />
              </span>
              {t.label}
            </button>
          ))}
        </nav>
      )}
      {top === 'game' && data && (
        <CrashGuard key={path.join('/')} onBack={() => go('play', true)}>
          <Suspense fallback={<div className="game"><Loading /></div>}>
            <GameHost id={path[1]} />
          </Suspense>
        </CrashGuard>
      )}
      {updateReady && top !== 'game' && (
        <div className="toast" role="status">
          <Icon name="sparkle" />
          <div className="grow">A new version of Atlas is ready</div>
          <button className="btn small amber" onClick={applyUpdate}>
            Reload
          </button>
        </div>
      )}
    </div>
  );
}
