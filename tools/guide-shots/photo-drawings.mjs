// One drawing per inspection-photo slot — what that shot should look like.
// The single source for two uses: the example images behind each empty
// photo slot in the Gate In / Gate Out form (written to
// apps/web/public/photo-guides/ by photo-guides.mjs), and the stand-in
// "photos" in the System Guide's screenshots (demo-photos.mjs).

export const STANDARD_COLORS = { body: '#2F5FA8', dark: '#24497F' };

const W = 640;
const H = 480;

function svg(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`;
}

function sky() {
  return `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#BFD7EC"/><stop offset="1" stop-color="#EEF3F8"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <rect y="352" width="${W}" height="128" fill="#B7B1A4"/><rect y="352" width="${W}" height="5" fill="#A39C8E"/>`;
}

function plate(x, y, label, size = 20) {
  const w = size * 8;
  return `<rect x="${x}" y="${y}" width="${w}" height="${size * 1.9}" rx="3" fill="#FFFFFF" opacity=".9"/>
  <text x="${x + w / 2}" y="${y + size * 1.3}" text-anchor="middle" font-family="Consolas, monospace" font-size="${size}" font-weight="700" fill="#1D2330">${label}</text>`;
}

/** The long side, corrugated, with the door end marked — mirrored for the right side. */
function side({ body, dark }, label, doorsOnLeft) {
  const ribs = Array.from({ length: 28 }, (_, i) => `<rect x="${100 + i * 16}" y="128" width="7" height="226" fill="${dark}" opacity=".35"/>`).join('');
  const doorEnd = doorsOnLeft ? 80 : 544;
  return svg(`${sky()}
  <rect x="80" y="112" width="480" height="258" rx="3" fill="${body}" stroke="${dark}" stroke-width="4"/>
  ${ribs}
  <rect x="80" y="112" width="480" height="16" fill="${dark}"/>
  <rect x="80" y="354" width="480" height="16" fill="${dark}"/>
  <rect x="${doorEnd}" y="112" width="16" height="258" fill="${dark}"/>
  <rect x="74" y="106" width="22" height="22" fill="#3A3F47"/><rect x="544" y="106" width="22" height="22" fill="#3A3F47"/>
  <rect x="74" y="352" width="22" height="22" fill="#3A3F47"/><rect x="544" y="352" width="22" height="22" fill="#3A3F47"/>
  ${plate(doorsOnLeft ? 120 : 360, 142, label)}`);
}

/** The door end: two doors, four locking bars, the number on the right door. */
function doors({ body, dark }, label) {
  const bars = [170, 250, 390, 470]
    .map((x) => `<rect x="${x}" y="122" width="9" height="238" rx="4" fill="#4B5059"/><rect x="${x - 6}" y="232" width="21" height="16" rx="3" fill="#2E3238"/>`)
    .join('');
  return svg(`${sky()}
  <rect x="120" y="100" width="400" height="272" rx="3" fill="${body}" stroke="${dark}" stroke-width="5"/>
  <rect x="318" y="100" width="4" height="272" fill="${dark}"/>
  <rect x="120" y="100" width="400" height="18" fill="${dark}"/>
  <rect x="120" y="354" width="400" height="18" fill="${dark}"/>
  ${bars}
  ${plate(336, 130, label, 16)}`);
}

/** Inside, looking towards the closed front wall. */
function insideFront({ dark }) {
  return svg(`<rect width="${W}" height="${H}" fill="#C9CED6"/>
  <polygon points="0,0 640,0 470,140 170,140" fill="#E6E9EE"/>
  <polygon points="0,0 170,140 170,330 0,480" fill="#D5DAE1"/>
  <polygon points="640,0 470,140 470,330 640,480" fill="#D5DAE1"/>
  ${Array.from({ length: 6 }, (_, i) => `<line x1="${18 + i * 26}" y1="${15 + i * 21}" x2="${18 + i * 26}" y2="${465 - i * 23}" stroke="#B9C0C9" stroke-width="3"/>`).join('')}
  ${Array.from({ length: 6 }, (_, i) => `<line x1="${622 - i * 26}" y1="${15 + i * 21}" x2="${622 - i * 26}" y2="${465 - i * 23}" stroke="#B9C0C9" stroke-width="3"/>`).join('')}
  <polygon points="0,480 170,330 470,330 640,480" fill="#8B6A43"/>
  ${Array.from({ length: 7 }, (_, i) => `<line x1="${170 + i * 50}" y1="330" x2="${-40 + i * 120}" y2="480" stroke="#6E5233" stroke-width="3"/>`).join('')}
  <rect x="170" y="140" width="300" height="190" fill="${dark}" opacity=".18"/>
  <rect x="170" y="140" width="300" height="190" fill="#EEF1F4" opacity=".8"/>
  ${Array.from({ length: 9 }, (_, i) => `<rect x="${186 + i * 32}" y="148" width="12" height="174" fill="#D3D8DF"/>`).join('')}
  <rect x="300" y="152" width="40" height="7" rx="3" fill="#FFF8C9"/>`);
}

