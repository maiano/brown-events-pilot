import { Injectable } from '@nestjs/common';
import { GraphLoader } from '../graph/graph-loader.js';
import { materializeGraph } from '../graph/graph-projection.js';
import { encodeSessionGraph } from '../graph/graph-response.js';
import { channel } from 'node:diagnostics_channel';
import { performance } from 'node:perf_hooks';

const graphMetrics = channel('brown-events.sessions-graph');

@Injectable()
export class ConferencesService {
  constructor(private readonly graphLoader: GraphLoader) {}

  async getSessions(id: number): Promise<string> {
    const { rootIds, rows } = await this.graphLoader.loadConferenceSessions(id);
    const start = performance.now();
    const graph = materializeGraph(rows);
    const materialized = performance.now();
    const json = encodeSessionGraph(graph, rootIds);
    // In-process subscribers can measure synthetic requests without adding HTTP fields or SQL.
    if (graphMetrics.hasSubscribers) {
      graphMetrics.publish({
        rootRows: rootIds.length, graphRows: rows.length,
        materializeMs: materialized - start, encodeMs: performance.now() - materialized,
      });
    }
    return json;
  }
}
