import { join } from 'node:path';
import { defineServerBootSuite } from '@chrischall/mcp-utils/test';

/**
 * Boots the REAL built artifacts (the npm bin with node_modules, and the .mcpb
 * bundle alone in a bare directory) and runs an `initialize` + `tools/list`
 * handshake. The unit suite mocks the transport, so it can never catch a `bin`
 * pointing at a path tsc did not emit, or an eager import the bundle does not
 * ship. No hub is configured on purpose: the server must still boot and answer
 * the host's install-time probe (the deferred-config-error contract).
 */
defineServerBootSuite({
  root: join(import.meta.dirname, '..'),
  // A floor, not an exact count: PR CI runs the branch merged with main.
  minTools: 7,
  mustInclude: ['jobber_healthcheck', 'jobber_list_invoices'],
  blankEnv: ['JOBBER_HUB_ID', 'JOBBER_HUBS'],
});
