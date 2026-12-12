import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { GUIDE_SHOTS } from './guide/shots.generated';
import { EmptyState } from '../../components/crystal/Feedback';
import { InputWithIcon } from '../../components/crystal/Form';
import { Icon } from '../../components/crystal/Icon';
import { FAQ } from './guide/faq';
import { FlowStrip } from './guide/GuideKit';
import { findTopic, JOURNEY, TOPICS } from './guide/topics';
import { TopicView } from './guide/TopicView';

const DEFAULT_TOPIC = 'basics';

const GROUPS = [
  { id: 'workflow', label: 'The daily workflow' },
  { id: 'screens', label: 'Screen by screen' },
] as const;

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

/**
 * The System Guide — built the way OMS's "How to Punch" guide is: real
 * screens, with numbered pins on the parts that matter and the matching
 * numbered points beside each one. One guide shows at a time (picked from
 * the cards, or the container's journey); `?topic=` keeps the choice in the
 * URL, so Back steps through the guides you opened and each screen's Guide
 * drawer can link straight to one. The searchable FAQ stays underneath.
 */
export function Guide(): React.ReactElement {
  const [params, setParams] = useSearchParams();
  const active = findTopic(params.get('topic')) ?? findTopic(DEFAULT_TOPIC)!;
  const topicRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');

  // Arriving with ?topic= (from a screen's Guide drawer) lands on that guide,
  // not the top of the page.
  useEffect(() => {
    if (params.has('topic')) topicRef.current?.scrollIntoView({ block: 'start' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival; picking a guide below scrolls on its own.
  }, []);

  const select = (id: string): void => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('topic', id);
      return next;
    });
    requestAnimationFrame(() => topicRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }));
  };

  // Every word typed has to show up somewhere in the item (question, answer,
  // or its group's heading) — in any order, not as one exact phrase.
  const filteredFaq = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return FAQ;
    return FAQ.map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        const haystack = `${group.heading} ${item.q} ${item.a}`.toLowerCase();
        return words.every((word) => haystack.includes(word));
      }),
    })).filter((group) => group.items.length > 0);
  }, [query]);
  const searching = query.trim().length > 0;

  return (
    <div className="guide">
      <header className="guide-hero">
        <div className="guide-eyebrow">Crystal PMS · System Guide</div>
        <h2 className="guide-title">Running the yard, start to finish</h2>
        <p className="guide-lede">
          Real PMS screens, with the parts that matter numbered — the points beside each one say what to do there. Follow a
          container&rsquo;s journey, or pick any guide below.
        </p>
        <div className="guide-chips">
          <span className="guide-chip">
            <Icon name="list" size="sm" />
            {TOPICS.length} guides
          </span>
          <span className="guide-chip">
            <Icon name="gallery" size="sm" />
            {Object.keys(GUIDE_SHOTS).length} real screens
          </span>
          <span className="guide-chip">
            <Icon name="search" size="sm" />
            Click any screen to see it full size
          </span>
          <span className="guide-chip">
            <Icon name="info" size="sm" />
            Each screen&rsquo;s Guide button opens its steps in place
          </span>
        </div>
      </header>

      <section aria-labelledby="guide-journey">
        <h3 id="guide-journey" className="guide-section-title">
          A container&rsquo;s journey
        </h3>
        <FlowStrip
          label="A container's journey"
          steps={JOURNEY.map((step) => ({
            icon: step.icon,
            label: step.label,
            sub: step.sub,
            current: active.id === step.topic,
            onSelect: () => select(step.topic),
          }))}
        />
      </section>

      <section aria-labelledby="guide-all">
        <h3 id="guide-all" className="guide-section-title">
          All guides
        </h3>
        <div className="stack">
          {GROUPS.map((group) => (
            <div key={group.id} className="stack stack-tight">
              <div className="guide-group-label">{group.label}</div>
              <div className="guide-topics">
                {TOPICS.filter((t) => t.group === group.id).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="card hoverable guide-topic-card"
                    aria-pressed={t.id === active.id}
                    onClick={() => select(t.id)}
                  >
                    <span className="guide-topic-card-icon">
                      <Icon name={t.icon} size="sm" />
                    </span>
                    <span className="guide-topic-card-text">
                      <span className="guide-topic-card-title">{t.title}</span>
                      <span className="guide-topic-card-blurb">{t.blurb}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div ref={topicRef} className="guide-topic-wrap">
        <TopicView topic={active} />
      </div>

      <section className="stack" aria-labelledby="guide-faq">
        <h3 id="guide-faq" className="guide-section-title">
          Frequently asked questions
        </h3>
        <InputWithIcon
          icon="search"
          placeholder="Search every question…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: '280px' }}
        />
        {filteredFaq.length === 0 ? (
          <EmptyState icon="search" title="Nothing matches that">
            Try a different word.
          </EmptyState>
        ) : (
          <div className="guide-faq">
            {filteredFaq.map((group) => (
              <div key={group.heading} className="guide-faq-group">
                <div className="guide-faq-head">
                  <Icon name={group.icon} size="sm" />
                  <h4>{group.heading}</h4>
                </div>
                <div className="guide-faq-items">
                  {group.items.map((item) => (
                    <details key={slugify(item.q)} open={searching}>
                      <summary>{item.q}</summary>
                      <p>{item.a}</p>
                    </details>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