/** Inside, looking back towards the doors (closed, seen from inside). */
function insideRear() {
  return svg(`<rect width="${W}" height="${H}" fill="#C9CED6"/>
  <polygon points="0,0 640,0 470,140 170,140" fill="#E6E9EE"/>
  <polygon points="0,0 170,140 170,330 0,480" fill="#D5DAE1"/>
  <polygon points="640,0 470,140 470,330 640,480" fill="#D5DAE1"/>
  <polygon points="0,480 170,330 470,330 640,480" fill="#8B6A43"/>
  ${Array.from({ length: 7 }, (_, i) => `<line x1="${170 + i * 50}" y1="330" x2="${-40 + i * 120}" y2="480" stroke="#6E5233" stroke-width="3"/>`).join('')}
  <rect x="170" y="140" width="300" height="190" fill="#9AA3AF"/>
  <rect x="176" y="146" width="141" height="178" fill="#AEB6C1"/>
  <rect x="323" y="146" width="141" height="178" fill="#AEB6C1"/>
  <rect x="317" y="140" width="6" height="190" fill="#6B7480"/>
  <rect x="170" y="140" width="300" height="190" fill="none" stroke="#2E3238" stroke-width="4"/>
  ${[205, 282, 358, 435].map((x) => `<rect x="${x}" y="150" width="6" height="172" rx="3" fill="#6B7480"/>`).join('')}
  <rect x="300" y="152" width="40" height="7" rx="3" fill="#FFF8C9"/>`);
}

/** The floor, camera tipped down: boards running away from you. */
function floor() {
  return svg(`<rect width="${W}" height="${H}" fill="#D5DAE1"/>
  <polygon points="0,0 120,0 160,60 0,250" fill="#C3C9D1"/>
  <polygon points="640,0 520,0 480,60 640,250" fill="#C3C9D1"/>
  <polygon points="160,60 480,60 640,480 0,480" fill="#8B6A43"/>
  ${Array.from({ length: 9 }, (_, i) => `<line x1="${160 + i * 40}" y1="60" x2="${i * 80}" y2="480" stroke="#6E5233" stroke-width="3"/>`).join('')}
  ${[140, 230, 340].map((y) => `<line x1="${120 - y * 0.25}" y1="${y}" x2="${520 + y * 0.25}" y2="${y}" stroke="#6E5233" stroke-width="2" opacity=".5"/>`).join('')}
  <rect x="245" y="300" width="80" height="14" rx="3" fill="#5A4329" opacity=".55" transform="rotate(-8 285 307)"/>`);
}

/** The roof from above, with its corner castings. */
function roof({ body, dark }) {
  const ribs = Array.from({ length: 20 }, (_, i) => `<rect x="${64 + i * 26}" y="76" width="12" height="328" fill="${dark}" opacity=".3"/>`).join('');
  return svg(`<rect width="${W}" height="${H}" fill="#9C968A"/>
  <rect x="48" y="62" width="544" height="356" rx="4" fill="${body}" stroke="${dark}" stroke-width="5"/>
  ${ribs}
  <rect x="44" y="58" width="26" height="26" fill="#3A3F47"/><rect x="570" y="58" width="26" height="26" fill="#3A3F47"/>
  <rect x="44" y="396" width="26" height="26" fill="#3A3F47"/><rect x="570" y="396" width="26" height="26" fill="#3A3F47"/>`);
}

/** Close up on the door lock: locking bars, handle, and the seal. */
function doorLock({ body, dark }) {
  return svg(`<rect width="${W}" height="${H}" fill="${body}"/>
  <rect x="0" y="0" width="${W}" height="${H}" fill="${dark}" opacity=".15"/>
  <rect x="316" y="0" width="8" height="${H}" fill="${dark}"/>
  <rect x="200" y="0" width="34" height="${H}" rx="14" fill="#4B5059"/>
  <rect x="406" y="0" width="34" height="${H}" rx="14" fill="#4B5059"/>
  <rect x="160" y="210" width="114" height="44" rx="8" fill="#2E3238"/>
  <rect x="366" y="210" width="114" height="44" rx="8" fill="#2E3238"/>
  <rect x="234" y="222" width="170" height="20" rx="6" fill="#6B7480"/>
  <circle cx="300" cy="300" r="13" fill="none" stroke="#C99A00" stroke-width="5"/>
  <rect x="284" y="310" width="34" height="58" rx="6" fill="#FBC213"/>
  <text x="301" y="345" text-anchor="middle" font-family="Consolas, monospace" font-size="13" font-weight="700" fill="#1D2330">SEAL</text>`);
}

/** Close up on the number and type code, as painted on the side. */
function closeUp({ body, dark }, label) {
  const ribs = Array.from({ length: 12 }, (_, i) => `<rect x="${i * 56}" y="0" width="26" height="${H}" fill="${dark}" opacity=".3"/>`).join('');
  return svg(`<rect width="${W}" height="${H}" fill="${body}"/>
  ${ribs}
  <rect x="70" y="120" width="500" height="200" rx="8" fill="#FFFFFF" opacity=".92"/>
  <text x="320" y="210" text-anchor="middle" font-family="Consolas, monospace" font-size="54" font-weight="700" fill="#1D2330">${label}</text>
  <text x="320" y="282" text-anchor="middle" font-family="Consolas, monospace" font-size="36" font-weight="700" fill="#1D2330">22G1</text>`);
}

/** The drawing for one photo slot (Gate In / Gate Out's nine), or a plain
 * side view for anything else (a ready-to-move photo, a Hydra file). */
export function drawPhoto(slot, colors = STANDARD_COLORS, label = 'ABCU 123456 7') {
  switch (slot) {
    case 'leftSide':
      return side(colors, label, false);
    case 'rightSide':
      return side(colors, label, true);
    case 'backView':
      return doors(colors, label);
    case 'insideFront':
      return insideFront(colors);
    case 'insideRear':
      return insideRear(colors);
    case 'roof':
      return roof(colors);
    case 'floor':
      return floor(colors);
    case 'doorLock':
      return doorLock(colors);
    case 'closeUp':
      return closeUp(colors, label);
    default:
      return side(colors, label, false);
  }
}

export const PHOTO_SLOTS = ['leftSide', 'rightSide', 'backView', 'insideFront', 'insideRear', 'roof', 'floor', 'doorLock', 'closeUp'];
