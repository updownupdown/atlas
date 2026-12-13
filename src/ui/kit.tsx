import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { flagUrl } from '../data/atlas';
import { fold, matches, suggest } from '../data/match';
import { touchFirst } from '../lib/viewport';

export function GameFrame({
  title,
  meta,
  progress,
  onClose,
  children,
  footer,
  fixed,
}: {
  title: string;
  meta?: ReactNode;
  progress?: number;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  fixed?: boolean;
}) {
  const game = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The footer floats over the bottom of the stage. The stage keeps room for
    // the footer as it is while a question is open; when an answer and Next
    // appear, the footer grows over the map instead of pushing the map up.
    const f = foot.current, g = game.current;
    if (!g) return;
    if (!f) {
      g.style.removeProperty('--ft-h');
      return;
    }
    const set = () => {
      if (!f.querySelector('.feedback') || !g.style.getPropertyValue('--ft-h')) g.style.setProperty('--ft-h', f.offsetHeight + 'px');
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(f);
    return () => ro.disconnect();
  }, [!!footer]);
  useEffect(() => {
    // The bar floats over the stage as frosted glass; the stage starts below it.
    const b = bar.current, g = game.current;
    if (!b || !g) return;
    const set = () => g.style.setProperty('--gb-h', b.offsetHeight + 'px');
    set();
    const ro = new ResizeObserver(set);
    ro.observe(b);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="game" ref={game}>
      <div className="gamebar" ref={bar}>
        <div className="top">
          <button className="iconbtn" aria-label="Leave game" onClick={onClose}>
            <Icon name="close" />
          </button>
          <div className="label">
            <div className="t">{title}</div>
            {meta != null && <div className="meta">{meta}</div>}
          </div>
          <span className="spacer" aria-hidden="true" />
        </div>
        {progress != null && (
          <div className="progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${Math.min(100, progress * 100)}%` }} />
          </div>
        )}
      </div>
      <div className={'stage' + (fixed ? ' fixed' : '')}>{children}</div>
      {footer && <div className="footer" ref={foot}>{footer}</div>}
    </div>
  );
}

