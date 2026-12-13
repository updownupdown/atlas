import { useRef, useState, useSyncExternalStore } from 'react';
import { useSettings, setSettings } from '../store/settings';
import { exportAll, importAll, resetAll } from '../store/progress';
import { db } from '../store/db';
import { useData } from '../data/useAtlas';
import { Icon } from '../ui/Icon';
import { Seg, Switch, Modal } from '../ui/kit';
import { checkForUpdates, BUILD } from '../pwa';

let open = false;
const subs = new Set<() => void>();
export function openSettings() {
  open = true;
  subs.forEach((f) => f());
}
function closeSettings() {
  open = false;
  subs.forEach((f) => f());
}

/** Rendered once by the app; shows Settings as a modal when it's opened. */
export function SettingsHost() {
  const isOpen = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => open);
  // Wait for the atlas data, since the sources list comes from it.
  const data = useData();
  return isOpen && data ? <Settings onClose={closeSettings} /> : null;
}

function Settings({ onClose }: { onClose: () => void }) {
  const s = useSettings();
  const data = useData()!;
  const [upd, setUpd] = useState<'idle' | 'checking' | 'latest' | 'offline' | 'reloading'>('idle');
  const [msg, setMsg] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const doExport = async () => {
    const d = await db();
    const daily: Record<string, unknown> = {};
    let cur = await d.transaction('daily').store.openCursor();
    while (cur) {
      daily[String(cur.key)] = cur.value;
      cur = await cur.continue();
    }
    const blob = new Blob([JSON.stringify({ app: 'atlas', version: 1, saved: new Date().toISOString(), cards: exportAll(), daily, settings: s }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `atlas-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    setMsg('Progress saved to a file');
  };

  const doImport = async (f: File) => {
    try {
      const obj = JSON.parse(await f.text());
      if (obj.app !== 'atlas' || !obj.cards) throw new Error('bad');
      await importAll(obj.cards);
      if (obj.daily) {
        const d = await db();
        for (const [k, v] of Object.entries(obj.daily)) await d.put('daily', v, k);
        window.dispatchEvent(new Event('atlas-daily'));
      }
      if (obj.settings) setSettings(obj.settings);
      setMsg(`Loaded progress for ${Object.keys(obj.cards).length} places`);
    } catch {
      setMsg('That file is not an Atlas progress file');
    }
  };

  const check = async () => {
    setUpd('checking');
    setUpd(await checkForUpdates());
  };

  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="section">
        <h2>Map</h2>
        <div className="list">
          <div className="li">
            <div className="grow">
              <div>Map style</div>
              <div className="sub">Terrain shows mountains, forests and deserts</div>
            </div>
            <div style={{ width: 170 }}>
              <Seg value={s.mapStyle} onChange={(v) => setSettings({ mapStyle: v })} options={[{ v: 'terrain', label: 'Terrain' }, { v: 'plain', label: 'Plain' }]} label="Map style" />
            </div>
          </div>
          <div className="li">
            <span className="grow">Start on</span>
            <div style={{ width: 170 }}>
              <Seg value={s.view} onChange={(v) => setSettings({ view: v })} options={[{ v: 'globe', label: 'Globe' }, { v: 'flat', label: 'Flat' }]} label="Start on" />
            </div>
          </div>
          <div className="li">
            <div className="grow">
              <div>Include territories</div>
              <div className="sub">Places like Greenland and Puerto Rico</div>
            </div>
            <Switch on={s.territories} onChange={(v) => setSettings({ territories: v })} label="Include territories" />
          </div>
        </div>
      </div>

      <div className="section">
        <h2>Answers</h2>
        <div className="list">
          <div className="li">
            <span className="grow">Answer by</span>
            <div style={{ width: 190 }}>
              <Seg value={s.answers} onChange={(v) => setSettings({ answers: v })} options={[{ v: 'type', label: 'Typing' }, { v: 'choices', label: 'Choices' }]} label="Answer by" />
            </div>
          </div>
          <div className="li">
            <div className="grow">
              <div>Letter hints</div>
              <div className="sub">A hint button that shows the next letter</div>
            </div>
            <Switch on={s.hints} onChange={(v) => setSettings({ hints: v })} label="Letter hints" />
          </div>
        </div>
      </div>

      <div className="section">
        <h2>Progress</h2>
        <div className="list">
          <button className="li" onClick={doExport}>
            <Icon name="download" color="var(--sea)" />
            <span className="grow">Save progress to a file</span>
          </button>
          <button className="li" onClick={() => file.current?.click()}>
            <Icon name="upload" color="var(--sea)" />
            <span className="grow">Load progress from a file</span>
          </button>
          {!confirmReset ? (
            <button className="li" onClick={() => setConfirmReset(true)}>
              <Icon name="refresh" color="var(--bad)" />
              <span className="grow" style={{ color: 'var(--bad)' }}>Start fresh</span>
            </button>
          ) : (
            <div className="li" style={{ flexWrap: 'wrap' }}>
              <span className="grow">This clears everything you have learned. Keep a saved file first if you might want it back.</span>
              <div className="row" style={{ width: '100%' }}>
                <button className="btn small ghost grow" onClick={() => setConfirmReset(false)}>Keep it</button>
                <button className="btn small grow" style={{ background: 'var(--bad)' }} onClick={async () => { await resetAll(); setConfirmReset(false); setMsg('Progress cleared'); }}>Clear progress</button>
              </div>
            </div>
          )}
        </div>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ''; }} />
        {msg && <div className="feedback info" role="status"><Icon name="info" /><div className="grow">{msg}</div></div>}
      </div>

      <div className="section">
        <h2>App</h2>
        <div className="list">
          <button className="li" onClick={check} disabled={upd === 'checking' || upd === 'reloading'}>
            {upd === 'checking' || upd === 'reloading' ? <span className="spin" style={{ width: 22, height: 22, borderWidth: 3 }} /> : <Icon name="refresh" color="var(--sea)" />}
            <div className="grow">
              <div>Check for updates</div>
              <div className="sub">
                {upd === 'checking' ? 'Checking…' : upd === 'reloading' ? 'Found one. Reloading…' : upd === 'latest' ? 'You have the latest version' : upd === 'offline' ? 'Could not reach the internet. Try again when online' : `Version ${BUILD.slice(0, 16).replace('T', ' ')}`}
              </div>
            </div>
          </button>
        </div>
      </div>

      <div className="section">
        <h2>Sources and licences</h2>
        <div className="list">
          {[...data.sources, { name: 'Outfit typeface', licence: 'SIL Open Font Licence', url: 'https://github.com/Outfitio/Outfit-Fonts' }, { name: 'Wikipedia articles (needs a connection)', licence: 'CC BY-SA 4.0', url: 'https://en.wikipedia.org/wiki/Wikipedia:Copyrights' }].map((src) => (
            <a key={src.name} className="li" href={src.url} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
              <div className="grow">
                <div>{src.name}</div>
                <div className="sub">{src.licence}</div>
              </div>
              <Icon name="next" size={18} color="var(--ink-3)" />
            </a>
          ))}
        </div>
        <p className="muted" style={{ margin: 0 }}>Atlas works offline once it has loaded. Your progress stays on this device.</p>
      </div>
    </Modal>
  );
}
