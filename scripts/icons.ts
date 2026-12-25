/** Draws the app icons for phones from static/icon.svg. Run after changing it: `pnpm exec tsx scripts/icons.ts` */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const svg = readFileSync('static/icon.svg', 'utf8');
/** Phones cut out their own shape: no rounded corners, and the petals stay away from the edge. */
const filled = (scale: number) => {
  const square = svg.replace(' rx="116"', '');
  const small = `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)"><g id="mark"`;
  const result = square.replace('<g id="mark"', small).replace('</svg>', '</g></svg>');
  if (square === svg || !result.includes(small))
    throw new Error('icon.svg has changed: adjust this');
  return result;
};

const browser = await chromium.launch();
for (const [name, size, drawing] of [
  ['icon-192', 192, svg],
  ['icon-512', 512, svg],
  ['icon-maskable-512', 512, filled(0.8)],
  ['apple-touch-icon', 180, filled(0.94)],
] as const) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<body style="margin:0">${drawing.replace('<svg', '<svg display="block"')}`,
  );
  await page.screenshot({ path: `static/${name}.png`, omitBackground: true });
  await page.close();
}
await browser.close();
