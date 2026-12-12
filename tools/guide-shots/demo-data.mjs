// Fictional demo yard for the System Guide's screenshots. Every container
// number, worker, login and order here is made up — nothing is read from or
// written to the real database. Dates are relative to `now`, so the shots
// always look current.

const HOUR = 3600e3;
const DAY = 24 * HOUR;

const LETTER_VALUES = {
  A: 10, B: 12, C: 13, D: 14, E: 15, F: 16, G: 17, H: 18, I: 19, J: 20,
  K: 21, L: 23, M: 24, N: 25, O: 26, P: 27, Q: 28, R: 29, S: 30, T: 31,
  U: 32, V: 34, W: 35, X: 36, Y: 37, Z: 38,
};

/** A valid ISO 6346 container number (owner code + serial + check digit). */
function cn(owner, serial) {
  const first10 = `${owner}${serial}`;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = first10[i];
    const value = ch >= '0' && ch <= '9' ? Number(ch) : LETTER_VALUES[ch];
    sum += value * 2 ** i;
  }
  const check = sum % 11 === 10 ? 0 : sum % 11;
  return `${first10}${check}`;
}

export const IDS = {
  main: cn('DEMU', '240118'), // Dry, in progress, fast-track — the task screenshots
  reefer: cn('PMSU', '440251'), // Reefer, PTI running
  cabinNew: cn('SMPU', '110339'), // Porta Cabin, awaiting survey
  dryNew: cn('DEMU', '553002'), // Dry, awaiting survey
  isoReady: cn('PMSU', '220776'), // ISO Tank, ready to move — gate out
  dryDone: cn('DEMU', '778100'), // Dry, every task done, needs its ready photo
  reeferLogo: cn('SMPU', '334981'), // Reefer, logo + PTI
  dryReady: cn('DEMU', '901224'), // Dry, added from IMS, ready
  cabinRepair: cn('PMSU', '665019'), // Porta Cabin, fittings repair
  dryAging: cn('SMPU', '882045'), // Dry, 8 days awaiting survey, survey drafted
  isoClean: cn('DEMU', '330910'), // ISO Tank, cleaning running
  departedDry: cn('DEMU', '331887'),
  departedReefer: cn('PMSU', '102938'),
  // Not in the yard — only in the demo IMS stock list / Gate-In form.
  newArrival: cn('PMSU', '339012'),
  imsDry1: cn('SMPU', '120044'),
  imsDry2: cn('DEMU', '650017'),
  imsReefer1: cn('PMSU', '771205'),
  imsReefer2: cn('SMPU', '402116'),
  imsIso1: cn('DEMU', '665302'),
  imsIso2: cn('PMSU', '665348'),
  imsCabin1: cn('SMPU', '560056'),
  imsCabin2: cn('DEMU', '560071'),
  imsMachine: cn('PMSU', '900113'),
};

export const DEMO_USER = {
  id: 'u-admin',
  email: 'yard.admin@crystalpms.com',
  name: 'Yard Admin',
  role: 'manager',
  workerId: null,
  allowedScreens: ['live', 'yard', 'workers', 'dashboards', 'hydra', 'ims-stock'],
};

const GATE_PHOTO_KEYS = ['leftSide', 'rightSide', 'backView', 'insideFront', 'insideRear', 'roof', 'floor', 'doorLock', 'closeUp'];

const CONTAINER_INSPECTION_FIELDS = [
  'Outside / Undercarriage', 'Inside and Outside Doors', 'Right Side', 'Left Side', 'Front Wall', 'Ceiling / Roof',
  'Floor (Inside)', 'Contamination', 'Gasket Door', 'Curtain', 'Tube Light', 'Mantrap',
];

const CABIN_FITTING_ITEMS = [
  'Fan', 'LED', '5 Amp Switch', 'Window', '15A Switch', 'Bulkhead', 'AC point', 'MCB', 'Manager Table', 'Table',
  'Overhead Storage', 'Chair', 'Partition',
];

export function photoUrl(id) {
  return `https://drive.google.com/file/d/${id}/view`;
}

