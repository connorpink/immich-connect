/** The invented family, their photos and what they have said so far. Extend this to show more. */
import sizes from './photos.json' with { type: 'json' };

export type PhotoName = keyof typeof sizes;
export type PersonName = 'Maya' | 'Theo' | 'Nora' | 'Grandpa' | 'Iris';

/** Immich's IDs. Worked out from the name, so that every part of the demo knows them. */
function idOf(name: string): string {
  const hex = [...name].map((letter) => letter.charCodeAt(0).toString(16)).join('');
  return `00000000-0000-4000-8000-${hex.slice(0, 12).padStart(12, '0')}`;
}
export const personId = (name: PersonName) => idOf(name);
export const photoId = (file: PhotoName) => idOf(file);

/** The visitor is this person. */
export const VISITOR: PersonName = 'Maya';

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Everyone's library. `daysAgo` is when the newest one was taken, the others some hours earlier. */
export const LIBRARIES: {
  owner: PersonName;
  album?: string;
  daysAgo: number;
  photos: PhotoName[];
}[] = [
  {
    owner: 'Maya',
    album: 'Camping weekend',
    daysAgo: 2,
    photos: ['sunrise', 'night', 'tent', 'rocks', 'lake', 'mist', 'trail'],
  },
  {
    owner: 'Maya',
    album: 'Two weeks by the sea',
    daysAgo: 41,
    photos: ['sunset', 'sail', 'yacht', 'pebbles', 'palms', 'dusk'],
  },
  {
    owner: 'Maya',
    album: 'Kitchen experiments',
    daysAgo: 78,
    photos: ['berries', 'sundae', 'kitchen'],
  },
  { owner: 'Theo', daysAgo: 1, photos: ['pancakes', 'cone'] },
  { owner: 'Nora', daysAgo: 3, photos: ['kite', 'cat', 'grass'] },
  { owner: 'Grandpa', daysAgo: 4, photos: ['vine', 'harvest', 'market'] },
];

export const takenAt = (daysAgo: number, index: number) =>
  new Date(Date.now() - daysAgo * DAY - index * 5 * HOUR).toISOString();

/** Iris has none, to show how that looks. */
export const PORTRAITS: Partial<Record<PersonName, PhotoName>> = {
  Maya: 'sail',
  Theo: 'cone',
  Nora: 'cat',
  Grandpa: 'market',
};

/** Whose whole library the visitor may see, as Immich partners. */
export const PARTNERS: PersonName[] = ['Theo'];

export interface Line {
  from: PersonName;
  body?: string;
  photos?: PhotoName[];
  /** Counts back from the end of the chat so far: 1 is the message before this one. */
  replyTo?: number;
  /** Which photo of that message. */
  replyPhoto?: number;
  reactions?: Partial<Record<PersonName, string>>;
}

export interface Story {
  /** Without a title it is a chat between two people. */
  title?: string;
  with: PersonName[];
  /** When the last message was sent. */
  hoursAgo: number;
  /** Whether the visitor has seen all of it. */
  read: boolean;
  lines: Line[];
}

/** Oldest first. */
export const STORIES: Story[] = [
  {
    with: ['Nora'],
    hoursAgo: 46,
    read: true,
    lines: [
      { from: 'Nora', body: 'Guess who took my chair', photos: ['cat'], reactions: { Maya: '😂' } },
      { from: 'Maya', body: 'He looks very sorry about it' },
    ],
  },
  {
    with: ['Grandpa'],
    hoursAgo: 20,
    read: false,
    lines: [{ from: 'Grandpa', body: 'First ones of the year!', photos: ['vine', 'harvest'] }],
  },
  {
    title: 'Family',
    with: ['Theo', 'Nora', 'Grandpa'],
    hoursAgo: 3,
    read: false,
    lines: [
      { from: 'Maya', body: 'Lunch at our place on Sunday?' },
      { from: 'Grandpa', body: 'I will bring tomatoes', reactions: { Theo: '👍' } },
      {
        from: 'Nora',
        body: 'Finally enough wind today',
        photos: ['kite'],
        reactions: { Grandpa: '❤️' },
      },
    ],
  },
  {
    with: ['Theo'],
    hoursAgo: 0.3,
    read: true,
    lines: [
      { from: 'Theo', body: 'Breakfast is ready', photos: ['pancakes'] },
      { from: 'Theo', body: 'Did the camping photos turn out?' },
      {
        from: 'Maya',
        body: 'Here is the whole weekend. I still think about that sky.',
        photos: ['sunrise', 'night', 'tent', 'rocks', 'lake', 'mist', 'trail'],
        reactions: { Theo: '❤️' },
      },
      { from: 'Theo', body: 'This one goes on the wall', replyTo: 1, replyPhoto: 1 },
    ],
  },
];

/** What people answer when the visitor writes to them. Used in turn. */
export const ANSWERS = {
  text: [
    'Ha, tell me more!',
    'I am made up, so I only know a few lines. But you get the idea 😄',
    'Send me a photo of it?',
    'Sounds good to me',
  ],
  photos: ['Oh, that one is lovely', 'Can I save this?', 'I remember that day!'],
};
