import { useRef, useState, type ReactNode } from 'react';

/**
 * A list you put in order by dragging. Press anywhere on a row, drag it up or
 * down, and let go; the other rows slide out of the way. Arrow keys move the
 * focused row for keyboards.
 */
export function DragList<T extends { id: string }>({
  items,
  onChange,
  render,
  disabled,
  rowClass,
}: {
  items: T[];
  onChange: (next: T[]) => void;
  render: (item: T, index: number, dragging: boolean) => ReactNode;
  disabled?: boolean;
  rowClass?: (item: T, index: number) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; from: number; dy: number; h: number; y0: number } | null>(null);

  const rowH = () => {
    const el = box.current?.firstElementChild as HTMLElement | null;
    if (!el) return 64;
    const gap = parseFloat(getComputedStyle(box.current!).rowGap || '0') || 0;
    return el.getBoundingClientRect().height + gap;
  };
  const target = (d: NonNullable<typeof drag>) => Math.max(0, Math.min(items.length - 1, d.from + Math.round(d.dy / d.h)));

  const move = (from: number, to: number) => {
    if (from === to) return;
    const next = items.slice();
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    onChange(next);
  };

  return (
    <div className={'draglist' + (drag ? ' active' : '')} ref={box} role="list">
      {items.map((it, i) => {
        let y = 0;
        const me = drag?.id === it.id;
        if (drag) {
          const to = target(drag);
          if (me) y = drag.dy;
          else if (drag.from < to && i > drag.from && i <= to) y = -drag.h;
          else if (drag.from > to && i < drag.from && i >= to) y = drag.h;
        }
        return (
          <div
            key={it.id}
            role="listitem"
            tabIndex={disabled ? -1 : 0}
            aria-roledescription="sortable item"
            className={'dragrow' + (me ? ' lifted' : '') + (disabled ? ' off' : '') + (rowClass ? ' ' + rowClass(it, i) : '')}
            style={{ transform: y ? `translateY(${y}px)` : undefined, transition: me ? 'none' : undefined }}
            onPointerDown={(e) => {
              if (disabled || e.button > 0) return;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              setDrag({ id: it.id, from: i, dy: 0, h: rowH(), y0: e.clientY });
            }}
            onPointerMove={(e) => {
              if (!drag || drag.id !== it.id) return;
              const max = (items.length - 1 - drag.from) * drag.h + 12;
              const min = -drag.from * drag.h - 12;
              setDrag({ ...drag, dy: Math.max(min, Math.min(max, e.clientY - drag.y0)) });
            }}
            onPointerUp={() => {
              if (!drag || drag.id !== it.id) return;
              const to = target(drag);
              setDrag(null);
              move(drag.from, to);
              if (navigator.vibrate && to !== drag.from) navigator.vibrate(8);
            }}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={(e) => {
              if (disabled) return;
              if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); move(i, i - 1); }
              if (e.key === 'ArrowDown' && i < items.length - 1) { e.preventDefault(); move(i, i + 1); }
            }}
          >
            {render(it, i, me)}
          </div>
        );
      })}
    </div>
  );
}
