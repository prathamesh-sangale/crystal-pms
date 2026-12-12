// Stand-ins for the yard's inspection photos in the System Guide's
// screenshots: the same per-slot drawings the Gate In / Gate Out form shows
// as examples (photo-drawings.mjs), in a colour picked from the file id so
// different containers don't all look alike. No real photo is used.

import { drawPhoto, PHOTO_SLOTS } from './photo-drawings.mjs';

const PALETTE = [
  { body: '#2F5FA8', dark: '#24497F' },
  { body: '#8A8F98', dark: '#6B7079' },
  { body: '#E4E8EC', dark: '#B9C0C8' },
  { body: '#B23A3A', dark: '#8C2C2C' },
  { body: '#3E7D4F', dark: '#2F5F3C' },
  { body: '#C9B38A', dark: '#A8936B' },
];

function hash(text) {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** A demo photo for a file id — the slot named in the id (e.g.
 * `demo-DEMU2401189-in-leftSide`) decides the view, the id the colour. */
export function demoPhotoSvg(id) {
  const slot = PHOTO_SLOTS.find((s) => id.includes(s)) ?? 'leftSide';
  const match = id.match(/([A-Z]{4})(\d{6})(\d)/);
  const label = match ? `${match[1]} ${match[2]} ${match[3]}` : 'DEMU 240118 9';
  return drawPhoto(slot, PALETTE[hash(id) % PALETTE.length], label);
}

export const DEMO_PHOTO_NAMES = ['IMG_2041.jpg', 'IMG_2042.jpg', 'IMG_2047.jpg', 'IMG_2050.jpg', 'IMG_2056.jpg', 'IMG_2061.jpg'];
