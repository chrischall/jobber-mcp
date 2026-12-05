import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkPackaging, checkReleaseFiles } from '@chrischall/mcp-utils/test';

const root = join(import.meta.dirname, '..');

describe('packaging', () => {
  // package.json files/bin/publishConfig, plugin.json `mcpServers` (Claude Code
  // ignores an `mcp` key) pointing at a real file, .mcp.json launching via npx,
  // the server.json 100-char description and schema, and the manifest schema.
  it('passes the fleet publish-time checks', () => {
    expect(checkPackaging({ root })).toEqual([]);
  });

  // release-please rewrites these through `extra-files`; a manifest missing
  // from that list drifts silently until a release PR fails CI.
  it('registers every version-bearing file with release-please, all in sync', () => {
    expect(checkReleaseFiles({ root, versionFiles: ['src/version.ts'] })).toEqual([]);
  });
});
