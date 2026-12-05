import type { IncomingMessage } from 'node:http';
import { invalidPathId } from './path-id.pipe.js';
import { notFound } from './write-response.js';

const readWithId = /^\/api\/(?:conferences\/([^/]+)(?:\/(?:sessions|registrations))?|sessions\/([^/]+))\/?$/i;

const updateWithId = /^\/api\/(?:conferences|sessions)\/([^/]+)\/?$/i;
const createWithId = /^\/api\/conferences\/([^/]+)\/(?:sessions|register)\/?$/i;

export function pathIdDecodeError(error: unknown, request: IncomingMessage & { readonly path: string }) {
  if (!(error instanceof URIError) || !('status' in error) || error.status !== 400) return;
  const pattern = request.method === 'GET' || request.method === 'HEAD' ? readWithId
    : request.method === 'PUT' ? updateWithId : request.method === 'POST' ? createWithId : undefined;
  const matchedMethod = pattern?.exec(request.path);
  // Express can decode a parameter on a path before ruling out the request method.
  const match = matchedMethod ?? readWithId.exec(request.path) ?? createWithId.exec(request.path);
  const segment = match?.[1] ?? match?.[2];
  // Express's router names the raw segment it failed to decode before invoking the controller.
  if (segment === undefined || error.message !== `Failed to decode param '${segment}'`) return;
  try {
    decodeURIComponent(segment);
  } catch {
    return matchedMethod ? invalidPathId() : notFound();
  }
}
