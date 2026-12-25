import type { Message } from './contracts.ts';

/** Such as "3:07 PM", in the style of the user's language. */
export const timeOfDay = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** "Today", "Yesterday", a weekday within the last week, or a date. */
export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: days < 7 ? 'long' : undefined,
    day: days < 7 ? undefined : 'numeric',
    month: days < 7 ? undefined : 'short',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/** Length of a video, such as "1:05". */
export function duration(ms: number | null): string {
  const seconds = Math.round((ms ?? 0) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** "Ann added Ben", as seen by `me`. */
export function noticeText(message: Message, me: string): string {
  const who = message.senderId === me ? 'You' : message.senderName;
  switch (message.notice) {
    case 'created':
      return message.body ? `${who} created “${message.body}”` : `${who} created the group`;
    case 'added':
      return `${who} added ${message.body}`;
    case 'removed':
      return `${who} removed ${message.body}`;
    case 'renamed':
      return message.body ? `${who} named the group “${message.body}”` : `${who} removed the name`;
    default:
      return `${who} left`;
  }
}
