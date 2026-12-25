import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types.js';

/** Guards all signed-in pages. */
export const load: LayoutServerLoad = async ({ locals }) => {
  if (!locals.viewer) redirect(303, '/login');
  // Picked field by field: the viewer object also holds the Immich token.
  return { me: { id: locals.viewer.userId, name: locals.viewer.name } };
};
