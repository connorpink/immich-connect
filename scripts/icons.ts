/**
 * Draws the app icons for phones from icon.svg. Run after changing it: `pnpm exec tsx scripts/icons.ts`
 *
 * For a different logo, rename the folder too, here and wherever it is used. Browsers, phones and
 * proxies keep icons for hours or longer, and only a new address makes them fetch the new one.
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const FOLDER = 'static/icons/petals';
const svg = readFileSync(`${FOLDER}/icon.svg`, 'utf8');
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
  // Android shows only the outline of this one, in the status bar.
  ['badge-96', 96, svg.replace(/<rect[^>]*>/, '').replaceAll(/fill="#\w+"/g, 'fill="#fff"')],
] as const) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<body style="margin:0">${drawing.replace('<svg', '<svg display="block"')}`,
  );
  await page.screenshot({ path: `${FOLDER}/${name}.png`, omitBackground: true });
  await page.close();
}
await browser.close();
