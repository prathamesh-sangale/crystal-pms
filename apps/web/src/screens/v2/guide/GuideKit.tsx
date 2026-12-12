import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { GUIDE_SHOTS, type GuideShot } from './shots.generated';
import { cx } from '../../../lib/cx';
import { Icon, type IconName } from '../../../components/crystal/Icon';

/** One numbered point beside a screenshot. `pin` names a spot measured on
 * that screenshot (shots.generated.ts); without one, the point is a plain
 * bullet with no marker on the image. */
export interface Callout {
  pin?: string;
  text: React.ReactNode;
}

/** A control or field name, written the way it reads on screen. */
export function Ui({ children }: { children: React.ReactNode }): React.ReactElement {
  return <span className="guide-ui">{children}</span>;
}

type NumberedCallout = Callout & { n: number | null };

/** Numbers pinned callouts 1, 2, 3… in order; bullets get no number. */
function numbered(callouts: Callout[]): NumberedCallout[] {
  let n = 0;
  return callouts.map((c) => ({ ...c, n: c.pin ? ++n : null }));
}

/**
 * The screenshot with its numbered pins. Each pin is a real button: point at
 * it (or tap it) and its point appears right there on the image, so the
 * numbers explain themselves even without the list beside them — the
 * full-size view especially. `active` is shared with that list, so hovering
 * a point in the list lights up its pin here, and the other way round.
 */
function PinnedShot({
  shot,
  alt,
  items,
  active,
  onActive,
  onOpen,
}: {
  shot: GuideShot;
  alt: string;
  items: NumberedCallout[];
  active: number | null;
  onActive: (n: number | null) => void;
  /** Clicking the image itself (not a pin) opens it full size. */
  onOpen?: () => void;
}): React.ReactElement {
  // A tapped pin stays open until it's tapped again — hover alone can't
  // reach it on a touch screen.
  const [tapped, setTapped] = useState<number | null>(null);
  const shown = active ?? tapped;
  const tip = items.find((item) => item.n !== null && item.n === shown);
  const tipPos = tip?.pin ? shot.pins[tip.pin] : undefined;
  const img = <img src={shot.src} alt={alt} width={shot.w} height={shot.h} loading="lazy" decoding="async" />;

  return (
    <div className="guide-shot-frame">
      {onOpen ? (
        <button type="button" className="guide-shot-open" onClick={onOpen} aria-label={`${alt} — open full size`}>
          {img}
          <span className="guide-shot-zoom" aria-hidden="true">
            <Icon name="search" size="sm" />
            Full size
          </span>
        </button>
      ) : (
        img
      )}
      {items.map((item) => {
        const pos = item.pin ? shot.pins[item.pin] : undefined;
        if (!pos || item.n === null) return null;
        const n = item.n;
        return (
          <button
            key={n}
            type="button"
            className={cx('guide-pin', shown === n && 'on')}
            style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            aria-label={`Point ${n}`}
            aria-expanded={shown === n}
            // Hover means a real mouse and focus means the keyboard — a tap
            // fires both too, and then a second tap could never close it.
            onPointerEnter={(e) => e.pointerType === 'mouse' && onActive(n)}
            onPointerLeave={(e) => e.pointerType === 'mouse' && onActive(null)}
            onFocus={(e) => e.currentTarget.matches(':focus-visible') && onActive(n)}
            onBlur={() => onActive(null)}
            onClick={() => setTapped((cur) => (cur === n ? null : n))}
          >
            {n}
          </button>
        );
      })}
      {tip && tipPos && (
        <div
          className="guide-pin-tip"
          role="tooltip"
          style={
            {
              left: `${tipPos.x}%`,
              top: `${tipPos.y}%`,
              // Opens above the pin, or below it near the top edge; leans
              // inward near either side so it stays on the image.
              '--tip-x': tipPos.x > 68 ? 'calc(-100% + 14px)' : tipPos.x < 32 ? '-14px' : '-50%',
              '--tip-y': tipPos.y < 24 ? '20px' : 'calc(-100% - 20px)',
            } as React.CSSProperties
          }
        >
          <span className="guide-callout-num" aria-hidden="true">
            {tip.n}
          </span>
          <span>{tip.text}</span>
        </div>
      )}
    </div>
  );
}

