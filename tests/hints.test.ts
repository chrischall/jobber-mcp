import { describe, expect, it } from 'vitest';
import {
  createTestHarness,
  expectCanonicalReadContract,
  expectMintHintContract,
  listRegisteredTools,
  mintHintReport,
  textOf,
  type ListedTool,
} from '@chrischall/mcp-utils/test';
import type { MintHint } from '@chrischall/mcp-utils/mint';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { JobberClient } from '../src/client.js';
import { HubRegistry } from '../src/hubs.js';
import { registerRecordTools } from '../src/tools/records.js';
import { registerHealthcheckTools } from '../src/tools/healthcheck.js';
import type { JobberTransport } from '../src/transport.js';
import { APPOINTMENTS_HTML, INVOICES_HTML, invoicesPage } from './fixtures/pages.js';

/**
 * Context-group hints (`_meta.mint`, the mcp-host contract), read off the
 * served `tools/list` — what a host actually sees.
 */
const HUB_A = '00000000-1111-2222-3333-444444444444';
const HUB_B = '55555555-6666-7777-8888-999999999999';

const BRIEF_LINE = /^.+ — (\d{4}-\d{2}-\d{2}|no date) — .+$/;

const TWO_HUBS = { JOBBER_HUBS: JSON.stringify([{ label: 'Pest', hubId: HUB_A }, { label: 'Lawn', hubId: HUB_B }]) };

async function harness(env: Record<string, string> = TWO_HUBS, pages: Record<string, string> = {}) {
  const requested: string[] = [];
  const transport: JobberTransport = {
    get: async (url) => {
      requested.push(url);
      const page = Object.keys(pages).find((p) => url.endsWith(`/${p}`));
      return { status: 200, body: page ? (pages[page] as string) : '<html><body>client_hubs</body></html>' };
    },
    status: async () => ({ role: 'host', port: 37149 }),
  };
  const client = new JobberClient({ transport, hubs: new HubRegistry(env as NodeJS.ProcessEnv) });
  const h = await createTestHarness((server) => {
    registerRecordTools(server, client);
    registerHealthcheckTools(server, client);
  });
  return { h, requested };
}

type Listed = ListedTool & {
  inputSchema: { properties?: Record<string, Record<string, unknown>> };
  _meta?: { mint?: MintHint };
};

/** The full tools/list (annotations, inputSchema and _meta) for a hub config. */
async function served(env: Record<string, string> = TWO_HUBS): Promise<Listed[]> {
  const transport: JobberTransport = {
    get: async () => ({ status: 200, body: '' }),
    status: async () => ({ role: 'host', port: 37149 }),
  };
  const client = new JobberClient({ transport, hubs: new HubRegistry(env as NodeJS.ProcessEnv) });
  return (await listRegisteredTools([
    (server) => registerRecordTools(server, client),
    (server) => registerHealthcheckTools(server, client),
  ])) as Listed[];
}

/**
 * A brief answer's lines. Every brief answers inside the untrusted-data
 * envelope as `data: string[]`, markers and note first — the shape the
 * mcp-host gateway reads.
 */
function briefData(result: CallToolResult): string[] {
  const raw = textOf(result);
  expect(raw.startsWith('{"untrusted_content":true,"note":')).toBe(true);
  const envelope = JSON.parse(raw) as { untrusted_content: boolean; note: string; data: string[] };
  expect(envelope.note).toContain('written by the service provider');
  return envelope.data;
}

/** The intent table: the decision this repo makes; the kit checks the rules. */
const EXPECTED_BY_INTENT = {
  'whats-on': ['jobber_list_appointments'],
  'whats-due': ['jobber_list_invoices'],
  lookup: ['jobber_list_quotes', 'jobber_list_work_requests', 'jobber_read_page', 'jobber_list_hubs'],
};

/**
 * Does a date window change what each canonical read answers? `ranged` reads
 * take `start`/`end`; a `standing` one answers the same whatever the window.
 */
const CANONICAL_DECISIONS = {
  // Visits are dated; one whose date cannot be read is always listed.
  jobber_list_appointments: 'ranged',
  // Invoices carry a due date; what the range leaves out is said in a note.
  jobber_list_invoices: 'ranged',
} as const;

