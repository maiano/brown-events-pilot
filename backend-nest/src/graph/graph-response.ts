import { NotFoundException } from '@nestjs/common';
import { channel } from 'node:diagnostics_channel';
import { performance } from 'node:perf_hooks';
import type { LoadedGraph } from './graph-loader.js';
import { graphKey, materializeGraph, type EntityKind, type GraphKey, type GraphNode } from './graph-projection.js';

type Frame =
  | { kind: 'node'; key: GraphKey | null }
  | { kind: 'leave'; key: GraphKey }
  | { kind: 'array'; keys: readonly GraphKey[]; index: number }
  | { kind: 'text'; value: string };

type ResponseShape = 'sessions-envelope' | 'array' | 'detail';

const sessionsMetrics = channel('brown-events.sessions-graph');
const readMetrics = channel('brown-events.read-graph');

export function renderGraphResponse({ kind, rootIds, rows }: LoadedGraph, shape: ResponseShape): string {
  if (shape === 'detail' && rootIds.length === 0) {
    throw new NotFoundException({ statusCode: 404, code: 'NOT_FOUND', message: 'Resource not found' });
  }
  const start = performance.now();
  const graph = materializeGraph(rows);
  const materialized = performance.now();
  const json = encodeGraph(graph, kind, rootIds, shape);
  const metrics = shape === 'sessions-envelope' ? sessionsMetrics : readMetrics;
  // Subscribers measure in-memory work without adding response fields or SQL.
  if (metrics.hasSubscribers) {
    metrics.publish({
      rootRows: rootIds.length, graphRows: rows.length,
      materializeMs: materialized - start, encodeMs: performance.now() - materialized,
    });
  }
  return json;
}

export function encodeSessionGraph(graph: ReadonlyMap<GraphKey, GraphNode>, rootIds: readonly number[]): string {
  return encodeGraph(graph, 'session', rootIds, 'sessions-envelope');
}

export function encodeGraph(
  graph: ReadonlyMap<GraphKey, GraphNode>, kind: EntityKind, rootIds: readonly number[], shape: ResponseShape,
): string {
  const keys = rootIds.map((id) => graphKey(kind, id));
  const parts: string[] = [];
  const active = new Set<GraphKey>();
  let root: Frame;
  if (shape === 'detail') {
    root = { kind: 'node', key: keys[0] };
  } else {
    parts.push(shape === 'sessions-envelope' ? '{"data":[' : '[');
    root = { kind: 'array', keys, index: 0 };
  }
  const stack: Frame[] = [root];
  while (stack.length) {
    const frame = stack.pop()!;
    switch (frame.kind) {
      case 'text':
        parts.push(frame.value);
        break;
      case 'leave':
        active.delete(frame.key);
        parts.push('}');
        break;
      case 'array':
        if (frame.index === frame.keys.length) {
          parts.push(']');
        } else {
          if (frame.index > 0) parts.push(',');
          stack.push({ ...frame, index: frame.index + 1 }, { kind: 'node', key: frame.keys[frame.index] });
        }
        break;
      case 'node': {
        if (frame.key === null || active.has(frame.key)) {
          parts.push('null');
          break;
        }
        const node = graph.get(frame.key);
        if (!node) throw new Error('Graph encoder received a missing entity');
        active.add(frame.key);
        const fields = JSON.stringify(node.scalars);
        parts.push(fields.slice(0, -1));
        stack.push({ kind: 'leave', key: frame.key });
        for (const [name, target] of Object.entries(node.navigations).reverse()) {
          if (Array.isArray(target)) {
            stack.push({ kind: 'array', keys: target, index: 0 }, { kind: 'text', value: `,${JSON.stringify(name)}:[` });
          } else {
            stack.push({ kind: 'node', key: target }, { kind: 'text', value: `,${JSON.stringify(name)}:` });
          }
        }
        break;
      }
    }
  }
  if (shape === 'sessions-envelope') parts.push('}');
  return parts.join('');
}