export function buildDemo(now = Date.now()) {
  const iso = (ms) => new Date(ms).toISOString();
  const istDay = (ms) => new Date(ms + 5.5 * HOUR).toISOString().slice(0, 10);
  const today = istDay(now);

  const workers = [
    { id: 'w-ramesh', name: 'Ramesh Patil', type: 'painter', active: true, notes: 'Spray booth, day shift' },
    { id: 'w-sunil', name: 'Sunil Gaikwad', type: 'painter_helper', active: true, notes: '' },
    { id: 'w-imran', name: 'Imran Shaikh', type: 'technician', active: true, notes: 'Reefer PTI' },
    { id: 'w-prakash', name: 'Prakash Jadhav', type: 'all_rounder', active: true, notes: 'Welding and floor repair' },
    { id: 'w-ganesh', name: 'Ganesh More', type: 'cleaner', active: true, notes: '' },
    { id: 'w-vijay', name: 'Vijay Kamble', type: 'sailing_crew', active: true, notes: 'Hydra operator' },
    { id: 'w-anil', name: 'Anil Pawar', type: 'technician', active: true, notes: '' },
    { id: 'w-santosh', name: 'Santosh Shinde', type: 'tea_boy', active: false, notes: 'On leave this month' },
  ];

  const task = (key, label, opts = {}) => ({
    key,
    label,
    workerId: null,
    state: 'pending',
    startedAt: null,
    elapsedSec: 0,
    completedAt: null,
    estHrs: 1,
    site: 'Painting site',
    scheduledFor: null,
    tntStartedAt: iso(now - 2 * HOUR),
    tntPausedAt: null,
    tntPausedMs: 0,
    ...opts,
  });
  const done = (minutes, finishedAgoMs) => ({
    state: 'done',
    elapsedSec: minutes * 60,
    completedAt: iso(now - finishedAgoMs),
  });

  const photos = (containerId, kind, count = 9) => {
    const out = Object.fromEntries(GATE_PHOTO_KEYS.map((k, i) => [k, i < count ? photoUrl(`demo-${containerId}-${kind}-${k}`) : '']));
    return { ...out, additional: [] };
  };

  const gateEntry = (kind, atMs, overrides = {}) => ({
    kind,
    loggedAt: iso(atMs),
    loggedBy: DEMO_USER.email,
    movementDate: istDay(atMs),
    indentRef: kind === 'in' ? 'IND-2412-031' : '',
    orderNumber: kind === 'out' ? 'OR712' : '',
    customerName: 'Meridian Foods Pvt Ltd',
    location: kind === 'in' ? 'JNPT, Nhava Sheva' : 'Taloja MIDC',
    transporterName: 'Coastal Roadways',
    transporterNumber: '98200 12345',
    vehicleNumber: 'MH 43 DM 2024',
    lrCopyName: null,
    lrCopyUrl: null,
    ptiCheck: 'No',
    ptiVideoName: null,
    ptiVideoUrl: null,
    photos: { ...Object.fromEntries(GATE_PHOTO_KEYS.map((k) => [k, ''])), additional: [] },
    paintingRequired: null,
    repairRequired: null,
    repairFields: [],
    machineIssueFound: null,
    machineRepairNote: '',
    cleaningRequired: null,
    estBudget: '',
    remarks: '',
    source: 'gate-form',
    ...overrides,
  });

  const inspection = (issues = {}) =>
    CONTAINER_INSPECTION_FIELDS.map((label) =>
      issues[label] ? { label, severity: 'flagged', note: issues[label] } : { label, severity: 'good', note: '' }
    );

  const imsAdded = (atMs) =>
    gateEntry('in', atMs, {
      indentRef: '',
      customerName: '',
      location: '',
      transporterName: '',
      transporterNumber: '',
      vehicleNumber: '',
      remarks: 'Added directly from IMS — no inspection run, nothing flagged.',
      source: 'ims-quick-add',
    });

  const containers = [
    {
      id: IDS.main,
      typeCode: 'Dry',
      size: '20 Feet',
      color: 'Blue',
      priority: true,
      registeredAt: iso(now - 2 * DAY),
      survey: {
        performedAt: iso(now - 2 * DAY + HOUR),
        outcome: 'needs-work',
        fields: inspection({ 'Left Side': 'Dent near the bottom rail', 'Floor (Inside)': 'Two floor boards cracked' }),
      },
      sections: [
        {
          kind: 'painting',
          tasks: [
            task('tape_display', 'Tape display + gasket', { workerId: 'w-sunil', estHrs: 0, ownerType: 'painter_helper', scheduledFor: today, tntStartedAt: iso(now - 3 * HOUR), ...done(40, 2.5 * HOUR) }),
            task('primer', 'Primer', { workerId: 'w-ramesh', estHrs: 1.5, scheduledFor: today, tntStartedAt: iso(now - 3 * HOUR), ...done(85, HOUR) }),
            task('coat1', '1st coat', { workerId: 'w-ramesh', estHrs: 1.5, scheduledFor: today, state: 'running', startedAt: now - 47 * 60e3, tntStartedAt: iso(now - 3 * HOUR) }),
            task('coat2', '2nd coat', { workerId: 'w-ramesh', estHrs: 1.5, optional: true, scheduledFor: today, tntStartedAt: iso(now - 3 * HOUR) }),
            task('logo', 'Logo (ready-made)', { estHrs: 0.25, tntStartedAt: iso(now - 3 * HOUR) }),
            task('paint_compressor', 'Paint compressor + display', { estHrs: 0, ownerType: 'painter_helper', tntStartedAt: iso(now - 3 * HOUR) }),
          ],
        },
        {
          kind: 'cleaning',
          tasks: [task('clean', 'Clean container', { workerId: 'w-ganesh', site: 'Washing site', scheduledFor: today })],
        },
        {
          kind: 'all_rounder',
          tasks: [
            task('repair_left_side', 'Repair: Left Side', { workerId: 'w-prakash', scheduledFor: today, tntStartedAt: iso(now - 9 * HOUR) }),
            task('repair_floor_inside', 'Repair: Floor (Inside)', { tntStartedAt: iso(now - 9 * HOUR) }),
          ],
        },
      ],
      readyAt: null,
      readyPhotoUrls: [],
      currentSite: 'Painting site',
      gateIn: gateEntry('in', now - 2 * DAY, { photos: photos(IDS.main, 'in'), remarks: 'Arrived with a dented left panel.' }),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.reefer,
      typeCode: 'Reefer',
      size: '40 Feet',
      color: 'White',
      priority: false,
      registeredAt: iso(now - 7 * HOUR),
      survey: { performedAt: iso(now - 6 * HOUR), outcome: 'needs-work', fields: inspection({ Contamination: 'Fish smell, needs a wash' }) },
      sections: [
        {
          kind: 'pti',
          tasks: [
            task('lights', 'Lights', { workerId: 'w-imran', site: 'Light site', scheduledFor: today, state: 'running', startedAt: now - 25 * 60e3, tntStartedAt: iso(now - 3 * HOUR) }),
            task('strip_curtain', 'Strip & curtain', { workerId: 'w-imran', site: 'Strip site', scheduledFor: today, tntStartedAt: iso(now - 3 * HOUR) }),
          ],
        },
        { kind: 'cleaning', tasks: [task('clean', 'Clean container', { workerId: 'w-ganesh', site: 'Washing site', scheduledFor: today, ...done(55, 2 * HOUR) })] },
      ],
      readyAt: null,
      readyPhotoUrls: [],
      currentSite: 'Light site',
      gateIn: gateEntry('in', now - 7 * HOUR, { photos: photos(IDS.reefer, 'in') }),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.cabinNew,
      typeCode: 'Porta Cabin',
      size: '20 Feet',
      color: 'Grey',
      priority: false,
      registeredAt: iso(now - 3 * HOUR),
      survey: null,
      sections: [],
      readyAt: null,
      readyPhotoUrls: [],
      currentSite: null,
      gateIn: gateEntry('in', now - 3 * HOUR, { photos: photos(IDS.cabinNew, 'in', 6), customerName: 'Site office return' }),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.dryNew,
      typeCode: 'Dry',
      size: '40 Feet',
      color: 'Grey',
      priority: false,
      registeredAt: iso(now - 50 * 60e3),
      survey: null,
      sections: [],
      readyAt: null,
      readyPhotoUrls: [],
      currentSite: null,
      gateIn: gateEntry('in', now - 50 * 60e3, { photos: photos(IDS.dryNew, 'in') }),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.isoReady,
      typeCode: 'ISO Tank',
      size: 'T11',
      color: 'White',
      priority: false,
      registeredAt: iso(now - 3 * DAY),
      survey: { performedAt: iso(now - 3 * DAY), outcome: 'ready', fields: inspection() },
      sections: [],
      readyAt: istDay(now - DAY),
      readyPhotoUrls: [photoUrl(`demo-${IDS.isoReady}-ready-1`), photoUrl(`demo-${IDS.isoReady}-ready-2`)],
      currentSite: null,
      gateIn: imsAdded(now - 3 * DAY),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.dryDone,
      typeCode: 'Dry',
      size: '20 Feet',
      color: 'Red',
      priority: false,
      registeredAt: iso(now - 3 * DAY),
      survey: { performedAt: iso(now - 3 * DAY + 2 * HOUR), outcome: 'needs-work', fields: inspection({ Contamination: 'Dusty floor' }) },
      sections: [
        {
          kind: 'painting',
          tasks: [
            task('tape_display', 'Tape display + gasket', { workerId: 'w-sunil', estHrs: 0, ownerType: 'painter_helper', ...done(35, DAY) }),
            task('primer', 'Primer', { workerId: 'w-ramesh', estHrs: 1.5, ...done(80, 20 * HOUR) }),
            task('coat1', '1st coat', { workerId: 'w-ramesh', estHrs: 1.5, ...done(95, 8 * HOUR) }),
            task('coat2', '2nd coat', { workerId: 'w-ramesh', estHrs: 1.5, optional: true, state: 'na', completedAt: iso(now - 7 * HOUR) }),
            task('paint_compressor', 'Paint compressor + display', { workerId: 'w-sunil', estHrs: 0, ownerType: 'painter_helper', ...done(30, 5 * HOUR) }),
          ],
          tntRecords: [{ clockKey: 'paint_work', targetHrs: 10, startedAt: iso(now - 3 * DAY), completedAt: iso(now - 5 * HOUR), elapsedMs: 9 * HOUR }],
        },
        { kind: 'cleaning', tasks: [task('clean', 'Clean container', { workerId: 'w-ganesh', site: 'Washing site', ...done(50, 3 * HOUR) })] },
      ],
      readyAt: null,
      readyPhotoUrls: [],
      currentSite: 'Washing site',
      gateIn: gateEntry('in', now - 3 * DAY, { photos: photos(IDS.dryDone, 'in') }),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.reeferLogo,
      typeCode: 'Reefer',
      size: '20 Feet',
      color: 'White',
      priority: false,
      registeredAt: iso(now - DAY),
      survey: { performedAt: iso(now - 20 * HOUR), outcome: 'needs-work', fields: inspection() },
      sections: [
        {
          kind: 'painting',
          tasks: [
            task('tape_display', 'Tape display + gasket', { estHrs: 0, ownerType: 'painter_helper', tntStartedAt: iso(now - 5 * HOUR) }),
            task('logo', 'Logo (painted)', { estHrs: 0.75, tntStartedAt: iso(now - 5 * HOUR) }),
            task('paint_compressor', 'Paint compressor + display', { estHrs: 0, ownerType: 'painter_helper', tntStartedAt: iso(now - 5 * HOUR) }),
          ],
        },
        {
          kind: 'pti',
          tasks: [
            task('lights', 'Lights', { workerId: 'w-anil', site: 'Light site', ...done(40, 6 * HOUR), tntStartedAt: iso(now - 20 * HOUR) }),
            task('strip_curtain', 'Strip & curtain', { workerId: 'w-anil', site: 'Strip site', scheduledFor: today, tntStartedAt: iso(now - 20 * HOUR) }),
          ],
        },
      ],
      readyAt: null,
      readyPhotoUrls: [],
      currentSite: 'Strip site',
      gateIn: gateEntry('in', now - DAY, { photos: photos(IDS.reeferLogo, 'in') }),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.dryReady,
      typeCode: 'Dry',
      size: '20 Feet',
      color: 'Grey',
      priority: false,
      registeredAt: iso(now - 5 * HOUR),
      survey: { performedAt: iso(now - 5 * HOUR), outcome: 'ready', fields: inspection() },
      sections: [],
      readyAt: null,
      readyPhotoUrls: [],
      currentSite: null,
      gateIn: imsAdded(now - 5 * HOUR),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.cabinRepair,
      typeCode: 'Porta Cabin',
      size: '10 Feet',
      color: 'Beige',
      priority: false,
      registeredAt: iso(now - 2 * DAY),
      survey: {
        performedAt: iso(now - 30 * HOUR),
        outcome: 'needs-work',
        fields: CABIN_FITTING_ITEMS.map((label) =>
          label === 'Fan' ? { label, severity: 'flagged', note: '2/3 available — Damage' } : label === 'Chair' ? { label, severity: 'flagged', note: '5/7 available' } : { label, severity: 'good', note: '' }
        ),
      },
      sections: [
        {
          kind: 'all_rounder',
          tasks: [
            task('repair_fan', 'Repair: Fan', { workerId: 'w-prakash', scheduledFor: today, tntStartedAt: iso(now - 13 * HOUR) }),
            task('repair_chair', 'Repair: Chair', { tntStartedAt: iso(now - 13 * HOUR) }),
          ],
        },
      ],
      readyAt: null,
      readyPhotoUrls: [],
      currentSite: 'Painting site',
      gateIn: gateEntry('in', now - 2 * DAY, { photos: photos(IDS.cabinRepair, 'in') }),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.dryAging,
      typeCode: 'Dry',
      size: '40 Feet',
      color: 'Green',
      priority: false,
      registeredAt: iso(now - 8 * DAY),
      survey: null,
      sections: [],
      readyAt: null,
      readyPhotoUrls: [],
      currentSite: null,
      gateIn: gateEntry('in', now - 8 * DAY, { photos: photos(IDS.dryAging, 'in') }),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.isoClean,
      typeCode: 'ISO Tank',
      size: '20 Feet',
      color: 'White',
      priority: false,
      registeredAt: iso(now - 26 * HOUR),
      survey: { performedAt: iso(now - 25 * HOUR), outcome: 'needs-work', fields: inspection({ Contamination: 'Residue inside the tank' }) },
      sections: [
        {
          kind: 'cleaning',
          tasks: [task('clean', 'Clean container', { workerId: 'w-ganesh', site: 'Washing site', scheduledFor: today, state: 'running', startedAt: now - 12 * 60e3 })],
        },
      ],
      readyAt: null,
      readyPhotoUrls: [],
      currentSite: 'Washing site',
      gateIn: gateEntry('in', now - 26 * HOUR, { photos: photos(IDS.isoClean, 'in') }),
      gateOut: null,
      departedAt: null,
    },
    {
      id: IDS.departedDry,
      typeCode: 'Dry',
      size: '20 Feet',
      color: 'Blue',
      priority: false,
      registeredAt: iso(now - 4 * DAY),
      survey: { performedAt: iso(now - 4 * DAY + HOUR), outcome: 'needs-work', fields: inspection({ 'Right Side': 'Scratched panel' }) },
      sections: [
        {
          kind: 'painting',
          tasks: [
            task('tape_display', 'Tape display + gasket', { workerId: 'w-sunil', estHrs: 0, ownerType: 'painter_helper', ...done(30, 3 * DAY) }),
            task('primer', 'Primer', { workerId: 'w-ramesh', estHrs: 1.5, ...done(75, 3 * DAY) }),
            task('coat1', '1st coat', { workerId: 'w-ramesh', estHrs: 1.5, ...done(90, 2 * DAY) }),
            task('coat2', '2nd coat', { workerId: 'w-ramesh', estHrs: 1.5, optional: true, ...done(80, 2 * DAY) }),
            task('paint_compressor', 'Paint compressor + display', { workerId: 'w-sunil', estHrs: 0, ownerType: 'painter_helper', ...done(25, 2 * DAY) }),
          ],
        },
        { kind: 'all_rounder', tasks: [task('repair_right_side', 'Repair: Right Side', { workerId: 'w-prakash', ...done(120, 3 * DAY) })] },
      ],
      readyAt: istDay(now - DAY),
      readyPhotoUrls: [photoUrl(`demo-${IDS.departedDry}-ready-1`)],
      currentSite: 'Painting site',
      gateIn: gateEntry('in', now - 4 * DAY, { photos: photos(IDS.departedDry, 'in') }),
      gateOut: gateEntry('out', now - 3 * HOUR, { photos: photos(IDS.departedDry, 'out'), orderType: 'Sale', omsTransactionType: 'Sale' }),
      departedAt: iso(now - 3 * HOUR),
    },
    {
      id: IDS.departedReefer,
      typeCode: 'Reefer',
      size: '40 Feet',
      color: 'White',
      priority: false,
      registeredAt: iso(now - 6 * DAY),
      survey: { performedAt: iso(now - 6 * DAY), outcome: 'ready', fields: inspection() },
      sections: [],
      readyAt: istDay(now - 6 * DAY),
      readyPhotoUrls: [],
      currentSite: null,
      gateIn: imsAdded(now - 6 * DAY),
      gateOut: gateEntry('out', now - 3 * DAY, { photos: photos(IDS.departedReefer, 'out'), orderNumber: 'OR698', orderType: 'Lease', omsTransactionType: 'Lease', customerName: 'Arctic Cold Chain LLP' }),
      departedAt: iso(now - 3 * DAY),
    },
  ];

  const drafts = [
    {
      id: 'draft-demo-1',
      savedAt: iso(now - 40 * 60e3),
      data: {
        id: IDS.imsDry1,
        typeCode: 'Dry',
        size: '20 Feet',
        color: 'Grey',
        customColor: '',
        priority: false,
        loggedBy: DEMO_USER.email,
        indentRef: 'IND-2412-044',
        customerName: '',
        location: 'JNPT, Nhava Sheva',
        transporterName: '',
        transporterNumber: '',
        vehicleNumber: '',
        remarks: '',
      },
    },
    {
      // A survey started on the aging container and not confirmed yet.
      id: IDS.dryAging,
      savedAt: iso(now - 2 * HOUR),
      data: {
        step: 'assessment',
        paintingRequired: true,
        logoChoice: 'na',
        needsPti: false,
        repairRequired: false,
        repairFields: [],
        cabinAvailable: {},
        cabinCondition: {},
        cabinExpectedQty: {},
        machineIssueFound: false,
        machineRepairNote: '',
        cleaningRequired: false,
        remarks: '',
        sections: { painting: false, pti: false, cleaning: false, all_rounder: false, sailing: false, washing: false, painting_placement: false },
      },
    },
  ];

  const ims = (containerId, type, size, extra = {}) => ({
    containerId,
    imsType: type.raw,
    imsSize: size.raw,
    depot: 'Crystal Yard New',
    status: 'STOCK',
    grade: 'A',
    location: 'JNPT',
    yom: '2019',
    reeferUnit: '',
    suggestedTypeCode: type.mapped,
    suggestedSize: size.mapped,
    ...extra,
  });
  const T = {
    dry: { raw: 'Dry', mapped: 'Dry' },
    reefer: { raw: 'Reefer', mapped: 'Reefer' },
    iso: { raw: 'ISO Tank', mapped: 'ISO Tank' },
    cabin: { raw: 'CCCS', mapped: 'Porta Cabin' },
    machine: { raw: 'MACHINE', mapped: null },
  };
  const S = {
    ft10: { raw: '10FT', mapped: '10 Feet' },
    ft20: { raw: '20FT', mapped: '20 Feet' },
    ft40: { raw: '40HC', mapped: '40 Feet' },
    t11: { raw: 'T11', mapped: null },
    na: { raw: 'NA', mapped: null },
  };

  const imsStock = [
    ims(IDS.imsDry1, T.dry, S.ft20, { grade: 'A', location: 'Row 4', yom: '2019' }),
    ims(IDS.imsDry2, T.dry, S.ft40, { grade: 'B', location: 'Row 7', yom: '2016' }),
    ims(IDS.dryReady, T.dry, S.ft20, { grade: 'A', location: 'Row 2', yom: '2021' }),
    ims(IDS.imsReefer1, T.reefer, S.ft40, { grade: 'A', location: 'Reefer bay', yom: '2020', reeferUnit: 'Carrier PrimeLINE' }),
    ims(IDS.imsReefer2, T.reefer, S.ft20, { grade: 'B', location: 'Reefer bay', yom: '2017', reeferUnit: 'Thermo King Magnum+' }),
    ims(IDS.imsIso1, T.iso, S.t11, { grade: 'A', location: 'Tank row', yom: '2018' }),
    ims(IDS.imsIso2, T.iso, S.t11, { grade: 'A', location: 'Tank row', yom: '2018' }),
    ims(IDS.isoReady, T.iso, S.t11, { grade: 'A', location: 'Tank row', yom: '2015' }),
    ims(IDS.imsCabin1, T.cabin, S.ft20, { grade: 'A', location: 'Cabin yard', yom: '2022' }),
    ims(IDS.imsCabin2, T.cabin, S.ft10, { grade: 'B', location: 'Cabin yard', yom: '2020' }),
    ims(IDS.imsMachine, T.machine, S.na, { grade: '', location: 'Workshop', yom: '' }),
    ims(IDS.newArrival, T.dry, S.ft20, { grade: 'A', location: 'Gate lane', yom: '2023' }),
  ];

  const hydraMovements = [
    ['Unloading', 'IN', IDS.main, 'Dry', '20 Feet', 2 * DAY, true],
    ['Loading', 'OUT', IDS.departedDry, 'Dry', '20 Feet', 3 * HOUR, true],
    ['Shifting', null, IDS.reefer, 'Reefer', '40 Feet', 5 * HOUR, false],
    ['Unloading', 'IN', IDS.dryNew, 'Dry', '40 Feet', 50 * 60e3, false],
    ['Unloading', 'IN', IDS.cabinNew, 'Porta Cabin', '20 Feet', 3 * HOUR, true],
    ['Shifting', null, IDS.isoClean, 'ISO Tank', '20 Feet', 20 * HOUR, false],
    ['Loading', 'OUT', IDS.departedReefer, 'Reefer', '40 Feet', 3 * DAY, true],
    ['Unloading', 'IN', IDS.reeferLogo, 'Reefer', '20 Feet', DAY, false],
  ].map(([movementType, direction, containerNo, type, size, agoMs, hasFile], i) => ({
    id: `hm-${i + 1}`,
    movementDate: istDay(now - agoMs),
    containerNo,
    type,
    size,
    movementType,
    direction,
    fileId: hasFile ? `demo-hydra-${i + 1}` : null,
    fileUrl: hasFile ? photoUrl(`demo-hydra-${i + 1}`) : null,
    loggedBy: DEMO_USER.email,
    createdAt: iso(now - agoMs),
  }));

  const users = [
    DEMO_USER,
    { id: 'u-gate-desk', email: 'gate.desk@crystalpms.com', name: 'Gate Desk', role: 'supervisor', workerId: null, allowedScreens: ['live', 'yard', 'ims-stock'], active: true },
    { id: 'u-w-imran', email: 'imran.s@crystalpms.com', name: 'Imran Shaikh', role: 'technician', workerId: 'w-imran', allowedScreens: ['live'], active: true },
    { id: 'u-w-ramesh', email: 'ramesh.p@crystalpms.com', name: 'Ramesh Patil', role: 'technician', workerId: 'w-ramesh', allowedScreens: ['live', 'workers'], active: true },
    { id: 'u-accounts', email: 'accounts@crystalpms.com', name: 'Accounts Team', role: 'viewer', workerId: null, allowedScreens: ['dashboards'], active: true },
    { id: 'u-w-sunil', email: 'sunil.g@crystalpms.com', name: 'Sunil Gaikwad', role: 'viewer', workerId: 'w-sunil', allowedScreens: ['live'], active: false },
  ].map((u) => ({ active: true, ...u }));

  const omsOrders = [
    { ref: 'OR712', status: 'active', transactionType: 'Sale', orderType: 'Sale', product: 'ISO Tank', stage: 'Dispatch', quantity: 2, deliveredQty: 1, containers: [IDS.isoReady, IDS.imsIso1] },
    { ref: 'OR709', status: 'active', transactionType: 'Lease', orderType: 'Lease', product: 'Reefer', stage: 'Container prep', quantity: 3, deliveredQty: 0, containers: [IDS.imsReefer1] },
    { ref: 'OR701', status: 'active', transactionType: 'Tender', orderType: 'Sale', product: 'Dry', stage: 'Dispatch', quantity: 5, deliveredQty: 2, containers: [] },
  ];

  return { now, today, workers, containers, drafts, imsStock, hydraMovements, users, omsOrders };
}