describe('_meta.mint on tools/list', () => {
  it('meets the mcp-host hint contract: domain home on every tool but the healthcheck', async () => {
    expectMintHintContract(await served(), { prefix: 'jobber', domain: 'home' });
  });

  it('declares the intended intent per tool, canonical only on visits and invoices', async () => {
    const report = mintHintReport(await served(), { prefix: 'jobber', domain: 'home' });
    expect(report.byIntent).toEqual(EXPECTED_BY_INTENT);
    expect(report.canonical.sort()).toEqual(['jobber_list_appointments', 'jobber_list_invoices']);
  });

  it('records the range decision of every canonical read', async () => {
    expectCanonicalReadContract(await served(), CANONICAL_DECISIONS);
  });

  it('the canonical reads name the hub as their subject and take a range', async () => {
    const tools = await served();
    const on = tools.find((t) => t.name === 'jobber_list_appointments')!;
    expect(on._meta!.mint).toMatchObject({ subject: 'hub', when: { start: 'start', end: 'end' } });
    const due = tools.find((t) => t.name === 'jobber_list_invoices')!;
    expect(due._meta!.mint).toMatchObject({ subject: 'hub', when: { start: 'start', end: 'end' } });
    for (const t of [on, due]) expect(t.inputSchema.properties?.view?.enum, t.name).toEqual(['full', 'brief']);
    for (const t of tools.filter((x) => x._meta?.mint?.canonical === undefined)) {
      expect(t.inputSchema.properties ?? {}, t.name).not.toHaveProperty('view');
      expect(t.inputSchema.properties ?? {}, t.name).not.toHaveProperty('start');
      expect(t.inputSchema.properties ?? {}, t.name).not.toHaveProperty('end');
    }
  });
});

describe('hub labels as the subject enum', () => {
  it('publishes the configured hub labels — never a hub id — on every hub argument', async () => {
    const withHub = (await served()).filter((t) => 'hub' in (t.inputSchema.properties ?? {}));
    expect(withHub.length).toBe(5);
    for (const t of withHub) {
      const hub = t.inputSchema.properties!.hub!;
      expect(hub.enum, t.name).toEqual(['Pest', 'Lawn']);
      expect(JSON.stringify(hub), t.name).not.toContain(HUB_A);
    }
  });

  it('publishes no enum (never an empty one) when no hub is configured', async () => {
    const withHub = (await served({})).filter((t) => 'hub' in (t.inputSchema.properties ?? {}));
    expect(withHub.length).toBe(5);
    for (const t of withHub) {
      expect(t.inputSchema.properties!.hub, t.name).not.toHaveProperty('enum');
      expect(t.inputSchema.properties!.hub!.type, t.name).toBe('string');
    }
  });

  it('accepts a label in any case and still lets a raw hub id through', async () => {
    const { h, requested } = await harness();
    await h.callTool('jobber_list_appointments', { hub: 'lawn' });
    await h.callTool('jobber_list_appointments', { hub: HUB_A });
    await h.close();
    expect(requested[0]).toContain(HUB_B);
    expect(requested[1]).toContain(HUB_A);
  });
});

describe("view: 'brief'", () => {
  it('visits: one line per visit, title — ISO date — status', async () => {
    const { h } = await harness(TWO_HUBS, { appointments: APPOINTMENTS_HTML });
    // Visit locations are provider-written too, so the visit brief is fenced
    // like the invoice brief (it answered as bare text before mcp-utils 3.13).
    const lines = briefData(await h.callTool('jobber_list_appointments', { view: 'brief' }));
    await h.close();
    expect(lines).toEqual([
      'Visit 9:00am at 123 Elm St — 2026-06-28 — upcoming',
      'Visit at 123 Elm St — 2026-03-23 — past, confirmed',
    ]);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(120);
      expect(line).toMatch(BRIEF_LINE);
    }
  });

  it('visits: start/end keep the visits dated inside the inclusive range, in both views', async () => {
    const { h } = await harness(TWO_HUBS, { appointments: APPOINTMENTS_HTML });
    const brief = briefData(
      await h.callTool('jobber_list_appointments', { view: 'brief', start: '2026-06-28', end: '2026-06-28' }),
    );
    const full = JSON.parse(
      textOf(await h.callTool('jobber_list_appointments', { start: '2026-01-01', end: '2026-04-01' })),
    ) as { count: number };
    await h.close();
    expect(brief).toEqual(['Visit 9:00am at 123 Elm St — 2026-06-28 — upcoming']);
    expect(full.count).toBe(1);
  });

  it('invoices: one line per open invoice with its due date and section', async () => {
    const { h } = await harness(TWO_HUBS, { invoices: INVOICES_HTML });
    // Invoice titles are provider-written, so the lines answer inside the
    // untrusted-data envelope as `data: string[]` — marker and note first.
    const lines = briefData(await h.callTool('jobber_list_invoices', { view: 'brief', hub: 'Pest' }));
    await h.close();
    expect(lines).toEqual(['#14992 Quarterly Service — 2026-01-01 — overdue']);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(120);
      expect(line).toMatch(BRIEF_LINE);
    }
  });

  it('answers the single note line "-- none" when there is nothing to list', async () => {
    const { h } = await harness();
    const visits = briefData(await h.callTool('jobber_list_appointments', { view: 'brief' }));
    const invoices = briefData(await h.callTool('jobber_list_invoices', { view: 'brief' }));
    await h.close();
    // The brief always answers in the envelope, so the note rides in its data.
    expect(visits).toEqual(['-- none']);
    expect(invoices).toEqual(['-- none']);
  });

});

