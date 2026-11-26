import type { IncomingMessage, ServerResponse } from 'node:http';
import { invalidPathId } from './path-id.pipe.js';

const readWithId = /^\/api\/(?:conferences\/([^/]+)(?:\/(?:sessions|registrations))?|sessions\/([^/]+))\/?$/i;

export function handlePathIdDecodeError(
  error: unknown, request: IncomingMessage & { readonly path: string },
  _response: ServerResponse, next: (error: unknown) => void,
): void {
  if (request.method === 'GET' && error instanceof URIError && 'status' in error && error.status === 400) {
    const match = readWithId.exec(request.path);
    // Express's router names the raw segment it failed to decode before invoking the controller.
    if (match && error.message === `Failed to decode param '${match[1] ?? match[2]}'`) {
      next(invalidPathId());
      return;
    }
  }
  next(error);
}
