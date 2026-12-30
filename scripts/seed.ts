/** Fills the development Immich with test accounts and generated media. Safe to run twice. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as sdk from '@immich/sdk';

const baseUrl = `${process.env.IMMICH_URL}/api`;
const password = process.env.TEST_PASSWORD;
if (!password || !/^http:\/\/(127\.0\.0\.1|localhost):12283\/api$/.test(baseUrl))
  throw new Error('Run this through scripts/stack.sh seed. It only targets the development stack.');

const as = (token?: string) => ({
  baseUrl,
  headers: token ? { authorization: `Bearer ${token}` } : {},
});
const logIn = async (email: string) =>
  (await sdk.login({ loginCredentialDto: { email, password } }, as())).accessToken;

const people = [
  { name: 'Alice', email: 'alice@example.test' },
  { name: 'Bob', email: 'bob@example.test' },
  { name: 'Carol', email: 'carol@example.test' },
];
const PHOTOS = 8;

async function ffmpeg(...args: string[]): Promise<Blob> {
  const { stdout } = await promisify(execFile)(
    'docker',
    [
      ...['compose', '--project-name', 'immich-connect-dev', '--env-file', 'dev/.env'],
      ...['-f', 'dev/compose.yml', 'exec', '-T', 'immich', 'ffmpeg', '-v', 'error'],
      ...args,
      'pipe:1',
    ],
    { maxBuffer: 256 * 1024 * 1024, encoding: 'buffer' },
  );
  return new Blob([new Uint8Array(stdout)]);
}

function photo(seed: number): Promise<Blob> {
  const size = seed % 3 === 0 ? '1200x1600' : '1600x1200';
  const hue = (seed * 47) % 360;
  const source =
    seed % 2 === 0
      ? `gradients=s=${size}:seed=${seed}:n=5:type=${['linear', 'radial', 'circular', 'spiral'][(seed / 2) % 4]}:d=1`
      : `mandelbrot=s=${size}:start_scale=${(1 / (1 + seed / 3)).toFixed(3)}:maxiter=300,hue=h=${hue}:s=2`;
  return ffmpeg('-f', 'lavfi', '-i', source, '-frames:v', '1', '-q:v', '3', '-f', 'mjpeg');
}

const video = () =>
  ffmpeg(
    ...[
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=960x540:r=24:d=4',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
    ],
    ...['-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4'],
  );

const { isInitialized } = await sdk.getServerConfig(as());
if (!isInitialized) {
  await sdk.signUpAdmin(
    { signUpDto: { email: 'admin@example.test', name: 'Test admin', password } },
    as(),
  );
}
const admin = await logIn('admin@example.test');
const existing = new Set((await sdk.searchUsers(as(admin))).map((user) => user.email));
for (const person of people) {
  if (existing.has(person.email)) continue;
  await sdk.createUserAdmin(
    { userAdminCreateDto: { ...person, password, shouldChangePassword: false } },
    as(admin),
  );
}

await Promise.all(
  people.map(async (person, personIndex) => {
    const token = await logIn(person.email);
    try {
      const { assets } = await sdk.searchAssets({ metadataSearchDto: { size: 100 } }, as(token));
      const present = new Set(assets.items.map((asset) => asset.originalFileName));
      const files = Array.from({ length: PHOTOS }, (_, i) => ({
        name: `${person.name.toLowerCase()}-${i + 1}.jpg`,
        make: () => photo(personIndex * PHOTOS + i + 1),
      }));
      if (personIndex < 2)
        files.push({ name: `${person.name.toLowerCase()}-clip.mp4`, make: video });
      let added = 0;
      for (const [i, file] of files.entries()) {
        if (present.has(file.name)) continue;
        added++;
        const date = new Date(Date.UTC(2026, 5 + personIndex, 1 + i * 3, 12)).toISOString();
        await sdk.uploadAsset(
          {
            assetMediaCreateDto: {
              assetData: new File([await file.make()], file.name),
              filename: file.name,
              fileCreatedAt: date,
              fileModifiedAt: date,
            },
          },
          as(token),
        );
      }
      console.log(`${person.name}: added ${added} of ${files.length} files`);
    } finally {
      await sdk.logout(as(token));
    }
  }),
);

/** Alice gets people and an album. The faces are placed by hand, because machine learning is off. */
async function organize() {
  const token = await logIn('alice@example.test');
  const { assets } = await sdk.searchAssets(
    { metadataSearchDto: { size: 20, filter: { originalFileName: { startsWith: 'alice-' } } } },
    as(token),
  );
  const photos = assets.items.filter((asset) => asset.type === sdk.AssetTypeEnum.Image);
  if ((await sdk.getAllPeople({}, as(token))).people.length === 0) {
    for (const [index, name] of ['Grandma', 'Max'].entries()) {
      const person = await sdk.createPerson({ personCreateDto: { name } }, as(token));
      for (const photo of photos.slice(index * 3, index * 3 + 3)) {
        const face = {
          imageWidth: 1200,
          imageHeight: 1200,
          x: 300,
          y: 300,
          width: 500,
          height: 500,
        };
        await sdk.createFace(
          { assetFaceCreateDto: { assetId: photo.id, personId: person.id, ...face } },
          as(token),
        );
      }
    }
  }
  const albumName = 'Summer trip';
  if ((await sdk.getAllAlbums({ name: albumName }, as(token))).length === 0) {
    const assetIds = photos.slice(0, 6).map((photo) => photo.id);
    await sdk.createAlbum({ createAlbumDto: { albumName, assetIds } }, as(token));
  }
  await sdk.logout(as(token));
}

