import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  DEFAULT_PAY_RULES,
  attendanceFromPunches,
  checkDigit,
  minutesOf,
  normalizePayRules,
  resolveLevel,
  totalLateMinutes,
  type ViolationLevel,
} from '@cottonil/shared';

/*
 * Demo data: 500 synthetic employees with levels, pay, social insurance and fingerprint IDs, two
 * registered ZK machines and two months of fingerprint punches (October and November 2026) with
 * the attendance built from them, plus penalties and incentives, so the payroll has something to
 * calculate. Every name and number is made up. Run `pnpm --filter api run seed` first (users,
 * departments, rules, levels), then `pnpm --filter api run seed:demo`. A rerun adds nothing once
 * the demo employees exist. The random choices come from a fixed seed, so every run makes the
 * same people.
 */
const db = new PrismaClient();
const COUNT = 500;
const MARK = 'demo-seed';
const MONTHS = ['2026-10', '2026-11'];

// Mulberry32: a small seeded generator, so the demo is the same every time.
let state = 20261230;
function random() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (lo: number, hi: number) => lo + Math.floor(random() * (hi - lo + 1));
const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
const chance = (p: number) => random() < p;
const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const quarter = (max: number) => int(0, max * 4) / 4;

const male = [
  'محمد',
  'أحمد',
  'محمود',
  'مصطفى',
  'عمر',
  'كريم',
  'يوسف',
  'حسن',
  'علي',
  'إبراهيم',
  'خالد',
  'طارق',
  'عمرو',
  'هشام',
  'وليد',
  'شريف',
  'سامح',
  'إسلام',
  'مينا',
  'بيتر',
];
const female = [
  'منى',
  'سلمى',
  'فاطمة',
  'مريم',
  'نورهان',
  'آية',
  'هبة',
  'دينا',
  'رنا',
  'سارة',
  'ياسمين',
  'إيمان',
  'شيماء',
  'أسماء',
  'مارينا',
  'نادية',
  'هالة',
  'ريهام',
  'دعاء',
  'رحاب',
];
const fathers = [
  'محمد',
  'أحمد',
  'عبد الله',
  'عبد الرحمن',
  'السيد',
  'حسين',
  'جمال',
  'سعيد',
  'فتحي',
  'عادل',
  'صلاح',
  'نبيل',
  'رمضان',
  'جرجس',
  'منصور',
  'فؤاد',
];
const families = [
  'حسن',
  'عبد العزيز',
  'الشافعي',
  'المصري',
  'سليمان',
  'عثمان',
  'النجار',
  'الشريف',
  'رزق',
  'بدوي',
  'زكي',
  'شحاتة',
  'عوض',
  'فهمي',
  'حنا',
  'إسماعيل',
];
const titles: Record<string, string[]> = {
  Sewing: ['Sewing machine operator', 'Overlock operator', 'Line leader'],
  Cutting: ['Cutter', 'Spreader', 'Cutting supervisor'],
  Quality: ['Quality inspector', 'Quality controller'],
  Embroidery: ['Embroidery operator', 'Designer'],
  Packing: ['Packer', 'Folding operator'],
  Warehouse: ['Storekeeper', 'Forklift driver', 'Warehouse clerk'],
};
// Basic salary range (EGP) and share of the employees, by level.
const levelPay: Record<string, { share: number; lo: number; hi: number }> = {
  Worker: { share: 0.62, lo: 7000, hi: 10000 },
  'Skilled worker': { share: 0.25, lo: 9500, hi: 15000 },
  Supervisor: { share: 0.1, lo: 14000, hi: 22000 },
  Management: { share: 0.03, lo: 25000, hi: 45000 },
};

/** A well-formed synthetic national ID for a birth date (Cairo, governorate 01). */
function nationalId(birth: Date, serial: number, female: boolean): string {
  const century = birth.getUTCFullYear() >= 2000 ? '3' : '2';
  const yy = pad(birth.getUTCFullYear() % 100);
  const genderDigit = female ? int(0, 4) * 2 : int(0, 4) * 2 + 1;
  const first13 =
    century +
    yy +
    pad(birth.getUTCMonth() + 1) +
    pad(birth.getUTCDate()) +
    '01' +
    pad(serial % 1000, 3) +
    genderDigit;
  return first13 + checkDigit(first13);
}

