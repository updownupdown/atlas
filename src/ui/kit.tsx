import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { flagUrl } from '../data/atlas';
import { fold, matches, suggest } from '../data/match';
import { touchFirst } from '../lib/viewport';

export function GameFrame({
  title,
  meta,
  score,
  progress,
  onClose,
  children,
  footer,
  fixed,
  float,
}: {
  title: string;
  meta?: ReactNode;
  score?: ReactNode;
  progress?: number;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  fixed?: boolean;
  /** the map fills the stage and the prompt and footer float over it */
  float?: boolean;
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
      // With a floating footer the map already fills the stage, so the zoom
      // buttons can always follow the footer's height.
      if (float || !f.querySelector('.feedback') || !g.style.getPropertyValue('--ft-h')) g.style.setProperty('--ft-h', f.offsetHeight + 'px');
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(f);
    return () => ro.disconnect();
  }, [!!footer, float]);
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
  useEffect(() => {
    // Floating maps keep their zoom buttons just under the floating prompt.
    const g = game.current;
    if (!float || !g) return;
    const p = g.querySelector<HTMLElement>('.stage > .prompt, .stage > .scorehead');
    g.style.setProperty('--pr-h', (p ? p.offsetHeight : 0) + 'px');
  });
  return (
    <div className={'game' + (float ? ' float' : '')} ref={game}>
      <div className="gamebar" ref={bar}>
        <button className="backbtn" aria-label="Leave game" onClick={onClose}>
          <Icon name="back" />
        </button>
        <div className="t">{title}</div>
        {score != null && <div className="stat score">{score}</div>}
        {progress == null && meta != null && <div className="stat meta">{meta}</div>}
        {progress != null && (
          // The count sits inside the bar. The filled part shows a white copy of it,
          // clipped to the fill, so it stays readable however far along it is.
          <div className="gprog" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <span className="lbl">{meta}</span>
            <span className="fill" style={{ width: `${Math.min(100, Math.max(0, progress) * 100)}%` }}>
              <span className="lbl" style={{ width: progress > 0 ? `${100 / Math.min(1, progress)}%` : 0 }}>{meta}</span>
            </span>
          </div>
        )}
      </div>
      <div className={'stage' + (fixed ? ' fixed' : '')}>{children}</div>
      {footer && <div className="footer" ref={foot}>{footer}</div>}
    </div>
  );
}

export function Prompt({ q, hint, small }: { q: ReactNode; hint?: ReactNode; small?: boolean }) {
  return (
    <div className={'prompt' + (small ? ' small' : '')}>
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
    if (clearOnSubmit) setV(hintText ?? '');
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

/**
 * A centred card with room around it: tap outside, press Escape or use the
 * X to close. Used for Settings, the map features menu and Wikipedia.
 */
export function Modal({ title, sub, onClose, children, className = '', label }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; className?: string; label?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  // Drawn at the top of the page, so a modal opened from a frosted footer or
  // a moving panel isn't trapped inside it
  return createPortal(
    <div className="modalwrap" onClick={onClose}>
      <div className={'modal ' + className} role="dialog" aria-modal="true" aria-label={label ?? (typeof title === 'string' ? title : undefined)} onClick={(e) => e.stopPropagation()}>
        <div className="modalhead">
          <div className="grow">
            <div className="title">{title}</div>
            {sub && <div className="sub">{sub}</div>}
          </div>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="modalbody">{children}</div>
      </div>
    </div>,
    document.body,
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

/**
 * Progressive letter hints: each tap shows one more letter of `name`.
 * Resets when the name changes.
 */
export function useLetterHint(name: string | undefined) {
  // Tied to the name it was asked for, so a new question never starts with the last one's letters
  const [st, setSt] = useState<{ name?: string; k: number }>({ name, k: 0 });
  const k = st.name === name ? st.k : 0;
  const n = letterCount(name);
  return hintOf(name, k, k > 0, !!name && k >= n, () => setSt({ name, k: Math.min(n, k + 1) }));
}

/**
 * Letter hints for games with many answers left (Name Them All, Neighbour
 * Ring): the first tap picks one of the answers still missing, and later taps
 * show more of it. Once it's found, the next tap picks another.
 */
export function usePickHint(cands: { key?: string; name: string }[]) {
  const [st, setSt] = useState<{ key: string; k: number } | null>(null);
  const [used, setUsed] = useState(false);
  const cur = st ? cands.find((c) => (c.key ?? c.name) === st.key) : undefined;
  const name = cur?.name;
  const k = cur ? st!.k : 0;
  const n = letterCount(name);
  return hintOf(name, k, used, cur ? k >= n : cands.length === 0, () => {
    setUsed(true);
    if (cur) setSt({ key: st!.key, k: Math.min(n, k + 1) });
    else if (cands.length) {
      const c = cands[Math.floor(Math.random() * cands.length)];
      setSt({ key: c.key ?? c.name, k: 1 });
    }
  }, true);
}

const isLetter = (ch: string) => /[\p{L}\p{N}]/u.test(ch);
const letterCount = (name?: string) => (name ? [...name].filter(isLetter).length : 0);

function hintOf(name: string | undefined, k: number, used: boolean, full: boolean, more: () => void, picks = false) {
  // index in `name` just after the k-th letter
  let cut = 0;
  if (name && k) {
    let seen = 0;
    for (cut = 0; cut < name.length && seen < k; cut++) if (isLetter(name[cut])) seen++;
  }
  return { k, used, full, more, picks, text: name && k ? name.slice(0, cut) : undefined, name };
}

/** The hint button that sits beside an answer box. */
export function HintButton({ hint }: { hint: ReturnType<typeof useLetterHint> }) {
  return (
    <button
      className="btn ghost"
      style={{ flex: 'none', width: 56, padding: 0 }}
      aria-label={hint.k ? 'Show another letter' : 'Show a hint'}
      disabled={hint.full || (!hint.name && !hint.picks)}
      onPointerDown={(e) => e.preventDefault()}
      onClick={hint.more}
    >
      <Icon name="hint" />
    </button>
  );
}

/** Shows the hinted letters with blanks for the rest, e.g. "K e _ _ _". */
export function HintLine({ hint }: { hint: ReturnType<typeof useLetterHint> }) {
  if (!hint.name || !hint.k) return null;
  let seen = 0;
  const cells = [...hint.name].map((ch, i) => {
    if (!/[\p{L}\p{N}]/u.test(ch)) return <span key={i} className="hgap">{ch === ' ' ? '' : ch}</span>;
    seen++;
    return <span key={i} className={'hcell' + (seen <= hint.k ? ' on' : '')}>{seen <= hint.k ? ch.toUpperCase() : ''}</span>;
  });
  return (
    <div className="hintline" aria-label={`Hint: starts with ${hint.text}`}>
      <Icon name="hint" />
      <span className="hcells">{cells}</span>
    </div>
  );
}
