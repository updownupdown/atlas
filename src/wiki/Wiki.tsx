import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { loadArticle, type Article, type Hint } from './wiki';
import { Icon } from '../ui/Icon';

interface Ask {
  name: string;
  hint?: Hint;
  exact?: boolean;
}

let open: Ask | null = null;
const subs = new Set<() => void>();
const set = (a: Ask | null) => {
  open = a;
  subs.forEach((f) => f());
};
export const openWiki = (name: string, hint?: Hint, exact?: boolean) => set({ name, hint, exact });

/**
 * A word with a dashed underline. Tapping it opens a short Wikipedia article.
 * `t` is the name to look up when it differs from what is shown; `exact`
 * means `t` is already the article's title.
 */
export function W({ children, t, hint, exact }: { children: ReactNode; t?: string; hint?: Hint; exact?: boolean }) {
  const name = t ?? (typeof children === 'string' ? children : '');
  if (!name) return <>{children}</>;
  return (
    <span
      className="wlink"
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        openWiki(name, hint, exact);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openWiki(name, hint, exact);
        }
      }}
    >
      {children}
    </span>
  );
}

export function WikiHost() {
  const ask = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => open,
  );
  if (!ask) return null;
  return <WikiSheet key={`${ask.name}|${ask.hint}`} ask={ask} onClose={() => set(null)} />;
}

function WikiSheet({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [a, setA] = useState<Article | null | undefined>(undefined);
  const [openSec, setOpenSec] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    loadArticle(ask.name, ask.hint, ask.exact).then(
      (x) => live && setA(x),
      () => live && setA(null),
    );
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => {
      live = false;
      window.removeEventListener('keydown', esc);
    };
  }, []);
  return (
    <>
      <div className="scrim wikiscrim" onClick={onClose} />
      <div className="sheet wikisheet" role="dialog" aria-label={a?.title ?? ask.name}>
        <div className="wikihead">
          <div className="grow">
            <div className="title">{a?.title ?? ask.name}</div>
            {a?.description && <div className="muted">{cap(a.description)}</div>}
          </div>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="wikibody">
          {a === undefined ? (
            <div className="wikiload">
              <div className="skel img" />
              <div className="skel" />
              <div className="skel" />
              <div className="skel short" />
            </div>
          ) : a === null ? (
            <div className="empty" style={{ padding: '24px 0' }}>
              {navigator.onLine ? `Couldn't find an article about ${ask.name}.` : 'Articles need a connection. Try again once you are online.'}
            </div>
          ) : (
            <>
              {a.image && (
                <div className="wikiimg" style={{ aspectRatio: `${a.image.w} / ${a.image.h}` }}>
                  <img
                    src={a.image.src}
                    alt=""
                    loading="eager"
                    onError={(e) => {
                      const el = e.currentTarget;
                      if (a.image?.fallback && el.src !== a.image.fallback) el.src = a.image.fallback;
                      else (el.parentElement as HTMLElement).style.display = 'none';
                    }}
                  />
                </div>
              )}
              {paras(a.extract).map((p, i) => (
                <p key={i} className="wikilede">{p}</p>
              ))}
              {a.sections.length > 0 && (
                <div className="acc">
                  {a.sections.slice(0, 10).map((s, i) => {
                    const on = openSec === i;
                    return (
                      <div key={i} className={'accitem' + (on ? ' on' : '')}>
                        <button className="acchead" aria-expanded={on} onClick={() => setOpenSec(on ? null : i)}>
                          <span className="grow">{s.title}</span>
                          <Icon name="down" size={20} />
                        </button>
                        {on && (
                          <div className="accbody">
                            {trim(s.body).map((b, k) => (b.kind === 'h' ? <h4 key={k}>{b.text}</h4> : <p key={k}>{b.text}</p>))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <a className="btn ghost block" href={a.url} target="_blank" rel="noopener noreferrer" style={{ marginTop: 16 }}>
                Read the full article
              </a>
              <p className="wikicredit">From Wikipedia, under CC BY-SA 4.0</p>
            </>
          )}
        </div>
      </div>
    </>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const paras = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
/** keep a section to a readable length: its first six paragraphs */
function trim(body: Article['sections'][number]['body']) {
  let n = 0;
  return body.filter((b) => (b.kind === 'p' ? ++n <= 6 : n < 6));
}
