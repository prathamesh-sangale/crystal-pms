import { lazy, Suspense, useState } from 'react';
import { Button } from '../crystal/Button';

const GuideDrawer = lazy(() => import('../../screens/v2/guide/GuideDrawer'));

/** Opens the System Guide in a drawer, on the given guides, without leaving
 * the screen. The guide's own code loads the first time it's opened. */
export function GuideButton({ topics, newTabLink }: { topics: string[]; newTabLink?: boolean }): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        icon="info"
        onClick={() => {
          setLoaded(true);
          setOpen(true);
        }}
      >
        Guide
      </Button>
      {loaded && (
        <Suspense fallback={null}>
          <GuideDrawer topics={topics} open={open} onOpenChange={setOpen} newTabLink={newTabLink} />
        </Suspense>
      )}
    </>
  );
}
