import type { IconName } from '../../../components/crystal/Icon';

export interface FaqItem {
  q: string;
  a: string;
}

export interface FaqGroup {
  heading: string;
  icon: IconName;
  items: FaqItem[];
}

/** Every real question an admin is likely to hit, grouped by topic — the
 * quick-answer layer under the step-by-step guides above it. */
export const FAQ: FaqGroup[] = [
  {
    heading: 'Getting started',
    icon: 'info',
    items: [
      { q: 'What is each part of the sidebar for?', a: 'Live Board and Yard Board are the daily work screens. Worker Roster is the crew list. Dashboards has the day\'s numbers, the Electricity switch and the PMS Sheet sync. Hydra is a separate loading/unloading/shifting log. IMS Stock shows what IMS has available at Crystal Yard. Access Management (Admin only) controls who can sign in.' },
      { q: 'Is there a fast way to jump to any screen?', a: 'Press Ctrl+K (Cmd+K on Mac) anywhere — it opens a search box that jumps to any screen or any container by number.' },
      { q: 'Where is the guide for the screen I\'m on?', a: 'Every screen has a Guide button next to its title, and the Gate-In, Gate Out and survey forms have one in their header. It opens the steps for that screen in a side panel, without leaving it.' },
      { q: 'Can I switch between light and dark mode?', a: 'Yes — the sun/moon icon in the top bar swaps the whole app\'s theme instantly.' },
      { q: 'Who can sign in?', a: 'The Admin account runs the app day to day. Admin can give anyone else a login from Access Management — either tied to a Worker Roster entry, or a standalone login (for someone who assigns/oversees work rather than doing it themselves) — and choose exactly which screens they can reach.' },
      { q: 'How do I give someone access, or change their password?', a: 'Access Management (Admin only) — "New worker with access" ties a login to a crew member, "New login" makes a standalone one. "Edit access" changes their screens, role or password; "Deactivate" stops them signing in without deleting anything.' },
      { q: 'I forgot my password.', a: 'Ask an Admin — they can set a new one in Access Management → Edit access. An Admin can change their own from the account menu (top right) → Change password.' },
    ],
  },
  {
    heading: 'Registering a container (Gate-In)',
    icon: 'door',
    items: [
      { q: 'How do I register a new container?', a: 'Click New container in the top bar, fill in the container and transport details, add the inspection photos, then Confirm & gate in. The survey is a separate step afterwards — open the container on Yard Board and use Run survey.' },
      { q: 'What does Check IMS do?', a: 'Type the container number and click Check IMS. If IMS has it in stock at Crystal Yard, Type and Size fill in automatically — you can still change them. A match at another depot is only flagged, never filled in.' },
      { q: 'I got interrupted mid gate-in — is my work lost?', a: 'Click Save as draft before closing, then open Drafts in the top bar to carry on. Photos aren\'t kept in a draft, so take them again. Closing the form without saving a draft discards it.' },
      { q: 'Does PMS write anything to IMS?', a: 'Its screens only ever read IMS. The one exception is the gate sync: a Gate-In made in PMS is copied to the old Gate-In portal\'s sheets and marks the container as stock in IMS, the same as the old portal did. Entries made on the old portal show up in PMS automatically.' },
      { q: 'Is there a faster way to add a container that\'s already in IMS?', a: 'Yes — Add from IMS on Yard Board or Live Board, then Add to yard. No form and no survey: it goes straight to Ready to move. If it turns out to need work, open it and use Run survey. It still needs a completion photo before it can gate out.' },
      { q: 'I used the one-click "Add to yard" — can it still be surveyed?', a: 'Yes, any time — open the container on Yard Board and use "Run survey" in its header.' },
      { q: 'I started a survey and got interrupted — is it lost?', a: 'No. Leaving "Run survey" before confirming it saves automatically as a draft — a "Survey drafted" badge shows on that container until it\'s finished, and reopening "Run survey" resumes exactly where it left off.' },
      { q: 'Can I run a survey again later, on a container that\'s already been surveyed or is already ready?', a: 'Yes, any time, for any reason — "Run survey again" is always available until a container has actually gated out. If it flags a section that already has work on it, only the genuinely new work gets added, so re-running it can\'t duplicate anything already there.' },
      { q: 'What happens when I mark "Machine issue found? Yes" on a Reefer survey?', a: 'It asks for one plain remark describing what\'s wrong, not an itemized checklist — that single remark becomes one "Repairment" task under PTI, alongside Lights and Strip & curtain.' },
      { q: 'What\'s different about surveying a Porta Cabin?', a: 'It shows the Site Cabin Fittings list instead of the container checklist. Qty is the usual count (change it if this cabin differs) and Available is what\'s actually there. Anything short becomes a Repairment task.' },
    ],
  },
  {
    heading: 'Working the yard (stages & tasks)',
    icon: 'grid',
    items: [
      { q: 'What are the stages?', a: 'Painting, PTI, Cleaning and Repairment come from the survey. Sailing Crew, Washing and Painting Placement are added by hand when they\'re needed. A container only gets the stages it needs.' },
      { q: 'How do I assign a worker to a task?', a: 'Tap "Assign" on the task and pick a worker. Once someone\'s assigned, tap "Start" when work actually begins — its clock starts running — and "Stop" once it\'s finished to mark it done.' },
      { q: 'Can I assign any worker to any task, in any section?', a: 'Yes — a worker\'s role (Painter, Technician, and so on) is just a label, not a restriction. The Assign menu offers every active worker for every task.' },
      { q: 'Can one worker be doing more than one task at a time?', a: 'Yes. Starting a second task for someone already running one doesn\'t stop it — it just lets you know they\'re now on two jobs at once, and starts the new one anyway.' },
      { q: 'Do tasks have to be started in a set order — like Painting\'s coats, or waiting on Repairment first?', a: 'No — every task in every section, including Painting\'s Primer/1st coat/2nd coat/Logo, can be assigned and started in any order, any time. Nothing ever blocks on anything else.' },
      { q: 'Can I add a task that wasn\'t there from the start?', a: 'Yes — Assign work (on Worker Roster, Live Board\'s By crew view, or Dashboards) has "Add a new task", with ready-made labels like Sticker removing, Yard cleaning or Loading, or Other. Inside a container, "Add a stage" adds Washing or Painting Placement.' },
      { q: 'What is TAT?', a: 'The turnaround clock for a stage against its target — PTI 6h, Repairment 11h, paint work 4h (10h once the 2nd coat is done), Logo 11h. It counts from when the work was flagged, whether or not anyone has started; red means over target.' },
      { q: 'What does "Mark power down" do?', a: 'Use it during an electricity cut — the power icon in the top bar, or the Electricity card on Dashboards. Painting, Cleaning and Repairment clocks pause and PTI clocks restart. Mark power restored when it\'s back and the paused clocks carry on.' },
      { q: 'What\'s the difference between Live Board and Yard Board?', a: 'Live Board shows every open task across every container, grouped by stage or by crew. Yard Board shows one card per container, and opening one shows its full picture.' },
      { q: 'What does the priority (fast-track) flag mean?', a: 'It marks a container to be handled ahead of normal work — shown as a red outline everywhere it appears, and listed first.' },
      { q: 'How do I find one specific container quickly?', a: 'Search on Live Board/Yard Board by container number, or press Ctrl+K to jump straight to it from anywhere.' },
    ],
  },
  {
    heading: 'Marking ready & Gate-Out',
    icon: 'truck',
    items: [
      { q: 'Why can\'t I mark a container ready to move?', a: 'Every task in every section has to be done (or N/A) first. Once nothing is open, the completion-photo upload appears in its place.' },
      { q: 'Why does it ask for a photo before Gate Out?', a: 'At least one completion photo is a required proof step — the final check before a container can leave. More than one can be added; each uploads as it\'s taken, and "Mark ready to move" confirms the whole set at once.' },
      { q: 'Camera or gallery — which does the photo button use?', a: 'Either, your choice — every photo upload in the app offers an explicit Camera button and a Gallery button side by side.' },
      { q: 'What does Gate Out ask for?', a: 'The Order Number and Order Type (picked from OMS when it lists the container), Location, Transporter Name and Vehicle Number, plus the same nine photos as Gate-In.' },
      { q: 'Can I see the photos once they\'re uploaded?', a: 'Yes — the "Photos" button on a container\'s header opens every photo it has, grouped by Gate In, Gate Out, and Ready to Move.' },
      { q: 'I uploaded the wrong ready-to-move photo — can I remove it?', a: 'Yes, before confirming — tap the X on it. It asks you to confirm first, and once you do, it\'s genuinely deleted, not just hidden from the list.' },
      { q: 'Where can I see a container\'s history after it leaves?', a: 'Yard Board → Gated out lists everything that has left. Its printable report — survey, every task, both gate records and every photo — stays available.' },
    ],
  },
  {
    heading: 'Worker Roster',
    icon: 'user',
    items: [
      { q: 'How do I add a real worker?', a: 'Worker Roster → Add worker → name, trade and notes. They then show up as an option everywhere tasks get assigned.' },
      { q: 'What do the roles mean?', a: 'Painter, Painter Helper, Technician, All-Rounder, Cleaner, Tea Boy, Sailing Crew — each task suggests one, but any worker can be given any task.' },
      { q: 'What happens if I mark a worker inactive instead of deleting?', a: 'They stay in the records (past work still shows correctly) but stop appearing as an option for new assignments.' },
    ],
  },
  {
    heading: 'Dashboards & the PMS Sheet',
    icon: 'gauge',
    items: [
      { q: 'What does Dashboards show?', a: 'Containers in the yard, total gate in and gate out, the Electricity switch, the PTI breakdown, containers by stage, estimate vs. actual time, containers ready but not gated out, idle workers and this week\'s top performers.' },
      { q: 'What does "Sync to PMS Sheet" do?', a: 'Pushes a fresh snapshot of containers, the gate log, workers, and Hydra movements into your own Google Sheet. Manual — click it whenever you want the sheet caught up.' },
      { q: 'Is the PMS Sheet the same as IMS\'s sheet?', a: 'No — two separate sheets. The PMS Sheet is yours, and the sync only ever writes to it, never reads from it.' },
    ],
  },
  {
    heading: 'Hydra movement log',
    icon: 'truck',
    items: [
      { q: 'What is Hydra?', a: 'A separate loading/unloading/shifting log, independent of the Painting/PTI/Cleaning readiness workflow.' },
      { q: 'Can I export Hydra\'s log?', a: 'Yes — Reports → Export CSV, filterable by month.' },
    ],
  },
  {
    heading: 'IMS Stock',
    icon: 'package',
    items: [
      { q: 'What does IMS Stock show?', a: 'Every container IMS currently marks "Stock" (available) at your yard, in one browsable list instead of searching one number at a time.' },
      { q: 'Can I filter it?', a: 'Yes — by container number, and by any combination of Type and Size at once. Switch between a table (List) or cards.' },
      { q: 'Can I change anything from this screen?', a: 'Nothing here changes IMS. The one action is "Add to yard", which registers the container in PMS.' },
      { q: 'Why does it sometimes take a moment to open?', a: 'Its data comes live from Google Sheets, cached 5 minutes at a time — the first open in that window takes a couple of seconds, every open after is instant.' },
    ],
  },
];
