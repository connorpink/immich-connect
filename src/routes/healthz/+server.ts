/** The process is running. Does not touch Immich, so an Immich outage never restarts Connect. */
export const GET = () => new Response('ok');
