import { lazy, Suspense, useEffect } from 'react';
import { useRoute, go } from './lib/router';
import { PackPage } from './screens/Pack';
import { Icon, type IconName } from './ui/Icon';
import { Loading } from './ui/kit';
import { useData } from './data/useAtlas';
import { AtlasHome } from './screens/AtlasHome';
import { Play } from './screens/Play';
import { SettingsHost, openSettings } from './screens/Settings';
import { Today } from './screens/Today';
import { Setup } from './screens/Setup';
import { useUpdateReady, applyUpdate } from './pwa';
import { CrashGuard } from './ui/Crash';
import { WikiHost } from './wiki/Wiki';

const GameHost = lazy(() => import('./screens/GameHost'));

const TABS: { key: string; label: string; icon: IconName }[] = [
  { key: '', label: 'Atlas', icon: 'globe' },
  { key: 'today', label: 'Today', icon: 'daily' },
  { key: 'play', label: 'Play', icon: 'play' },
];

export function App() {
  const { path } = useRoute();
  const data = useData();
  const updateReady = useUpdateReady();
  const top = path[0] ?? '';
  const isTab = TABS.some((t) => t.key === top) || top === 'pack' || top === 'daily' || top === 'craft' || top === 'settings';
  const tab = top === 'play' || top === 'craft' || top === 'pack' || top === 'setup' || top === 'game' ? 'play' : top === 'today' || top === 'daily' ? 'today' : '';
  // old links to the Settings page open the Settings modal over the globe
  useEffect(() => {
    if (top === 'settings') {
      go('', true);
      openSettings();
    }
  }, [top]);

  let body;
  if (!data) body = <Loading />;
  else if (top === 'play') body = <Play />;
  else if (top === 'craft') body = <Play />;
  else if (top === 'today' || top === 'daily') body = <Today />;
  else if (top === 'setup') body = <Setup id={path[1]} />;
  else if (top === 'pack') body = <PackPage id={path[1]} />;
  else if (top === 'game') body = null;
  else body = <AtlasHome />;

  return (
    <div className="app">
      <CrashGuard key={top} onBack={() => go('play', true)}>{body}</CrashGuard>
      {isTab && (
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
      <SettingsHost />
      <WikiHost />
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
