import { createColumnHelper } from '@tanstack/react-table';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, type ImsMatch } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  formatElapsed,
  isReadyToMove,
  isScheduledFor,
  overallStatus,
  SECTION_LABELS,
  taskElapsedSec,
  tasksBySection,
  tasksForWorker,
  tntStatusForTask,
  TYPE_CODES,
  WORKER_TYPE_LABELS,
  WORKER_TYPES,
  type CrewLoad,
  type LiveTask,
  type MockContainer,
  type MockTask,
  type MockWorker,
  type SectionKind,
  type WorkerType,
} from '../../lib/mockV2';
import { istToday } from '../../lib/istDate';
import { useLiveTick } from '../../lib/useLiveTick';
import { useV2Data } from '../../lib/v2Store';
import { AssignWorkDialog } from '../../components/v2/AssignWorkDialog';
import { ContainerDetailDrawer } from '../../components/v2/ContainerDetailDrawer';
import { ImsQuickAddDialog } from '../../components/v2/ImsQuickAddDialog';
import { MiniStageLegend, MiniStageStrip } from '../../components/v2/MiniStageStrip';
import { useStartGuard } from '../../components/v2/useStartGuard';
import { WorkerDetailDrawer } from '../../components/v2/WorkerDetailDrawer';
import { Button, Segmented } from '../../components/crystal/Button';
import { Person, StatusPill } from '../../components/crystal/Data';
import { DataTable } from '../../components/crystal/DataTable';
import { DatePicker } from '../../components/crystal/DatePicker';
import { EmptyState } from '../../components/crystal/Feedback';
import { Chip, InputWithIcon } from '../../components/crystal/Form';
import { Icon, type IconName } from '../../components/crystal/Icon';

type View = 'stage' | 'crew';
type DisplayMode = 'cards' | 'list';
/** 'all' sits alongside the four real sections as a fifth filter value —
 * every open task, from every stage, in one table — so seeing everything
 * is the default, not something reached by first picking a category.
 * 'ready' is a sixth, separate from the other five: it has no open tasks
 * by definition, so it reads from `readyContainersForProduct` (containers),
 * never from the open-task rows the other five filter down from. */
type StageFilter = 'all' | SectionKind | 'ready';
/** The product sub-filter, scoped under whichever stage is active — all
 * four real types (TYPE_CODES), matching Yard Board's own breakdown cards
 * and its Type filter. Used to collapse to a Reefer/Dry binary, silently
 * counting ISO Tank/Porta Cabin units as "Dry" -- the same miscount Yard
 * Board's own stat cards had before SPEC.md §8 item 9 resolved the real
 * Type list; fixed here the same way. Returns null for a typeCode matching
 * none of the four, same as Yard Board's own `counts` calculation (a
 * container then just never matches any specific Type chip, not silently
 * guessed into the wrong one) -- the two sibling screens previously
 * disagreed on this, Yard Board left it uncounted while this one
 * defaulted to "Dry". */
type ProductFilter = 'all' | string;
const productOf = (typeCode: string): string | null => TYPE_CODES.find((t) => typeCode.startsWith(t)) ?? null;

const SECTION_KINDS: SectionKind[] = ['painting', 'pti', 'cleaning', 'all_rounder', 'sailing'];
const liveTaskColumnHelper = createColumnHelper<LiveTask>();
const crewColumnHelper = createColumnHelper<CrewLoad>();
const readyColumnHelper = createColumnHelper<MockContainer>();

/** One row per type IMS has at JNPT, plus a leading "All" row — a real
 * grid (Category / Total / Ready / Not ready / In progress), not a row of
 * cards, by direct request after a hand-drawn sketch of exactly this layout.
 * `notReady` is always `total - ready`, not a count kept separately: it
 * folds together "never gated into PMS" and "gated in but not yet ready,"
 * same reasoning item 153's `inStockCount` already used before it was
 * dropped as its own card. */
interface JnptCategoryRow {
  category: string;
  total: number;
  ready: number;
  notReady: number;
  inProgress: number;
}
const jnptColumnHelper = createColumnHelper<JnptCategoryRow>();

/** Same four icons Yard Board's own breakdown row uses for TYPE_CODES —
 * duplicated here rather than exported from YardBoard.tsx, same reasoning as
 * every other screen-local constant in this app (ImsStock.tsx/
 * ImsQuickAddDialog.tsx each keep their own copy too). An id whose type
 * isn't one of these four (IMS's "Machine," for instance -- "CCCS" is one of
 * the four now, mapped onto "Porta Cabin") falls back to a generic icon at
 * the call site rather than being left without one. */
const JNPT_TYPE_ICON: Record<string, IconName> = {
  Dry: 'package',
  Reefer: 'snow',
  'ISO Tank': 'drop',
  'Porta Cabin': 'home',
};


/** Groups `rows` by section (each group pre-sorted by `compare`), then
 * merges them one-row-per-section-per-round instead of concatenating whole
 * groups — so a section with far fewer open tasks than Painting still gets
 * a seat on page 1, rather than only showing up after paging deep enough
 * to exhaust every other section first. */
function interleaveBySection(rows: LiveTask[], compare: (a: LiveTask, b: LiveTask) => number): LiveTask[] {
  const bySection = SECTION_KINDS.map((kind) => rows.filter((r) => r.section === kind).sort(compare));
  const maxLen = Math.max(0, ...bySection.map((group) => group.length));
  const merged: LiveTask[] = [];
  for (let i = 0; i < maxLen; i++) {
    for (const group of bySection) {
      if (group[i]) merged.push(group[i]!);
    }
  }
  return merged;
}

/**
 * A row of equal-size, filled segments with a visible gap between every one
 * — used for both the stage picker and the product picker beneath it, so
 * the two read as one consistent control, not two different widgets. Every
 * segment is the same size regardless of its count: "All" would otherwise
 * dwarf the rest, and width-by-count made the busiest option a bigger tap
 * target than the quietest one for no reason — the count is still right
 * there in the label. Deliberately plain bars, not a bar *chart* with
 * axes/gridlines — this is a selector first.
 */
