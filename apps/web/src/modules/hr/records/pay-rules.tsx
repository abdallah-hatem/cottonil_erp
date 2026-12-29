'use client';
import { useState } from 'react';
import {
  DAY_MINUTES,
  LATENESS_BANDS_MAX,
  DOUBLE_TAP_MAX,
  OVERTIME_BANDS_MAX,
  payRulesIssues,
  type LatenessBand,
  type OvertimeBand,
  repetitionWindows,
  type PayRules,
  type RepetitionWindow,
} from '@cottonil/shared';
import { api } from '@/lib/api';
import { Checkbox } from '@/shared/checkbox';
import { Field, NumberInput } from '@/shared/form-dialog';
import { weekdayName } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { LoadFailure } from '@/shared/load-failure';
import { useText } from '@/shared/locale';
import { Choice } from '@/shared/select';
import { useData } from '@/shared/use-data';
import { useRecordText } from './labels';

type Loaded = PayRules & { updatedAt: string | null };

function withoutStamp({ updatedAt, ...rules }: Loaded): PayRules {
  void updatedAt;
  return rules;
}

/**
 * HR → Attendance rules: how payroll turns attendance and penalties into money — the day divisor,
 * the absence rate, lateness steps, overtime and the penalty repetition window.
 */
export function PayRulesForm() {
  const { t } = useText();
  const loaded = useData<Loaded>('hr/pay-rules');
  const [edits, setEdits] = useState<PayRules | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // What is on screen: the edits, else the saved rules (`updatedAt` is not part of them).
  const rules: PayRules | null = edits ?? (loaded.data && withoutStamp(loaded.data));

  if (loaded.failed)
    return (
      <LoadFailure
        text={t('Could not load the rules.', 'تعذر تحميل القواعد.')}
        again={loaded.reload}
      />
    );
  if (!rules) return <div className="skeleton edSkLong" aria-hidden="true" />;

  const issues = payRulesReady(rules) ? [] : ['incomplete'];
  const set = (patch: Partial<PayRules>) => {
    setMessage(null);
    setEdits({ ...rules!, ...patch });
  };

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<Loaded>('hr/pay-rules', rules!, undefined, { method: 'PUT' });
      loaded.set(res.data);
      setEdits(null);
      setMessage({
        ok: true,
        text: t(
          'Saved. Draft payrolls use them when next calculated.',
          'تم الحفظ. تُطبق على مسيرات الرواتب المسودة عند إعادة حسابها.',
        ),
      });
    } catch {
      setMessage({
        ok: false,
        text: t(
          'Could not save. Check the values and retry.',
          'تعذر الحفظ. راجع القيم وحاول مرة أخرى.',
        ),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{t('Attendance rules', 'قواعد الحضور والخصم')}</h1>
          <p>
            {t(
              'How payroll turns attendance and penalties into pay. Approved months keep the rules they were calculated with.',
              'كيف يحوّل قسم الرواتب الحضور والجزاءات إلى أجر. تحتفظ الشهور المعتمدة بالقواعد التي حُسبت بها.',
            )}
          </p>
        </div>
        <button
          type="button"
          className="primary actionLink"
          disabled={busy || issues.length > 0}
          onClick={save}
        >
          <Icon name="check" />
          {busy ? t('Saving…', 'جار الحفظ…') : t('Save rules', 'حفظ القواعد')}
        </button>
      </div>
      {message ? (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'prNotice' : 'nhAlert lmAlert'}
        >
          {message.text}
        </p>
      ) : null}
      <PayRulesFields rules={rules} set={set} />
    </>
  );
}

