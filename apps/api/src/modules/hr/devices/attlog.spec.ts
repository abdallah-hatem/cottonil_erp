import { admsOptions, fetchCommand, parseAttlog, parseReplies } from './attlog.pure';

test('reads pushed and exported ZK attendance lines and skips the rest', () => {
  const text = [
    '1\t2026-11-03 08:12:45\t0\t1\t0\t0',
    '      0012\t2026-11-03 16:01:09\t1\t1\t0\t0',
    '7 2026-11-04 07:58',
    'PIN\tTime',
    '8\t2026-13-04 07:58:00',
    '',
  ].join('\r\n');
  expect(parseAttlog(text)).toEqual({
    punches: [
      { pin: '1', at: '2026-11-03T08:12:45' },
      { pin: '12', at: '2026-11-03T16:01:09' },
      { pin: '7', at: '2026-11-04T07:58:00' },
    ],
    skipped: 2,
  });
  expect(admsOptions('ABC123')).toMatch(/^GET OPTION FROM: ABC123\nATTLOGStamp=None/);
});

test('asks a machine for past days and reads its answers', () => {
  expect(fetchCommand(3, '2026-11-01', '2026-11-30')).toBe(
    'C:3:DATA QUERY ATTLOG StartTime=2026-11-01 00:00:00\tEndTime=2026-11-30 23:59:59',
  );
  expect(
    parseReplies('ID=3&Return=0&CMD=DATA\r\nID=4&Return=-1004&CMD=DATA\n\nID=x&Return=0'),
  ).toEqual([
    { no: 3, result: 0 },
    { no: 4, result: -1004 },
  ]);
});
