// Captures the System Guide's screenshots from the real, built app — against
// fictional demo data only. Every /api request is answered inside the
// browser by the mock below, so nothing reaches a real server or database.
//
// Writes apps/web/public/guide-shots/<id>.png and the manifest the guide
// reads (apps/web/src/screens/v2/guide/shots.generated.ts): each shot's size plus where
// every numbered pin sits, measured from the live DOM — so re-running this
// after a UI change re-measures the pins too.
//
//   npm run guide:shots              (builds the web app first)
//   node tools/guide-shots/capture.mjs tasks gate-in   (just these scenarios)

/* global document, HTMLElement, localStorage -- used only inside callbacks that run in the browser page */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { buildDemo, DEMO_USER, IDS, photoUrl } from './demo-data.mjs';
import { DEMO_PHOTO_NAMES, demoPhotoSvg } from './demo-photos.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WEB = path.join(ROOT, 'apps/web');
const OUT_DIR = path.join(WEB, 'public/guide-shots');
const MANIFEST = path.join(WEB, 'src/screens/v2/guide/shots.generated.ts');
const ONLY = new Set(process.argv.slice(2));

const demo = buildDemo();
let uploadCount = 0;

/* ------------------------------------------------------------------ mock API */

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

function handleApi(route) {
  const req = route.request();
  const url = new URL(req.url());
  const p = url.pathname;
  const m = req.method();

  if (p === '/api/auth/me') return json(route, { user: DEMO_USER });
  if (p === '/api/auth/logout') return json(route, { ok: true });
  if (p === '/api/v2/workers' && m === 'GET') return json(route, { workers: demo.workers });
  if (p === '/api/v2/containers' && m === 'GET') return json(route, { containers: demo.containers });
  if (p === '/api/v2/drafts' && m === 'GET') return json(route, { drafts: demo.drafts });
  if (p === '/api/v2/power-status' && m === 'GET') return json(route, { isDown: false, changedAt: new Date(demo.now - 5 * 864e5).toISOString() });
  if (p === '/api/v2/legacy-sync/catch-up') return json(route, { enabled: false });
  if (p === '/api/v2/ims-stock') return json(route, { items: demo.imsStock });
  if (p === '/api/v2/ims-lookup') {
    const id = (url.searchParams.get('containerId') ?? '').toUpperCase().replace(/\s+/g, '');
    return json(route, { matches: demo.imsStock.filter((i) => i.containerId === id), elsewhere: [] });
  }
  if (p === '/api/v2/oms/orders') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase().replace(/[^0-9a-z]/g, '');
    const containerId = url.searchParams.get('containerId') ?? '';
    return json(route, {
      enabled: true,
      available: true,
      orders: q ? demo.omsOrders.filter((o) => o.ref.toLowerCase().includes(q.replace(/^or/, ''))) : [],
      forContainer: containerId ? demo.omsOrders.filter((o) => o.containers.includes(containerId)) : [],
    });
  }
  if (p === '/api/v2/gate-check') return json(route, { enabled: false, allowed: true, reason: null, warnings: [] });
  if (p === '/api/v2/users' && m === 'GET') return json(route, { users: demo.users });
  if (p === '/api/v2/hydra' && m === 'GET') return json(route, { movements: demo.hydraMovements });
  if (p === '/api/v2/uploads' && m === 'POST') {
    uploadCount += 1;
    const id = `demo-upload-${uploadCount}`;
    return json(route, { id, url: photoUrl(id) });
  }
  if (p.startsWith('/api/v2/photos/')) {
    if (m === 'DELETE') return route.fulfill({ status: 204 });
    const id = decodeURIComponent(p.slice('/api/v2/photos/'.length));
    return route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      headers: { 'x-file-name': encodeURIComponent(DEMO_PHOTO_NAMES[id.length % DEMO_PHOTO_NAMES.length]) },
      body: demoPhotoSvg(id),
    });
  }
  console.warn(`  ! unmocked ${m} ${p}`);
  return json(route, { error: 'not_mocked', message: 'Not available in the demo.' }, 404);
}

/* ------------------------------------------------------------------ helpers */

/** The previous run's shots, so capturing only some scenarios keeps the rest. */
async function readManifest() {
  const text = await fs.readFile(MANIFEST, 'utf8').catch(() => '');
  const start = text.indexOf('{', text.indexOf('GUIDE_SHOTS'));
  return start === -1 ? {} : JSON.parse(text.slice(start, text.lastIndexOf('}') + 1));
}

const manifest = await readManifest();