async function seed() {
  if (process.env.NODE_ENV === 'production') throw Error('Demo data is for local use only');
  const hr = await db.user.findUnique({ where: { email: 'hr@cottonil.example' } });
  if (!hr) throw Error('Run the base seed first (pnpm --filter api run seed)');
  // Everything goes into the HR demo user's company.
  const { tenantId } = hr;
  const actor = { tenantId, hrId: hr.id };
  const departments = await db.department.findMany({ where: { tenantId, isActive: true } });
  const levels = await db.employeeLevel.findMany({ where: { tenantId, isActive: true } });
  const violations = await db.violation.findMany({ where: { tenantId, isActive: true } });
  const manualTypes = await db.incentiveType.findMany({
    where: { tenantId, isActive: true, trigger: 'MANUAL' },
  });
  const scales = await db.levelPenaltyScale.findMany({ where: { tenantId } });
  const values = await db.levelIncentiveValue.findMany({ where: { tenantId } });
  if (!departments.length || !levels.length) throw Error('Run the base seed first');
  const levelByName = new Map(levels.map((l) => [l.nameEn, l]));

  if ((await db.employee.count({ where: { tenantId, fingerprint: MARK } })) >= COUNT) {
    console.log('Demo employees already exist.');
    await fingerprints(actor);
    return;
  }

  // ── Employees ────────────────────────────────────────────────────────────
  const taken = new Set(
    (await db.employee.findMany({ where: { tenantId }, select: { nationalId: true } })).map(
      (e) => e.nationalId,
    ),
  );
  const people = [];
  for (let i = 0; i < COUNT; i++) {
    const isFemale = chance(0.55);
    const fullName = `${pick(isFemale ? female : male)} ${pick(fathers)} ${pick(families)}`;
    const birth = new Date(Date.UTC(int(1970, 2004), int(0, 11), int(1, 28)));
    let id = nationalId(birth, i, isFemale);
    while (taken.has(id)) id = nationalId(birth, int(0, 999), isFemale);
    taken.add(id);
    const roll = random();
    let acc = 0;
    const levelName =
      Object.entries(levelPay).find(([, v]) => (acc += v.share) >= roll)?.[0] ?? 'Worker';
    const band = levelPay[levelName]!;
    const department = pick(departments);
    const basic = int(band.lo, band.hi) * 100;
    // Most started years ago; a few this autumn, some in the middle of a month.
    const start =
      i % 50 === 0
        ? new Date(Date.UTC(2026, int(9, 10), int(2, 25)))
        : new Date(Date.UTC(int(2015, 2025), int(0, 11), int(1, 28)));
    const insured = chance(0.88);
    people.push({
      tenantId,
      fullName,
      nationalId: id,
      birthDate: birth,
      departmentId: department.id,
      jobTitle: pick(titles[department.nameEn] ?? ['Operator']),
      startDate: start,
      createdBy: hr.id,
      requestKey: randomUUID(),
      fingerprint: MARK,
      // A handful have no salary yet, so the run shows who it leaves out.
      basicSalary: i % 97 === 5 ? null : BigInt(basic),
      allowances: BigInt(chance(0.6) ? int(3, 15) * 10000 : 0),
      insuranceStatus: insured ? ('INSURED' as const) : ('NOT_INSURED' as const),
      insuranceNumber: insured ? String(10_000_000 + i * 7919 + int(0, 7000)).slice(0, 9) : null,
      insuredWage: insured
        ? BigInt(Math.round((basic * (0.6 + random() * 0.4)) / 100) * 100)
        : null,
      insuranceStartDate: insured ? start : null,
      levelId: levelByName.get(levelName)?.id ?? null,
    });
  }
  // Insurance numbers must be unique: nudge any repeat.
  const numbers = new Set<string>();
  for (const p of people) {
    while (p.insuranceNumber && numbers.has(p.insuranceNumber))
      p.insuranceNumber = String(Number(p.insuranceNumber) + 1);
    if (p.insuranceNumber) numbers.add(p.insuranceNumber);
  }
  await db.employee.createMany({ data: people });
  const created = await db.employee.findMany({
    where: { tenantId, fingerprint: MARK },
    select: { id: true, startDate: true, levelId: true },
  });
  await db.audit.createMany({
    data: created.map((e) => ({
      tenantId,
      userId: hr.id,
      action: 'hr.employee.created',
      recordId: e.id,
    })),
  });
  console.log(`Employees: ${created.length}`);

  // ── Attendance, penalties and incentives for each month ─────────────────
  const counted = new Map<string, number>(); // approved penalties so far, by employee + violation
  for (const month of MONTHS) {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const last = new Date(Date.UTC(y, m, 0));
    const working = created.filter((e) => e.startDate <= last);
    const penalties = [];
    for (const e of working) {
      if (!violations.length || !chance(0.08)) continue;
      const violation = pick(violations);
      const key = `${e.id}:${violation.id}`;
      const prior = counted.get(key) ?? 0;
      const own = scales.find((s) => s.levelId === e.levelId && s.violationId === violation.id);
      // The employee's level's own scale for the violation, else the violation's.
      const scale = (own?.levels ?? violation.levels) as unknown as ViolationLevel[];
      const { level, action, days } = resolveLevel(prior, scale);
      // November keeps a few pending, so approval shows what is waiting.
      const pending = month === '2026-11' && chance(0.15);
      if (!pending) counted.set(key, prior + 1);
      penalties.push({
        tenantId,
        employeeId: e.id,
        violationId: violation.id,
        date: new Date(Date.UTC(y, m - 1, int(1, 28))),
        status: pending ? ('PENDING' as const) : ('APPROVED' as const),
        level,
        action,
        days,
        createdBy: hr.id,
        decidedAt: pending ? null : new Date(),
      });
    }
    await db.penaltyRecord.createMany({ data: penalties });

    const incentives = [];
    for (const e of working) {
      if (!manualTypes.length || !chance(0.12)) continue;
      const type = pick(manualTypes);
      const own = values.find((v) => v.levelId === e.levelId && v.typeId === type.id);
      const pending = month === '2026-11' && chance(0.15);
      incentives.push({
        tenantId,
        employeeId: e.id,
        typeId: type.id,
        date: new Date(Date.UTC(y, m - 1, int(1, 28))),
        status: pending ? ('PENDING' as const) : ('APPROVED' as const),
        basis: type.basis,
        value: own?.value ?? type.value,
        createdBy: hr.id,
        decidedAt: pending ? null : new Date(),
      });
    }
    await db.incentiveRecord.createMany({ data: incentives });
    console.log(
      `${month}: employees ${working.length}, penalties ${penalties.length}, incentives ${incentives.length}`,
    );
  }
  await fingerprints(actor);
}

