import { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { cx } from '../../lib/cx';
import { EmptyState } from '../../components/crystal/Feedback';
import { InputWithIcon } from '../../components/crystal/Form';
import { Icon } from '../../components/crystal/Icon';
import { FAQ } from './guide/faq';
import { GUIDE_SHOTS } from './guide/shots.generated';
import { findTopic, JOURNEY, TOPICS } from './guide/topics';
import { TopicView } from './guide/TopicView';

const DEFAULT_TOPIC = 'basics';
const FAQ_ID = 'faq';

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function Faq(): React.ReactElement {
  const [query, setQuery] = useState('');
  // Every word typed has to show up somewhere in the item (question, answer,
  // or its group's heading) — in any order, not as one exact phrase.
  const filtered = useMemo(() => {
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
    <div className="stack">
      <h2 className="guide-topic-title">Questions &amp; answers</h2>
      <InputWithIcon
        icon="search"
        placeholder="Search every question…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ width: '280px' }}
      />
      {filtered.length === 0 ? (
        <EmptyState icon="search" title="Nothing matches that">
          Try a different word.
        </EmptyState>
      ) : (
        <div className="guide-faq">
          {filtered.map((group) => (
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
    </div>
  );
}

/**
 * The System Guide — built the way OMS's "How to Punch" guide is: real
 * screens, with numbered pins on the parts that matter and the matching
 * numbered points beside each one. Laid out like documentation: the guides
 * listed down the left (the workflow ones numbered in the order a container
 * goes through them), the chosen one filling the rest. `?topic=` keeps the
 * choice in the URL, so Back steps through the guides you opened and each
 * screen's Guide drawer can link straight to one.
 */
export function Guide(): React.ReactElement {
  const [params, setParams] = useSearchParams();
  const requested = params.get('topic');
  const showFaq = requested === FAQ_ID;
  const active = findTopic(requested) ?? findTopic(DEFAULT_TOPIC)!;
  const activeId = showFaq ? FAQ_ID : active.id;
  const mainRef = useRef<HTMLDivElement>(null);
  // Only matters on a narrow screen, where the list of guides collapses to
  // one button; beside the guide on a wide one it is always shown.
  const [tocOpen, setTocOpen] = useState(false);

  const select = (id: string): void => {
    setTocOpen(false);
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('topic', id);
      return next;
    });
    // Only when the reader has scrolled down into a long guide — otherwise
    // the new one is already in view.
    if ((mainRef.current?.getBoundingClientRect().top ?? 0) < 0) mainRef.current?.scrollIntoView({ block: 'start' });
  };

  let step = 0;

  return (
    <div className="guide">
      <div className="guide-layout">
        <nav className="guide-toc" aria-label="Guides" data-open={tocOpen}>
          <button type="button" className="guide-toc-toggle" aria-expanded={tocOpen} onClick={() => setTocOpen((open) => !open)}>
            <Icon name="list" size="sm" />
            <span className="guide-toc-toggle-text">
              Guides <span className="subtle">·</span> {showFaq ? 'Questions & answers' : active.title}
            </span>
            <Icon name={tocOpen ? 'chev-up' : 'chev-down'} size="sm" />
          </button>

          <div className="guide-toc-body">
            <div className="guide-toc-group">
              <div className="guide-group-label">A container&rsquo;s journey</div>
              <ol className="guide-toc-list guide-toc-journey">
                {JOURNEY.map(({ topic: id, alt }) => {
                  const topic = findTopic(id);
                  if (!topic) return null;
                  if (!alt) step += 1;
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className={cx('guide-toc-item', alt && 'alt')}
                        aria-current={activeId === id ? 'page' : undefined}
                        onClick={() => select(id)}
                      >
                        <span className="guide-toc-num">{alt ? 'or' : step}</span>
                        <span className="guide-toc-text">{topic.title}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="guide-toc-group">
              <div className="guide-group-label">Screen by screen</div>
              <ul className="guide-toc-list">
                {TOPICS.filter((t) => t.group === 'screens').map((t) => (
                  <li key={t.id}>
                    <button type="button" className="guide-toc-item" aria-current={activeId === t.id ? 'page' : undefined} onClick={() => select(t.id)}>
                      <Icon name={t.icon} size="sm" />
                      <span className="guide-toc-text">{t.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="guide-toc-group">
              <ul className="guide-toc-list">
                <li>
                  <button type="button" className="guide-toc-item" aria-current={showFaq ? 'page' : undefined} onClick={() => select(FAQ_ID)}>
                    <Icon name="info" size="sm" />
                    <span className="guide-toc-text">Questions &amp; answers</span>
                  </button>
                </li>
              </ul>
            </div>

            <p className="guide-toc-note">
              {Object.keys(GUIDE_SHOTS).length} real screens. Point at a number to see what it means; click a screen to see it full size.
            </p>
          </div>
        </nav>

        <div ref={mainRef} className="guide-main">
          {showFaq ? <Faq /> : <TopicView key={active.id} topic={active} />}
        </div>
      </div>
    </div>
  );
}