function FilterRow<T extends string>({
  label,
  options,
  active,
  onSelect,
}: {
  label: string;
  options: Array<{ value: T; label: string; count: number }>;
  active: T;
  onSelect: (value: T) => void;
}): React.ReactElement {
  return (
    <div className="funnel" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="funnel-seg"
          aria-pressed={active === o.value}
          onClick={() => onSelect(o.value)}
        >
          <span className="funnel-label">{o.label}</span>
          <span className="funnel-count">{o.count}</span>
        </button>
      ))}
    </div>
  );
}

/** The one action a task actually needs right now — Start or Stop — right
 * on the live row, so acting on it doesn't require opening the container's
 * full detail first.
 *
 * No sequencing gate here, or anywhere else any more, direct request — any
 * task is startable any time, no sequence or blockage, same as assigning.
 *
 * No site-move gate here (confirming the container physically reached the
 * right site before Start unlocks) — that whole mechanism (`taskNeedsMove`,
 * `logMovement`) was dropped rather than left half-wired; nothing ever
 * called it, and keeping it would mean site-tracking UI (the removed
 * "Containers by site" panels) implying a liveness the app didn't actually
 * provide. Revisit as a real feature, with a real Move action, once it's
 * needed again — not by re-adding a silent gate with no way to clear it. */
function TaskQuickAction({
  row,
  onStart,
  onStop,
  onCancel,
}: {
  row: LiveTask;
  onStart: (containerId: string, kind: SectionKind, key: string, task: MockTask) => void;
  onStop: (containerId: string, kind: SectionKind, key: string) => void;
  /** Undoes a mistaken Start — back to pending, worker stays assigned. */
  onCancel: (containerId: string, kind: SectionKind, key: string) => void;
}): React.ReactElement | null {
  const { task, containerId, section } = row;
  // Stops the click from also bubbling up to a card's own "open detail"
  // onClick where this is used in the cards grid below — harmless where
  // it's used today, inside a table cell with no row-level click handler.
  if (task.state === 'running') {
    return (
      <span className="cluster" style={{ gap: 'var(--s-2)' }}>
        <Button
          variant="ghost"
          size="sm"
          icon="x"
          onClick={(e) => {
            e.stopPropagation();
            onCancel(containerId, section, task.key);
          }}
        >
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          icon="check-circle"
          onClick={(e) => {
            e.stopPropagation();
            onStop(containerId, section, task.key);
          }}
        >
          Stop
        </Button>
      </span>
    );
  }
  if (task.state === 'pending' && task.workerId) {
    return (
      <Button
        variant="secondary"
        size="sm"
        icon="clock"
        onClick={(e) => {
          e.stopPropagation();
          onStart(containerId, section, task.key, task);
        }}
      >
        Start
      </Button>
    );
  }
  return null;
}

/** Same card shape/interaction pattern established on Worker Roster: the
 * outer card's onClick is a mouse-only convenience (deliberately not given
 * its own role/keyboard handler — see the eslint-disable comment below for
 * why), and one real, scoped `<button>` inside it is the actual
 * keyboard-accessible trigger for the same action. Nesting other real
 * buttons (the quick action) alongside it is exactly what broke this last
 * time a wrapper carried its own `role="button"` too — see Worker Roster's
 * item 38 in DEVELOPMENT-STATUS.md — so this wrapper stays a plain div. */
function StageTaskCard({
  row,
  container,
  worker,
  showStage,
  now,
  onOpenContainer,
  onStart,
  onStop,
  onCancel,
}: {
  row: LiveTask;
  container: MockContainer | undefined;
  worker: MockWorker | undefined;
  showStage: boolean;
  now: number;
  onOpenContainer: (id: string) => void;
  onStart: (containerId: string, kind: SectionKind, key: string, task: MockTask) => void;
  onStop: (containerId: string, kind: SectionKind, key: string) => void;
  onCancel: (containerId: string, kind: SectionKind, key: string) => void;
}): React.ReactElement {
  const section = container?.sections.find((s) => s.kind === row.section);
  const tnt = section ? tntStatusForTask(section, row.task) : null;
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className="card hoverable" style={{ breakInside: 'avoid', marginBottom: 'var(--s-4)' }} onClick={() => onOpenContainer(row.containerId)}>
      {tnt && (
        <div style={{ marginBottom: 'var(--s-2)' }}>
          <StatusPill status={tnt} />
        </div>
      )}
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="cluster" style={{ gap: 'var(--s-1)' }}>
          <button
            type="button"
            className="mono"
            style={{ font: 'inherit', fontWeight: 700, fontSize: '13px', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text)' }}
            onClick={(e) => {
              e.stopPropagation();
              onOpenContainer(row.containerId);
            }}
          >
            {row.containerId}
          </button>
          {container?.priority && <Icon name="alert" size="sm" title="Fast-track" />}
        </span>
        {showStage && <span className="subtle" style={{ fontSize: '11.5px' }}>{SECTION_LABELS[row.section]}</span>}
      </div>
      {container && (
        <div style={{ margin: 'var(--s-2) 0' }}>
          <MiniStageStrip container={container} />
        </div>
      )}
      <p style={{ fontSize: '12.5px', margin: '0 0 var(--s-2)' }}>{row.task.label}</p>
      <div className="cluster" style={{ justifyContent: 'space-between', gap: 'var(--s-2)' }}>
        {worker ? <Person name={worker.name} detail={WORKER_TYPE_LABELS[worker.type]} /> : <span className="subtle">Unassigned</span>}
        <span className="mono" style={{ fontSize: '12px', color: row.task.state === 'running' ? 'var(--accent)' : 'var(--text-3)' }}>
          {row.task.state === 'running' && <Icon name="clock" size="sm" />} {formatElapsed(taskElapsedSec(row.task, now))}
        </span>
      </div>
      <div className="cluster" style={{ marginTop: 'var(--s-3)' }}>
        <TaskQuickAction row={row} onStart={onStart} onStop={onStop} onCancel={onCancel} />
      </div>
    </div>
  );
}

/** Worker-roster-shaped card, scoped to one worker's load on the active
 * roster date — current task, waiting/done counts, and the same quick
 * actions the "By crew" table's row already offers. */
