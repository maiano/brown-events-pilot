import { formatStoredTimestamp } from '../common/timestamps.js';

type Scalar = string | number | null;

export type Payloads = {
  conference: {
    id: number; title: string; description: string | null; location: string | null; venue: string | null;
    startDate: string; endDate: string; status: string; maxAttendees: number | null;
    organizerName: string | null; website: string | null;
  };
  session: {
    id: number; title: string; description: string | null; startTime: string; endTime: string; capacity: number;
    conferenceId: number; speakerId: number | null; roomId: number | null;
  };
  speaker: { id: number; firstName: string; lastName: string; bio: string | null; email: string | null };
  room: { id: number; name: string; capacity: number; location: string | null };
  attendee: { id: number; firstName: string; lastName: string; email: string };
  registration: { id: number; registeredAt: string; status: string; conferenceId: number; attendeeId: number };
};

export type EntityKind = keyof Payloads;
export type GraphRow = {
  [Kind in EntityKind]: { kind: Kind; id: number; payload: Payloads[Kind] }
}[EntityKind];

export type GraphKey = `${EntityKind}:${number}`;
type Navigation = GraphKey | GraphKey[] | null;
export type GraphNode = { scalars: Record<string, Scalar>; navigations: Record<string, Navigation> };

export function graphKey(kind: EntityKind, id: number): GraphKey {
  return `${kind}:${id}`;
}

export function materializeGraph(rows: readonly GraphRow[], isolatedSession = false): ReadonlyMap<GraphKey, GraphNode> {
  const graph = new Map<GraphKey, GraphNode>();
  for (const row of [...rows].sort((a, b) => a.id - b.id)) {
    const scalars = { ...row.payload };
    let navigations: GraphNode['navigations'];
    switch (row.kind) {
      case 'conference':
        Object.assign(scalars, {
          startDate: formatStoredTimestamp(row.payload.startDate), endDate: formatStoredTimestamp(row.payload.endDate),
        });
        navigations = { sessions: [], registrations: [] };
        break;
      case 'session':
        Object.assign(scalars, {
          startTime: formatStoredTimestamp(row.payload.startTime), endTime: formatStoredTimestamp(row.payload.endTime),
        });
        navigations = {
          conference: isolatedSession ? null : graphKey('conference', row.payload.conferenceId),
          speaker: isolatedSession || row.payload.speakerId === null ? null : graphKey('speaker', row.payload.speakerId),
          room: isolatedSession || row.payload.roomId === null ? null : graphKey('room', row.payload.roomId),
        };
        break;
      case 'registration':
        Object.assign(scalars, { registeredAt: formatStoredTimestamp(row.payload.registeredAt) });
        navigations = {
          conference: graphKey('conference', row.payload.conferenceId),
          attendee: graphKey('attendee', row.payload.attendeeId),
        };
        break;
      case 'attendee':
        navigations = { registrations: [] };
        break;
      case 'speaker':
      case 'room':
        navigations = { sessions: [] };
        break;
    }
    graph.set(graphKey(row.kind, row.id), { scalars, navigations });
  }

  for (const [key, node] of graph) {
    const collection = key.startsWith('session:') ? 'sessions' : 'registrations';
    for (const target of Object.values(node.navigations)) {
      if (typeof target !== 'string') continue;
      const inverse = graph.get(target)?.navigations[collection];
      if (!Array.isArray(inverse)) throw new Error('Graph projection is missing a required relationship');
      inverse.push(key);
    }
  }
  return graph;
}
