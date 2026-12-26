import { z } from 'zod';
import * as c from '#lib/contracts.ts';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
/** One line of the API documentation. */
interface Route {
  path: string;
  method: Method;
  summary: string;
  body?: z.ZodType;
  query?: string[];
  ok: number;
  response?: z.ZodType | 'file' | 'events';
  conflict?: z.ZodType;
  public?: true;
}

const route = (
  method: Method,
  path: string,
  summary: string,
  rest: Partial<Route> = {},
): Route => ({
  method,
  path,
  summary,
  ok: 200,
  ...rest,
});

/** tests/unit/openapi.test.ts fails when this list and the route files disagree. */
export const routes: Route[] = [
  route('post', '/auth/login', 'Log in with an Immich email and password', {
    body: c.LoginRequest,
    response: c.Me,
    public: true,
  }),
  route('post', '/auth/logout', 'Log out of Connect and end its Immich session', { ok: 204 }),
  route('get', '/me', 'The logged-in user', { response: c.Me }),
  route('get', '/profile', 'My name and email address in Immich', { response: c.Profile }),
  route('get', '/sessions', 'Where I am logged in', { response: c.DeviceList }),
  route('delete', '/sessions/{id}', 'Log out one of my devices', { ok: 204 }),
  route('get', '/people', 'Immich users this user may see', { response: c.PeopleList }),
  route('get', '/people/{id}/avatar', 'Profile picture', { response: 'file' }),
  route('get', '/conversations', 'My conversations', { response: c.ConversationList }),
  route('post', '/conversations', 'Open a direct conversation, creating it if needed', {
    body: c.StartConversationRequest,
    response: c.Created,
  }),
  route('post', '/groups', 'Create a group', {
    body: c.CreateGroupRequest,
    response: c.Created,
    ok: 201,
  }),
  route('patch', '/conversations/{id}', 'Rename a group', { body: c.RenameGroupRequest, ok: 204 }),
  route('post', '/conversations/{id}/members', 'Add people to a group', {
    body: c.AddMembersRequest,
    ok: 204,
  }),
  route(
    'delete',
    '/conversations/{id}/members/{userId}',
    'Leave a group, or remove someone from a group I run',
    { ok: 204 },
  ),
  route(
    'get',
    '/conversations/{id}/messages',
    'Messages, oldest first, 50 per page unless a limit is given',
    {
      query: ['before', 'limit'],
      response: c.MessagePage,
    },
  ),
  route('post', '/conversations/{id}/messages', 'Send a message', {
    body: c.SendMessageRequest,
    response: c.Message,
    conflict: c.AlreadySent,
    ok: 201,
  }),
  route('get', '/conversations/{id}/photos', 'Everything shared in a chat, latest message first', {
    query: ['after'],
    response: c.SharedPhotoPage,
  }),
  route('post', '/search', 'Find messages by their text, 50 per page', {
    body: c.SearchRequest,
    response: c.MessagePage,
  }),
  route('post', '/conversations/{id}/read', 'Mark messages as read', {
    body: c.MarkReadRequest,
    ok: 204,
  }),
  route('put', '/conversations/{id}/mute', 'Turn notifications about a chat off or on', {
    body: c.MuteRequest,
    ok: 204,
  }),
  route('get', '/push/key', 'Public key for registering a browser for notifications', {
    response: c.PushKey,
  }),
  route('put', '/push/subscription', 'Send notifications to this browser until it logs out', {
    body: c.PushSubscriptionRequest,
    ok: 204,
  }),
  route('delete', '/push/subscription', 'Stop notifications to this browser', { ok: 204 }),
  route('get', '/messages/{id}', 'One message', { response: c.Message }),
  route('put', '/messages/{id}/reaction', 'Set or take back my reaction to a message', {
    body: c.ReactionRequest,
    response: c.Message,
  }),
  route('patch', '/messages/{id}', 'Change the text of my message', {
    body: c.EditMessageRequest,
    response: c.Message,
  }),
  route('delete', '/messages/{id}', 'Unsend my message and its photos', { ok: 204 }),
  route('get', '/messages/{id}/photos', 'All photos of a message, 100 per page', {
    query: ['after'],
    response: c.MessagePhotoPage,
  }),
  route('get', '/library', 'My own Immich photos, or those of an album or partner, newest first', {
    query: ['cursor', 'limit', 'albumId', 'personId', 'partnerId', 'mine', 'before'],
    response: c.LibraryPage,
  }),
  route('get', '/library/{id}/thumbnail', 'Thumbnail of a photo in my library', {
    response: 'file',
  }),
  route('get', '/library/albums', 'My Immich albums', { response: c.AlbumList }),
  route('post', '/library/albums', 'Create an album in my Immich', {
    body: c.CreateAlbumRequest,
    response: c.Created,
    ok: 201,
  }),
  route('get', '/library/partners', 'Immich users who share their photos with me as a partner', {
    response: c.PeopleList,
  }),
  route('get', '/library/people', 'People recognized in my photos', { response: c.FaceList }),
  route('get', '/library/people/{id}/thumbnail', 'Face of a recognized person', {
    response: 'file',
  }),
  route('get', '/outbox', 'Photos collected in the Immich app', { response: c.Outbox }),
  route('post', '/outbox', 'Create the Immich album used for collecting', { response: c.Outbox }),
  route('post', '/outbox/clear', 'Take photos out of that album without deleting them', {
    body: c.ClearOutboxRequest,
    ok: 204,
  }),
  route('get', '/media/{id}/{variant}', 'A photo or video from a message', { response: 'file' }),
  route(
    'post',
    '/media/{id}/save',
    "Copy someone's photo into my own Immich library, or add mine to an album",
    {
      body: c.SavePhotoRequest,
      response: c.SavePhotoResult,
    },
  ),
  route('get', '/events', 'Live updates (Server-Sent Events)', { response: 'events' }),
  route('get', '/openapi.json', 'This document', { public: true }),
];

const schema = (type: z.ZodType, io: 'input' | 'output') => {
  const result = z.toJSONSchema(type, { io });
  delete result.$schema;
  return result;
};

/** Describes what a route answers. */
function content(response: Route['response']) {
  if (!response) return {};
  if (response === 'file') return { content: { 'image/*': {}, 'video/*': {} } };
  if (response === 'events')
    return { content: { 'text/event-stream': { schema: schema(c.LiveEvent, 'output') } } };
  return { content: { 'application/json': { schema: schema(response, 'output') } } };
}

/** The OpenAPI document, built from the same contracts the server checks against. */
export function buildOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of routes) {
    const parameters = [
      ...[...r.path.matchAll(/\{(\w+)\}/g)].map((match) => ({
        name: match[1],
        in: 'path',
        required: true,
        schema: { type: 'string' },
      })),
      ...(r.query ?? []).map((name) => ({ name, in: 'query', schema: { type: 'string' } })),
    ];
    (paths[r.path] ??= {})[r.method] = {
      summary: r.summary,
      parameters,
      ...(r.public ? { security: [] } : {}),
      ...(r.body
        ? {
            requestBody: {
              required: true,
              content: { 'application/json': { schema: schema(r.body, 'input') } },
            },
          }
        : {}),
      responses: {
        [r.ok]: { description: 'Success', ...content(r.response) },
        ...(r.conflict ? { 409: { description: 'Conflict', ...content(r.conflict) } } : {}),
        default: { description: 'Error', ...content(c.ApiError) },
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Immich Connect', version: '1' },
    servers: [{ url: '/api/v1' }],
    security: [{ session: [] }],
    components: {
      securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'connect_session' } },
    },
    paths,
  };
}