function demoFile(name, id) {
  return { name, mimeType: 'image/svg+xml', buffer: Buffer.from(demoPhotoSvg(id)) };
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

/** A side-anchored pin sits just outside the element, so it doesn't cover
 * the field's own text. */
const OUTSIDE = 10;

/** Where on an element's box a pin sits: a corner, an edge midpoint, or the centre. */
function anchorPoint(box, anchor) {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  switch (anchor) {
    case 'tr': return [box.x + box.width, box.y];
    case 'l': return [box.x - OUTSIDE, cy];
    case 'r': return [box.x + box.width + OUTSIDE, cy];
    case 't': return [cx, box.y];
    case 'b': return [cx, box.y + box.height];
    case 'c': return [cx, cy];
    case 'bl': return [box.x, box.y + box.height];
    default: return [box.x, box.y];
  }
}

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  // A dialog auto-focuses its first button; the focus ring isn't part of
  // what the guide is pointing at.
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.waitForTimeout(350);
}

/** Saves one screenshot (an element, a clip, or the viewport) and measures
 * each pin's position on it as a percentage of the image. */
async function capture(id, page, { target, clip, pad = 0, pins = {} }) {
  let region;
  if (target) region = await target.boundingBox();
  else if (clip) region = clip;
  else region = { x: 0, y: 0, ...page.viewportSize() };
  if (!region) throw new Error(`${id}: capture target is not visible`);
  const vp = page.viewportSize();
  region = {
    x: Math.max(0, Math.floor(region.x - pad)),
    y: Math.max(0, Math.floor(region.y - pad)),
    width: Math.ceil(region.width + pad * 2),
    height: Math.ceil(region.height + pad * 2),
  };
  region.width = Math.min(region.width, vp.width - region.x);
  region.height = Math.min(region.height, vp.height - region.y);

  await page.screenshot({ path: path.join(OUT_DIR, `${id}.png`), clip: region, animations: 'disabled', caret: 'hide' });

  const out = {};
  for (const [key, spec] of Object.entries(pins)) {
    const { locator, anchor = 'tl' } = typeof spec.boundingBox === 'function' ? { locator: spec } : spec;
    const box = await locator.boundingBox().catch(() => null);
    if (!box) {
      console.warn(`  ! ${id}: pin "${key}" not found`);
      continue;
    }
    const [px, py] = anchorPoint(box, anchor);
    out[key] = {
      x: Math.round(clamp(((px - region.x) / region.width) * 100, 1.5, 98.5) * 10) / 10,
      y: Math.round(clamp(((py - region.y) / region.height) * 100, 1.5, 98.5) * 10) / 10,
    };
  }
  manifest[id] = { src: `/guide-shots/${id}.png`, w: region.width, h: region.height, pins: out };
  console.log(`  ✓ ${id} (${region.width}×${region.height}, ${Object.keys(out).length} pins)`);
}

/* ------------------------------------------------------------------ browser */

await fs.mkdir(OUT_DIR, { recursive: true });
await fs.mkdir(path.dirname(MANIFEST), { recursive: true });

const server = await preview({
  root: WEB,
  configFile: path.join(WEB, 'vite.config.ts'),
  preview: { port: 4179, strictPort: false, open: false },
  logLevel: 'warn',
});
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch();

async function openPage({ signedIn = true, width = 1440, height = 900 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1.5,
    reducedMotion: 'reduce',
    colorScheme: 'light',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  });
  await context.addInitScript((isSignedIn) => {
    try {
      localStorage.setItem('pms-theme', 'light');
      if (isSignedIn) localStorage.setItem('pms-token', 'demo-token');
      else localStorage.removeItem('pms-token');
    } catch {
      /* storage blocked — the app falls back to memory */
    }
  }, signedIn);
  await context.route('**/api/**', handleApi);
  const page = await context.newPage();
  page.on('pageerror', (err) => console.warn(`  ! page error: ${err.message}`));
  return page;
}

async function goto(page, route, waitText) {
  await page.goto(`${base}${route}`);
  if (waitText) await page.getByText(waitText).first().waitFor();
  await settle(page);
}

const lastModal = (page) => page.locator('.modal').last();

/* ------------------------------------------------------------------ shots */

