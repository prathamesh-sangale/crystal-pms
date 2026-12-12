import { useNavigate } from 'react-router-dom';
import { Button } from '../../../components/crystal/Button';
import { Icon } from '../../../components/crystal/Icon';
import { Annotated, BeforeYouStart, FlowStrip, GuideNote, StepHead } from './GuideKit';
import type { GuideTopic } from './topics';

/**
 * One guide, start to finish — shared by the System Guide page and the
 * in-place Guide drawer, so the two can never drift into different guides.
 * `compact` is the drawer's version: its header already names the guide, and
 * you are already on the screen the open-the-screen link would go to.
 */
export function TopicView({ topic, compact = false }: { topic: GuideTopic; compact?: boolean }): React.ReactElement {
  const navigate = useNavigate();
  const { cta } = topic;
  return (
    <article className="guide-topic" aria-label={topic.title}>
      <header className="guide-topic-head">
        {!compact && (
          <>
            <div className="guide-eyebrow">PMS · {topic.group === 'workflow' ? 'Workflow' : 'Screen guide'}</div>
            <h2 className="guide-topic-title">{topic.title}</h2>
          </>
        )}
        <p className="guide-lede">{topic.intro}</p>
        <div className="guide-chips">
          {topic.where && (
            <span className="guide-chip">
              <Icon name="pin" size="sm" />
              {topic.where}
            </span>
          )}
          <span className="guide-chip">
            <Icon name="list" size="sm" />
            {topic.steps.length} step{topic.steps.length === 1 ? '' : 's'}
          </span>
        </div>
      </header>

      {topic.before && <BeforeYouStart items={topic.before} />}

      {topic.steps.map((step, i) => (
        <section key={step.title} className="guide-step">
          <StepHead n={i + 1} tab={step.tab} title={step.title}>
            {step.body}
          </StepHead>
          {step.shot && <Annotated shotId={step.shot} alt={step.title} callouts={step.callouts ?? []} layout={step.layout} />}
          {step.notes?.map((note, j) => (
            <GuideNote key={j} tone={note.tone}>
              {note.text}
            </GuideNote>
          ))}
        </section>
      ))}

      {topic.next && (
        <section className="guide-next">
          <h3 className="guide-next-title">{topic.next.title}</h3>
          <FlowStrip steps={topic.next.steps} label={topic.next.title} />
        </section>
      )}

      {!compact && cta && (
        <div className="guide-topic-foot">
          <span className="subtle">Crystal PMS · System Guide</span>
          <Button variant="secondary" size="sm" trailingIcon="arrow-right" onClick={() => navigate(cta.to)}>
            {cta.label}
          </Button>
        </div>
      )}
    </article>
  );
}
