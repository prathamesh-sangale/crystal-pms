// Drawn stand-ins for the yard's inspection photos — simple SVG illustrations
// of a container, so the guide's screenshots show filled photo slots without
// using any real photo.

const PALETTE = [
  ['#2F5FA8', '#24497F'],
  ['#8A8F98', '#6B7079'],
  ['#E4E8EC', '#B9C0C8'],
  ['#B23A3A', '#8C2C2C'],
  ['#3E7D4F', '#2F5F3C'],
  ['#C9B38A', '#A8936B'],
];

function hash(text) {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function frame(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#BFD7EC"/><stop offset="1" stop-color="#EEF3F8"/></linearGradient>
  </defs>
  <rect width="640" height="480" fill="url(#sky)"/>
  <rect y="350" width="640" height="130" fill="#B7B1A4"/>
  <rect y="350" width="640" height="6" fill="#A39C8E"/>
  ${inner}
</svg>`;
}

function sideView([body, dark], label) {
  const ribs = Array.from({ length: 29 }, (_, i) => `<rect x="${92 + i * 16}" y="128" width="7" height="226" fill="${dark}" opacity=".35"/>`).join('');
  return frame(`
  <rect x="80" y="112" width="480" height="258" rx="3" fill="${body}" stroke="${dark}" stroke-width="4"/>
  ${ribs}
  <rect x="80" y="112" width="480" height="16" fill="${dark}"/>
  <rect x="80" y="354" width="480" height="16" fill="${dark}"/>
  <rect x="74" y="106" width="22" height="22" fill="#3A3F47"/><rect x="544" y="106" width="22" height="22" fill="#3A3F47"/>
  <rect x="74" y="352" width="22" height="22" fill="#3A3F47"/><rect x="544" y="352" width="22" height="22" fill="#3A3F47"/>
  <rect x="380" y="140" width="160" height="38" rx="3" fill="#FFFFFF" opacity=".88"/>
  <text x="460" y="166" text-anchor="middle" font-family="Consolas, monospace" font-size="20" font-weight="700" fill="#1D2330">${label}</text>`);
}

function doorView([body, dark], label) {
  const bars = [170, 250, 390, 470].map((x) => `<rect x="${x}" y="122" width="9" height="238" rx="4" fill="#4B5059"/><rect x="${x - 6}" y="230" width="21" height="16" rx="3" fill="#2E3238"/>`).join('');
  return frame(`
  <rect x="120" y="100" width="400" height="272" rx="3" fill="${body}" stroke="${dark}" stroke-width="5"/>
  <rect x="318" y="100" width="4" height="272" fill="${dark}"/>
  <rect x="120" y="100" width="400" height="18" fill="${dark}"/>
  <rect x="120" y="354" width="400" height="18" fill="${dark}"/>
  ${bars}
  <rect x="140" y="132" width="160" height="34" rx="3" fill="#FFFFFF" opacity=".88"/>
  <text x="220" y="156" text-anchor="middle" font-family="Consolas, monospace" font-size="18" font-weight="700" fill="#1D2330">${label}</text>`);
}

function insideView([body, dark]) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
  <rect width="640" height="480" fill="${dark}"/>
  <polygon points="0,0 640,0 470,150 170,150" fill="${body}" opacity=".55"/>
  <polygon points="0,0 170,150 170,330 0,480" fill="${body}" opacity=".75"/>
  <polygon points="640,0 470,150 470,330 640,480" fill="${body}" opacity=".75"/>
  <polygon points="0,480 170,330 470,330 640,480" fill="#8B6A43"/>
  ${Array.from({ length: 7 }, (_, i) => `<line x1="${170 + i * 50}" y1="330" x2="${-40 + i * 120}" y2="480" stroke="#6E5233" stroke-width="3"/>`).join('')}
  <rect x="170" y="150" width="300" height="180" fill="#F4F1E8"/>
  <rect x="300" y="168" width="40" height="8" rx="3" fill="#FFF8C9"/>
</svg>`;
}

function roofView([body, dark]) {
  const ribs = Array.from({ length: 20 }, (_, i) => `<rect x="${60 + i * 26}" y="70" width="12" height="340" fill="${dark}" opacity=".3"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
  <rect width="640" height="480" fill="#9C968A"/>
  <rect x="48" y="62" width="544" height="356" rx="4" fill="${body}" stroke="${dark}" stroke-width="5"/>
  ${ribs}
</svg>`;
}

/** A demo photo for a given file id — the id decides which view is drawn
 * (side, doors, inside, roof) and the container colour. */
export function demoPhotoSvg(id) {
  const colors = PALETTE[hash(id) % PALETTE.length];
  const match = id.match(/([A-Z]{4})(\d{6})(\d)/);
  const label = match ? `${match[1]} ${match[2]} ${match[3]}` : 'DEMU 240118 7';
  if (/backView|doorLock/.test(id)) return doorView(colors, label);
  if (/inside|floor/.test(id)) return insideView(colors);
  if (/roof/.test(id)) return roofView(colors);
  return sideView(colors, label);
}

export const DEMO_PHOTO_NAMES = ['IMG_2041.jpg', 'IMG_2042.jpg', 'IMG_2047.jpg', 'IMG_2050.jpg', 'IMG_2056.jpg', 'IMG_2061.jpg'];