/** Every attendance rule as fields: the company default's form and each level's own. */
export function PayRulesFields({
  rules,
  set,
}: {
  rules: PayRules;
  set: (patch: Partial<PayRules>) => void;
}) {
  const { t, ar } = useText();
  const words = useRecordText();
  const setLateness = (patch: Partial<PayRules['lateness']>) =>
    set({ lateness: { ...rules.lateness, ...patch } });
  const ot = rules.overtime;
  const setOt = (patch: Partial<PayRules['overtime']>) => set({ overtime: { ...ot, ...patch } });
  return (
    <div className="prCards">
      <section className="box prCard">
        <h2>{t('Day’s pay', 'أجر اليوم')}</h2>
        <Field
          label={t('Monthly salary is divided by', 'يُقسم الأجر الشهري على')}
          htmlFor="r-divisor"
          hint={t('Working days in a month: 26 by default.', 'أيام العمل في الشهر: 26 افتراضيًا.')}
        >
          <NumberInput
            id="r-divisor"
            value={rules.dayDivisor}
            max={31}
            onChange={(n) => set({ dayDivisor: n as number })}
          />
        </Field>
        <Field
          label={t('Days deducted per day of absence', 'أيام الخصم عن كل يوم غياب')}
          htmlFor="r-absence"
          hint={t(
            '1 takes the day itself; some regulations take 2.',
            '1 تعني خصم اليوم نفسه؛ وبعض اللوائح تخصم يومين.',
          )}
        >
          <NumberInput
            id="r-absence"
            step={0.25}
            max={5}
            value={rules.absenceDayRate}
            onChange={(n) => set({ absenceDayRate: n as number })}
          />
        </Field>
      </section>
      <section className="box prCard">
        <div className="flex">
          <h2 className="grow">{t('Overtime', 'العمل الإضافي')}</h2>
          <label className="flex prInlineCheck">
            <Checkbox
              checked={ot.eligible}
              onCheckedChange={(eligible) => setOt({ eligible })}
              ariaLabel={t('Paid overtime', 'يُصرف عمل إضافي')}
            />
            {t('Paid overtime', 'يُصرف عمل إضافي')}
          </label>
        </div>
        {ot.eligible ? (
          <>
            <Field
              label={t('Counts from (minutes a day)', 'يُحتسب من (دقيقة يوميًا)')}
              htmlFor="r-ot-min"
              hint={t(
                'A day with less overtime than this is not counted.',
                'لا يُحتسب اليوم الذي يقل عمله الإضافي عن ذلك.',
              )}
            >
              <NumberInput
                id="r-ot-min"
                value={ot.minMinutes}
                max={DAY_MINUTES}
                onChange={(n) => setOt({ minMinutes: n as number })}
              />
            </Field>
            <table className="lmTable prTable prBands">
              <caption className="srOnly">{t('Overtime bands', 'شرائح العمل الإضافي')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('More than (hours)', 'أكثر من (ساعة)')}</th>
                  <th scope="col">{t('Up to (hours)', 'حتى (ساعة)')}</th>
                  <th scope="col">{t('Days paid', 'أيام تُصرف')}</th>
                </tr>
              </thead>
              <tbody>
                {ot.bands.map((band, index) => {
                  const last = index === ot.bands.length - 1;
                  const change = (patch: Partial<OvertimeBand>) =>
                    setOt({
                      bands: ot.bands.map((b, i) => (i === index ? { ...b, ...patch } : b)),
                    });
                  return (
                    <tr key={index}>
                      <td>
                        <NumberInput
                          ariaLabel={t(
                            `Overtime band ${index + 1} from`,
                            `شريحة الإضافي ${index + 1} من`,
                          )}
                          value={band.from}
                          step={0.01}
                          max={24}
                          onChange={(n) => change({ from: n as number })}
                        />
                      </td>
                      <td>
                        {last && band.to === null ? (
                          <span className="muted">{t('and above', 'فأكثر')}</span>
                        ) : (
                          <NumberInput
                            ariaLabel={t(
                              `Overtime band ${index + 1} up to`,
                              `شريحة الإضافي ${index + 1} حتى`,
                            )}
                            value={band.to}
                            step={0.01}
                            max={24}
                            onChange={(n) => change({ to: n })}
                          />
                        )}
                      </td>
                      <td>
                        <NumberInput
                          ariaLabel={t(
                            `Overtime band ${index + 1} days`,
                            `أيام شريحة الإضافي ${index + 1}`,
                          )}
                          value={band.days}
                          step={0.25}
                          max={5}
                          onChange={(n) => change({ days: n as number })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {ot.bands.length === 0 ? (
              <p className="prNotice" data-tone="warn">
                {t(
                  'No bands yet: no overtime is paid until they are entered.',
                  'لا توجد شرائح بعد: لا يُصرف عمل إضافي حتى تُدخل.',
                )}
              </p>
            ) : null}
            <div className="flex">
              <button
                type="button"
                disabled={ot.bands.length >= OVERTIME_BANDS_MAX}
                onClick={() => setOt({ bands: withNextBand(ot.bands) })}
              >
                <Icon name="plus" />
                {t('Add a band', 'إضافة شريحة')}
              </button>
              <button
                type="button"
                className="prDanger"
                disabled={ot.bands.length === 0}
                onClick={() => {
                  const bands = ot.bands.slice(0, -1);
                  const prev = bands[bands.length - 1];
                  setOt({ bands: prev ? [...bands.slice(0, -1), { ...prev, to: null }] : [] });
                }}
              >
                <Icon name="trash" />
                {t('Remove the last', 'حذف الأخيرة')}
              </button>
            </div>
            <p className="ptNote">
              {t(
                'Each day’s overtime, from the shift end to the last punch, earns the days of the band its hours fall in (more than “from”, up to “to”); the days add up and are paid at basic salary ÷ divisor. Work on a rest day is not overtime.',
                'يُصرف عن العمل الإضافي لكل يوم — من نهاية الوردية حتى آخر بصمة — أيام الشريحة التي تقع فيها ساعاته (أكثر من "من" وحتى "حتى")؛ وتُجمع الأيام وتُصرف بالأجر الأساسي ÷ القاسم. العمل في يوم الراحة ليس عملًا إضافيًا.',
              )}
            </p>
          </>
        ) : (
          <p className="muted">
            {t('No overtime is paid at these rules.', 'لا يُصرف عمل إضافي وفق هذه القواعد.')}
          </p>
        )}
      </section>
      <section className="box prCard">
        <h2>{t('Shift', 'الوردية')}</h2>
        <p className="ptNote">
          {t(
            'Fingerprint punches are read against it: after the start is late, before the end is early leave.',
            'تُقرأ بصمات الحضور مقارنة بها: بعد البداية تأخير، وقبل النهاية انصراف مبكر.',
          )}
        </p>
        <div className="fdGrid">
          <Field label={t('Starts at', 'تبدأ الساعة')} htmlFor="r-start">
            <input
              id="r-start"
              placeholder="08:00"
              type="time"
              dir="ltr"
              value={rules.shift.start}
              onChange={(e) => set({ shift: { ...rules.shift, start: e.target.value } })}
            />
          </Field>
          <Field label={t('Ends at', 'تنتهي الساعة')} htmlFor="r-end">
            <input
              id="r-end"
              placeholder="16:00"
              type="time"
              dir="ltr"
              value={rules.shift.end}
              onChange={(e) => set({ shift: { ...rules.shift, end: e.target.value } })}
            />
          </Field>
        </div>
        <Field
          label={t('Double tap, minutes', 'تكرار البصمة، بالدقائق')}
          htmlFor="r-double-tap"
          hint={t(
            'Punches this many minutes apart or less count as one.',
            'تُحتسب البصمات التي لا يزيد الفارق بينها عن ذلك بصمة واحدة.',
          )}
        >
          <NumberInput
            id="r-double-tap"
            value={rules.doubleTapMinutes}
            max={DOUBLE_TAP_MAX}
            onChange={(n) => set({ doubleTapMinutes: n as number })}
          />
        </Field>
        <fieldset className="prWeekdays">
          <legend>{t('Working days', 'أيام العمل')}</legend>
          {[6, 0, 1, 2, 3, 4, 5].map((d) => (
            <label key={d} className="flex">
              <Checkbox
                checked={rules.shift.weekdays.includes(d)}
                onCheckedChange={(on) =>
                  set({
                    shift: {
                      ...rules.shift,
                      weekdays: on
                        ? [...rules.shift.weekdays, d]
                        : rules.shift.weekdays.filter((w) => w !== d),
                    },
                  })
                }
              />
              {weekdayName(d, ar)}
            </label>
          ))}
        </fieldset>
      </section>
      <section className="box prCard">
        <h2>{t('Lateness, day by day', 'التأخير يومًا بيوم')}</h2>
        <Field
          label={t('Grace minutes a day', 'دقائق السماح يوميًا')}
          htmlFor="r-grace"
          hint={t(
            'A day this late or less is not counted.',
            'لا يُحتسب اليوم الذي لا يزيد تأخيره عن ذلك.',
          )}
        >
          <NumberInput
            id="r-grace"
            value={rules.lateness.graceMinutes}
            max={240}
            onChange={(n) => setLateness({ graceMinutes: n as number })}
          />
        </Field>
        <MinuteBands
          bands={rules.lateness.bands}
          onChange={(bands) => setLateness({ bands })}
          caption={t('Lateness bands', 'شرائح التأخير')}
          first={rules.lateness.graceMinutes}
        />
        <p className="ptNote">
          {t(
            'A day later than the grace costs the days of the band its minutes fall in (more than “from”, up to “to”). No bands: lateness costs nothing.',
            'اليوم الذي يزيد تأخيره عن السماح يُخصم عنه أيام الشريحة التي تقع فيها دقائقه (أكثر من "من" وحتى "حتى"). بلا شرائح: لا يُخصم عن التأخير.',
          )}
        </p>
      </section>
      <section className="box prCard">
        <h2>{t('Early leave, day by day', 'الانصراف المبكر يومًا بيوم')}</h2>
        <MinuteBands
          bands={rules.earlyLeave.bands}
          onChange={(bands) => set({ earlyLeave: { bands } })}
          caption={t('Early-leave bands', 'شرائح الانصراف المبكر')}
          first={0}
        />
        <p className="ptNote">
          {t(
            'Minutes from the last punch to the shift end, with no grace: each day costs the days of its band. No bands: early leave costs nothing.',
            'الدقائق من آخر بصمة حتى نهاية الوردية، بلا سماح: يُخصم عن كل يوم أيام شريحته. بلا شرائح: لا يُخصم عن الانصراف المبكر.',
          )}
        </p>
      </section>
      <section className="box prCard">
        <h2>{t('Penalties', 'الجزاءات')}</h2>
        <Field
          label={t('A repeat counts inside', 'يُحتسب التكرار خلال')}
          hint={t(
            'Earlier approved penalties for the same violation in this window raise the level.',
            'الجزاءات المعتمدة السابقة عن المخالفة نفسها خلال هذه الفترة ترفع المستوى.',
          )}
        >
          <Choice<RepetitionWindow>
            label={t('Repetition window', 'فترة التكرار')}
            value={rules.repetitionWindow}
            onChange={(repetitionWindow) => set({ repetitionWindow })}
            options={repetitionWindows.map((w) => [w, words.windows[w]] as const)}
          />
        </Field>
      </section>
    </div>
  );
}

/** Whether rules are complete and valid enough to save. */
export function payRulesReady(rules: PayRules): boolean {
  // Empty fields are null while being typed; only a last band's end may be (and above).
  const o = rules.overtime;
  const required = [
    rules.dayDivisor,
    rules.absenceDayRate,
    rules.doubleTapMinutes,
    rules.lateness.graceMinutes,
    ...rules.lateness.bands.flatMap((b) => [b.from, b.days]),
    ...rules.earlyLeave.bands.flatMap((b) => [b.from, b.days]),
    o.minMinutes,
    ...o.bands.flatMap((b) => [b.from, b.days]),
  ];
  return required.every((v) => v !== null) && payRulesIssues(rules).length === 0;
}

/** The bands with a new last one: the open-ended band closes an hour on; the new one runs from there. */
function withNextBand(bands: readonly OvertimeBand[]): OvertimeBand[] {
  const prev = bands[bands.length - 1];
  if (!prev) return [{ from: 0, to: null, days: 0.25 }];
  const from = prev.to ?? prev.from + 1;
  return [...bands.slice(0, -1), { ...prev, to: from }, { from, to: null, days: prev.days }];
}

/**
 * From–to minute bands, each costing a number of days: lateness and early leave. A new band runs
 * from where the last one ends (the open-ended one closes there); HR sets its values.
 */
function MinuteBands({
  bands,
  onChange,
  caption,
  first,
}: {
  bands: LatenessBand[];
  onChange: (bands: LatenessBand[]) => void;
  caption: string;
  /** Where the first band starts when there is none yet. */
  first: number;
}) {
  const { t } = useText();
  const change = (index: number, patch: Partial<LatenessBand>) =>
    onChange(bands.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  function add() {
    const prev = bands[bands.length - 1];
    if (!prev) return onChange([{ from: first, to: null, days: 0.25 }]);
    const from = prev.to ?? prev.from + 30;
    onChange([...bands.slice(0, -1), { ...prev, to: from }, { from, to: null, days: prev.days }]);
  }
  function removeLast() {
    const rest = bands.slice(0, -1);
    const last = rest[rest.length - 1];
    onChange(last ? [...rest.slice(0, -1), { ...last, to: null }] : []);
  }
  return (
    <>
      {bands.length ? (
        <table className="lmTable prTable prBands">
          <caption className="srOnly">{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{t('More than (min)', 'أكثر من (دقيقة)')}</th>
              <th scope="col">{t('Up to (min)', 'حتى (دقيقة)')}</th>
              <th scope="col">{t('Days deducted', 'أيام الخصم')}</th>
            </tr>
          </thead>
          <tbody>
            {bands.map((band, index) => (
              <tr key={index}>
                <td>
                  <NumberInput
                    ariaLabel={t(`${caption} ${index + 1}: from`, `${caption} ${index + 1}: من`)}
                    value={band.from}
                    max={DAY_MINUTES}
                    onChange={(n) => change(index, { from: n as number })}
                  />
                </td>
                <td>
                  {index === bands.length - 1 && band.to === null ? (
                    <span className="muted">{t('and above', 'فأكثر')}</span>
                  ) : (
                    <NumberInput
                      ariaLabel={t(
                        `${caption} ${index + 1}: up to`,
                        `${caption} ${index + 1}: حتى`,
                      )}
                      value={band.to}
                      max={DAY_MINUTES}
                      onChange={(n) => change(index, { to: n })}
                    />
                  )}
                </td>
                <td>
                  <NumberInput
                    ariaLabel={t(
                      `${caption} ${index + 1}: days`,
                      `${caption} ${index + 1}: الأيام`,
                    )}
                    value={band.days}
                    step={0.25}
                    max={5}
                    onChange={(n) => change(index, { days: n as number })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="prNotice" data-tone="warn">
          {t(
            'No bands yet: nothing is deducted until they are entered.',
            'لا توجد شرائح بعد: لا يُخصم شيء حتى تُدخل.',
          )}
        </p>
      )}
      <div className="flex">
        <button type="button" disabled={bands.length >= LATENESS_BANDS_MAX} onClick={add}>
          <Icon name="plus" />
          {t('Add a band', 'إضافة شريحة')}
        </button>
        <button
          type="button"
          className="prDanger"
          disabled={bands.length === 0}
          onClick={removeLast}
        >
          <Icon name="trash" />
          {t('Remove the last', 'حذف الأخيرة')}
        </button>
      </div>
    </>
  );
}
