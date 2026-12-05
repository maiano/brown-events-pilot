import { subscribe } from 'node:diagnostics_channel';

function report(metrics) {
  process.stdout.write(`M3_GRAPH ${JSON.stringify(metrics)}\n`);
}

subscribe('brown-events.sessions-graph', report);
subscribe('brown-events.read-graph', report);
