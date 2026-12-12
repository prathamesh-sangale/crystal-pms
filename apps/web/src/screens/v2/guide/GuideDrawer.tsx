import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../../components/crystal/Button';
import { Chip } from '../../../components/crystal/Form';
import { Icon } from '../../../components/crystal/Icon';
import { findTopic, type GuideTopic } from './topics';
import { TopicView } from './TopicView';

/**
 * The guide, opened in place over whatever you're doing — same content as
 * the System Guide page (TopicView), so you can follow along without leaving
 * the screen or losing a half-filled form. Wider than the app's normal
 * drawer: annotated screenshots need the room. Sits above modals, since it
 * also opens from inside the Gate-In and survey forms.
 */
export default function GuideDrawer({
  topics,
  open,
  onOpenChange,
  newTabLink,
}: {
  topics: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Open the full guide in a new tab instead — from inside a form, so the form isn't lost. */
  newTabLink?: boolean;
}): React.ReactElement | null {
  const list = topics.map(findTopic).filter((t): t is GuideTopic => Boolean(t));
  const [activeId, setActiveId] = useState(list[0]?.id);
  const navigate = useNavigate();
  const active = list.find((t) => t.id === activeId) ?? list[0];
  if (!active) return null;
  const href = `/guide?topic=${active.id}`;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay-scrim guide-drawer-scrim" />
        <Dialog.Content className="drawer guide-drawer" aria-describedby={undefined}>
          <div className="modal-head">
            <span className="guide-drawer-mark" aria-hidden="true">
              <Icon name="info" size="sm" />
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="guide-eyebrow">System Guide</div>
              <Dialog.Title asChild>
                <h4 style={{ margin: 0 }}>{active.title}</h4>
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button type="button" className="iconbtn bare close" aria-label="Close guide">
                <Icon name="x" />
              </button>
            </Dialog.Close>
          </div>

          {list.length > 1 && (
            <div className="guide-drawer-tabs" role="group" aria-label="Guides for this screen">
              {list.map((t) => (
                <Chip key={t.id} pressed={t.id === active.id} onClick={() => setActiveId(t.id)} icon={t.icon}>
                  {t.title}
                </Chip>
              ))}
            </div>
          )}

          {/* Keyed so switching guides starts at the top, not mid-scroll. */}
          <div key={active.id} className="guide-drawer-body" tabIndex={0} role="region" aria-label={active.title}>
            <TopicView topic={active} compact />
          </div>

          <div className="modal-foot">
            <span className="subtle" style={{ marginRight: 'auto', fontSize: '11.5px', alignSelf: 'center' }}>
              Esc to close
            </span>
            {newTabLink ? (
              <a className="btn btn-secondary btn-sm" href={href} target="_blank" rel="noreferrer">
                Open the full guide
                <Icon name="external" size="sm" />
              </a>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                trailingIcon="arrow-right"
                onClick={() => {
                  onOpenChange(false);
                  navigate(href);
                }}
              >
                Open the full guide
              </Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
