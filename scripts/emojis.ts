/**
 * Writes the emojis that people can pick, with their names and words to find them by. Run to renew
 * them: `pnpm exec tsx scripts/emojis.ts`
 *
 * They come from emojibase (MIT, Copyright (c) 2017-2019 Miles Johnson).
 */
import { writeFileSync } from 'node:fs';
import { isEmoji } from '#lib/contracts.ts';

const SOURCE = 'https://cdn.jsdelivr.net/npm/emojibase-data@17.0.0/en/data.json';
/** Newer ones are empty boxes on phones that are a few years old. iOS shows these since 16.4. */
const NEWEST = 15;
/** By their number in emojibase, in the order shown. Number 2 is only parts of emojis. */
const GROUPS = {
  0: 'Smileys',
  1: 'People',
  3: 'Animals and nature',
  4: 'Food and drink',
  5: 'Travel',
  6: 'Activities',
  7: 'Objects',
  8: 'Symbols',
  9: 'Flags',
};

type Source = {
  emoji: string;
  label: string;
  tags?: string[];
  group?: number;
  order: number;
  version: number;
};
/** Some come with a mark that asks for colors although they always have them. */
const plain = (emoji: string) => {
  const bare = emoji.replace(/\uFE0F$/, '');
  return isEmoji(bare) ? bare : emoji;
};
const response = await fetch(SOURCE);
if (!response.ok) throw new Error(`${SOURCE} answered ${response.status}`);
const all = ((await response.json()) as Source[])
  .filter(({ version }) => version <= NEWEST)
  .sort((a, b) => a.order - b.order);
const groups = Object.entries(GROUPS).map(([number, name]) => ({
  name,
  emojis: all
    .filter(({ group }) => group === Number(number))
    .map(({ emoji, label, tags = [] }) => [plain(emoji), label, tags.join(' ')]),
}));
writeFileSync('src/lib/emojis.json', JSON.stringify(groups));
