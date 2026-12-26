/** A web address in a message: with http(s) in front, or starting with www. */
const ADDRESS = /(?<![\p{L}\p{N}@/])(?:https?:\/\/|www\.)[^\s<>"“”]+/giu;
/** These usually belong to the sentence, not to the address. */
const AFTER = /[.,;:!?'’*_~…]$/u;
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** Cuts off what follows the address, such as a full stop, but keeps "(disambiguation)". */
function trim(address: string): string {
  for (;;) {
    const last = address.at(-1)!;
    const opening = PAIRS[last];
    const unmatched =
      opening !== undefined && address.split(last).length > address.split(opening).length;
    if (!unmatched && !AFTER.test(address)) return address;
    address = address.slice(0, -1);
  }
}

/** Splits a message into text and links. Nothing but http and https ever becomes a link. */
export function splitLinks(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = [];
  let end = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const address = trim(match[0]);
    const href = /^www\./i.test(address) ? `https://${address}` : address;
    if (!/^https?:\/\/[\p{L}\p{N}[]/iu.test(href) || !URL.canParse(href)) continue;
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({ text: address, href });
    end = match.index + address.length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}
