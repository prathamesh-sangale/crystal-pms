import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { GUIDE_SHOTS, type GuideShot } from './shots.generated';
import { cx } from '../../../lib/cx';
import { Icon, type IconName } from '../../../components/crystal/Icon';

/** One numbered point beside a screenshot. `pin` names a spot measured on
 * that screenshot (generated/guideShots.ts); without one, the point is a
 * plain bullet with no marker on the image. */
export interface Callout {
  pin?: string;
  text: React.ReactNode;
}

/** A control or field name, written the way it reads on screen. */
export function Ui({ children }: { children: React.ReactNode }): React.ReactElement {
  return <span className="guide-ui">{children}</span>;
}

/** Numbers pinned callouts 1, 2, 3… in order; bullets get no number. */
function numbered(callouts: Callout[]): Array<Callout & { n: number | null }> {
  let n = 0;
  return callouts.map((c) => ({ ...c, n: c.pin ? ++n : null }));
}

function PinnedShot({
  shot,
  alt,
  items,
  active,
}: {
  shot: GuideShot;
  alt: string;
  items: Array<Callout & { n: number | null }>;
  active: number | null;
}): React.ReactElement {
  return (
    <span className="guide-shot-frame">
      <img src={shot.src} alt={alt} width={shot.w} height={shot.h} loading="lazy" decoding="async" />
      {items.map((item) => {
        const pos = item.pin ? shot.pins[item.pin] : undefined;
        if (!pos || item.n === null) return null;
        return (
          <span
            key={item.n}
            className={cx('guide-pin', active === item.n && 'on')}
            style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            aria-hidden="true"
          >
            {item.n}
          </span>
        );
      })}
    </span>
  );
}

/**
 * A real screenshot with numbered pins on it, and the matching numbered
 * points beside it (or below it, for a wide full-screen shot). Hovering a
 * point lights up its pin; clicking the screenshot opens it full size.
 */
export function Annotated({
  shotId,
  alt,
  callouts,
  layout,
}: {
  shotId: string;
  alt: string;
  callouts: Callout[];
  layout?: 'side' | 'stack';
}): React.ReactElement | null {
  const [active, setActive] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const shot = GUIDE_SHOTS[shotId];
  if (!shot) return null;
  const items = numbered(callouts);
  const mode = layout ?? (shot.w >= 1000 ? 'stack' : 'side');

  return (
    <div className={cx('guide-annotated', mode === 'stack' && 'guide-annotated-wide')}>
      <button
        type="button"
        className="guide-shot"
        style={mode === 'side' ? { maxWidth: `${Math.round(shot.w * 0.8)}px` } : undefined}
        onClick={() => setZoomed(true)}
        aria-label={`${alt} — open full size`}
      >
        <PinnedShot shot={shot} alt={alt} items={items} active={active} />
        <span className="guide-shot-zoom" aria-hidden="true">
          <Icon name="search" size="sm" />
          Full size
        </span>
      </button>

      <ol className="guide-callouts">
        {items.map((item, i) => (
          <li
            key={i}
            className={cx('guide-callout', active !== null && active === item.n && 'on')}
            onMouseEnter={() => setActive(item.n)}
            onMouseLeave={() => setActive(null)}
          >
            <span className={cx('guide-callout-num', item.n === null && 'bullet')} aria-hidden="true">
              {item.n ?? '•'}
            </span>
            <span>{item.text}</span>
          </li>
        ))}
      </ol>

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
                <div style={{ width: `${shot.w}px`, maxWidth: 'none' }}>
                  <PinnedShot shot={shot} alt={alt} items={items} active={null} />
                </div>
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
        <span className="guide-steptab">{tab}</span>
        <h3 className="guide-steptitle">{title}</h3>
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
  /** Makes the step a button — the journey strip uses it to open that guide. */
  onSelect?: () => void;
  current?: boolean;
}

/** A row of steps joined by dashed lines — what happens, in order. */
export function FlowStrip({ steps, label }: { steps: FlowStep[]; label: string }): React.ReactElement {
  return (
    <ol className="guide-flow" aria-label={label}>
      {steps.map((step, i) => {
        const body = (
          <>
            <span className="guide-flow-icon">
              <Icon name={step.icon} />
            </span>
            <span className="guide-flow-label">{step.label}</span>
            {step.sub && <span className="guide-flow-sub">{step.sub}</span>}
          </>
        );
        return (
          <li key={step.label} className="guide-flow-step">
            {step.onSelect ? (
              <button type="button" className={cx('guide-flow-btn', step.current && 'on')} aria-pressed={step.current} onClick={step.onSelect}>
                {body}
              </button>
            ) : (
              <div className="guide-flow-btn">{body}</div>
            )}
            {i < steps.length - 1 && <span className="guide-flow-line" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}
