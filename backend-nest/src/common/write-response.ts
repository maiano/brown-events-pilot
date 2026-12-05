import { ConflictException, NotFoundException } from '@nestjs/common';
import type { LoadedGraph } from '../graph/graph-loader.js';
import { graphKey, materializeGraph, type GraphRow } from '../graph/graph-projection.js';
import { encodeGraph } from '../graph/graph-response.js';

export function notFound() {
  return new NotFoundException({ statusCode: 404, code: 'NOT_FOUND', message: 'Resource not found' });
}

export function duplicateRegistration() {
  return new ConflictException({
    statusCode: 409, code: 'DUPLICATE_REGISTRATION', message: 'Attendee is already registered for this conference',
  });
}

export function renderCreated(row: GraphRow): string {
  const { kind, id } = row;
  const session = kind === 'session';
  const json = encodeGraph(materializeGraph([row], session), kind, [id], 'detail');
  return session ? `{"data":${json}}` : json;
}

export function renderWritten({ kind, rootIds, rows }: LoadedGraph): string {
  const graph = materializeGraph(rows);
  if (kind === 'registration') {
    // Keep the FK edge in the loaded graph for historical branches and inverse membership.
    graph.get(graphKey(kind, rootIds[0]))!.navigations.conference = null;
  }
  return encodeGraph(graph, kind, rootIds, 'detail');
}
