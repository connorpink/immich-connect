/** The words of a search. A message must contain all of them, in any order. */
export const searchWords = (query: string) => [
  ...new Set(query.normalize('NFC').split(/\s+/).filter(Boolean)),
];

/** A match further in than this is shown from shortly before it. */
const LEAD = 40;

/** A message as shown in the results: starts near the first match, with the matches marked. */
export function excerpt(body: string, query: string): { text: string; hit: boolean }[] {
  const text = body.replace(/\s+/g, ' ');
  const words = searchWords(query)
    // The longest first, or "sun" would win over "sunset".
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'));
  const pattern = new RegExp(`(${words.join('|')})`, 'giu');
  const first = text.search(pattern);
  let start = 0;
  if (words.length && first > LEAD) {
    const space = text.lastIndexOf(' ', first - LEAD / 2);
    start = space > first - LEAD ? space + 1 : first;
  }
  const parts = words.length ? text.slice(start).split(pattern) : [text];
  const shown = parts.map((part, i) => ({ text: part, hit: i % 2 === 1 }));
  if (start) shown[0]!.text = `…${shown[0]!.text}`;
  return shown.filter((part) => part.text);
}
