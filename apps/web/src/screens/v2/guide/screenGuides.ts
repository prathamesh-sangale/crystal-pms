/** Which guides each screen's Guide button offers, most relevant first. Kept
 * apart from the guide content itself, so the button stays tiny — the
 * content only loads when the drawer first opens. */
export const SCREEN_GUIDES: Record<string, string[]> = {
  '/live': ['live-board', 'tasks', 'ims-add'],
  '/yard': ['yard-board', 'gate-in', 'survey', 'tasks', 'ready', 'gate-out', 'ims-add'],
  '/workers': ['workers', 'tasks'],
  '/dashboards': ['dashboards'],
  '/hydra': ['hydra'],
  '/ims-stock': ['ims-stock', 'ims-add'],
  '/access': ['access'],
};
