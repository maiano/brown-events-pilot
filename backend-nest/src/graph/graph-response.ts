import { graphKey, type GraphKey, type GraphNode } from './graph-projection.js';

type Frame =
  | { kind: 'node'; key: GraphKey | null }
  | { kind: 'leave'; key: GraphKey }
  | { kind: 'array'; keys: readonly GraphKey[]; index: number }
  | { kind: 'text'; value: string };

export function encodeSessionGraph(graph: ReadonlyMap<GraphKey, GraphNode>, rootIds: readonly number[]): string {
  const parts = ['{"data":['];
  const active = new Set<GraphKey>();
  const stack: Frame[] = [{ kind: 'array', keys: rootIds.map((id) => graphKey('session', id)), index: 0 }];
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
  parts.push('}');
  return parts.join('');
}
