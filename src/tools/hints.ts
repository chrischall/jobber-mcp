/**
 * `_meta.mint` hints (the mcp-host context-groups contract): which canonical
 * group a tool belongs to, what kind of ask it answers, which argument takes
 * the person's subject, and the everyday words its name and description lack.
 * Inert data to any other client. Every tool here is in the `home` domain.
 */
import { mintMeta } from '@chrischall/mcp-utils/mint';

export const homeMeta = mintMeta('home');
