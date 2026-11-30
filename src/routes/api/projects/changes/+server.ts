import type { RequestHandler } from './$types';
import { route } from '$lib/server/http';
import { readProjectChanges } from '$lib/server/project-changes';

export const GET: RequestHandler = () => route(() => readProjectChanges());