/** Minutes after midnight → a wall time on a day of `month`, as the machines store it. */
const wall = (y: number, m: number, day: number, minutes: number) =>
  new Date(Date.UTC(y, m - 1, day, Math.floor(minutes / 60), minutes % 60, int(0, 59)));

/**
 * The fingerprint side of the demo: two registered machines, a machine user number for every
 * demo employee, a month of punches each for October and November against their level's shift
 * (mostly on time, some late, a few early leaves, forgotten check-outs, absences and leave days),
 * and the attendance built from them. A month that already has demo punches is left as it is.
 */
async function fingerprints({ tenantId, hrId }: { tenantId: string; hrId: string }) {
  for (const [serialNumber, name] of [
    ['DEMO-ZK-GATE1', 'Main gate'],
    ['DEMO-ZK-GATE2', 'Warehouse gate'],
  ] as const)
    await db.attendanceDevice.upsert({
      where: { serialNumber },
      create: { tenantId, serialNumber, name },
      update: {},
    });
  const employees = await db.employee.findMany({
    where: { tenantId, fingerprint: MARK },
    select: { id: true, code: true, startDate: true, levelId: true, fingerprintId: true },
    orderBy: { codeNumber: 'asc' },
  });
  for (const [index, e] of employees.entries())
    if (!e.fingerprintId) {
      e.fingerprintId = String(1000 + index);
      await db.employee.update({
        where: { id: e.id, tenantId },
        data: { fingerprintId: e.fingerprintId },
      });
    }
  const [settings, levels] = await Promise.all([
    db.payRuleSettings.findUnique({ where: { tenantId } }),
    db.employeeLevel.findMany({ where: { tenantId }, select: { id: true, payRules: true } }),
  ]);
  const defaults = normalizePayRules(settings?.rules ?? DEFAULT_PAY_RULES);
  const rulesOf = (levelId: string | null) => {
    const own = levels.find((l) => l.id === levelId)?.payRules;
    return own ? normalizePayRules(own) : defaults;
  };
  const shiftOf = (levelId: string | null) => rulesOf(levelId).shift;
  const lateBy = [5, 10, 12, 20, 25, 35, 45, 55, 70, 90, 130, 180];

  for (const month of MONTHS) {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const from = new Date(Date.UTC(y, m - 1, 1));
    const to = new Date(Date.UTC(y, m, 1));
    const pins = employees.map((e) => e.fingerprintId!);
    if (
      await db.punch.count({ where: { tenantId, pin: { in: pins }, at: { gte: from, lt: to } } })
    ) {
      await overtimeTopUp(tenantId, employees, shiftOf, y, m, from, to);
      continue;
    }
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const punches: { tenantId: string; source: string; pin: string; at: Date }[] = [];
    const months: Prisma.AttendanceMonthCreateManyInput[] = [];
    for (const e of employees) {
      if (e.startDate >= to) continue;
      const shift = shiftOf(e.levelId);
      const start = minutesOf(shift.start);
      const end = minutesOf(shift.end);
      const firstDay = e.startDate >= from ? e.startDate.getUTCDate() : 1;
      const leave = chance(0.25) ? int(1, 2) : 0;
      const habituallyLate = chance(0.15);
      // Some people take overtime regularly, and a few come in on a rest day.
      const stayer = chance(0.3);
      const byDay = new Map<number, number[]>();
      let leaveLeft = leave;
      const leaveDates: number[] = [];
      for (let day = firstDay; day <= days; day++) {
        const weekday = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
        if (!shift.weekdays.includes(weekday)) {
          if (stayer && chance(0.15)) {
            const source = pick(['DEMO-ZK-GATE1', 'DEMO-ZK-GATE2']);
            const inAt = start - int(0, 15);
            const times = [inAt, inAt + int(4, 8) * 60];
            byDay.set(day, times);
            for (const time of times)
              punches.push({ tenantId, source, pin: e.fingerprintId!, at: wall(y, m, day, time) });
          }
          continue;
        }
        if (leaveLeft > 0 && chance(0.1)) {
          leaveLeft -= 1;
          leaveDates.push(day);
          continue; // on leave: no punch
        }
        if (chance(0.025)) continue; // absent
        const late = chance(habituallyLate ? 0.35 : 0.06);
        const inAt = late ? start + pick(lateBy) : start - int(0, 25);
        const times = [inAt];
        if (!chance(0.02)) {
          // A forgotten check-out leaves one punch.
          // Some leave early, some stay on for overtime (now and then past 19:00).
          times.push(
            chance(0.04)
              ? end - int(10, 70)
              : stayer && chance(0.4)
                ? end + int(30, 240)
                : end + int(0, 25),
          );
        }
        byDay.set(day, times);
        const source = pick(['DEMO-ZK-GATE1', 'DEMO-ZK-GATE2']);
        for (const time of times)
          punches.push({ tenantId, source, pin: e.fingerprintId!, at: wall(y, m, day, time) });
      }
      const built = attendanceFromPunches({
        year: y,
        month: m,
        shift,
        firstDay,
        lastDay: days,
        punches: byDay,
        doubleTapMinutes: rulesOf(e.levelId).doubleTapMinutes,
        leaveDates,
      });
      months.push({
        tenantId,
        employeeId: e.id,
        month,
        workDays: built.workDays,
        absentDates: built.absentDates,
        paidLeaveDates: leaveDates,
        absentDays: built.absentDates.length,
        paidLeaveDays: leaveDates.length,
        unpaidLeaveDays: 0,
        lateEntries: built.lateEntries as unknown as Prisma.InputJsonValue,
        lateMinutes: totalLateMinutes(built.lateEntries),
        earlyEntries: built.earlyEntries as unknown as Prisma.InputJsonValue,
        earlyMinutes: totalLateMinutes(built.earlyEntries),
        noPunchDays: built.noPunchDays,
        missingPunchDays: built.missingPunchDays,
        overtimeEntries: built.overtimeEntries as unknown as Prisma.InputJsonValue,
        overtimeMinutes: built.overtimeEntries.reduce((sum, o) => sum + o.minutes, 0),
        fromPunches: true,
        updatedBy: hrId,
      });
    }
    for (let i = 0; i < punches.length; i += 5000)
      await db.punch.createMany({ data: punches.slice(i, i + 5000), skipDuplicates: true });
    await db.attendanceMonth.deleteMany({
      where: { tenantId, month, employeeId: { in: employees.map((e) => e.id) } },
    });
    await db.attendanceMonth.createMany({ data: months });
    console.log(`${month}: ${punches.length} punches, attendance for ${months.length}`);
  }
}

