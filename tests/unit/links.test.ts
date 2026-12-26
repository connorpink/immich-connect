import { expect, it } from 'vitest';
import { splitLinks } from '../../src/lib/links.ts';

/** Links in brackets, with their target when it differs from the text. */
const show = (text: string) =>
  splitLinks(text)
    .map((part) =>
      part.href === undefined
        ? part.text
        : `[${part.text}${part.href === part.text ? '' : `|${part.href}`}]`,
    )
    .join('');

it.each([
  ['See https://example.com/a?b=c&d#e now', 'See [https://example.com/a?b=c&d#e] now'],
  ['www.example.com', '[www.example.com|https://www.example.com]'],
  ['HTTPS://EXAMPLE.COM', '[HTTPS://EXAMPLE.COM]'],
  ['Go to https://example.com.', 'Go to [https://example.com].'],
  ['(https://example.com/x)', '([https://example.com/x])'],
  ['https://en.wikipedia.org/wiki/Oak_(tree)', '[https://en.wikipedia.org/wiki/Oak_(tree)]'],
  ['(https://en.wikipedia.org/wiki/Oak_(tree)).', '([https://en.wikipedia.org/wiki/Oak_(tree)]).'],
  ['“https://example.com”', '“[https://example.com]”'],
  ['http://a.de\nhttp://b.de', '[http://a.de]\n[http://b.de]'],
  ['http://[::1]:3000/x', '[http://[::1]:3000/x]'],
  ['https://münchen.example/käse', '[https://münchen.example/käse]'],
])('finds the links in %j', (text, expected) => {
  expect(show(text)).toBe(expected);
});

it.each([
  'Nothing here',
  '',
  'example.com',
  'me@www.example.com',
  'javascript:alert(1)',
  'javascript://www.example.com/%0aalert(1)'.replace('www.', ''),
  'data:text/html,<script>alert(1)</script>',
  'file:///etc/passwd',
  'https://',
  'https://...',
  'www.',
  'xhttps://example.com',
])('makes no link out of %j', (text) => {
  expect(splitLinks(text).filter(({ href }) => href)).toEqual([]);
  expect(show(text)).toBe(text);
});

it('only ever produces web addresses, and never loses text', () => {
  const odd = [
    'https://a.b"onclick="alert(1)',
    'https://a.b<script>',
    'javascript://www.a.b/%0aalert(1)',
    `${'https://a.b/'.repeat(300)}))))`,
    `www.${')'.repeat(3000)}`,
  ];
  for (const text of odd) {
    const parts = splitLinks(text);
    expect(parts.map((part) => part.text).join('')).toBe(text);
    for (const { href } of parts) if (href) expect(new URL(href).protocol).toMatch(/^https?:$/);
  }
});
