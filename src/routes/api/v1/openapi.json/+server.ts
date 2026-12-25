import { json } from '@sveltejs/kit';
import { buildOpenApi } from '#lib/server/openapi.ts';

export const GET = () => json(buildOpenApi());
