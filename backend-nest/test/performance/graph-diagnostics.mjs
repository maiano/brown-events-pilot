import { subscribe } from 'node:diagnostics_channel';

subscribe('brown-events.sessions-graph', (metrics) => {
  process.stdout.write(`M3_GRAPH ${JSON.stringify(metrics)}\n`);
});