/**
 * Demo data made before overtime was read from the punches has hardly any: add, never remove, a
 * later check-out on some working days and a few worked rest days (marked `DEMO-ZK-OT`, once per
 * month). Build the month from fingerprints on Attendance afterwards to pick them up.
 */
async function overtimeTopUp(
  tenantId: string,
  employees: {
    id: string;
    fingerprintId: string | null;
    levelId: string | null;
    startDate: Date;
  }[],
  shiftOf: (levelId: string | null) => { start: string; end: string; weekdays: number[] },
  y: number,
  m: number,
  from: Date,
  to: Date,
) {
  const month = `${y}-${String(m).padStart(2, '0')}`;
  if (
    await db.punch.count({ where: { tenantId, source: 'DEMO-ZK-OT', at: { gte: from, lt: to } } })
  ) {
    console.log(`${month}: punches already there`);
    return;
  }
  const existing = await db.punch.findMany({
    where: {
      tenantId,
      pin: { in: employees.map((e) => e.fingerprintId!) },
      at: { gte: from, lt: to },
    },
    select: { pin: true, at: true },
  });
  const punchedDays = new Set(existing.map((p) => `${p.pin}:${p.at.getUTCDate()}`));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const added: { tenantId: string; source: string; pin: string; at: Date }[] = [];
  for (const e of employees) {
    if (e.startDate >= to || !chance(0.3)) continue;
    const shift = shiftOf(e.levelId);
    const start = minutesOf(shift.start);
    const end = minutesOf(shift.end);
    for (let day = 1; day <= days; day++) {
      const weekday = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
      const pin = e.fingerprintId!;
      if (shift.weekdays.includes(weekday)) {
        if (punchedDays.has(`${pin}:${day}`) && chance(0.4))
          added.push({
            tenantId,
            source: 'DEMO-ZK-OT',
            pin,
            at: wall(y, m, day, end + int(30, 240)),
          });
      } else if (chance(0.15)) {
        const inAt = start - int(0, 15);
        added.push({ tenantId, source: 'DEMO-ZK-OT', pin, at: wall(y, m, day, inAt) });
        added.push({
          tenantId,
          source: 'DEMO-ZK-OT',
          pin,
          at: wall(y, m, day, inAt + int(4, 8) * 60),
        });
      }
    }
  }
  await db.punch.createMany({ data: added, skipDuplicates: true });
  console.log(`${month}: ${added.length} overtime punches added; build the month to use them`);
}

seed().finally(() => db.$disconnect());
