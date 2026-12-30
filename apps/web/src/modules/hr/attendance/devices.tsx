'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { DatePicker } from '@/shared/date-picker';
import { Field, FormDialog } from '@/shared/form-dialog';
import { shortDate, today } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { LoadFailure } from '@/shared/load-failure';
import { useText } from '@/shared/locale';
import { errorCode, useData } from '@/shared/use-data';

interface Device {
  id: string;
  serialNumber: string;
  name: string;
  isActive: boolean;
  lastSeenAt: string | null;
  /** HR's latest request for the punches of past days. */
  fetch: {
    from: string;
    to: string;
    state: 'WAITING' | 'SENT' | 'DONE' | 'REFUSED';
    added: number;
  } | null;
}

/**
 * HR → Attendance → Fingerprint machines: the ZK machines allowed to push punches, how to point a
 * machine at this server, and the import of a machine's USB attendance log.
 */
export function AttendanceDevices() {
  const { t, ar } = useText();
  const lang = ar ? '/ar' : '/en';
  const list = useData<Device[]>('hr/attendance-devices');
  const [adding, setAdding] = useState(false);
  const [fetching, setFetching] = useState<Device | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  // A request under way is followed until the machine answers.
  const { reload } = list;
  const waiting = list.data?.some(
    (d) => d.isActive && (d.fetch?.state === 'WAITING' || d.fetch?.state === 'SENT'),
  );
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(reload, 10_000);
    return () => clearInterval(timer);
  }, [waiting, reload]);

  async function toggle(device: Device) {
    setBusy(device.id);
    try {
      await api(`hr/attendance-devices/${device.id}`, { isActive: !device.isActive }, undefined, {
        method: 'PATCH',
      });
      list.reload();
    } finally {
      setBusy(null);
    }
  }

  async function importFile(chosen: File) {
    setBusy('import');
    setMessage(null);
    try {
      const content = await chosen.text();
      const res = await api<{ read: number; added: number; skipped: number }>(
        'hr/attendance-devices/import',
        { content },
      );
      const r = res.data;
      setMessage({
        ok: true,
        text: t(
          `Read ${r.read} punches: ${r.added} new, ${r.read - r.added} already here${r.skipped ? `, ${r.skipped} unreadable lines skipped` : ''}. The days show on Attendance; build the month sheet to use them in payroll.`,
          `تمت قراءة ${r.read} بصمة: ${r.added} جديدة و${r.read - r.added} موجودة سابقًا${r.skipped ? `، وتم تخطي ${r.skipped} سطر غير مقروء` : ''}. تظهر الأيام في صفحة الحضور؛ احتسب كشف الشهر لاستخدامها في الرواتب.`,
        ),
      });
    } catch (err) {
      setMessage({
        ok: false,
        text:
          errorCode(err) === 'NO_PUNCHES'
            ? t('No punches found in that file.', 'لا توجد بصمات في هذا الملف.')
            : t('Could not import the file. Please retry.', 'تعذر استيراد الملف. حاول مرة أخرى.'),
      });
    } finally {
      setBusy(null);
      if (file.current) file.current.value = '';
    }
  }

  const seen = (at: string | null) =>
    at
      ? new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Africa/Cairo',
        }).format(new Date(at))
      : t('Never', 'لم يتصل بعد');

  return (
    <>
      <div className="flex head prHead">
        <div className="grow">
          <Link className="prBack" href={`${lang}/hr/attendance`}>
            <Icon name={ar ? 'caretRight' : 'caretLeft'} />
            {t('Attendance', 'الحضور والانصراف')}
          </Link>
          <h1>{t('Fingerprint machines', 'أجهزة البصمة')}</h1>
          <p>
            {t(
              'ZK machines send each punch here as it happens. A machine must be registered by its serial number first. A machine that cannot connect can still be read from the attendance log it saves to a USB stick.',
              'ترسل أجهزة ZK كل بصمة إلى هنا لحظة تسجيلها. يجب تسجيل الجهاز برقمه التسلسلي أولًا. ويمكن قراءة الجهاز غير المتصل من ملف الحضور الذي يحفظه على فلاشة USB.',
            )}
          </p>
        </div>
        <input
          ref={file}
          type="file"
          accept=".dat,.txt,.log,text/plain"
          className="srOnly"
          aria-label={t('Attendance log file', 'ملف سجل الحضور')}
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            if (chosen) void importFile(chosen);
          }}
        />
        <button type="button" disabled={busy !== null} onClick={() => file.current?.click()}>
          <Icon name="upload" />
          {busy === 'import'
            ? t('Importing…', 'جار الاستيراد…')
            : t('Import USB attendance log', 'استيراد سجل الحضور من USB')}
        </button>
        <button type="button" className="primary actionLink" onClick={() => setAdding(true)}>
          <Icon name="plus" />
          {t('Add machine', 'إضافة جهاز')}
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
      <section className="box lmPanel">
        {list.failed ? (
          <LoadFailure
            text={t('Could not load the machines.', 'تعذر تحميل الأجهزة.')}
            again={list.reload}
          />
        ) : list.data && list.data.length === 0 ? (
          <div className="empty">
            <h3>{t('No machines yet', 'لا توجد أجهزة بعد')}</h3>
            <p>
              {t(
                'Add each machine by the serial number on its System info screen.',
                'أضف كل جهاز برقمه التسلسلي الظاهر في شاشة معلومات النظام.',
              )}
            </p>
          </div>
        ) : (
          <div className="lmScroll scrollbar-clean">
            <table className="lmTable prTable">
              <caption className="srOnly">{t('Fingerprint machines', 'أجهزة البصمة')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('Name', 'الاسم')}</th>
                  <th scope="col">{t('Serial number', 'الرقم التسلسلي')}</th>
                  <th scope="col">{t('Last connected', 'آخر اتصال')}</th>
                  <th scope="col">{t('Status', 'الحالة')}</th>
                  <th scope="col">
                    <span className="srOnly">{t('Actions', 'إجراءات')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {(list.data ?? []).map((d) => (
                  <tr key={d.id}>
                    <td>
                      <bdi className="words prName">{d.name}</bdi>
                    </td>
                    <td>
                      <bdi dir="ltr">{d.serialNumber}</bdi>
                    </td>
                    <td>
                      {seen(d.lastSeenAt)}
                      <FetchStatus fetch={d.fetch} />
                    </td>
                    <td>
                      <span className="prPill" data-status={d.isActive ? 'PAID' : 'CANCELLED'}>
                        {d.isActive ? t('Allowed', 'مسموح') : t('Blocked', 'محظور')}
                      </span>
                    </td>
                    <td className="prActions">
                      <button
                        type="button"
                        disabled={!d.isActive || busy !== null}
                        aria-label={t(`Fetch punches from ${d.name}`, `جلب البصمات من ${d.name}`)}
                        onClick={() => setFetching(d)}
                      >
                        <Icon name="retry" />
                        {t('Fetch punches', 'جلب البصمات')}
                      </button>
                      <button type="button" disabled={busy !== null} onClick={() => toggle(d)}>
                        {d.isActive ? t('Block', 'حظر') : t('Allow', 'سماح')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="box prCard prLevelPart">
        <h2>{t('Connecting a machine', 'ربط جهاز')}</h2>
        <ol className="prSteps">
          <li>
            {t(
              'Add the machine here with the serial number from Menu → System info → Device info.',
              'أضف الجهاز هنا بالرقم التسلسلي من القائمة ← معلومات النظام ← معلومات الجهاز.',
            )}
          </li>
          <li>
            {t(
              'On the machine: Menu → Comm. → Cloud Server Setting (ADMS). Server address: this server’s address on the factory network; server port: the fingerprint machine port (ICLOCK_PORT); HTTPS and proxy off.',
              'على الجهاز: القائمة ← الاتصال ← إعدادات الخادم السحابي (ADMS). عنوان الخادم: عنوان هذا الخادم على شبكة المصنع؛ المنفذ: منفذ أجهزة البصمة (ICLOCK_PORT)؛ مع إيقاف HTTPS والوكيل.',
            )}
          </li>
          <li>
            {t(
              'Set the machine’s clock to Cairo time. Each employee’s user number on the machine goes in their Fingerprint ID (Pay & insurance card).',
              'اضبط ساعة الجهاز على توقيت القاهرة. يُكتب رقم المستخدم لكل موظف على الجهاز في خانة رقم البصمة (بطاقة الأجر والتأمينات).',
            )}
          </li>
          <li>
            {t(
              '“Last connected” updates within a minute. Then build each month on Attendance → Month sheet.',
              'يتحدث "آخر اتصال" خلال دقيقة. ثم احتسب كل شهر من صفحة الحضور ← كشف الشهر.',
            )}
          </li>
        </ol>
        <p className="ptNote">
          {t(
            'The push protocol carries no password: keep the server port on the factory network only.',
            'بروتوكول الإرسال لا يحمل كلمة مرور: اجعل منفذ الخادم على شبكة المصنع فقط.',
          )}
        </p>
      </section>
      {fetching ? (
        <FetchDialog
          device={fetching}
          onClose={() => setFetching(null)}
          onSaved={() => {
            setFetching(null);
            list.reload();
          }}
        />
      ) : null}
      {adding ? (
        <AddDevice
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}

/** Where the latest request for past days stands, under the machine's last connection. */
function FetchStatus({ fetch: f }: { fetch: Device['fetch'] }) {
  const { t, ar } = useText();
  if (!f) return null;
  const days =
    f.from === f.to ? shortDate(f.from, ar) : `${shortDate(f.from, ar)} – ${shortDate(f.to, ar)}`;
  const state = {
    WAITING: t('waiting for the machine to connect', 'في انتظار اتصال الجهاز'),
    SENT: t(
      `sent to the machine, ${f.added} new so far`,
      `أُرسل إلى الجهاز، ${f.added} جديدة حتى الآن`,
    ),
    DONE: t(`done, ${f.added} new punches`, `تم، ${f.added} بصمة جديدة`),
    REFUSED: t(
      'the machine refused; import its USB log instead',
      'رفض الجهاز الطلب؛ استورد سجله من USB بدلًا من ذلك',
    ),
  }[f.state];
  return (
    <span className={'prSub' + (f.state === 'REFUSED' ? ' prFlag' : '')}>
      {t(`Fetch ${days}: ${state}`, `جلب ${days}: ${state}`)}
    </span>
  );
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Asks a machine for the punches of past days: everyone's, since the machines send no less. */
function FetchDialog({
  device,
  onClose,
  onSaved,
}: {
  device: Device;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useText();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dated = DATE.test(from) && DATE.test(to);
  const wrong = dated && (from > to || to > today());
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api(`hr/attendance-devices/${device.id}/fetch`, { from, to });
      onSaved();
    } catch (err) {
      setError(
        errorCode(err) === 'DEVICE_BLOCKED'
          ? t('This machine is blocked. Allow it first.', 'هذا الجهاز محظور. اسمح به أولًا.')
          : t('Could not send the request. Please retry.', 'تعذر إرسال الطلب. حاول مرة أخرى.'),
      );
      setBusy(false);
    }
  }
  return (
    <FormDialog
      title={t(`Fetch punches · ${device.name}`, `جلب البصمات · ${device.name}`)}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={dated && !wrong}
      failure={
        error ??
        (wrong
          ? t(
              'The first day must not be after the last, and the last not after today.',
              'يجب ألا يأتي أول يوم بعد آخر يوم، ولا آخر يوم بعد اليوم.',
            )
          : null)
      }
      busyLabel={t('Sending…', 'جار الإرسال…')}
      submitLabel={t('Fetch', 'جلب')}
    >
      <p className="ptNote">
        {t(
          'The machine sends everyone’s punches of these days again when it next connects. Each goes to its employee by Fingerprint ID; punches already here are skipped. If the month sheet was already built, build it again afterwards.',
          'يعيد الجهاز إرسال بصمات الجميع لهذه الأيام عند اتصاله التالي. تُنسب كل بصمة إلى موظفها برقم البصمة، وتُتخطى البصمات الموجودة. إذا سبق احتساب كشف الشهر فأعد احتسابه بعدها.',
        )}
      </p>
      <div className="fdGrid">
        <Field label={t('From', 'من')} htmlFor="fetch-from">
          <DatePicker
            id="fetch-from"
            value={from}
            onChange={setFrom}
            placeholder="YYYY-MM-DD"
            max={today()}
          />
        </Field>
        <Field label={t('To', 'إلى')} htmlFor="fetch-to">
          <DatePicker
            id="fetch-to"
            value={to}
            onChange={setTo}
            placeholder="YYYY-MM-DD"
            max={today()}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

function AddDevice({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { t } = useText();
  const [serialNumber, setSerial] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^[A-Za-z0-9-]{4,40}$/.test(serialNumber.trim()) && name.trim().length > 0;
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api('hr/attendance-devices', { serialNumber: serialNumber.trim(), name: name.trim() });
      onSaved();
    } catch (err) {
      setError(
        errorCode(err) === 'DEVICE_SERIAL_TAKEN'
          ? t(
              'A machine with this serial number is already added.',
              'يوجد جهاز بهذا الرقم التسلسلي.',
            )
          : t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.'),
      );
      setBusy(false);
    }
  }
  return (
    <FormDialog
      title={t('Add machine', 'إضافة جهاز')}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={valid}
      failure={error}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Add', 'إضافة')}
    >
      <Field label={t('Name', 'الاسم')} htmlFor="dev-name">
        <input
          id="dev-name"
          placeholder={t('Gate 1', 'البوابة 1')}
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field
        label={t('Serial number', 'الرقم التسلسلي')}
        htmlFor="dev-sn"
        hint={t('Letters and digits, as the machine shows it.', 'حروف وأرقام كما يظهر على الجهاز.')}
      >
        <input
          id="dev-sn"
          dir="ltr"
          placeholder="CKJE201360123"
          maxLength={40}
          value={serialNumber}
          onChange={(e) => setSerial(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
