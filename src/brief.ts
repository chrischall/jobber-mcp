/**
 * `view: 'brief'` for the canonical reads: one line per item, shaped
 * `title — <ISO date | no date> — <status>` (the mcp-host context-groups
 * contract), so a host can count and speak items without parsing a provider's
 * page. The line itself — the 120-char cap, the title floor, the escaping —
 * is mcp-utils' `briefLine`; this module only knows how the hub writes dates
 * and which slots a visit or an invoice fills.
 */
import { briefLine, inBriefWindow } from '@chrischall/mcp-utils';
import type { Appointment, CardRecord } from './parse.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The hub's `Jun 28, 2026` (or `June 28, 2026`) as `2026-06-28`; null when it is not that shape. */
export function isoDate(hubDate: string | null): string | null {
  const m = hubDate?.match(/\b([A-Za-z]{3})[A-Za-z]*\.? (\d{1,2}), (\d{4})\b/);
  if (!m) return null;
  const month = MONTHS.indexOf((m[1] as string).toLowerCase());
  if (month < 0) return null;
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${(m[2] as string).padStart(2, '0')}`;
}

/** The due date an invoice card's metadata rows carry (`… | Due Apr 07, 2026`), as ISO. */
export function invoiceDue(record: CardRecord): string | null {
  for (const row of record.details) {
    const due = isoDate(row.match(/\bDue\s+(.+)$/i)?.[1] ?? null);
    if (due) return due;
  }
  return null;
}

/** Invoices still owed: every list section except `Paid`. */
export function isOpenInvoice(record: CardRecord): boolean {
  return !/^paid$/i.test(record.section?.trim() ?? '');
}

/**
 * The records due inside the inclusive `YYYY-MM-DD` range, judged on the same
 * due date the brief line prints, plus one sentence per kind of record the
 * range hides that a person asking "what's due" would still want to hear of:
 * an invoice owed from before the range (the overdue ones), and any record
 * whose due date cannot be read. With no range, every record and no sentence.
 */
export function dueInRange(
  records: CardRecord[],
  start?: string,
  end?: string,
): { records: CardRecord[]; leftOut: string[] } {
  const kept = records.filter((r) => inBriefWindow(invoiceDue(r), start, end));
  const out = records.filter((r) => !kept.includes(r));
  const undated = out.filter((r) => invoiceDue(r) === null).length;
  const earlier = out.filter((r) => {
    const due = invoiceDue(r);
    return due !== null && start !== undefined && due < start && isOpenInvoice(r);
  }).length;
  return {
    records: kept,
    leftOut: [
      ...(earlier > 0 ? [`${earlier} still owed, due before ${start}, not listed`] : []),
      ...(undated > 0 ? [`${undated} with no due date, not listed`] : []),
    ],
  };
}

/**
 * Visits dated inside the inclusive `YYYY-MM-DD` range. A visit whose date
 * cannot be read is kept: nothing says it falls outside the range.
 */
export function inRange(appointments: Appointment[], start?: string, end?: string): Appointment[] {
  return appointments.filter((a) => {
    const day = isoDate(a.date);
    if (!day) return true;
    return (start === undefined || day >= start) && (end === undefined || day <= end);
  });
}

/** `Visit 9:00am at 123 Elm St — 2026-06-28 — upcoming` (status: the hub's group, plus `confirmed`). */
export function appointmentLine(a: Appointment): string {
  const title = ['Visit', a.time, a.location ? `at ${a.location}` : null].filter(Boolean).join(' ');
  const status = [a.group?.toLowerCase() ?? 'scheduled', a.confirmed === true ? 'confirmed' : null]
    .filter(Boolean)
    .join(', ');
  return briefLine({ title, date: isoDate(a.date), status });
}

/** `#14992 Quarterly Service — 2026-01-01 — overdue` (status: the list section it sits under). */
export function invoiceLine(r: CardRecord): string {
  const title = [r.number, r.title].filter(Boolean).join(' ') || 'Invoice';
  return briefLine({ title, date: invoiceDue(r), status: r.section?.toLowerCase() ?? 'open' });
}