const SHOTS = {
  async 'getting-around'() {
    const page = await openPage();
    await goto(page, '/yard', 'Total containers');
    const bar = page.locator('header.appbar');
    await page.locator('aside.side.rail').hover();
    await page.waitForTimeout(300);
    await capture('getting-around', page, {
      pins: {
        nav: { locator: page.locator('aside.side.rail a.navitem').first(), anchor: 'r' },
        guide: { locator: page.locator('aside.side.rail a.navitem', { hasText: 'System Guide' }), anchor: 'r' },
        search: bar.getByRole('button', { name: /Search/ }),
        ims: bar.getByRole('button', { name: 'IMS Stock' }),
        power: bar.getByRole('button', { name: /power/i }),
        theme: bar.getByRole('button', { name: /theme/ }),
        account: bar.getByRole('button', { name: 'Account' }),
        drafts: bar.getByRole('button', { name: /Drafts/ }),
        newContainer: bar.getByRole('button', { name: 'New container' }),
        pageGuide: { locator: page.locator('.pagehead').getByRole('button', { name: 'Guide' }), anchor: 'r' },
      },
    });
    await page.context().close();
  },

  async login() {
    const page = await openPage({ signedIn: false });
    await goto(page, '/', 'Use your depot account.');
    await page.locator('input[name=password]').fill('demo-password');
    // A full address, so the domain suggestions (described in the text)
    // aren't covering the password field and Sign in button.
    await page.getByLabel('Email').fill('ravi@crystalgroup.in');
    await settle(page);
    // Just the form — the rest of the sign-in page is a large brand panel.
    await capture('login', page, {
      target: page.locator('.loginpage-form-inner'),
      pad: 28,
      pins: {
        email: { locator: page.getByLabel('Email'), anchor: 'l' },
        password: { locator: page.locator('input[name=password]'), anchor: 'l' },
        eye: { locator: page.getByRole('button', { name: 'Show password' }), anchor: 'r' },
        signIn: { locator: page.getByRole('button', { name: 'Sign in' }), anchor: 'l' },
      },
    });
    await page.context().close();
  },

  async palette() {
    const page = await openPage();
    await goto(page, '/yard', 'Total containers');
    await page.keyboard.press('Control+k');
    await page.locator('.cmdk input').waitFor();
    await page.keyboard.type('DEMU');
    await settle(page);
    const box = page.locator('.cmdk');
    await capture('palette', page, {
      target: box,
      pad: 16,
      pins: {
        input: { locator: page.locator('.cmdk input'), anchor: 'l' },
        container: { locator: page.locator('.cmdk-item').first(), anchor: 'l' },
        keys: { locator: page.locator('.cmdk-foot'), anchor: 'l' },
      },
    });
    await page.context().close();
  },

  async 'yard-board'() {
    const page = await openPage({ height: 1000 });
    await goto(page, '/yard', 'Total containers');
    await capture('yard-board', page, {
      pins: {
        types: page.locator('.yardtype-row .card').nth(1),
        status: page.getByRole('button', { name: /^Awaiting survey/ }),
        addIms: page.getByRole('button', { name: 'Add from IMS' }),
        display: page.getByRole('group', { name: 'Display as' }),
        filters: { locator: page.getByPlaceholder('Search container number…'), anchor: 'l' },
        card: page.locator('button.card.hoverable').first(),
        drafted: page.getByText('Survey drafted').first(),
        aging: page.getByText('8d awaiting survey').first(),
      },
    });
    await page.context().close();
  },

  async 'gate-in'() {
    const page = await openPage({ height: 1900 });
    await goto(page, '/yard', 'Total containers');
    await page.getByRole('button', { name: 'New container' }).click();
    const modal = lastModal(page);
    await modal.getByText('New arrival — gate in').waitFor();
    await modal.getByLabel('Container / tank ID').fill(IDS.newArrival);
    await modal.getByRole('button', { name: 'Check IMS' }).click();
    await modal.getByText('Matched in IMS').waitFor();
    await modal.getByLabel('Paint colour').selectOption('Blue');
    await modal.getByLabel('Indent Reference').fill('IND-2412-031');
    await modal.getByLabel('Customer Name').fill('Meridian Foods Pvt Ltd');
    await modal.getByLabel('Location').fill('JNPT, Nhava Sheva');
    await modal.getByLabel('Transporter Name').fill('Coastal Roadways');
    await modal.getByLabel('Transporter Number').fill('98200 12345');
    await modal.getByLabel('Vehicle Number').fill('MH 43 DM 2024');
    await modal.getByLabel('Remarks').fill('Minor dent on the left panel.');
    const slots = ['leftSide', 'rightSide', 'backView', 'insideFront'];
    for (let i = 0; i < slots.length; i++) {
      await modal.locator('.photo-tile').nth(i).locator('input[type=file]').nth(1).setInputFiles(demoFile(`IMG_20${41 + i}.svg`, `demo-${IDS.newArrival}-in-${slots[i]}`));
    }
    await modal.locator('.photo-tile img').nth(3).waitFor();
    await settle(page);

    const box = await modal.boundingBox();
    const split = (await modal.getByText('Inspection Photos').boundingBox()).y - 14;
    await capture('gate-in-form', page, {
      clip: { x: box.x, y: box.y, width: box.width, height: split - box.y },
      pins: {
        id: { locator: modal.getByLabel('Container / tank ID'), anchor: 'l' },
        ims: { locator: modal.getByText('Matched in IMS'), anchor: 'l' },
        type: { locator: modal.getByLabel('Type / product code'), anchor: 'l' },
        fastTrack: { locator: modal.locator('.chkrow', { hasText: 'Fast-track this container' }), anchor: 'l' },
        email: { locator: modal.getByLabel('Email / Name'), anchor: 'l' },
        transport: { locator: modal.getByLabel('Location'), anchor: 'l' },
        vehicle: { locator: modal.getByLabel('Vehicle Number'), anchor: 'l' },
        lr: { locator: modal.getByLabel('LR Copy'), anchor: 'l' },
        guide: { locator: modal.locator('.modal-head').getByRole('button', { name: 'Guide' }), anchor: 'l' },
      },
    });
    await capture('gate-in-photos', page, {
      clip: { x: box.x, y: split, width: box.width, height: box.y + box.height - split },
      pins: {
        filled: modal.locator('.photo-tile').nth(0),
        empty: modal.locator('.photo-tile').nth(4),
        additional: modal.locator('.photo-tile', { hasText: 'Additional Photos' }),
        draft: { locator: modal.getByRole('button', { name: 'Save as draft' }), anchor: 'l' },
        confirm: { locator: modal.getByRole('button', { name: /Confirm & gate in/ }), anchor: 'l' },
      },
    });
    await page.context().close();
  },

  async 'ims-add'() {
    const page = await openPage({ height: 1000 });
    await goto(page, '/yard', 'Total containers');
    await page.getByRole('button', { name: 'Add from IMS' }).click();
    const modal = lastModal(page);
    await modal.getByRole('button', { name: 'Add to yard' }).first().waitFor();
    await settle(page);
    await capture('ims-add', page, {
      target: modal,
      pins: {
        search: { locator: modal.getByPlaceholder('Search container number…'), anchor: 'l' },
        type: modal.getByRole('button', { name: 'ISO Tank' }).first(),
        size: modal.getByRole('button', { name: '20 Feet' }).first(),
        add: { locator: modal.getByRole('button', { name: 'Add to yard' }).first(), anchor: 'l' },
        already: { locator: modal.getByRole('button', { name: 'Already in yard' }).first(), anchor: 'l' },
      },
    });
    await page.context().close();
  },

  async survey() {
    const page = await openPage({ height: 1900 });
    await goto(page, `/yard?container=${IDS.dryNew}`, 'Awaiting survey');
    const drawer = lastModal(page);
    await capture('survey-start', page, {
      target: drawer,
      pins: {
        run: { locator: drawer.getByRole('button', { name: 'Run survey' }), anchor: 'l' },
        waiting: { locator: drawer.locator('.empty'), anchor: 't' },
        photos: { locator: drawer.getByRole('button', { name: 'Photos' }), anchor: 'l' },
      },
    });

    await drawer.getByRole('button', { name: 'Run survey' }).click();
    const survey = lastModal(page);
    await survey.getByText('Painting required?').waitFor();
    await survey.getByLabel('Painting required?').selectOption('Yes');
    await survey.getByLabel('Logo').selectOption('readymade');
    await survey.getByLabel('Repair required?').selectOption('Yes');
    const left = survey.locator('.checklist-grid > div', { hasText: 'Left Side' });
    await left.getByRole('button', { name: 'Damage' }).click();
    await left.getByPlaceholder('What needs to be repaired?').fill('Dent near the bottom rail');
    const floor = survey.locator('.checklist-grid > div', { hasText: 'Floor (Inside)' });
    await floor.getByRole('button', { name: 'Damage' }).click();
    await floor.getByPlaceholder('What needs to be repaired?').fill('Two floor boards cracked');
    await survey.getByLabel('Cleaning required?').selectOption('Yes');
    await survey.getByLabel('Remarks').fill('Customer asked for a blue finish.');
    await settle(page);
    await capture('survey-form', page, {
      target: survey,
      pins: {
        paint: { locator: survey.getByLabel('Painting required?'), anchor: 'l' },
        logo: { locator: survey.getByLabel('Logo'), anchor: 'l' },
        repair: { locator: survey.getByLabel('Repair required?'), anchor: 'l' },
        damage: { locator: left.getByRole('button', { name: 'Damage' }), anchor: 'r' },
        cleaning: { locator: survey.getByLabel('Cleaning required?'), anchor: 'l' },
        pti: { locator: survey.getByLabel('Needs a yard PTI check?'), anchor: 'l' },
        run: { locator: survey.locator('.modal-foot').getByRole('button', { name: 'Run survey' }), anchor: 'l' },
      },
    });

    await survey.locator('.modal-foot').getByRole('button', { name: 'Run survey' }).click();
    await survey.getByRole('button', { name: 'Confirm' }).waitFor();
    await settle(page);
    await capture('survey-result', page, {
      target: survey,
      pins: {
        flagged: { locator: survey.locator('.chkrow').first(), anchor: 'l' },
        repair: { locator: survey.locator('.chkrow', { hasText: 'Repairment' }), anchor: 'l' },
        back: { locator: survey.getByRole('button', { name: 'Back' }), anchor: 'l' },
        confirm: { locator: survey.getByRole('button', { name: 'Confirm' }), anchor: 'l' },
      },
    });
    await page.context().close();
  },

  async 'survey-cabin'() {
    const page = await openPage({ height: 1900 });
    await goto(page, `/yard?container=${IDS.cabinNew}`, 'Awaiting survey');
    await lastModal(page).getByRole('button', { name: 'Run survey' }).click();
    const survey = lastModal(page);
    await survey.getByText('Site Cabin Fittings').waitFor();
    const row = (item) => survey.locator('table.dt tbody tr').filter({ has: page.locator('td', { hasText: new RegExp(`^${item}$`) }) });
    const fill = async (item, available, condition) => {
      await row(item).locator('input').nth(1).fill(String(available));
      if (condition) await row(item).locator('select').selectOption(condition);
    };
    await fill('Fan', 2, 'damage');
    await fill('LED', 3, 'good');
    await fill('5 Amp Switch', 2);
    await fill('Window', 2);
    await fill('15A Switch', 1);
    // The table scrolls inside itself; typing moved it — back to the top rows.
    await survey.locator('.tablescroll').evaluate((el) => {
      el.scrollTop = 0;
    });
    await settle(page);
    const top = await survey.getByText('Site Cabin Fittings').boundingBox();
    const table = await survey.locator('.tablewrap').boundingBox();
    const box = await survey.boundingBox();
    await capture('survey-cabin', page, {
      clip: { x: box.x, y: top.y - 12, width: box.width, height: table.y + table.height - top.y + 28 },
      pins: {
        qty: { locator: row('Fan').locator('input').nth(0), anchor: 'l' },
        available: { locator: row('Fan').locator('input').nth(1), anchor: 'l' },
        condition: { locator: row('Fan').locator('select'), anchor: 'l' },
        missing: { locator: row('LED').locator('select'), anchor: 'l' },
      },
    });
    await page.context().close();
  },

  async tasks() {
    const page = await openPage({ height: 1000 });
    await goto(page, `/yard?container=${IDS.main}`, 'Tape display + gasket');
    const drawer = lastModal(page);
    await capture('container-tasks', page, {
      target: drawer,
      pins: {
        header: { locator: drawer.getByRole('button', { name: 'Photos' }), anchor: 'l' },
        rail: { locator: drawer.locator('.stagerail-item').first(), anchor: 'l' },
        stage: { locator: drawer.getByRole('button', { name: 'Washing' }), anchor: 'l' },
        tat: { locator: drawer.getByText(/^Paint work/).first(), anchor: 'l' },
        stop: { locator: drawer.getByRole('button', { name: 'Stop' }).first(), anchor: 'r' },
        start: { locator: drawer.getByRole('button', { name: 'Start' }).first(), anchor: 'r' },
        na: { locator: drawer.getByRole('button', { name: 'N/A' }).first(), anchor: 'l' },
        assign: { locator: drawer.getByRole('button', { name: 'Assign' }).first(), anchor: 'r' },
        ready: { locator: drawer.getByRole('button', { name: 'Mark ready to move' }), anchor: 'l' },
      },
    });

    // Measured before opening: an open menu hides everything behind it from
    // role queries.
    const a = await drawer.getByRole('button', { name: 'Assign' }).first().boundingBox();
    await drawer.getByRole('button', { name: 'Assign' }).first().click();
    const menu = page.locator('.dd-menu');
    await menu.waitFor();
    await settle(page);
    const b = await menu.boundingBox();
    const x = Math.min(a.x, b.x) - 24;
    const y = Math.min(a.y, b.y) - 24;
    await capture('assign-menu', page, {
      clip: { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x + 24, height: Math.max(a.y + a.height, b.y + b.height) - y + 24 },
      pins: {
        busy: { locator: menu.locator('.dd-item', { hasText: 'busy on' }).first(), anchor: 'r' },
        free: { locator: menu.locator('.dd-item').filter({ hasNotText: '—' }).first(), anchor: 'r' },
      },
    });
    await page.context().close();
  },

  async 'assign-work'() {
    const page = await openPage({ height: 1400 });
    await goto(page, '/workers', 'Ramesh Patil');
    const card = page.locator('.card', { hasText: 'Ramesh Patil' });
    await card.getByRole('button', { name: 'Assign work' }).click();
    const modal = lastModal(page);
    await modal.getByText('Work to give them').waitFor();
    await modal.locator('select').nth(1).selectOption(IDS.main);
    await modal.getByText('Logo (ready-made)').waitFor();
    await modal.locator('div.cluster', { hasText: 'Logo (ready-made)' }).getByRole('button', { name: 'Add' }).click();
    await settle(page);
    await capture('assign-work', page, {
      target: modal,
      pins: {
        date: { locator: modal.getByRole('button', { name: 'Today' }), anchor: 'l' },
        already: { locator: modal.getByRole('button', { name: 'Remove' }).first(), anchor: 'r' },
        section: { locator: modal.locator('select').nth(0), anchor: 'l' },
        container: { locator: modal.locator('select').nth(1), anchor: 'l' },
        add: { locator: modal.getByRole('button', { name: 'Add', exact: true }).first(), anchor: 'r' },
        preset: { locator: modal.getByRole('button', { name: 'Sticker removing' }), anchor: 'l' },
        picked: { locator: modal.getByText(/^Selected to assign/), anchor: 'l' },
        assign: { locator: modal.getByRole('button', { name: /^Assign \d+ task/ }), anchor: 'l' },
      },
    });
    await page.context().close();
  },

  async ready() {
    const page = await openPage({ height: 1000 });
    await goto(page, `/yard?container=${IDS.dryDone}`, 'Tape display + gasket');
    const drawer = lastModal(page);
    await drawer.locator('.modal-foot input[type=file][multiple]').setInputFiles(demoFile('IMG_2061.svg', `demo-${IDS.dryDone}-ready-1`));
    await drawer.locator('.modal-foot img.photo-thumb').waitFor();
    await settle(page);
    await capture('ready', page, {
      target: drawer,
      pins: {
        rail: { locator: drawer.locator('.stagerail-item').first(), anchor: 'l' },
        camera: { locator: drawer.locator('.modal-foot label', { hasText: 'Camera' }), anchor: 'l' },
        gallery: { locator: drawer.locator('.modal-foot label', { hasText: 'Gallery' }), anchor: 'b' },
        photo: { locator: drawer.locator('.modal-foot img.photo-thumb').first(), anchor: 'tl' },
        mark: { locator: drawer.getByRole('button', { name: 'Mark ready to move' }), anchor: 'r' },
      },
    });
    await page.context().close();
  },

  async 'gate-out'() {
    const page = await openPage({ height: 1900 });
    await goto(page, `/yard?container=${IDS.isoReady}`, 'No issues found');
    const drawer = lastModal(page);
    await capture('gate-out-start', page, {
      target: drawer,
      pins: {
        pill: { locator: drawer.locator('.modal-foot .pill'), anchor: 'l' },
        gateOut: { locator: drawer.getByRole('button', { name: 'Gate out' }), anchor: 't' },
        report: { locator: drawer.getByRole('button', { name: 'Get report' }), anchor: 'r' },
      },
    });

    await drawer.getByRole('button', { name: 'Gate out' }).click();
    const form = lastModal(page);
    await form.getByText(/^Open OMS orders listing/).waitFor();
    await form.getByRole('button', { name: /^OR712/ }).click();
    await form.getByText('Order OR712 found in OMS.').waitFor();
    await form.getByLabel('Customer Name').fill('Meridian Foods Pvt Ltd');
    await form.getByLabel('Location').fill('Taloja MIDC');
    await form.getByLabel('Transporter Name').fill('Coastal Roadways');
    await form.getByLabel('Transporter Number').fill('98200 12345');
    await form.getByLabel('Vehicle Number').fill('MH 46 TK 7781');
    const slots = ['leftSide', 'rightSide', 'backView'];
    for (let i = 0; i < slots.length; i++) {
      await form.locator('.photo-tile').nth(i).locator('input[type=file]').nth(1).setInputFiles(demoFile(`IMG_21${10 + i}.svg`, `demo-${IDS.isoReady}-out-${slots[i]}`));
    }
    await form.locator('.photo-tile img').nth(2).waitFor();
    await settle(page);
    const box = await form.boundingBox();
    const split = (await form.getByText('Inspection Photos').boundingBox()).y - 14;
    await capture('gate-out-form', page, {
      clip: { x: box.x, y: box.y, width: box.width, height: split - box.y },
      pins: {
        container: { locator: form.getByLabel('Container Number'), anchor: 'l' },
        order: { locator: form.getByLabel('Order Number'), anchor: 'l' },
        oms: { locator: form.getByText('Order OR712 found in OMS.'), anchor: 'l' },
        orderType: { locator: form.getByLabel('Order Type'), anchor: 'l' },
        transport: { locator: form.getByLabel('Location'), anchor: 'l' },
        vehicle: { locator: form.getByLabel('Vehicle Number'), anchor: 'l' },
      },
    });
    await capture('gate-out-photos', page, {
      clip: { x: box.x, y: split, width: box.width, height: box.y + box.height - split },
      pins: {
        photos: form.locator('.photo-tile').nth(0),
        confirm: { locator: form.getByRole('button', { name: /Confirm & gate out/ }), anchor: 'l' },
      },
    });
    await page.context().close();
  },

  async 'live-stage'() {
    const page = await openPage({ height: 1300 });
    await goto(page, '/live', 'Containers at JNPT, by category');
    await page.getByRole('button', { name: 'Start' }).first().waitFor();
    await settle(page);
    await capture('live-stage', page, {
      pins: {
        jnpt: { locator: page.locator('.jnptgrid tbody tr').first(), anchor: 'l' },
        view: page.getByRole('group', { name: 'Live view' }),
        search: { locator: page.getByPlaceholder('Search container number…'), anchor: 'l' },
        addIms: page.getByRole('button', { name: 'Add from IMS' }),
        product: page.getByRole('group', { name: 'Product' }),
        stage: page.getByRole('group', { name: 'Stage' }),
        legend: page.getByRole('note', { name: 'Progress colour key' }),
        start: { locator: page.getByRole('button', { name: 'Start' }).first(), anchor: 'r' },
        stop: { locator: page.getByRole('button', { name: 'Stop' }).first(), anchor: 'r' },
      },
    });

    await page.getByRole('group', { name: 'Live view' }).getByRole('button', { name: 'By crew' }).click();
    await page.getByRole('group', { name: 'Display as' }).getByRole('button', { name: 'Cards' }).click();
    await page.getByRole('button', { name: 'Assign work' }).first().waitFor();
    await settle(page);
    await capture('live-crew', page, {
      pins: {
        date: { locator: page.getByText('Roster for'), anchor: 'l' },
        types: page.getByRole('group', { name: 'Worker type' }),
        card: page.locator('.card.hoverable').first(),
        stop: { locator: page.getByRole('button', { name: 'Stop' }).first(), anchor: 'r' },
        assign: { locator: page.getByRole('button', { name: 'Assign work' }).first(), anchor: 'r' },
      },
    });
    await page.context().close();
  },

  async workers() {
    const page = await openPage({ height: 1000 });
    await goto(page, '/workers', 'Ramesh Patil');
    await capture('workers', page, {
      pins: {
        view: page.getByRole('group', { name: 'View' }),
        types: page.getByRole('button', { name: 'All', exact: true }),
        add: page.getByRole('button', { name: 'Add worker' }),
        name: page.locator('.card').first(),
        active: { locator: page.locator('.card .pill', { hasText: 'Active' }).first(), anchor: 'r' },
        today: { locator: page.getByText(/^Today: \d+/).first(), anchor: 'r' },
        assign: { locator: page.getByRole('button', { name: 'Assign work' }).first(), anchor: 'r' },
      },
    });

    await goto(page, '/workers?worker=w-ramesh', 'Hours worked');
    const modal = lastModal(page);
    await capture('worker-detail', page, {
      target: modal,
      pins: {
        assign: { locator: modal.getByRole('button', { name: 'Assign work' }), anchor: 'l' },
        edit: { locator: modal.getByRole('button', { name: 'Edit' }), anchor: 'b' },
        hours: { locator: modal.getByRole('group', { name: 'Hours window' }), anchor: 'tl' },
        available: { locator: modal.locator('.switch'), anchor: 'l' },
        running: { locator: modal.getByText(/^Running now/), anchor: 'l' },
      },
    });
    await page.context().close();
  },

  async dashboards() {
    const page = await openPage({ height: 1400 });
    await goto(page, '/dashboards', 'Containers in the yard');
    await capture('dashboards', page, {
      pins: {
        sync: page.getByRole('button', { name: 'Sync to PMS Sheet' }),
        report: page.getByRole('button', { name: 'Download yard report' }),
        inYard: page.locator('.card', { hasText: 'Containers in the yard' }),
        totals: page.locator('.card', { hasText: 'Total gate in' }),
        power: page.getByRole('button', { name: /Electricity/ }),
        pti: page.locator('.card', { hasText: 'PTI pending' }),
        stages: page.getByRole('heading', { name: 'Containers by stage' }),
        exit: page.getByRole('heading', { name: 'Ready, not yet gated out' }),
        idle: page.getByRole('heading', { name: 'Idle right now' }),
      },
    });
    await page.context().close();
  },

  async hydra() {
    const page = await openPage({ height: 1000 });
    await goto(page, '/hydra', 'Upload Document/Image');
    await page.getByLabel('Container No.').fill(IDS.main);
    await page.getByLabel('Movement Type').selectOption('Unloading');
    await settle(page);
    const toggle = await page.getByRole('group', { name: 'Hydra view' }).boundingBox();
    const card = await page.locator('.card').first().boundingBox();
    await capture('hydra-log', page, {
      clip: { x: card.x - 20, y: toggle.y - 20, width: card.width + 40, height: card.y + card.height - toggle.y + 40 },
      pins: {
        view: page.getByRole('group', { name: 'Hydra view' }),
        container: { locator: page.getByLabel('Container No.'), anchor: 'l' },
        type: { locator: page.locator('.card select').nth(0), anchor: 'l' },
        movement: { locator: page.getByLabel('Movement Type'), anchor: 'l' },
        inout: { locator: page.getByRole('group', { name: 'In or out' }), anchor: 'l' },
        file: { locator: page.getByLabel('Upload Document/Image'), anchor: 'l' },
        submit: { locator: page.getByRole('button', { name: 'Submit' }), anchor: 'l' },
      },
    });

    await page.getByRole('group', { name: 'Hydra view' }).getByRole('button', { name: 'Reports' }).click();
    await page.getByRole('button', { name: 'Export CSV' }).waitFor();
    await page.locator('input[type=month]').fill(demo.today.slice(0, 7));
    await settle(page);
    await capture('hydra-reports', page, {
      pins: {
        month: { locator: page.locator('input[type=month]'), anchor: 'l' },
        csv: { locator: page.getByRole('button', { name: 'Export CSV' }), anchor: 'r' },
        row: { locator: page.locator('.tablewrap tbody tr').first(), anchor: 'l' },
        file: { locator: page.getByRole('link', { name: 'View' }).first(), anchor: 'r' },
      },
    });
    await page.context().close();
  },

  async 'ims-stock'() {
    const page = await openPage({ height: 1100 });
    await goto(page, '/ims-stock', 'Available at Crystal Yard');
    await page.getByRole('group', { name: 'Display as' }).getByRole('button', { name: 'List' }).click();
    await page.getByRole('button', { name: 'Add to yard' }).first().waitFor();
    await settle(page);
    await capture('ims-stock', page, {
      pins: {
        count: page.locator('.card', { hasText: 'Available at Crystal Yard' }),
        display: page.getByRole('group', { name: 'Display as' }),
        search: { locator: page.getByPlaceholder('Search container number…'), anchor: 'l' },
        type: page.getByRole('button', { name: 'Porta Cabin' }),
        size: page.getByRole('button', { name: '40 Feet' }),
        add: { locator: page.getByRole('button', { name: 'Add to yard' }).first(), anchor: 'r' },
        already: { locator: page.getByRole('button', { name: 'Already in yard' }).first(), anchor: 'r' },
      },
    });
    await page.context().close();
  },

  async access() {
    const page = await openPage({ height: 1300 });
    await goto(page, '/access', 'Gate Desk');
    await capture('access', page, {
      pins: {
        newLogin: page.getByRole('button', { name: 'New login' }),
        newWorker: page.getByRole('button', { name: 'New worker with access' }),
        edit: page.getByRole('button', { name: 'Edit access' }).first(),
        deactivate: { locator: page.getByRole('button', { name: 'Deactivate' }).first(), anchor: 't' },
        remove: { locator: page.getByRole('button', { name: 'Remove' }).first(), anchor: 'r' },
        deactivated: { locator: page.locator('.card .pill', { hasText: 'Deactivated' }).first(), anchor: 'l' },
        give: { locator: page.getByRole('button', { name: 'Give access' }).first(), anchor: 'r' },
      },
    });

    await page.getByRole('button', { name: 'Edit access' }).first().click();
    const modal = lastModal(page);
    await modal.getByText('Screens they can reach').waitFor();
    await settle(page);
    await capture('access-edit', page, {
      target: modal,
      pins: {
        role: { locator: modal.getByLabel('Role'), anchor: 'l' },
        password: { locator: modal.getByLabel('Password'), anchor: 'l' },
        screens: { locator: modal.locator('.chkrow').first(), anchor: 'l' },
        save: { locator: modal.getByRole('button', { name: 'Save' }), anchor: 'l' },
      },
    });
    await page.context().close();
  },

  async reports() {
    const page = await openPage({ height: 1400 });
    await goto(page, `/yard?container=${IDS.departedDry}`, 'Departed');
    const drawer = lastModal(page);
    await drawer.getByRole('button', { name: 'Photos' }).click();
    const photos = lastModal(page);
    await photos.locator('img.photo-thumb').nth(8).waitFor();
    await settle(page);
    await capture('photos', page, {
      target: photos,
      pins: {
        gateIn: { locator: photos.getByText('Gate In', { exact: true }), anchor: 'l' },
        gateOut: { locator: photos.getByText('Gate Out', { exact: true }), anchor: 'l' },
        ready: { locator: photos.getByText('Ready to Move', { exact: true }), anchor: 'l' },
      },
    });

    await goto(page, `/containers/${IDS.departedDry}/report`, 'Timeline');
    const col = await page.getByRole('button', { name: 'Back' }).boundingBox();
    await capture('report', page, {
      clip: { x: col.x - 24, y: col.y - 20, width: 820, height: 1200 },
      pins: {
        print: { locator: page.getByRole('button', { name: /Print/ }), anchor: 'l' },
        timeline: { locator: page.getByRole('heading', { name: 'Timeline' }), anchor: 'l' },
        gateIn: { locator: page.getByRole('heading', { name: 'Gate In' }), anchor: 'l' },
      },
    });
    await page.context().close();
  },
};

/* ------------------------------------------------------------------ run */

let failed = 0;
try {
  for (const [name, run] of Object.entries(SHOTS)) {
    if (ONLY.size > 0 && !ONLY.has(name)) continue;
    console.log(name);
    try {
      await run();
    } catch (err) {
      failed += 1;
      console.error(`  ✗ ${name}: ${err.message.split('\n')[0]}`);
    }
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
await fs.writeFile(
  MANIFEST,
  `// Generated by tools/guide-shots/capture.mjs — do not edit by hand.
// Each System Guide screenshot's size, and where each numbered pin sits on
// it (as a percentage of the image), measured from the live app.

export interface GuideShotPin {
  x: number;
  y: number;
}

export interface GuideShot {
  src: string;
  w: number;
  h: number;
  pins: Record<string, GuideShotPin>;
}

export const GUIDE_SHOTS: Record<string, GuideShot> = ${JSON.stringify(sorted, null, 2)};
`
);
console.log(`\nWrote ${Object.keys(sorted).length} shots to ${path.relative(ROOT, MANIFEST)}${failed ? ` — ${failed} scenario(s) failed` : ''}`);
if (failed) process.exitCode = 1;
