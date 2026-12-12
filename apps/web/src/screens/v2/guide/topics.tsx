import type { IconName } from '../../../components/crystal/Icon';
import { Ui, type Callout, type FlowStep } from './GuideKit';

export interface GuideStep {
  tab: string;
  title: string;
  body?: React.ReactNode;
  /** A screenshot id from generated/guideShots.ts. */
  shot?: string;
  layout?: 'side' | 'stack';
  callouts?: Callout[];
  notes?: Array<{ tone: 'warn' | 'tip'; text: React.ReactNode }>;
}

export interface GuideTopic {
  id: string;
  group: 'workflow' | 'screens';
  title: string;
  icon: IconName;
  /** One line, shown on the topic's card. */
  blurb: string;
  intro: React.ReactNode;
  /** Where in the app this happens. */
  where?: string;
  before?: React.ReactNode[];
  steps: GuideStep[];
  next?: { title: string; steps: FlowStep[] };
  cta?: { label: string; to: string };
}

export const TOPICS: GuideTopic[] = [
  /* ---------------------------------------------------------------- workflow */
  {
    id: 'gate-in',
    group: 'workflow',
    title: 'Gate in a new container',
    icon: 'door',
    blurb: 'Register an arrival with its photos.',
    intro: 'Two parts of one form: the container and transport details, then the inspection photos. Gate-In only records the arrival — the survey that decides its work comes next.',
    where: 'Top bar → New container',
    before: [
      <>Have the <b>container number</b>, <b>vehicle number</b> and <b>transporter name</b> ready.</>,
      <>Already in IMS stock at Crystal Yard? Use <Ui>Add from IMS</Ui> instead — one click, no form.</>,
      <>Nothing is saved until <Ui>Confirm &amp; gate in</Ui>. <Ui>Save as draft</Ui> keeps your place if you're interrupted.</>,
    ],
    steps: [
      {
        tab: 'Container & transport',
        title: 'Fill in the container and transport details',
        body: <>Click <Ui>New container</Ui> in the top bar — it's on every screen. Fields marked * are required; the form won't save without them.</>,
        shot: 'gate-in-form',
        callouts: [
          { pin: 'id', text: <><b>Container / tank ID</b> — the number on the box. Leave it blank only if you don't have it; a placeholder ID is made.</> },
          { pin: 'ims', text: <><Ui>Check IMS</Ui> — if the number is in Crystal Yard's IMS stock, Type and Size fill in for you. <Ui>Undo</Ui> if it picked wrong.</> },
          { pin: 'type', text: <><b>Type, Size and Paint colour</b> — change anything IMS filled. Reefers are always white.</> },
          { pin: 'fastTrack', text: <><b>Fast-track</b> — puts this container ahead of normal work everywhere.</> },
          { pin: 'email', text: <><b>Email / Name</b> — who logged it. Your email is filled in.</> },
          { pin: 'transport', text: <><b>Location</b> and <b>Transporter Name</b> — required.</> },
          { pin: 'vehicle', text: <><b>Vehicle Number</b> — required. Transporter Number is optional.</> },
          { pin: 'lr', text: <><b>LR Copy</b> — attach the lorry receipt (photo or PDF) if you have it.</> },
          { pin: 'guide', text: <><Ui>Guide</Ui> — these steps in a side panel, beside the form.</> },
          { text: <>Indent Reference, Customer Name and Remarks are optional. The date is stamped when you confirm and can't be changed.</> },
        ],
      },
      {
        tab: 'Photos',
        title: 'Add the inspection photos, then confirm',
        body: 'The same nine shots are taken again at Gate Out, so the container\'s condition in and out can be compared side by side.',
        shot: 'gate-in-photos',
        callouts: [
          { pin: 'filled', text: <>A filled slot shows the photo — the <Ui>×</Ui> removes it.</> },
          { pin: 'empty', text: <>Each slot offers <Ui>Camera</Ui> (take it now) or <Ui>Gallery</Ui> (pick a saved photo).</> },
          { pin: 'additional', text: <><b>Additional Photos</b> — add as many extra shots as you need.</> },
          { pin: 'draft', text: <><Ui>Save as draft</Ui> — keeps everything except the photos. Resume it from <Ui>Drafts</Ui> in the top bar.</> },
          { pin: 'confirm', text: <><Ui>Confirm &amp; gate in</Ui> — uploads the photos and registers the container.</> },
        ],
        notes: [{ tone: 'warn', text: <>A draft can't keep photos. When you resume one, take the photos again before confirming.</> }],
      },
    ],
    next: {
      title: 'What happens when you confirm',
      steps: [
        { icon: 'check-circle', label: 'Registered', sub: 'PMS opens the new container on Yard Board, marked Awaiting survey.' },
        { icon: 'refresh', label: 'Copied to the old portal', sub: 'The entry goes to the old Gate-In portal\'s sheets in the background.' },
        { icon: 'doc', label: 'Run the survey', sub: 'It decides which stages and tasks the container needs.' },
      ],
    },
    cta: { label: 'Open Yard Board', to: '/yard' },
  },
  {
    id: 'ims-add',
    group: 'workflow',
    title: 'Add a container from IMS',
    icon: 'package',
    blurb: 'One click for anything already in IMS stock.',
    intro: 'For a container IMS already shows in stock at Crystal Yard. No form and no photos — it goes straight onto the board as Ready to move.',
    where: 'Yard Board or Live Board → Add from IMS',
    steps: [
      {
        tab: 'Add from IMS',
        title: 'Find it in IMS stock and add it',
        shot: 'ims-add',
        callouts: [
          { pin: 'search', text: 'Search by container number.' },
          { pin: 'type', text: 'Filter by type — every type IMS has, including ISO Tanks and Porta Cabins.' },
          { pin: 'size', text: 'Filter by size. Filters can be combined.' },
          { pin: 'add', text: <><Ui>Add to yard</Ui> — one click registers it, with no form and no survey.</> },
          { pin: 'already', text: <><Ui>Already in yard</Ui> — it's on the board already.</> },
        ],
        notes: [
          { tone: 'tip', text: <>On Live Board, clicking a row of the JNPT table opens this list already filtered to that type.</> },
          { tone: 'tip', text: <>Spot a problem with it later? Open the container and use <Ui>Run survey</Ui> — its work is added then. It still needs a completion photo before it can gate out.</> },
        ],
      },
    ],
    cta: { label: 'Open IMS Stock', to: '/ims-stock' },
  },
  {
    id: 'survey',
    group: 'workflow',
    title: 'Run a survey',
    icon: 'doc',
    blurb: 'Decide what work a container needs.',
    intro: 'The survey turns what you see on the container into stages and tasks: Painting, PTI, Cleaning and Repairment. Every container gets one after gate-in.',
    where: 'Yard Board → open a container → Run survey',
    before: [
      <>Run it from <b>Yard Board</b> — open the container there.</>,
      <>You can run it again any time before gate-out. Only new work is added; nothing already there is duplicated.</>,
      <>Close it halfway and it saves as a draft — the card shows <Ui>Survey drafted</Ui>, and reopening carries on where you left off.</>,
    ],
    steps: [
      {
        tab: 'Open',
        title: 'Open the container',
        shot: 'survey-start',
        callouts: [
          { pin: 'run', text: <><Ui>Run survey</Ui> — becomes <Ui>Run survey again</Ui> once it's done.</> },
          { pin: 'waiting', text: <><b>Awaiting survey</b> — no work starts until the survey is done.</> },
          { pin: 'photos', text: <><Ui>Photos</Ui> — the gate-in photos, to check while you survey.</> },
        ],
      },
      {
        tab: 'Checklist',
        title: 'Answer what you see',
        body: 'Each answer decides a stage. Nothing is saved yet — the next screen shows the result first.',
        shot: 'survey-form',
        callouts: [
          { pin: 'paint', text: <><b>Painting required?</b> — Yes adds primer and paint coats.</> },
          { pin: 'logo', text: <><b>Logo</b> — ready-made sticker, painted, or removal.</> },
          { pin: 'repair', text: <><b>Repair required?</b> — Yes opens the inspection checklist below it.</> },
          { pin: 'damage', text: <>Mark each part <Ui>Good</Ui> or <Ui>Damage</Ui> and say what's wrong — every damaged part becomes its own repair task.</> },
          { pin: 'cleaning', text: <><b>Cleaning required?</b></> },
          { pin: 'pti', text: <><b>Needs a yard PTI check?</b> — lights and strip &amp; curtain.</> },
          { pin: 'run', text: <><Ui>Run survey</Ui> — shows the result.</> },
          { text: <>A Reefer also asks <b>Machine issue found?</b> — describe the problem in one line and it becomes a repair task under PTI.</> },
        ],
      },
      {
        tab: 'Porta Cabin',
        title: 'For a Porta Cabin: count the fittings',
        body: 'A Porta Cabin gets this fittings list instead of the container checklist — always shown, whatever Repair required? says.',
        shot: 'survey-cabin',
        callouts: [
          { pin: 'qty', text: <><b>Qty</b> — the usual count for a cabin. Change it if this cabin is different.</> },
          { pin: 'available', text: <><b>Available</b> — how many are actually there.</> },
          { pin: 'condition', text: <>Short of the count? Pick <Ui>Damage</Ui> if what's there is broken…</> },
          { pin: 'missing', text: <>…or <Ui>Good</Ui> if it's only missing. Anything short becomes a Repairment task.</> },
        ],
      },
      {
        tab: 'Result',
        title: 'Check the result and confirm',
        shot: 'survey-result',
        callouts: [
          { pin: 'flagged', text: 'The stages your answers call for — tick or untick any before confirming.' },
          { pin: 'repair', text: 'Repairment gets one task per damaged part.' },
          { pin: 'back', text: <><Ui>Back</Ui> — change an answer.</> },
          { pin: 'confirm', text: <><Ui>Confirm</Ui> — creates the stages and their tasks.</> },
        ],
        notes: [{ tone: 'tip', text: <>Nothing ticked means <b>No issues found</b>: the container is Ready to move and only needs its completion photo.</> }],
      },
    ],
    cta: { label: 'Open Yard Board', to: '/yard' },
  },
  {
    id: 'tasks',
    group: 'workflow',
    title: 'Assign and run the work',
    icon: 'pulse',
    blurb: 'Give tasks to the crew and time them.',
    intro: 'Every task is assigned to a worker, started when the work begins and stopped when it ends — that is how PMS knows what is happening and how long it takes. Any worker can do any task, in any order.',
    where: 'Open any container, or Assign work on a worker',
    steps: [
      {
        tab: 'In a container',
        title: 'Work through each stage',
        shot: 'container-tasks',
        callouts: [
          { pin: 'header', text: <><Ui>Photos</Ui>, <Ui>Fast-track</Ui>, <Ui>Run survey again</Ui> and <Ui>Delete</Ui>.</> },
          { pin: 'rail', text: <>The stages, with tasks done out of total. <b>LIVE</b> means something is running now.</> },
          { pin: 'stage', text: <><b>Add a stage</b> — Washing or Painting Placement, when the container needs it.</> },
          { pin: 'tat', text: <><b>TAT</b> — the turnaround clock against its target: PTI 6h, Repairment 11h, paint work 4h (10h after the 2nd coat), Logo 11h. Red means over.</> },
          { pin: 'stop', text: <><Ui>Stop</Ui> when the work is finished. <Ui>Cancel</Ui> if it was started by mistake.</> },
          { pin: 'start', text: <><Ui>Start</Ui> — begins the worker's timer.</> },
          { pin: 'na', text: <><Ui>N/A</Ui> — for optional work that isn't needed, like a 2nd coat.</> },
          { pin: 'assign', text: <><Ui>Assign</Ui> — pick any active worker.</> },
          { pin: 'ready', text: <><Ui>Mark ready to move</Ui> — unlocks once every task is done or N/A.</> },
        ],
        notes: [{ tone: 'tip', text: <>A Repairment task added by hand asks for a <Ui>Site</Ui> before it can start.</> }],
      },
      {
        tab: 'Assign',
        title: 'Pick who does it',
        shot: 'assign-menu',
        callouts: [
          { pin: 'busy', text: 'Busy workers show what they are on and how much is waiting — you can still assign them.' },
          { pin: 'free', text: 'A name with no note is free right now.' },
        ],
        notes: [{ tone: 'tip', text: 'Starting a second task for someone already running one is allowed — you will see a heads-up.' }],
      },
      {
        tab: 'Plan a day',
        title: "Or plan a worker's day",
        body: <>The same <Ui>Assign work</Ui> button is on Worker Roster, Live Board's By crew view and Dashboards' Idle list.</>,
        shot: 'assign-work',
        callouts: [
          { pin: 'date', text: 'Work is planned for today.' },
          { pin: 'already', text: <>What they already have today — <Ui>Remove</Ui> takes a task back.</> },
          { pin: 'section', text: 'Pick a stage. It starts on their usual one, but any worker can do any stage.' },
          { pin: 'container', text: 'Pick the container.' },
          { pin: 'add', text: <><Ui>Add</Ui> each task to give them.</> },
          { pin: 'preset', text: <>Need a task that isn't there? Add a new one — Sticker removing, Yard cleaning, Loading… or <Ui>Other</Ui>.</> },
          { pin: 'picked', text: 'Everything picked so far, across containers.' },
          { pin: 'assign', text: <><Ui>Assign</Ui> — gives them all at once.</> },
        ],
      },
    ],
    cta: { label: 'Open Live Board', to: '/live' },
  },
  {
    id: 'ready',
    group: 'workflow',
    title: 'Mark ready to move',
    icon: 'check-circle',
    blurb: 'Close out the work with a photo.',
    intro: 'When every task is done or N/A, a completion photo is the last proof before the container can leave.',
    where: 'Open the container → bottom of the window',
    steps: [
      {
        tab: 'Ready photo',
        title: 'Add the completion photo and mark it ready',
        shot: 'ready',
        callouts: [
          { pin: 'rail', text: 'Every stage done — the photo buttons only appear then.' },
          { pin: 'camera', text: <><Ui>Camera</Ui> — take the photo now.</> },
          { pin: 'gallery', text: <><Ui>Gallery</Ui> — pick saved photos, several at once.</> },
          { pin: 'photo', text: <>Each photo uploads straight away. The <Ui>×</Ui> removes it — from Drive too, after you confirm.</> },
          { pin: 'mark', text: <><Ui>Mark ready to move</Ui> — needs at least one photo.</> },
        ],
        notes: [{ tone: 'warn', text: 'Button still grey? A task is open somewhere — check each stage on the left for anything not done or N/A.' }],
      },
    ],
    cta: { label: 'Open Yard Board', to: '/yard' },
  },
  {
    id: 'gate-out',
    group: 'workflow',
    title: 'Gate out',
    icon: 'truck',
    blurb: 'Release a ready container to its order.',
    intro: 'Only a container marked ready to move can gate out. The release form mirrors Gate-In, plus the order it is leaving on.',
    where: 'Open a ready container → Gate out',
    before: [
      <>Have the <b>order number</b>, <b>vehicle number</b> and <b>transporter name</b> ready.</>,
      <>The same nine photos as Gate-In are taken again, so entry and exit condition can be compared.</>,
    ],
    steps: [
      {
        tab: 'Open',
        title: 'Open the ready container',
        shot: 'gate-out-start',
        callouts: [
          { pin: 'pill', text: <><b>Ready to move</b> — cleared for release.</> },
          { pin: 'gateOut', text: <><Ui>Gate out</Ui> — opens the release form.</> },
          { pin: 'report', text: <><Ui>Get report</Ui> — the container's full record, also available after it leaves.</> },
        ],
      },
      {
        tab: 'Order & transport',
        title: 'Pick the order and fill in the transport',
        shot: 'gate-out-form',
        callouts: [
          { pin: 'container', text: 'Container number, type and size are filled in.' },
          { pin: 'order', text: <><b>Order Number</b> — required. Type to search OMS: 64, OR64 and or-64 all work.</> },
          { pin: 'oms', text: <>OMS lists the open orders this container is on — click one to fill in Order Number and Order Type.</> },
          { pin: 'orderType', text: <><b>Order Type</b> — Lease, Sale, AMC or Other. Required, and changeable.</> },
          { pin: 'transport', text: <><b>Location</b> and <b>Transporter Name</b> — required.</> },
          { pin: 'vehicle', text: <><b>Vehicle Number</b> — required.</> },
        ],
        notes: [
          { tone: 'warn', text: "If OMS doesn't list this container on the order you picked, you'll see a warning — check the number before confirming." },
          { tone: 'tip', text: 'OMS not reachable? Type the order number and choose the order type yourself.' },
        ],
      },
      {
        tab: 'Photos',
        title: 'Photos, then confirm',
        shot: 'gate-out-photos',
        callouts: [
          { pin: 'photos', text: <>The nine exit photos — <Ui>Camera</Ui> or <Ui>Gallery</Ui> on each slot.</> },
          { pin: 'confirm', text: <><Ui>Confirm &amp; gate out</Ui> — the container leaves the yard.</> },
        ],
      },
    ],
    next: {
      title: 'After gate-out',
      steps: [
        { icon: 'truck', label: 'Departed', sub: 'It drops off the active boards.' },
        { icon: 'grid', label: 'Still findable', sub: 'Yard Board → Gated out, or Ctrl+K and its number.' },
        { icon: 'download', label: 'Report kept', sub: 'Survey, every task, both gate records and all photos.' },
      ],
    },
    cta: { label: 'Open Yard Board', to: '/yard' },
  },

  /* ---------------------------------------------------------------- screens */
  {
    id: 'basics',
    group: 'screens',
    title: 'Getting around',
    icon: 'home',
    blurb: 'Sign in, the sidebar and the top bar.',
    intro: 'Signing in, finding any screen, and what each button along the top does.',
    steps: [
      {
        tab: 'Sign in',
        title: 'Sign in',
        shot: 'login',
        callouts: [
          { pin: 'email', text: <>Your work email. Type your name and <Ui>@</Ui>…</> },
          { pin: 'suggest', text: <>…then pick the domain — <Ui>Tab</Ui> or <Ui>Enter</Ui> fills in the first one.</> },
          { pin: 'password', text: 'Your password.' },
          { pin: 'eye', text: 'Show or hide what you typed.' },
          { pin: 'signIn', text: <><Ui>Sign in</Ui>. Forgotten your password? An Admin can set a new one in Access Management.</> },
        ],
      },
      {
        tab: 'Layout',
        title: 'Find your way around',
        shot: 'getting-around',
        callouts: [
          { pin: 'nav', text: 'The sidebar — every screen you have access to. Point at it to see the names.' },
          { pin: 'guide', text: <><b>System Guide</b> — this guide, always at the bottom.</> },
          { pin: 'search', text: <><Ui>Search</Ui> (Ctrl+K) — jump to any screen or container.</> },
          { pin: 'ims', text: <><b>IMS Stock</b> — what IMS shows available at Crystal Yard.</> },
          { pin: 'power', text: <><b>Power</b> — mark an electricity cut so turnaround clocks pause.</> },
          { pin: 'theme', text: 'Light or dark theme.' },
          { pin: 'account', text: <>Your account — <Ui>Change password</Ui> (Admin) and <Ui>Sign out</Ui>.</> },
          { pin: 'drafts', text: <><Ui>Drafts</Ui> — Gate-In forms saved to finish later. Click one to carry on.</> },
          { pin: 'newContainer', text: <><Ui>New container</Ui> — gate in a new arrival.</> },
          { pin: 'pageGuide', text: <><Ui>Guide</Ui> — every screen has one: the steps for that screen in a side panel, without leaving it.</> },
        ],
      },
      {
        tab: 'Search',
        title: 'Jump anywhere with Ctrl+K',
        shot: 'palette',
        callouts: [
          { pin: 'input', text: 'Type a container number, a screen name, or "dark".' },
          { pin: 'container', text: 'Pick a container to open it on Yard Board. One that has left opens its report.' },
          { pin: 'keys', text: <><Ui>↑</Ui> <Ui>↓</Ui> to move, <Ui>Enter</Ui> to open, <Ui>Esc</Ui> to close.</> },
        ],
      },
    ],
  },
  {
    id: 'live-board',
    group: 'screens',
    title: 'Live Board',
    icon: 'pulse',
    blurb: 'All open work, by stage or by crew.',
    intro: 'Everything still to do across the yard, in one list — sliced by stage (the work) or by crew (the people). Start and stop tasks right from here.',
    where: 'Sidebar → Live Board',
    steps: [
      {
        tab: 'By stage',
        title: 'The work, stage by stage',
        shot: 'live-stage',
        callouts: [
          { pin: 'jnpt', text: <><b>At JNPT</b> — every container at the yard per IMS plus everything registered here, by type. Click a row to add from IMS.</> },
          { pin: 'view', text: <><Ui>By stage</Ui> shows the work; <Ui>By crew</Ui> shows the people.</> },
          { pin: 'search', text: 'Find a container.' },
          { pin: 'addIms', text: <><Ui>Add from IMS</Ui>.</> },
          { pin: 'product', text: 'Narrow to one product…' },
          { pin: 'stage', text: <>…then one stage. <Ui>Ready</Ui> lists containers ready to move.</> },
          { pin: 'legend', text: 'What the progress colours mean.' },
          { pin: 'start', text: <><Ui>Start</Ui> a task right from the list.</> },
          { pin: 'stop', text: <><Ui>Stop</Ui> or <Ui>Cancel</Ui> a running one.</> },
          { text: 'Click any row to open its container.' },
        ],
      },
      {
        tab: 'By crew',
        title: 'The crew, person by person',
        shot: 'live-crew',
        callouts: [
          { pin: 'date', text: 'Whose day — today by default; pick another date to see a plan or a record.' },
          { pin: 'types', text: 'Filter by trade.' },
          { pin: 'card', text: 'Each worker: what they are on, plus waiting and done. Click for their full record.' },
          { pin: 'stop', text: <><Ui>Stop</Ui> their running task.</> },
          { pin: 'assign', text: <><Ui>Assign work</Ui> — give them more.</> },
        ],
      },
    ],
    cta: { label: 'Open Live Board', to: '/live' },
  },
  {
    id: 'yard-board',
    group: 'screens',
    title: 'Yard Board',
    icon: 'grid',
    blurb: 'Every container, one card each.',
    intro: 'Every container in the yard, one card each. Open any of them to survey it, run its work, mark it ready and gate it out.',
    where: 'Sidebar → Yard Board',
    steps: [
      {
        tab: 'Overview',
        title: 'Find a container',
        shot: 'yard-board',
        callouts: [
          { pin: 'types', text: 'Ready and in progress, for each type.' },
          { pin: 'status', text: <>Filter by state: <Ui>Awaiting survey</Ui>, <Ui>In progress</Ui>, <Ui>Ready to move</Ui>, <Ui>Gated out</Ui>.</> },
          { pin: 'addIms', text: <><Ui>Add from IMS</Ui>.</> },
          { pin: 'display', text: <><Ui>Cards</Ui> or <Ui>List</Ui>.</> },
          { pin: 'filters', text: 'Search, worker, type and survey date — use them together.' },
          { pin: 'card', text: 'Click a card to open it. A red border means fast-track; those come first.' },
          { pin: 'drafted', text: <><b>Survey drafted</b> — a survey was started and not confirmed.</> },
          { pin: 'aging', text: <><b>Aging</b> — days waiting: amber from 3 days, red from 7.</> },
        ],
      },
    ],
    cta: { label: 'Open Yard Board', to: '/yard' },
  },
  {
    id: 'workers',
    group: 'screens',
    title: 'Worker Roster',
    icon: 'user',
    blurb: 'Your crew and their records.',
    intro: 'The crew list — not logins. Add people, retire them, and see what each one has done.',
    where: 'Sidebar → Worker Roster',
    steps: [
      {
        tab: 'Roster',
        title: 'The crew',
        shot: 'workers',
        callouts: [
          { pin: 'view', text: <><Ui>Workers</Ui>, or <Ui>Containers</Ui> to search any container and open its report.</> },
          { pin: 'types', text: 'Filter by trade.' },
          { pin: 'add', text: <><Ui>Add worker</Ui> — name, trade and notes.</> },
          { pin: 'name', text: 'Click a worker for their record.' },
          { pin: 'active', text: <><b>Active</b> / <b>Inactive</b> — tap to switch. Inactive workers can't be given work.</> },
          { pin: 'today', text: 'How many tasks they have today.' },
          { pin: 'assign', text: <><Ui>Assign work</Ui>.</> },
        ],
      },
      {
        tab: 'Record',
        title: "One worker's record",
        shot: 'worker-detail',
        callouts: [
          { pin: 'assign', text: <><Ui>Assign work</Ui>.</> },
          { pin: 'edit', text: <><Ui>Edit</Ui> name, trade and notes. <Ui>Delete</Ui> only works for someone with nothing running and no finished work.</> },
          { pin: 'hours', text: 'Hours actually worked — this week, this month, or all time.' },
          { pin: 'available', text: <><b>Available for assignment</b> — turn off to retire someone and keep their history.</> },
          { pin: 'running', text: 'What they are running, what is assigned, and what they finished.' },
        ],
      },
    ],
    cta: { label: 'Open Worker Roster', to: '/workers' },
  },
  {
    id: 'dashboards',
    group: 'screens',
    title: 'Dashboards',
    icon: 'gauge',
    blurb: "Today's numbers, the sheet sync and power.",
    intro: "The day's numbers at a glance, the electricity switch, and the exports.",
    where: 'Sidebar → Dashboards',
    steps: [
      {
        tab: 'Dashboards',
        title: 'Read the yard at a glance',
        shot: 'dashboards',
        callouts: [
          { pin: 'sync', text: <><Ui>Sync to PMS Sheet</Ui> — refreshes your PMS Google Sheet. It only runs when you click it.</> },
          { pin: 'report', text: <><Ui>Download yard report</Ui>.</> },
          { pin: 'inYard', text: "Containers in the yard, with today's in and out." },
          { pin: 'totals', text: 'Total gate in and gate out, all time.' },
          { pin: 'power', text: <><b>Electricity</b> — tap when the power goes: Painting, Cleaning and Repairment clocks pause and PTI clocks restart. Tap again when it's back.</> },
          { pin: 'pti', text: 'Where PTI stands across the yard.' },
          { pin: 'stages', text: 'Containers by stage — in process, in line, done.' },
          { pin: 'exit', text: 'Ready but not gated out yet, longest-waiting first.' },
          { pin: 'idle', text: <>Workers with nothing today — <Ui>Assign work</Ui> right from here.</> },
        ],
      },
    ],
    cta: { label: 'Open Dashboards', to: '/dashboards' },
  },
  {
    id: 'hydra',
    group: 'screens',
    title: 'Hydra',
    icon: 'truck',
    blurb: 'Log loading, unloading and shifting.',
    intro: 'A separate movement log — loading, unloading and shifting — kept apart from the readiness work.',
    where: 'Sidebar → Hydra',
    steps: [
      {
        tab: 'Log',
        title: 'Log a movement',
        shot: 'hydra-log',
        callouts: [
          { pin: 'view', text: <><Ui>Log Movement</Ui> or <Ui>Reports</Ui>.</> },
          { pin: 'container', text: 'Container number — checked as you type; a wrong one is flagged.' },
          { pin: 'type', text: 'Type and size, including Machine and Other.' },
          { pin: 'movement', text: 'Loading, Unloading or Shifting.' },
          { pin: 'inout', text: <><Ui>IN</Ui> or <Ui>OUT</Ui> — not used for Shifting.</> },
          { pin: 'file', text: 'An optional document or photo.' },
          { pin: 'submit', text: <><Ui>Submit</Ui>. Entries can't be edited afterwards.</> },
        ],
      },
      {
        tab: 'Reports',
        title: 'See and export the log',
        shot: 'hydra-reports',
        callouts: [
          { pin: 'month', text: 'Filter to one month.' },
          { pin: 'csv', text: <><Ui>Export CSV</Ui> — what is on screen, ready for Excel.</> },
          { pin: 'row', text: 'Every movement logged.' },
          { pin: 'file', text: 'Open the attached file.' },
        ],
      },
    ],
    cta: { label: 'Open Hydra', to: '/hydra' },
  },
  {
    id: 'ims-stock',
    group: 'screens',
    title: 'IMS Stock',
    icon: 'package',
    blurb: "What's available, straight from IMS.",
    intro: 'Everything IMS marks as stock at Crystal Yard, in one browsable list.',
    where: 'Sidebar or top bar → IMS Stock',
    steps: [
      {
        tab: 'IMS Stock',
        title: 'Browse IMS stock',
        shot: 'ims-stock',
        callouts: [
          { pin: 'count', text: 'How many IMS shows as available right now.' },
          { pin: 'display', text: <><Ui>Cards</Ui> or <Ui>List</Ui>.</> },
          { pin: 'search', text: 'Search by number.' },
          { pin: 'type', text: 'Filter by type…' },
          { pin: 'size', text: '…and by size.' },
          { pin: 'add', text: <><Ui>Add to yard</Ui> — registers it in PMS in one click.</> },
          { pin: 'already', text: <><Ui>Already in yard</Ui> — it's on the board already.</> },
        ],
        notes: [{ tone: 'tip', text: 'Nothing on this screen changes IMS. The list refreshes from IMS every 5 minutes.' }],
      },
    ],
    cta: { label: 'Open IMS Stock', to: '/ims-stock' },
  },
  {
    id: 'access',
    group: 'screens',
    title: 'Access Management',
    icon: 'shield',
    blurb: 'Logins, and who can see what. Admin only.',
    intro: 'Who can sign in, and which screens each person can reach. Only Admin sees this screen.',
    where: 'Sidebar → Access Management',
    steps: [
      {
        tab: 'Logins',
        title: 'Everyone who can sign in',
        shot: 'access',
        callouts: [
          { pin: 'newLogin', text: <><Ui>New login</Ui> — for someone who oversees work but isn't on the roster.</> },
          { pin: 'newWorker', text: <><Ui>New worker with access</Ui> — adds them to the roster and gives a login in one go.</> },
          { pin: 'edit', text: <><Ui>Edit access</Ui> — screens, role, password.</> },
          { pin: 'deactivate', text: <><Ui>Deactivate</Ui> — blocks sign-in straight away and keeps their history. <Ui>Reactivate</Ui> any time.</> },
          { pin: 'remove', text: <><Ui>Remove</Ui> — deletes the login. Their roster entry stays.</> },
          { pin: 'deactivated', text: 'A deactivated login.' },
          { pin: 'give', text: <>On the roster with no login yet — <Ui>Give access</Ui>.</> },
        ],
      },
      {
        tab: 'Edit',
        title: "Change someone's access",
        shot: 'access-edit',
        callouts: [
          { pin: 'role', text: <><b>Role</b> — Admin, Supervisor, Technician or Viewer.</> },
          { pin: 'password', text: <>A new password, at least 8 characters — leave blank to keep theirs.</> },
          { pin: 'screens', text: 'The screens they can reach. Their sidebar shows only these.' },
          { pin: 'save', text: <><Ui>Save</Ui> — they are signed out and sign back in with the new access.</> },
        ],
      },
    ],
    cta: { label: 'Open Access Management', to: '/access' },
  },
  {
    id: 'reports',
    group: 'screens',
    title: 'Reports & photos',
    icon: 'download',
    blurb: "A container's photos and full record.",
    intro: 'Every photo a container has, and its full printable record — available even after it has left.',
    where: 'Open a container → Photos or Get report',
    steps: [
      {
        tab: 'Photos',
        title: 'Every photo, grouped',
        shot: 'photos',
        callouts: [
          { pin: 'gateIn', text: 'Gate In photos.' },
          { pin: 'gateOut', text: 'Gate Out photos — compare them with Gate In.' },
          { pin: 'ready', text: 'Ready to Move photos.' },
        ],
      },
      {
        tab: 'Report',
        title: 'The printable record',
        shot: 'report',
        callouts: [
          { pin: 'print', text: <><Ui>Print / Save as PDF</Ui> — works once the container is ready to move.</> },
          { pin: 'timeline', text: 'Timeline — every step, with dates.' },
          { pin: 'gateIn', text: 'Then the gate records, the survey, and every task with who did it and how long it took.' },
          { text: <>For the whole yard, use <Ui>Download yard report</Ui> on Dashboards.</> },
        ],
      },
    ],
  },
];

export function findTopic(id: string | null | undefined): GuideTopic | undefined {
  return TOPICS.find((t) => t.id === id);
}

/** A container's path through PMS, in order — each step opens its guide. */
export const JOURNEY: Array<{ topic: string; icon: IconName; label: string; sub: string }> = [
  { topic: 'gate-in', icon: 'door', label: 'Gate in', sub: 'Register the arrival' },
  { topic: 'survey', icon: 'doc', label: 'Survey', sub: 'Decide the work' },
  { topic: 'tasks', icon: 'pulse', label: 'Assign & run', sub: 'Crew does the tasks' },
  { topic: 'ready', icon: 'check-circle', label: 'Ready photo', sub: 'Proof it is done' },
  { topic: 'gate-out', icon: 'truck', label: 'Gate out', sub: 'Release to the order' },
];