/** Carol shares her timeline with Alice, who has not added it to her own. */
async function addPartner() {
  const [carol, alice] = await Promise.all(['carol@example.test', 'alice@example.test'].map(logIn));
  const { id } = await sdk.getMyUser(as(alice));
  const direction = sdk.PartnerDirection.SharedBy;
  if (!(await sdk.getPartners({ direction }, as(carol))).some((partner) => partner.id === id))
    await sdk.createPartner({ partnerCreateDto: { sharedWithId: id } }, as(carol));
  await Promise.all([carol, alice].map((token) => sdk.logout(as(token))));
}

/** Carol's album, shared with Alice and Bob, with photos of all three. */
async function addSharedAlbum() {
  const names = ['carol', 'alice', 'bob'];
  const tokens = await Promise.all(names.map((name) => logIn(`${name}@example.test`)));
  const [carol, alice, bob] = tokens as [string, string, string];
  const albumName = 'Weekend';
  if ((await sdk.getAllAlbums({ name: albumName }, as(carol))).length === 0) {
    const users = await Promise.all([alice, bob].map((token) => sdk.getMyUser(as(token))));
    const { id } = await sdk.createAlbum(
      {
        createAlbumDto: {
          albumName,
          albumUsers: users.map((user) => ({ userId: user.id, role: sdk.AlbumUserRole.Editor })),
        },
      },
      as(carol),
    );
    for (const [index, count] of [2, 1, 1].entries()) {
      const { assets } = await sdk.searchAssets(
        {
          metadataSearchDto: {
            size: count,
            filter: {
              originalFileName: { startsWith: `${names[index]}-` },
              type: { eq: sdk.AssetTypeEnum.Image },
            },
          },
        },
        as(tokens[index]!),
      );
      const ids = assets.items.map((asset) => asset.id);
      await sdk.addAssetsToAlbum({ id, bulkIdsDto: { ids } }, as(tokens[index]!));
    }
  }
  await Promise.all(tokens.map((token) => sdk.logout(as(token))));
}

/** Thousands of small photos over eight years, to see how Connect copes with a real library. */
async function addLargeLibrary(count: number) {
  const token = await logIn('alice@example.test');
  const name = (i: number) => `library-${String(i).padStart(5, '0')}.jpg`;
  const { total } = await sdk.searchAssetStatistics(
    { statisticsSearchDto: { filter: { originalFileName: { startsWith: 'library-' } } } },
    as(token),
  );
  if (total < count) {
    const stream = await ffmpeg(
      ...['-f', 'lavfi', '-i', `testsrc2=s=480x360:r=25:d=${count / 25},hue=h=n/8`],
      ...['-q:v', '6', '-f', 'image2pipe', '-c:v', 'mjpeg'],
    );
    const bytes = Buffer.from(await stream.arrayBuffer());
    const start = Buffer.from([0xff, 0xd8, 0xff]);
    const offsets: number[] = [];
    for (let at = bytes.indexOf(start); at >= 0; at = bytes.indexOf(start, at + 3))
      offsets.push(at);
    let next = 0;
    const upload = async () => {
      while (next < offsets.length) {
        const i = next++;
        const taken = new Date(Date.UTC(2018, 0, 1) + i * 23.4 * 3_600_000).toISOString();
        const file = new Uint8Array(bytes.subarray(offsets[i], offsets[i + 1]));
        await sdk.uploadAsset(
          {
            assetMediaCreateDto: {
              assetData: new File([file], name(i)),
              filename: name(i),
              fileCreatedAt: taken,
              fileModifiedAt: taken,
            },
          },
          as(token),
        );
      }
    };
    await Promise.all(Array.from({ length: 6 }, upload));
    console.log(`Alice: added a library of ${offsets.length} photos`);
  }
  await sdk.logout(as(token));
}

await organize();
await addPartner();
await addSharedAlbum();
if (process.argv.includes('--large')) await addLargeLibrary(3000);

process.stdout.write('Waiting for thumbnails');
const deadline = Date.now() + 600_000;
for (;;) {
  // Emails about new album photos wait five minutes on purpose, and nothing here needs them.
  const queues = (await sdk.getQueues(as(admin))).filter(
    ({ name }) => name !== sdk.QueueName.Notifications,
  );
  const busy = queues.reduce((sum, { statistics: s }) => sum + s.active + s.waiting + s.delayed, 0);
  if (busy === 0) break;
  if (Date.now() > deadline) throw new Error('Immich is still processing. Try again shortly.');
  process.stdout.write('.');
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
await sdk.logout(as(admin));
console.log(' done');
