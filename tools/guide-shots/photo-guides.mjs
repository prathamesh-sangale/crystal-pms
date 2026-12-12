// Writes the example image shown behind each empty inspection-photo slot in
// the Gate In / Gate Out form: apps/web/public/photo-guides/<slot>.svg.
// Re-run after changing a drawing in photo-drawings.mjs:
//   node tools/guide-shots/photo-guides.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawPhoto, PHOTO_SLOTS } from './photo-drawings.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'apps/web/public/photo-guides');

await fs.mkdir(OUT, { recursive: true });
for (const slot of PHOTO_SLOTS) {
  await fs.writeFile(path.join(OUT, `${slot}.svg`), `${drawPhoto(slot)}\n`);
}
console.log(`Wrote ${PHOTO_SLOTS.length} example images to ${path.relative(ROOT, OUT)}`);