function CrewWorkerCard({
  load,
  isToday,
  now,
  onOpenWorker,
  onStop,
  onCancel,
  onAssign,
}: {
  load: CrewLoad;
  isToday: boolean;
  now: number;
  onOpenWorker: (id: string) => void;
  onStop: (containerId: string, kind: SectionKind, key: string) => void;
  onCancel: (containerId: string, kind: SectionKind, key: string) => void;
  onAssign: (workerId: string) => void;
}): React.ReactElement {
  const { worker, running, pending, doneToday } = load;
  const first = running[0];
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className="card hoverable" style={{ breakInside: 'avoid', marginBottom: 'var(--s-4)' }} onClick={() => onOpenWorker(worker.id)}>
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <button
          type="button"
          style={{ font: 'inherit', fontWeight: 700, fontSize: '13px', color: 'var(--text)', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
          onClick={(e) => {
            e.stopPropagation();
            onOpenWorker(worker.id);
          }}
        >
          {worker.name}
        </button>
        {first && (
          <span className="mono" style={{ fontSize: '12px', color: 'var(--accent)' }}>
            <Icon name="clock" size="sm" /> {formatElapsed(taskElapsedSec(first.task, now))}
          </span>
        )}
      </div>
      <p className="subtle" style={{ fontSize: '12.5px', margin: 'var(--s-1) 0 var(--s-2)' }}>
        {WORKER_TYPE_LABELS[worker.type]}
        {!worker.active && ' · inactive'}
      </p>
      <p style={{ fontSize: '12.5px', margin: '0 0 var(--s-2)' }}>
        {first
          ? `${first.task.label}${running.length > 1 ? ` +${running.length - 1} more` : ''}`
          : pending[0]
            ? `${pending[0].task.label} (not started)${pending.length > 1 ? ` +${pending.length - 1} more` : ''}`
            : 'Nothing scheduled'}
      </p>
      <span className="subtle" style={{ fontSize: '12px' }}>
        {pending.length} waiting · {doneToday.length} done
      </span>
      <div className="cluster" style={{ marginTop: 'var(--s-3)', gap: 'var(--s-2)' }}>
        {first && isToday && (
          <>
            <Button
              variant="ghost"
              size="sm"
              icon="x"
              onClick={(e) => {
                e.stopPropagation();
                onCancel(first.containerId, first.section, first.task.key);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon="check-circle"
              onClick={(e) => {
                e.stopPropagation();
                onStop(first.containerId, first.section, first.task.key);
              }}
            >
              Stop
            </Button>
          </>
        )}
        <Button
          variant="secondary"
          size="sm"
          icon="plus"
          onClick={(e) => {
            e.stopPropagation();
            onAssign(worker.id);
          }}
        >
          Assign work
        </Button>
      </div>
    </div>
  );
}

export function LiveBoard(): React.ReactElement {
  const {
    containers,
    activeContainers,
    workers,
    startTask,
    stopTask,
    cancelTask,
    markTaskNA,
    assignWorker,
    scheduleTask,
    unassignTask,
    addTask,
    setTaskSite,
    markReady,
    toggleWorkerActive,
    updateWorker,
    removeWorker,
    setPriority,
    gateOut,
  } = useV2Data();
  // Live Board's own table has its own Start button, separate from Container
  // Detail's (which guards itself) — same two checks either way.
  const { attemptStart, confirmDialog: startConfirmDialog } = useStartGuard(containers, workers, startTask);
  const { can } = useAuth();

  // What's actually sitting at JNPT per IMS right now, regardless of
  // whether anyone has ever Gate-In'd it here — by direct request, Live
  // Board should show the real yard, not just whatever's already been typed
  // into PMS. Fetched once on load, same as the IMS Quick Add dialog itself
  // (not re-fetched per filter change — this is a small, slow-moving list).
  const [imsItems, setImsItems] = useState<ImsMatch[]>([]);
  const [imsLoading, setImsLoading] = useState(true);
  const [imsQuickAddOpen, setImsQuickAddOpen] = useState(false);
  // Which type's card was clicked, if any -- null for the plain "Add from
  // IMS" button, a real type when a category card opened the dialog instead,
  // so the dialog can land pre-filtered to "show me every one of these."
  const [imsQuickAddType, setImsQuickAddType] = useState<string | null>(null);
  const openImsQuickAdd = (type: string | null): void => {
    setImsQuickAddType(type);
    setImsQuickAddOpen(true);
  };
  useEffect(() => {
    let cancelled = false;
    api
      .v2ImsStock()
      .then(({ items }) => {
        if (!cancelled) setImsItems(items);
      })
      .catch((err: unknown) => console.error('Failed to load IMS stock:', err))
      .finally(() => {
        if (!cancelled) setImsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  // `activeContainers`, not `containers` — this is specifically "present at
  // JNPT right now," and a departed container has left, so it shouldn't
  // count toward that. NOT about letting a departed id be re-added: `id` is
  // the containers table's own primary key, so a departed id can never be
  // inserted again regardless of this set (confirmed live, 2026-11-23) --
  // every actual "Add to yard" entry point (ImsQuickAddDialog.tsx/
  // ImsStock.tsx's own `activeIds`, AppShell.tsx's `existingIds` into the
  // plain Gate-In form) already and correctly checks against the *full*
  // container list, not this one, for exactly that reason.
  const registeredIds = useMemo(() => new Set(activeContainers.map((c) => c.id)), [activeContainers]);
  // The real "present at JNPT" headline: every id IMS knows about at our
  // yard, unioned with every id actually registered here (covers a
  // container gated in directly, never through IMS, which still physically
  // sits at the yard even though this fetch won't have it) -- never double
  // counted when a container is both.
  const jnptIds = useMemo(() => new Set([...imsItems.map((i) => i.containerId), ...registeredIds]), [imsItems, registeredIds]);
  const totalAtJnpt = jnptIds.size;
  // One type per id across the same union `jnptIds` is built from -- IMS's
  // own mapped type when the id came from there (even once registered, an
  // IMS-known container's type is still read from IMS first), the app's own
  // typeCode for anything gated in without ever going through IMS. Never a
  // hardcoded Dry/Reefer/ISO Tank/Porta Cabin-only list: IMS also has real
  // units under types this app has no container-type entry for yet
  // ("Machine" — see item 145; "CCCS" used to be in the same boat but is now
  // mapped onto "Porta Cabin," imsLookup.ts), and those shouldn't just vanish
  // from a breakdown that's supposed to add up to the headline number.
  const jnptTypeOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const i of imsItems) map.set(i.containerId, i.suggestedTypeCode ?? (i.imsType || 'Unspecified'));
    for (const c of activeContainers) {
      if (!map.has(c.id)) map.set(c.id, productOf(c.typeCode) ?? c.typeCode);
    }
    return map;
  }, [imsItems, activeContainers]);
  const jnptTypeBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const id of jnptIds) {
      const t = jnptTypeOf.get(id) ?? 'Unspecified';
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [jnptIds, jnptTypeOf]);
  // Container-level counts, not task-level -- "52" on the Product row below
  // counts open *work items* (several per container), which reads as a much
  // bigger number than "how many containers" and was confusing read next to
  // the JNPT total. `isReadyToMove` is the same ready-or-not computation
  // `overallStatus` already uses elsewhere, not a new definition of ready.
  const readyCount = useMemo(
    () => activeContainers.filter((c) => c.readyAt !== null || isReadyToMove(c)).length,
    [activeContainers]
  );
  const inProgressCount = useMemo(
    () => activeContainers.filter((c) => c.readyAt === null && !isReadyToMove(c) && c.survey !== null).length,
    [activeContainers]
  );
  // Category-wise breakdown of the JNPT total itself, not of whatever's
  // already been added to the yard -- `total` is the real count at JNPT per
  // IMS (same number `jnptTypeBreakdown`'s own foot text uses), so a type
  // with real quantity at JNPT but nothing gated in yet still shows its real
  // count instead of reading as "0 · 0", empty. Ready/in-progress stay as
  // the secondary detail: how much of that JNPT total has actually entered
  // the PMS workflow so far.
  const jnptCategoryBreakdown = useMemo(() => {
    const byType = new Map<string, { total: number; ready: number; progress: number }>(
      jnptTypeBreakdown.map(([type, count]) => [type, { total: count, ready: 0, progress: 0 }])
    );
    for (const c of activeContainers) {
      const type = jnptTypeOf.get(c.id) ?? 'Unspecified';
      const bucket = byType.get(type);
      if (!bucket) continue;
      if (c.readyAt !== null || isReadyToMove(c)) bucket.ready += 1;
      else if (c.survey !== null) bucket.progress += 1;
    }
    return [...byType.entries()];
  }, [jnptTypeBreakdown, jnptTypeOf, activeContainers]);

  // The grid's actual rows -- a leading "All" row (the same four totals the
  // three old summary cards showed) followed by one row per type, each read
  // straight off jnptCategoryBreakdown so there's only one place that math
  // happens. `notReady` is deliberately `total - ready - inProgress`, not
  // `total - ready` -- the latter still counted an in-progress container
  // under "not ready" too, the same container showing up in two columns at
  // once. `notReady` now means specifically "never started" (still just
  // sitting in IMS, or registered but not yet surveyed), mutually exclusive
  // with `inProgress`. `Math.max(0, ...)` is defensive, not expected to ever
  // matter: ready + inProgress can't exceed total by construction.
  const jnptGridRows = useMemo((): JnptCategoryRow[] => {
    const allRow: JnptCategoryRow = {
      category: 'All',
      total: totalAtJnpt,
      ready: readyCount,
      notReady: Math.max(0, totalAtJnpt - readyCount - inProgressCount),
      inProgress: inProgressCount,
    };
    const typeRows: JnptCategoryRow[] = jnptCategoryBreakdown.map(([type, { total, ready, progress }]) => ({
      category: type,
      total,
      ready,
      notReady: Math.max(0, total - ready - progress),
      inProgress: progress,
    }));
    return [allRow, ...typeRows];
  }, [jnptCategoryBreakdown, totalAtJnpt, readyCount, inProgressCount]);

  const jnptColumns = useMemo(
    () => [
      jnptColumnHelper.accessor('category', {
        header: 'Category',
        meta: { label: 'Category', lead: true },
        cell: (ctx) => {
          const category = ctx.getValue();
          return (
            <span className="cluster" style={{ gap: 'var(--s-1)' }}>
              <Icon name={category === 'All' ? 'warehouse' : (JNPT_TYPE_ICON[category] ?? 'package')} size="sm" />
              <b>{category}</b>
            </span>
          );
        },
      }),
      jnptColumnHelper.accessor('total', { header: 'Total', meta: { label: 'Total', num: true } }),
      jnptColumnHelper.accessor('ready', { header: 'Ready', meta: { label: 'Ready', num: true } }),
      jnptColumnHelper.accessor('notReady', { header: 'Not ready', meta: { label: 'Not ready', num: true } }),
      jnptColumnHelper.accessor('inProgress', { header: 'In progress', meta: { label: 'In progress', num: true } }),
    ],
    []
  );

  const [view, setView] = useState<View>('stage');
  // Shared across both views, same toggle shape as Yard Board/Worker
  // Roster — switching "By stage"/"By crew" already swaps the whole table,
  // so one Cards/List control for both is simpler than two independent
  // ones with no real reason to ever disagree. Defaults to List, not
  // Cards — unlike the other two screens, Live Board was a table-only view
  // before this toggle existed, and the user asked to keep that the usual
  // default here; Cards is still one click away.
  const [displayMode, setDisplayMode] = useState<DisplayMode>('list');
  // Defaults to "All" — every open task across every section, one table —
  // so seeing the whole picture never requires picking a category first.
  // Narrowing to one stage is still a tap away when a yard this size makes
  // "All" too long to scroll.
  const [activeSection, setActiveSection] = useState<StageFilter>('all');
  // A sub-filter under the stage one — which product the open work belongs
  // to, not just which stage it's at.
  const [activeProduct, setActiveProduct] = useState<ProductFilter>('all');
  // Inline, board-local search — separate from the global command-palette
  // search, which jumps away from the board entirely. Matches the same way
  // the palette does (id + typeCode), just without leaving this screen.
  const [searchQuery, setSearchQuery] = useState('');
  // URL-backed (not local state): opening either drawer pushes a history
  // entry, so Back closes it (or reopens whichever one was open before)
  // instead of leaving the board for whatever screen was visited before it.
  const [drawerParams, setDrawerParams] = useSearchParams();
  const openContainerId = drawerParams.get('container');
  const openWorkerId = drawerParams.get('worker');
  const todayStr = useMemo(() => istToday(), []);
  // "By crew" is the daily roster — defaults to today, same as the rest of
  // the app's "what's happening right now" screens, but a plain date field
  // so looking at tomorrow's plan or yesterday's record is one click away.
  const [rosterDate, setRosterDate] = useState(todayStr);
  // Which trade the roster is narrowed to — same "all + one chip per type"
  // idiom Worker Roster already uses, so a big crew list is scannable by
  // role here too, not just on the dedicated roster screen.
  const [crewTypeFilter, setCrewTypeFilter] = useState<WorkerType | 'all'>('all');
  // Assigning directly from a crew row — no need to open the worker's full
  // profile drawer just to hand them another task.
  const [assignWorkerId, setAssignWorkerId] = useState<string | null>(null);

  const anyRunning = activeContainers.some((c) => c.sections.some((s) => s.tasks.some((t) => t.state === 'running')));
  const now = useLiveTick(anyRunning);

  // Every worker's load, scoped to the roster date — the same CrewLoad shape
  // crewLoad() itself returns, just filtered by isScheduledFor() first so an
  // unscheduled or differently-scheduled task never shows up on the wrong
  // day's roster. Running tasks are the one exception: useStartGuard's
  // "start ahead of schedule" path starts a task without touching
  // scheduledFor, so a task genuinely running right now could otherwise
  // vanish from today's roster entirely just because it was originally
  // planned for a different day.
  const byWorker: CrewLoad[] = useMemo(
    () =>
      workers.map((worker) => {
        const tasks = tasksForWorker(activeContainers, worker.id).filter(
          (t) => t.task.state === 'running' || isScheduledFor(t.task, rosterDate)
        );
        return {
          worker,
          running: tasks.filter((t) => t.task.state === 'running'),
          pending: tasks.filter((t) => t.task.state === 'pending'),
          doneToday: tasks.filter((t) => t.task.state === 'done'),
        };
      }),
    [activeContainers, workers, rosterDate]
  );
  const crewRows = crewTypeFilter === 'all' ? byWorker : byWorker.filter((r) => r.worker.type === crewTypeFilter);
  const containerPriority = useMemo(() => Object.fromEntries(activeContainers.map((c) => [c.id, c.priority])), [activeContainers]);
  const containerProduct = useMemo(() => Object.fromEntries(activeContainers.map((c) => [c.id, productOf(c.typeCode)])), [activeContainers]);
  const openContainer = containers.find((c) => c.id === openContainerId) ?? null;
  const openWorker = workers.find((w) => w.id === openWorkerId) ?? null;

  // The two drawers are mutually exclusive — opening one always closes the
  // other, so switching views never leaves a stale drawer open underneath.
  // Both params change in one setSearchParams call so this is a single
  // history entry, not two.
  const handleOpenContainer = (id: string): void => {
    setDrawerParams((prev) => {
      const params = new URLSearchParams(prev);
      params.delete('worker');
      params.set('container', id);
      return params;
    });
  };
  const handleOpenWorker = (id: string): void => {
    setDrawerParams((prev) => {
      const params = new URLSearchParams(prev);
      params.delete('container');
      params.set('worker', id);
      return params;
    });
  };
  const closeContainerDrawer = (): void =>
    setDrawerParams((prev) => {
      const params = new URLSearchParams(prev);
      params.delete('container');
      return params;
    });
  const closeWorkerDrawer = (): void =>
    setDrawerParams((prev) => {
      const params = new URLSearchParams(prev);
      params.delete('worker');
      return params;
    });

  const openOnly = (r: LiveTask): boolean => r.task.state !== 'na' && r.task.state !== 'done';
  // Every open task, from every section, with its container's product
  // already resolvable — the one list both rows' counts and the table
  // filter all read from, so they can never drift out of sync with each
  // other.
  const allOpenRows = SECTION_KINDS.flatMap((kind) => tasksBySection(activeContainers, kind)).filter(openOnly);

  // Chip counts are containers, not open tasks — a container with ten open
  // tasks across Painting/PTI/Cleaning used to inflate every chip it touched
  // by ten, which read as "far more work than is really sitting here." The
  // table below stays task-level (it has to: each task gets its own Start
  // button and its own worker, since a Painter and a Technician can both be
  // on the same container at once) — opening any one of its rows already
  // shows every task assigned to that container via the detail drawer
  // (`onRowOpen` -> `handleOpenContainer`), so nothing about "see everything
  // assigned to this container" needed to change here.
  const distinctContainerCount = (rows: LiveTask[]): number => new Set(rows.map((r) => r.containerId)).size;

  // Product is the primary split — each count is the total for that
  // product across the whole yard, independent of whichever stage
  // sub-filter happens to be selected below it.
  const productCounts: Array<{ value: ProductFilter; label: string; count: number }> = [
    { value: 'all', label: 'All', count: distinctContainerCount(allOpenRows) },
    ...TYPE_CODES.map((type) => ({
      value: type,
      label: type,
      count: distinctContainerCount(allOpenRows.filter((r) => containerProduct[r.containerId] === type)),
    })),
  ];
  const rowsForProduct = activeProduct === 'all' ? allOpenRows : allOpenRows.filter((r) => containerProduct[r.containerId] === activeProduct);

  // Ready containers never appear in `allOpenRows` — they have no open
  // tasks, so they'd never produce a row there. Scoped by product the same
  // way the chip counts above are, so this count never drifts from the
  // others even though it reads from a completely different source.
  const readyContainersForProduct = activeContainers.filter(
    (c) => (c.readyAt !== null || isReadyToMove(c)) && (activeProduct === 'all' || containerProduct[c.id] === activeProduct)
  );

  // Stage is the sub-filter, scoped under whichever product is active —
  // "Painting (5)" here means five containers *within the selected
  // product*, not across the whole yard.
  const stageCounts: Array<{ kind: StageFilter; label: string; count: number }> = [
    { kind: 'all', label: 'All', count: distinctContainerCount(rowsForProduct) },
    ...SECTION_KINDS.map((kind) => ({
      kind: kind as StageFilter,
      label: SECTION_LABELS[kind],
      count: distinctContainerCount(rowsForProduct.filter((r) => r.section === kind)),
    })),
    { kind: 'ready', label: 'Ready', count: readyContainersForProduct.length },
  ];

  const byPriority = (a: LiveTask, b: LiveTask): number => Number(containerPriority[b.containerId]) - Number(containerPriority[a.containerId]);

  // Live Board shows what still needs doing, not a completed-work log
  // (that's the Ready to Move report) — so a settled task doesn't get a row
  // here, matching the two rows' own counts. "All" stages round-robins the
  // four sections together instead of fully grouping them — Painting alone
  // has far more open tasks than the other three combined (64 vs. 49/23/24
  // in a typical yard), so a straight group-by-section sort buried every
  // PTI/Cleaning/Repairment row behind 5+ pages of nothing but Painting,
  // making the rest of the yard's work look like it didn't exist ("the
  // system is only showing Painting"). Priority still wins within each
  // section's own turn in the rotation, just not across the whole table.
  const stageRowsUnfiltered =
    activeSection === 'all' ? interleaveBySection(rowsForProduct, byPriority) : rowsForProduct.filter((r) => r.section === activeSection).sort(byPriority);
  const searchNeedle = searchQuery.trim().toLowerCase();
  const stageRows = searchNeedle
    ? stageRowsUnfiltered.filter((r) => `${r.containerId} ${r.containerTypeCode}`.toLowerCase().includes(searchNeedle))
    : stageRowsUnfiltered;
  const readyRows = searchNeedle
    ? readyContainersForProduct.filter((c) => `${c.id} ${c.typeCode}`.toLowerCase().includes(searchNeedle))
    : readyContainersForProduct;

  // Deliberately its own useCallback, not just inlined in stageColumns below
  // — stageColumns itself is rebuilt every render (including Live Board's
  // per-second live-timer tick, via useLiveTick), so an inline arrow
  // function here would get a fresh identity every second. React treats a
  // new function identity as a new component type at that tree position and
  // remounts it, which silently resets any open Radix popover/dropdown
  // inside it back to closed (this is what made the old "Move" menu here
  // appear to close itself — see useStartGuard.tsx). Keeping this renderer
  // referentially stable (same identity across ticks, since none of its own
  // dependencies change just from the clock advancing) is what actually
  // avoids that, not memoizing the column array as a whole — the "Time"
  // column still needs to rebuild every second, just not this one.
  const renderStageAction = useCallback(
    (ctx: { row: { original: LiveTask } }) => (
      <TaskQuickAction row={ctx.row.original} onStart={attemptStart} onStop={stopTask} onCancel={cancelTask} />
    ),
    [attemptStart, stopTask, cancelTask]
  );

  const stageColumns = [
    liveTaskColumnHelper.accessor('containerId', {
      header: 'Container',
      meta: { label: 'Container', lead: true },
      enableSorting: false,
      cell: (ctx) => (
        <span className="cluster" style={{ gap: 'var(--s-1)' }}>
          <span className="mono">{ctx.getValue()}</span>
          {containerPriority[ctx.getValue()] && <Icon name="alert" size="sm" title="Fast-track" />}
        </span>
      ),
    }),
    liveTaskColumnHelper.display({
      id: 'tat',
      header: 'TAT',
      meta: { label: 'TAT' },
      cell: (ctx) => {
        const c = activeContainers.find((x) => x.id === ctx.row.original.containerId);
        const section = c?.sections.find((s) => s.kind === ctx.row.original.section);
        const tnt = section ? tntStatusForTask(section, ctx.row.original.task) : null;
        return tnt ? <StatusPill status={tnt} /> : <span className="subtle">—</span>;
      },
    }),
    ...(activeSection === 'all'
      ? [
          liveTaskColumnHelper.display({
            id: 'stage',
            header: 'Stage',
            meta: { label: 'Stage' },
            cell: (ctx: { row: { original: LiveTask } }) => SECTION_LABELS[ctx.row.original.section],
          }),
        ]
      : []),
    liveTaskColumnHelper.display({
      id: 'progress',
      header: 'Progress',
      meta: { label: 'Progress', secondary: true },
      cell: (ctx) => {
        const c = activeContainers.find((x) => x.id === ctx.row.original.containerId);
        return c ? <MiniStageStrip container={c} /> : null;
      },
    }),
    liveTaskColumnHelper.display({
      id: 'task',
      header: 'Task',
      meta: { label: 'Task' },
      cell: (ctx) => ctx.row.original.task.label,
    }),
    liveTaskColumnHelper.display({
      id: 'worker',
      header: 'Worker',
      meta: { label: 'Worker', secondary: true },
      cell: (ctx) => {
        const worker = workers.find((w) => w.id === ctx.row.original.task.workerId);
        return worker ? <Person name={worker.name} detail={WORKER_TYPE_LABELS[worker.type]} /> : <span className="subtle">Unassigned</span>;
      },
    }),
    liveTaskColumnHelper.display({
      id: 'time',
      header: 'Time',
      meta: { label: 'Time', secondary: true },
      cell: (ctx) => {
        const { task } = ctx.row.original;
        return (
          <span className="mono" style={{ fontSize: '12px', color: task.state === 'running' ? 'var(--accent)' : 'var(--text-3)' }}>
            {task.state === 'running' && <Icon name="clock" size="sm" />} {formatElapsed(taskElapsedSec(task, now))}
          </span>
        );
      },
    }),
    liveTaskColumnHelper.display({
      id: 'action',
      header: 'Action',
      meta: { label: 'Action' },
      cell: renderStageAction,
    }),
  ];

  // Containers, not tasks — a ready container has none of the task-level
  // columns above (no worker to assign, no TAT, nothing to start/stop), so
  // this is its own column set rather than squeezed into stageColumns.
  const readyColumns = [
    readyColumnHelper.accessor('id', {
      header: 'Container',
      meta: { label: 'Container', lead: true },
      cell: (ctx) => (
        <span className="cluster" style={{ gap: 'var(--s-1)' }}>
          <span className="mono">{ctx.getValue()}</span>
          {containerPriority[ctx.getValue()] && <Icon name="alert" size="sm" title="Fast-track" />}
        </span>
      ),
    }),
    readyColumnHelper.accessor('typeCode', { header: 'Type', meta: { label: 'Type', secondary: true } }),
    readyColumnHelper.display({
      id: 'status',
      header: 'Status',
      meta: { label: 'Status' },
      cell: (ctx) => <StatusPill status={overallStatus(ctx.row.original)} />,
    }),
    readyColumnHelper.display({
      id: 'progress',
      header: 'Progress',
      meta: { label: 'Progress', secondary: true },
      cell: (ctx) => <MiniStageStrip container={ctx.row.original} />,
    }),
  ];

  const crewColumns = [
    crewColumnHelper.accessor((r) => r.worker.name, {
      id: 'worker',
      header: 'Worker',
      meta: { label: 'Worker', lead: true },
      cell: (ctx) => {
        const { worker } = ctx.row.original;
        return (
          <span className="cluster" style={{ gap: 'var(--s-2)' }}>
            <Person name={worker.name} detail={WORKER_TYPE_LABELS[worker.type]} />
            {!worker.active && <span className="subtle">inactive</span>}
          </span>
        );
      },
    }),
    crewColumnHelper.display({
      id: 'task',
      header: 'Current task',
      meta: { label: 'Current task' },
      cell: (ctx) => {
        const { running, pending } = ctx.row.original;
        if (running.length > 0) {
          const extra = running.length > 1 ? ` +${running.length - 1} more` : '';
          return (
            <span>
              {running[0]!.task.label}
              {extra && <span className="subtle">{extra}</span>}
            </span>
          );
        }
        // Nothing running yet doesn't mean nothing scheduled — a future
        // roster date never has a running task, only a planned one.
        if (pending.length > 0) {
          const extra = pending.length > 1 ? ` +${pending.length - 1} more` : '';
          return (
            <span className="subtle">
              {pending[0]!.task.label} (not started)
              {extra}
            </span>
          );
        }
        return <span className="subtle">Nothing scheduled</span>;
      },
    }),
    crewColumnHelper.display({
      id: 'time',
      header: 'Time',
      meta: { label: 'Time', secondary: true },
      cell: (ctx) => {
        const first = ctx.row.original.running[0];
        if (!first) return <span className="subtle">—</span>;
        return (
          <span className="mono" style={{ fontSize: '12px', color: 'var(--accent)' }}>
            <Icon name="clock" size="sm" /> {formatElapsed(taskElapsedSec(first.task, now))}
          </span>
        );
      },
    }),
    crewColumnHelper.display({
      id: 'waiting',
      header: 'Waiting',
      meta: { label: 'Waiting', num: true, secondary: true },
      cell: (ctx) => ctx.row.original.pending.length,
    }),
    crewColumnHelper.display({
      id: 'done',
      header: 'Done',
      meta: { label: 'Done', num: true, secondary: true },
      cell: (ctx) => ctx.row.original.doneToday.length,
    }),
    crewColumnHelper.display({
      id: 'action',
      header: 'Action',
      meta: { label: 'Action' },
      cell: (ctx) => {
        const first = ctx.row.original.running[0];
        // Looking at a day other than today is a plan or a record, not a
        // live view — nothing on it is actionable in real time.
        if (!first || rosterDate !== todayStr) return <span className="subtle">—</span>;
        return (
          <span className="cluster" style={{ gap: 'var(--s-2)' }}>
            <Button variant="ghost" size="sm" icon="x" onClick={() => cancelTask(first.containerId, first.section, first.task.key)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" icon="check-circle" onClick={() => stopTask(first.containerId, first.section, first.task.key)}>
              Stop
            </Button>
          </span>
        );
      },
    }),
    crewColumnHelper.display({
      id: 'assign',
      header: 'Assign',
      meta: { label: 'Assign' },
      cell: (ctx) => (
        <Button variant="secondary" size="sm" icon="plus" onClick={() => setAssignWorkerId(ctx.row.original.worker.id)}>
          Assign work
        </Button>
      ),
    }),
  ];

  // Shared between each view's List-mode DataTable and its Cards-mode empty
  // check, so the message never drifts out of sync between the two.
  const stageEmpty = (
    <EmptyState icon="check-circle" title="Nothing open here">
      {activeSection === 'all' && activeProduct === 'all'
        ? 'Nothing open anywhere in the yard.'
        : `No ${activeProduct === 'all' ? '' : `${activeProduct} `}containers currently need ${
            activeSection === 'all' || activeSection === 'ready' ? 'anything' : SECTION_LABELS[activeSection]
          }.`}
    </EmptyState>
  );
  const readyEmpty = (
    <EmptyState icon="check-circle" title="Nothing ready yet">
      {activeProduct === 'all' ? 'No containers are ready to move right now.' : `No ${activeProduct} containers are ready to move right now.`}
    </EmptyState>
  );
  const crewEmpty = (
    <EmptyState icon="user" title="Nothing scheduled">
      No one is assigned anything on this date yet.
    </EmptyState>
  );

  return (
    // Tight, not loose: the toggle and the two filter rows below it are all
    // controls for the same view, not independent sections — stack-loose's
    // 24px gaps were section-sized spacing for what's really one control
    // cluster, eating space the table itself needed.
    <div className="stack stack-tight">
      {can('container:create') &&
        (imsLoading ? (
          <EmptyState icon="warehouse" title="Loading JNPT numbers…">
            One moment.
          </EmptyState>
        ) : (
          <div className="jnptgrid">
            <DataTable
              data={jnptGridRows}
              columns={jnptColumns}
              getRowId={(r) => r.category}
              onRowOpen={(r) => openImsQuickAdd(r.category === 'All' ? null : r.category)}
              rowLabel={(r) => r.category}
              caption="Containers at JNPT, by category"
              empty={<EmptyState icon="warehouse" title="Nothing at JNPT right now" />}
              pageSize={10}
            />
          </div>
        ))}
      <div className="cluster" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        <Segmented
          value={view}
          onChange={setView}
          label="Live view"
          options={[
            { value: 'stage', label: 'By stage' },
            { value: 'crew', label: 'By crew' },
          ]}
        />
        <div className="cluster" style={{ gap: 'var(--s-2)' }}>
          {view === 'stage' && (
            <InputWithIcon
              icon="search"
              placeholder="Search container number…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ maxWidth: '280px' }}
            />
          )}
          {can('container:create') && (
            <Button variant="secondary" size="sm" icon="search" onClick={() => openImsQuickAdd(null)}>
              Add from IMS
            </Button>
          )}
        </div>
      </div>

      {view === 'stage' && (
        <div className="stack stack-tight">
          <FilterRow label="Product" options={productCounts} active={activeProduct} onSelect={setActiveProduct} />
          {/* Lighter than the product row on purpose — this is a narrowing
             sub-filter under it, scoped to whichever product is selected
             above, not a second peer control. */}
          <div className="cluster" role="group" aria-label="Stage" style={{ gap: 'var(--s-2)' }}>
            {stageCounts.map((s) => (
              <Chip key={s.kind} pressed={activeSection === s.kind} onClick={() => setActiveSection(s.kind)}>
                {s.label} ({s.count})
              </Chip>
            ))}
          </div>
          <MiniStageLegend />
        </div>
      )}

      {view === 'crew' && (
        <div className="stack stack-tight">
          <div className="cluster" style={{ gap: 'var(--s-2)', alignItems: 'center' }}>
            <span className="subtle" style={{ fontSize: '12px' }}>Roster for</span>
            <DatePicker value={rosterDate} onChange={setRosterDate} />
            {rosterDate !== todayStr && (
              <Button variant="ghost" size="sm" onClick={() => setRosterDate(todayStr)}>
                Back to today
              </Button>
            )}
          </div>
          <div className="cluster" role="group" aria-label="Worker type" style={{ gap: 'var(--s-2)' }}>
            <Chip pressed={crewTypeFilter === 'all'} onClick={() => setCrewTypeFilter('all')}>
              All
            </Chip>
            {WORKER_TYPES.map((t) => (
              <Chip key={t} pressed={crewTypeFilter === t} onClick={() => setCrewTypeFilter(t)}>
                {WORKER_TYPE_LABELS[t]}
              </Chip>
            ))}
          </div>
        </div>
      )}

      {!(view === 'stage' && activeSection === 'ready') && (
        <div className="cluster" style={{ justifyContent: 'flex-end' }}>
          <Segmented
            value={displayMode}
            onChange={setDisplayMode}
            label="Display as"
            options={[
              { value: 'cards', label: 'Cards' },
              { value: 'list', label: 'List' },
            ]}
          />
        </div>
      )}

      {view === 'stage' ? (
        activeSection === 'ready' ? (
          <DataTable
            data={readyRows}
            columns={readyColumns}
            getRowId={(r) => r.id}
            caption={`${activeProduct === 'all' ? 'All' : activeProduct} — ready to move`}
            onRowOpen={(r) => handleOpenContainer(r.id)}
            rowLabel={(r) => r.id}
            pageSize={12}
            empty={readyEmpty}
          />
        ) : displayMode === 'list' ? (
          <DataTable
            data={stageRows}
            columns={stageColumns}
            getRowId={(r) => `${r.containerId}-${r.task.key}`}
            caption={`${activeProduct === 'all' ? 'All' : activeProduct}${activeSection === 'all' ? '' : ` · ${SECTION_LABELS[activeSection]}`} — open work`}
            onRowOpen={(r) => handleOpenContainer(r.containerId)}
            rowLabel={(r) => `${r.containerId} — ${r.task.label}`}
            pageSize={12}
            empty={stageEmpty}
          />
        ) : stageRows.length === 0 ? (
          stageEmpty
        ) : (
          // CSS multi-column, not CSS Grid — see Yard Board's own card grid
          // for why: a grid row's height is set by its tallest cell, and
          // these task cards vary a lot (an unassigned task with no quick
          // action is far shorter than a running one with a worker and
          // elapsed time). Columns let each card pack to its own height.
          <div style={{ columnWidth: '300px', columnGap: 'var(--s-4)' }}>
            {stageRows.map((row) => (
              <StageTaskCard
                key={`${row.containerId}-${row.task.key}`}
                row={row}
                container={activeContainers.find((c) => c.id === row.containerId)}
                worker={workers.find((w) => w.id === row.task.workerId)}
                showStage={activeSection === 'all'}
                now={now}
                onOpenContainer={handleOpenContainer}
                onStart={attemptStart}
                onStop={stopTask}
                onCancel={cancelTask}
              />
            ))}
          </div>
        )
      ) : displayMode === 'list' ? (
        <DataTable
          data={crewRows}
          columns={crewColumns}
          getRowId={(r) => r.worker.id}
          caption={`Crew — ${rosterDate === todayStr ? 'today' : rosterDate}`}
          onRowOpen={(r) => handleOpenWorker(r.worker.id)}
          rowLabel={(r) => r.worker.name}
          pageSize={20}
          empty={crewEmpty}
        />
      ) : crewRows.length === 0 ? (
        crewEmpty
      ) : (
        <div style={{ columnWidth: '260px', columnGap: 'var(--s-4)' }}>
          {crewRows.map((load) => (
            <CrewWorkerCard
              key={load.worker.id}
              load={load}
              isToday={rosterDate === todayStr}
              now={now}
              onOpenWorker={handleOpenWorker}
              onStop={stopTask}
              onCancel={cancelTask}
              onAssign={setAssignWorkerId}
            />
          ))}
        </div>
      )}

      <ContainerDetailDrawer
        container={openContainer}
        workers={workers}
        containers={containers}
        onOpenChange={(next) => !next && closeContainerDrawer()}
        onStart={startTask}
        onStop={stopTask}
        onCancel={cancelTask}
        onMarkNA={markTaskNA}
        onAssignWorker={assignWorker}
        onScheduleTask={scheduleTask}
        onSetTaskSite={setTaskSite}
        onMarkReady={markReady}
        onSetPriority={setPriority}
        onGateOut={gateOut}
        onAddTask={addTask}
      />
      <WorkerDetailDrawer
        worker={openWorker}
        containers={containers}
        onOpenChange={(next) => !next && closeWorkerDrawer()}
        onToggleActive={toggleWorkerActive}
        onUpdateWorker={updateWorker}
        onRemoveWorker={removeWorker}
        onAssignWorker={assignWorker}
        onScheduleTask={scheduleTask}
        onUnassignTask={unassignTask}
        onAddTask={addTask}
      />
      <AssignWorkDialog
        open={assignWorkerId !== null}
        onOpenChange={(next) => !next && setAssignWorkerId(null)}
        worker={workers.find((w) => w.id === assignWorkerId) ?? null}
        containers={containers}
        onAssignWorker={assignWorker}
        onScheduleTask={scheduleTask}
        onUnassignTask={unassignTask}
        onAddTask={addTask}
        initialDate={rosterDate}
      />
      {startConfirmDialog}
      <ImsQuickAddDialog open={imsQuickAddOpen} onOpenChange={setImsQuickAddOpen} initialType={imsQuickAddType} />
    </div>
  );
}