function CalloutList({
  items,
  active,
  onActive,
  className,
}: {
  items: NumberedCallout[];
  active: number | null;
  onActive: (n: number | null) => void;
  className?: string;
}): React.ReactElement {
  return (
    <ol className={cx('guide-callouts', className)}>
      {items.map((item, i) => (
        <li
          key={i}
          className={cx('guide-callout', active !== null && active === item.n && 'on')}
          onPointerEnter={(e) => e.pointerType === 'mouse' && onActive(item.n)}
          onPointerLeave={(e) => e.pointerType === 'mouse' && onActive(null)}
        >
          <span className={cx('guide-callout-num', item.n === null && 'bullet')} aria-hidden="true">
            {item.n ?? '•'}
          </span>
          <span>{item.text}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * A real screenshot with numbered pins on it, and the matching numbered
 * points beside it. Pins and points light each other up; clicking the
 * screenshot opens it full size, with the points alongside.
 */
export function Annotated({
  shotId,
  alt,
  callouts,
}: {
  shotId: string;
  alt: string;
  callouts: Callout[];
}): React.ReactElement | null {
  const [active, setActive] = useState<number | null>(null);
  const [zoomActive, setZoomActive] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const shot = GUIDE_SHOTS[shotId];
  if (!shot) return null;
  const items = numbered(callouts);

  return (
    <div
      className="guide-annotated"
      // Always beside its points, and never taller than about a screen: the
      // column is the smaller of the shot's comfortable width and the width
      // at which it would be 72% of the window tall. Full size is a click away.
      style={
        {
          '--shot-w': `min(${Math.round(shot.w * 0.8)}px, calc(72vh * ${(shot.w / shot.h).toFixed(3)}))`,
        } as React.CSSProperties
      }
    >
      <div className="guide-shot">
        <PinnedShot shot={shot} alt={alt} items={items} active={active} onActive={setActive} onOpen={() => setZoomed(true)} />
      </div>

      <CalloutList items={items} active={active} onActive={setActive} />

      <Dialog.Root open={zoomed} onOpenChange={setZoomed}>
        <Dialog.Portal>
          <Dialog.Overlay className="scrim guide-zoom-scrim">
            <Dialog.Content className="modal xl guide-zoom" aria-describedby={undefined}>
              <div className="modal-head">
                <Dialog.Title asChild>
                  <h4>{alt}</h4>
                </Dialog.Title>
                <Dialog.Close asChild>
                  <button type="button" className="iconbtn bare close" aria-label="Close">
                    <Icon name="x" />
                  </button>
                </Dialog.Close>
              </div>
              <div className="guide-zoom-body">
                <div className="guide-zoom-shot">
                  <div className="guide-shot" style={{ maxWidth: `${shot.w}px` }}>
                    <PinnedShot shot={shot} alt={alt} items={items} active={zoomActive} onActive={setZoomActive} />
                  </div>
                </div>
                <CalloutList items={items} active={zoomActive} onActive={setZoomActive} className="guide-zoom-points" />
              </div>
            </Dialog.Content>
          </Dialog.Overlay>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

export function StepHead({
  n,
  tab,
  title,
  children,
}: {
  n: number;
  tab: string;
  title: string;
  children?: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="guide-stephead">
      <div className="guide-stepnum" aria-hidden="true">
        {String(n).padStart(2, '0')}
      </div>
      <div>
        <div className="guide-steptitle-row">
          <h3 className="guide-steptitle">{title}</h3>
          <span className="guide-steptab">{tab}</span>
        </div>
        {children && <p className="guide-stepbody">{children}</p>}
      </div>
    </div>
  );
}

export function GuideNote({ tone, children }: { tone: 'warn' | 'tip'; children: React.ReactNode }): React.ReactElement {
  return (
    <div className={cx('guide-note', tone)}>
      <Icon name={tone === 'warn' ? 'alert' : 'info'} size="sm" />
      <p>{children}</p>
    </div>
  );
}

export function BeforeYouStart({ items }: { items: React.ReactNode[] }): React.ReactElement {
  return (
    <div className="guide-before">
      <h3>Before you start</h3>
      <ul>
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export interface FlowStep {
  icon: IconName;
  label: string;
  sub?: string;
}

/** A row of steps joined by dashed lines — what happens, in order. */
export function FlowStrip({ steps, label }: { steps: FlowStep[]; label: string }): React.ReactElement {
  return (
    <ol className="guide-flow" aria-label={label}>
      {steps.map((step, i) => (
        <li key={step.label} className="guide-flow-step">
          <div className="guide-flow-body">
            <span className="guide-flow-icon">
              <Icon name={step.icon} />
            </span>
            <span className="guide-flow-label">{step.label}</span>
            {step.sub && <span className="guide-flow-sub">{step.sub}</span>}
          </div>
          {i < steps.length - 1 && <span className="guide-flow-line" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}
