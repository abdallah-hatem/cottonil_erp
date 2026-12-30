/*
 * ZK attendance logs, as a machine pushes them (ADMS `POST /iclock/cdata?table=ATTLOG`) and as it
 * exports them to a USB stick (`*_attlog.dat`): one punch per line, the user number, then the
 * machine's local date and time, then status, verify mode and work code, tab- or space-separated.
 *
 *   1\t2026-11-03 08:12:45\t0\t1\t0\t0
 *       12	2026-11-03 16:01:09	1	1	0	0
 */

export interface ParsedPunch {
  pin: string;
  /** The machine's local wall time, `YYYY-MM-DDTHH:MM:SS`. */
  at: string;
}

const LINE = /^\s*(\d{1,9})\s+(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?(?:\s|$)/;

/** Every well-formed punch in the text; anything else (headers, blank or broken lines) is skipped. */
export function parseAttlog(text: string): { punches: ParsedPunch[]; skipped: number } {
  const punches: ParsedPunch[] = [];
  let skipped = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = LINE.exec(line);
    const valid =
      m &&
      Number(m[3]) >= 1 &&
      Number(m[3]) <= 12 &&
      Number(m[4]) >= 1 &&
      Number(m[4]) <= 31 &&
      Number(m[5]) <= 23 &&
      Number(m[6]) <= 59 &&
      Number(m[7] ?? 0) <= 59;
    if (!m || !valid) {
      skipped += 1;
      continue;
    }
    // Leading zeros are the same user: 0012 is 12.
    const pin = String(Number(m[1]));
    punches.push({ pin, at: `${m[2]}-${m[3]}-${m[4]}T${m[5]}:${m[6]}:${m[7] ?? '00'}` });
  }
  return { punches, skipped };
}

/** What a ZK machine asks for on `GET /iclock/cdata`: push every punch, as it happens. */
export function admsOptions(serialNumber: string): string {
  return [
    `GET OPTION FROM: ${serialNumber}`,
    'ATTLOGStamp=None',
    'OPERLOGStamp=9999',
    'ATTPHOTOStamp=None',
    'ErrorDelay=30',
    'Delay=10',
    'TransTimes=00:00;14:05',
    'TransInterval=1',
    'TransFlag=TransData AttLog',
    'TimeZone=2',
    'Realtime=1',
    'Encrypt=None',
  ].join('\n');
}

/**
 * The command a machine takes on `GET /iclock/getrequest` to push the punches of these days again,
 * both included (`YYYY-MM-DD`, the machine's own clock). The punches come as any others; the
 * protocol asks for everyone's, never one user's.
 */
export function fetchCommand(no: number, from: string, to: string): string {
  return `C:${no}:DATA QUERY ATTLOG StartTime=${from} 00:00:00\tEndTime=${to} 23:59:59`;
}

/** A machine's answers to its commands (`ID=12&Return=0&CMD=DATA`), one per line. */
export function parseReplies(text: string): { no: number; result: number }[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const fields = new URLSearchParams(line.trim());
    const [no, result] = [fields.get('ID') ?? '', fields.get('Return') ?? ''];
    if (!/^\d{1,9}$/.test(no) || !/^-?\d{1,9}$/.test(result)) return [];
    return [{ no: Number(no), result: Number(result) }];
  });
}
