import { monthBeforeStart } from './preview';

test('month before start refused, start month accepted on its last day, later month accepted', () => {
  expect(monthBeforeStart('2026-10', '2026-11-30')).toBe(true);
  // Starting on the month's last day is still starting during it.
  expect(monthBeforeStart('2026-11', '2026-11-30')).toBe(false);
  expect(monthBeforeStart('2026-11', '2026-11-01')).toBe(false);
  expect(monthBeforeStart('2026-12', '2026-11-30')).toBe(false);
  // Across a year end.
  expect(monthBeforeStart('2026-12', '2027-01-01')).toBe(true);
  expect(monthBeforeStart('2027-01', '2026-12-31')).toBe(false);
});