describe('jobber_list_invoices: a due-date range', () => {
  const DUE_PAGE = invoicesPage([
    { section: 'Awaiting Payment', number: '#101', title: 'Mowing', dates: 'Sent Feb 20, 2026 | Due Mar 02, 2026' },
    { section: 'Awaiting Payment', number: '#102', title: 'Edging', dates: 'Sent Feb 25, 2026 | Due Mar 08, 2026' },
    { section: 'Awaiting Payment', number: '#103', title: 'Mulch', dates: 'Sent Feb 27, 2026 | Due Mar 09, 2026' },
    { section: 'Awaiting Payment', number: '#104', title: 'Seeding', dates: 'Sent Feb 28, 2026' },
    { section: 'Overdue', number: '#099', title: 'Aeration', dates: 'Sent Jan 15, 2026 | Due Mar 01, 2026' },
    { section: 'Paid', number: '#090', title: 'Leaf removal', dates: 'Sent Jan 02, 2026 | Due Jan 16, 2026' },
    { section: 'Paid', number: '#100', title: 'Pruning', dates: 'Sent Feb 18, 2026 | Due Mar 04, 2026' },
    { section: 'Paid', number: '#089', title: 'Gutters', dates: 'Sent Jan 01, 2026' },
  ]);

  async function call(args: Record<string, unknown>, page = DUE_PAGE): Promise<CallToolResult> {
    const { h } = await harness(TWO_HUBS, { invoices: page });
    const result = await h.callTool('jobber_list_invoices', args);
    await h.close();
    return result;
  }
  const full = (r: CallToolResult) =>
    JSON.parse(textOf(r)) as {
      count: number;
      invoices: { number: string }[];
      left_out?: string[];
    };

  it('brief: keeps both inclusive ends, drops the day either side, and says what it left out', async () => {
    const lines = briefData(await call({ view: 'brief', start: '2026-03-02', end: '2026-03-08' }));
    expect(lines).toEqual([
      '-- 1 still owed, due before 2026-03-02, not listed',
      '-- 1 with no due date, not listed',
      '#101 Mowing — 2026-03-02 — awaiting payment',
      '#102 Edging — 2026-03-08 — awaiting payment',
    ]);
  });

  it('brief: either end works alone, and an open start leaves nothing earlier to mention', async () => {
    expect(briefData(await call({ view: 'brief', start: '2026-03-09' }))).toEqual([
      '-- 3 still owed, due before 2026-03-09, not listed',
      '-- 1 with no due date, not listed',
      '#103 Mulch — 2026-03-09 — awaiting payment',
    ]);
    expect(briefData(await call({ view: 'brief', end: '2026-03-01' }))).toEqual([
      '-- 1 with no due date, not listed',
      '#099 Aeration — 2026-03-01 — overdue',
    ]);
  });

  it('brief: an overdue invoice is still mentioned when nothing is due in the range', async () => {
    const lines = briefData(await call({ view: 'brief', start: '2026-05-01', end: '2026-05-31' }, INVOICES_HTML));
    expect(lines).toEqual(['-- 1 still owed, due before 2026-05-01, not listed', '-- none']);
  });

  it('brief: no dates lists every open invoice, undated ones included, with no note', async () => {
    expect(briefData(await call({ view: 'brief' }, DUE_PAGE))).toEqual([
      '#101 Mowing — 2026-03-02 — awaiting payment',
      '#102 Edging — 2026-03-08 — awaiting payment',
      '#103 Mulch — 2026-03-09 — awaiting payment',
      '#104 Seeding — no date — awaiting payment',
      '#099 Aeration — 2026-03-01 — overdue',
    ]);
  });

  it('full: filters on the due date, paid invoices included, and lists what it left out', async () => {
    const data = full(await call({ start: '2026-03-02', end: '2026-03-08' }));
    expect(data.invoices.map((i) => i.number)).toEqual(['#101', '#102', '#100']);
    expect(data.count).toBe(3);
    expect(data.left_out).toEqual([
      '1 still owed, due before 2026-03-02, not listed',
      '2 with no due date, not listed',
    ]);
  });

  it('full: an empty range is an empty list, and never blames the hub link or the layout', async () => {
    const data = full(await call({ start: '2025-01-01', end: '2025-01-31' }, INVOICES_HTML));
    expect(data).toMatchObject({ count: 0, invoices: [], left_out: [] });
    expect(JSON.stringify(data)).not.toMatch(/revoked|layout/);
  });

  it('full: no dates is every invoice in the same shape as before', async () => {
    const data = full(await call({}));
    expect(data.count).toBe(8);
    expect(data).not.toHaveProperty('left_out');
  });

  it('refuses a date that is not YYYY-MM-DD', async () => {
    expect((await call({ start: 'tomorrow' })).isError).toBe(true);
  });
});
