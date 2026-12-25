import { json } from '@sveltejs/kit';
import { buildOpenApi } from '#lib/server/openapi.ts';

/** Public, like the source code it describes. */
export const GET = () => json(buildOpenApi());
