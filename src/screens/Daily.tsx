import { GAMES } from '../games/registry';
import { useDailyStatus, today, prettyDate } from '../store/daily';
import { Icon } from '../ui/Icon';
import { go } from '../lib/router';

const DAILY = GAMES.filter((g) => g.daily);

export function Daily() {
  const date = today();
  const st = useDailyStatus(
    DAILY.map((g) => g.id),
    date,
  );
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Daily</h1>
          <p>{prettyDate(date)} · the same four puzzles for everyone</p>
        </div>
      </div>
      <div className="section">
        {DAILY.map((g) => {
          const s = st[g.id] as { done: boolean; won?: boolean; data: { summary?: string } } | undefined;
          return (
            <button key={g.id} className="card dailyrow" onClick={() => go(`game/${g.id}?daily=${date}`)}>
              <span className="ic big" style={{ background: g.tint, color: g.ink }}>
                <Icon name={g.icon} />
              </span>
              <div className="grow" style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 18, fontWeight: 600 }}>{g.name}</div>
                <div className="muted">{s?.done ? s.data?.summary ?? 'Played' : g.blurb}</div>
              </div>
              {s?.done ? (
                <span className="tick" aria-label="Played">
                  <Icon name="check" size={18} />
                </span>
              ) : s ? (
                <span className="tag soft">Continue</span>
              ) : (
                <Icon name="next" />
              )}
            </button>
          );
        })}
      </div>
      <div className="section">
        <div className="card tight" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <Icon name="info" color="var(--ink-3)" />
          <div className="muted grow">Played them already? Practice rounds with new puzzles are on the Play tab.</div>
        </div>
        <div className="card tight row" style={{ opacity: 0.75 }}>
          <span className="ic big" style={{ background: 'var(--surface-2)', color: 'var(--ink-3)' }}>
            <Icon name="lock" />
          </span>
          <div className="grow">
            <div style={{ fontWeight: 600 }}>Daily Zoom</div>
            <div className="muted">Coming in a later update</div>
          </div>
        </div>
      </div>
    </div>
  );
}