export function Prompt({ q, hint }: { q: ReactNode; hint?: ReactNode }) {
  return (
    <div className="prompt">
      <div className="q">{q}</div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function Feedback({ tone, children, icon }: { tone: 'good' | 'bad' | 'info'; children: ReactNode; icon?: IconName }) {
  return (
    <div className={'feedback ' + tone} role="status">
      <Icon name={icon ?? (tone === 'good' ? 'check' : tone === 'bad' ? 'close' : 'info')} />
      <div className="grow">{children}</div>
    </div>
  );
}

export function Flag({ iso2, width = 120, alt = 'Flag' }: { iso2: string; width?: number; alt?: string }) {
  return <img className="flag" src={flagUrl(iso2)} width={width} height={Math.round((width * 3) / 4)} alt={alt} draggable={false} />;
}

export interface Answerable {
  name: string;
  alt?: string[];
  key?: string;
}

/**
 * Typing answer box with forgiving matching and suggestions. Calls onSubmit
 * with the matched item from `pool` (or null) when the user submits.
 */
export function AnswerBox<T extends Answerable>({
  pool,
  onSubmit,
  placeholder = 'Type your answer',
  state,
  hintText,
  autoFocus = true,
  clearOnSubmit = true,
  submitLabel,
  extra,
}: {
  pool: T[];
  onSubmit: (item: T | null, raw: string) => void;
  placeholder?: string;
  state?: 'good' | 'bad';
  hintText?: string;
  autoFocus?: boolean;
  clearOnSubmit?: boolean;
  submitLabel?: string;
  extra?: ReactNode;
}) {
  const [v, setV] = useState('');
  const [sel, setSel] = useState(-1);
  const ref = useRef<HTMLInputElement>(null);
  // Suggestions help with spelling, so they wait for a few letters and never give the answer away
  const sug = useMemo(() => (fold(v).length >= 3 ? suggest(v, pool, 4) : []), [v, pool]);
  useEffect(() => {
    if (hintText != null) setV(hintText);
  }, [hintText]);
  useEffect(() => {
    // On a phone the keyboard would cover the game before it's even seen
    if (autoFocus && !touchFirst()) ref.current?.focus({ preventScroll: true });
  }, []);
  const submit = (it?: T) => {
    const picked = it ?? (sel >= 0 ? sug[sel] : undefined);
    const raw = picked ? picked.name : v;
    if (!raw.trim()) return;
    const found = picked ?? pool.find((p) => matches(raw, p)) ?? null;
    onSubmit(found, raw);
    if (clearOnSubmit) setV('');
    setSel(-1);
    ref.current?.focus({ preventScroll: true });
  };
  const showSug = sug.length > 0 && !(sug.length === 1 && fold(sug[0].name) === fold(v));
  return (
    <div className="answerbox">
      {showSug && (
        <div className="suggest" role="listbox">
          {sug.map((s, i) => (
            <button key={(s.key ?? s.name) + i} className={i === sel ? 'on' : ''} role="option" aria-selected={i === sel} onPointerDown={(e) => e.preventDefault()} onClick={() => submit(s)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="row answerrow" style={{ gap: 8 }}>
        <label className={'field grow' + (state ? ' ' + state : '')}>
          <span className="sr">{placeholder}</span>
          <input
            ref={ref}
            value={v}
            placeholder={placeholder}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            onChange={(e) => {
              setV(e.target.value);
              setSel(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
              if (e.key === 'ArrowDown') setSel((s) => Math.min(sug.length - 1, s + 1));
              if (e.key === 'ArrowUp') setSel((s) => Math.max(-1, s - 1));
            }}
          />
        </label>
        {extra}
        <button className="btn" style={{ width: submitLabel ? undefined : 56, padding: submitLabel ? undefined : 0 }} aria-label={submitLabel ?? 'Submit'} onPointerDown={(e) => e.preventDefault()} onClick={() => submit()}>
          {submitLabel ?? <Icon name="next" />}
        </button>
      </div>
    </div>
  );
}

export function Choices<T>({
  options,
  label,
  onPick,
  picked,
  correct,
  columns = 1,
}: {
  options: T[];
  label: (o: T) => ReactNode;
  onPick: (o: T, i: number) => void;
  picked?: T | null;
  correct?: T | ((o: T) => boolean) | null;
  columns?: number;
}) {
  const done = picked != null;
  const isCorrect = (o: T) => (typeof correct === 'function' ? (correct as (o: T) => boolean)(o) : correct === o);
  return (
    <div className="choices" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))` }}>
      {options.map((o, i) => {
        let cls = 'choice';
        if (done) {
          if (correct != null && isCorrect(o)) cls += ' good';
          else if (o === picked) cls += ' bad';
          else cls += ' dim';
        }
        return (
          <button key={i} className={cls} disabled={done} onClick={() => onPick(o, i)}>
            {label(o)}
          </button>
        );
      })}
    </div>
  );
}

export function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog">
        <div className="grab" />
        {children}
      </div>
    </>
  );
}

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} role="radio" aria-checked={o.v === value} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className={'switch' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function MasteryBar({ c, total }: { c: { learning: number; known: number; mastered: number }; total: number }) {
  const w = (n: number) => `${(n / Math.max(1, total)) * 100}%`;
  return (
    <div className="bar" aria-hidden="true">
      <span style={{ width: w(c.mastered), background: 'var(--m-mastered)' }} />
      <span style={{ width: w(c.known), background: 'var(--m-known)' }} />
      <span style={{ width: w(c.learning), background: 'var(--m-learning)' }} />
    </div>
  );
}

export function Loading() {
  return (
    <div className="center" style={{ flex: 1, padding: 40 }}>
      <div className="spin" />
    </div>
  );
}
