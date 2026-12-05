import { beforeAll, describe, expect, it } from 'vitest';
import {
  annotationProblems,
  checkManifestRoster,
  listRegisteredTools,
  type ListedTool,
} from '@chrischall/mcp-utils/test';
import { join } from 'node:path';
import { JobberClient } from '../src/client.js';
import { HubRegistry } from '../src/hubs.js';
import { registerRecordTools } from '../src/tools/records.js';
import { registerHealthcheckTools } from '../src/tools/healthcheck.js';
import type { JobberTransport } from '../src/transport.js';

/**
 * Fleet annotation meta-test, over the REGISTERED tools/list rather than a
 * hand-kept list, so a new tool cannot skip the decision. `destructiveHint`
 * defaults to true whenever `readOnlyHint` is not true, so a forgotten one
 * publishes as destructive and nothing else fails.
 */
const stubTransport: JobberTransport = {
  get: async () => ({ status: 200, body: '' }),
  status: async () => ({ role: 'host', port: 37149 }),
};

let tools: ListedTool[];
beforeAll(async () => {
  const client = new JobberClient({ transport: stubTransport, hubs: new HubRegistry({}) });
  tools = await listRegisteredTools([
    (server) => registerRecordTools(server, client),
    (server) => registerHealthcheckTools(server, client),
  ]);
});

describe('every tool is annotated truthfully', () => {
  it('registers the full surface (guards against a registrar being dropped here)', () => {
    expect(tools).toHaveLength(7);
  });

  it('passes the fleet annotation rules', () => {
    expect(annotationProblems(tools)).toEqual([]);
  });

  it('marks only jobber_list_hubs closed-world — it reads local config, the rest reach the hub', () => {
    expect(tools.filter((t) => t.annotations?.openWorldHint !== true).map((t) => t.name)).toEqual([
      'jobber_list_hubs',
    ]);
  });

  it('is read-only end to end (jobber-mcp has no write tools)', () => {
    expect(tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name)).toEqual([]);
  });

  it('manifest.json lists exactly the registered tools', () => {
    expect(checkManifestRoster({ root: join(import.meta.dirname, '..'), registered: tools })).toEqual([]);
  });
});
