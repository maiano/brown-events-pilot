import { expect, it } from 'vitest';
import { graphKey, type GraphKey, type GraphNode } from '../../src/graph/graph-projection.js';
import { encodeSessionGraph } from '../../src/graph/graph-response.js';

it('preserves scalar encoding, null positions, typed identity and repeated branches', () => {
  const text = 'Quotes " and \\ with café 会议 😀\n\r\t\b\f\u0000\u001f';
  const session = graphKey('session', 1);
  const speaker = graphKey('speaker', 1);
  const graph = new Map<GraphKey, GraphNode>([
    [session, { scalars: { id: 1, text, empty: '', nullable: null }, navigations: { a: speaker, b: speaker, room: null } }],
    [speaker, { scalars: { id: 1, text }, navigations: { root: session, sessions: [session], empty: [] } }],
  ]);
  const entity = { id: 1, text, root: null, sessions: [null], empty: [] };
  expect(JSON.parse(encodeSessionGraph(graph, [1]))).toEqual({
    data: [{ id: 1, text, empty: '', nullable: null, a: entity, b: entity, room: null }],
  });
});

it('encodes and parses a graph beyond the native recursive stringification limit', () => {
  const count = 16_000;
  const graph = new Map<GraphKey, GraphNode>();
  for (let id = 1; id <= count; id++) {
    graph.set(graphKey('session', id), {
      scalars: { id },
      navigations: { next: [graphKey('session', id === count ? 1 : id + 1)] },
    });
  }
  const body = JSON.parse(encodeSessionGraph(graph, [1]));
  let node = body.data[0];
  for (let id = 1; id <= count; id++) {
    if (node.id !== id || node.next.length !== 1) throw new Error(`Broken graph at ${id}`);
    [node] = node.next;
  }
  expect(node).toBeNull();
});
