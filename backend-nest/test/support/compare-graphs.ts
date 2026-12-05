import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { EntityKind, GraphRow } from '../../src/graph/graph-projection.js';
import type { GraphFixture } from '../fixtures/graph-fixtures.js';

export type Tree = string | number | null | Tree[] | { [key: string]: Tree };

export function expectedGraph(fixture: GraphFixture, rows: readonly GraphRow[] = fixture.rows) {
  const ids = rows.flatMap((row) => row.kind === 'session' && row.payload.conferenceId === fixture.conferenceId
    ? [row.id] : []);
  return { data: expectedRoots(rows, 'session', ids.sort((a, b) => a - b)) };
}

export function expectedRoots(rows: readonly GraphRow[], kind: EntityKind, ids: readonly number[]): Tree[] {
  const conferences = rows.filter((row) => row.kind === 'conference');
  const sessions = rows.filter((row) => row.kind === 'session');
  const registrations = rows.filter((row) => row.kind === 'registration');
  const speakers = rows.filter((row) => row.kind === 'speaker');
  const rooms = rows.filter((row) => row.kind === 'room');
  const attendees = rows.filter((row) => row.kind === 'attendee');

  // Independent fixture oracle follows the FKs from the source rows for each branch.
  function expand(row: GraphRow | undefined, ancestors: readonly GraphRow[]): Tree {
    if (!row || ancestors.includes(row)) return null;
    const path = [...ancestors, row];
    const other = <T extends GraphRow>(candidates: T[], id: number | null) =>
      expand(candidates.find((candidate) => candidate.id === id), path);
    const many = (candidates: GraphRow[]) => candidates.map((candidate) => expand(candidate, path));
    const p = row.payload;
    switch (row.kind) {
      case 'conference':
        return {
          ...p, startDate: row.payload.startDate.replace(' ', 'T'), endDate: row.payload.endDate.replace(' ', 'T'),
          sessions: many(sessions.filter(({ payload }) => payload.conferenceId === row.id)),
          registrations: many(registrations.filter(({ payload }) => payload.conferenceId === row.id)),
        };
      case 'session':
        return {
          ...p, startTime: row.payload.startTime.replace(' ', 'T'), endTime: row.payload.endTime.replace(' ', 'T'),
          conference: other(conferences, row.payload.conferenceId), speaker: other(speakers, row.payload.speakerId),
          room: other(rooms, row.payload.roomId),
        };
      case 'speaker':
        return { ...p, sessions: many(sessions.filter(({ payload }) => payload.speakerId === row.id)) };
      case 'room':
        return { ...p, sessions: many(sessions.filter(({ payload }) => payload.roomId === row.id)) };
      case 'registration':
        return {
          ...p, registeredAt: row.payload.registeredAt.replace(' ', 'T'),
          conference: other(conferences, row.payload.conferenceId), attendee: other(attendees, row.payload.attendeeId),
        };
      case 'attendee':
        return { ...p, registrations: many(registrations.filter(({ payload }) => payload.attendeeId === row.id)) };
    }
  }
  return ids.map((id) => expand(rows.find((row) => row.kind === kind && row.id === id), []));
}

function canonical(value: unknown, field?: string): string {
  if (Array.isArray(value)) {
    const members = value.map((member) => canonical(member));
    if (field === 'sessions' || field === 'registrations') members.sort();
    return `[${members.join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, member]) => `${JSON.stringify(key)}:${canonical(member, key)}`).join(',')}`;
  }
  return JSON.stringify(value);
}

export function compareGraphs(actual: unknown, expected: unknown): void {
  assert.equal(canonical(actual), canonical(expected));
}

export function compareGraphJson(actual: string, expected: unknown): void {
  const result = spawnSync('python3', ['-B', 'test/performance/graph_comparator.py'], {
    input: `[${actual},${JSON.stringify(expected)}]`, encoding: 'utf8',
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
}

export function reachedEntities(tree: Tree, kind: EntityKind): Set<string> {
  const keys = new Set<string>();
  const stack = [{ tree, kind }];
  const collectionKinds = { sessions: 'session', registrations: 'registration' } as const;
  while (stack.length) {
    const current = stack.pop()!;
    if (!current.tree || typeof current.tree !== 'object' || Array.isArray(current.tree)) continue;
    keys.add(`${current.kind}:${current.tree.id}`);
    for (const [k, v] of Object.entries(current.tree)) {
      if (Array.isArray(v) && (k === 'sessions' || k === 'registrations')) {
        for (const member of v) stack.push({ tree: member, kind: collectionKinds[k] });
      } else if (v && typeof v === 'object') {
        stack.push({ tree: v, kind: k as EntityKind });
      }
    }
  }
  return keys;
}
