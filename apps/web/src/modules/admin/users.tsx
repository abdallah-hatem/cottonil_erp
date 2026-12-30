'use client';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { CompanyRef, UserAccount } from '@cottonil/shared';
import { useSignedIn } from '@/core/session-context';
import { changeAddress, pageFrom, pageValue } from '@/shared/address';
import { Icon } from '@/shared/icon';
import { LoadFailure } from '@/shared/load-failure';
import { localName, useText } from '@/shared/locale';
import { Pagination, pageSizes } from '@/shared/pagination';
import { RowMenu, type RowMenuItem } from '@/shared/row-menu';
import { SearchBox } from '@/shared/search-box';
import { useHydrated, useTab } from '@/shared/tab-store';
import { useAddressSearch } from '@/shared/use-address-search';
import { usePagedList } from '@/shared/use-paged-list';
import { COMPANY_FILTER, CompanyPicker } from './company-picker';
import { AccessDialog, PasswordDialog, UserDialog } from './user-dialogs';

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
type Open = { what: 'add' } | { what: 'edit' | 'password' | 'access'; user: UserAccount };

/**
 * Everyone's accounts in every company (§5): add one with a temporary password, change what they
 * may do, end or restore their access. Nobody ends, demotes or resets their own account here.
 */
export function Users() {
  const { t, ar } = useText();
  const session = useSignedIn();
  const tab = useTab();
  const hydrated = useHydrated();
  const params = useSearchParams();
  const asked = params.get('company') ?? '';
  const companyId = UUID.test(asked) ? asked : '';
  const page = pageFrom(params);
  const size = pageSizes.find((n) => n === Number(params.get('size'))) ?? 20;
  const { q, text, setText, clear } = useAddressSearch();
  const list = usePagedList<UserAccount>({
    path: `admin/users?${new URLSearchParams({
      page: String(page),
      limit: String(size),
      ...(q ? { q } : {}),
      ...(companyId ? { companyId } : {}),
    })}`,
    page,
    size,
  });
  const [open, setOpen] = useState<Open | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const { rows, total, loading } = list;
  const me = session.actor.userId;

  // The address has the id alone: its name comes from the tab, else from anyone listed under it.
  const kept = hydrated ? tab.read<CompanyRef>(COMPANY_FILTER) : null;
  const company: CompanyRef | null = !companyId
    ? null
    : ([kept, session.actor.company, rows?.[0]?.company].find((c) => c?.id === companyId) ?? {
        id: companyId,
        nameEn: 'One company',
        nameAr: 'شركة واحدة',
      });

  function filter(next: CompanyRef | null) {
    tab.write(COMPANY_FILTER, next && { id: next.id, nameEn: next.nameEn, nameAr: next.nameAr });
    changeAddress({ company: next?.id ?? null, page: null }, 'replace');
  }

  function saved(user: UserAccount, message: string) {
    if (open?.what === 'add') list.reload();
    else list.replace(user);
    // Their own name is on the menu.
    if (user.id === me) session.refresh();
    setDone(message);
    setOpen(null);
  }

  function actions(user: UserAccount): RowMenuItem[] {
    const edit: RowMenuItem = {
      icon: 'edit',
      label: t('Edit', 'تعديل'),
      onSelect: () => setOpen({ what: 'edit', user }),
    };
    if (user.id === me) return [edit];
    return [
      edit,
      {
        icon: 'password',
        label: t('Set temporary password', 'تعيين كلمة مرور مؤقتة'),
        onSelect: () => setOpen({ what: 'password', user }),
      },
      {
        icon: user.isActive ? 'hide' : 'show',
        label: user.isActive ? t('Deactivate', 'إيقاف الحساب') : t('Reactivate', 'إعادة التفعيل'),
        onSelect: () => setOpen({ what: 'access', user }),
      },
    ];
  }

  function access(user: UserAccount) {
    if (user.superAdmin)
      return (
        <>
          {t('Super admin', 'مسؤول عام')}
          <small>{t('Full access', 'صلاحيات كاملة')}</small>
        </>
      );
    const names = user.permissions.map((key) =>
      key === 'hr'
        ? t('HR', 'الموارد البشرية')
        : key === 'payroll'
          ? t('Payroll', 'الرواتب')
          : t('Accounting', 'الحسابات'),
    );
    return names.join(t(', ', '، ')) || t('No access', 'بلا صلاحيات');
  }

  const addButton = (
    <button type="button" className="primary actionLink" onClick={() => setOpen({ what: 'add' })}>
      <Icon name="plus" />
      {t('Add user', 'إضافة مستخدم')}
    </button>
  );
  const filtered = Boolean(q || companyId);

  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{t('Users', 'المستخدمون')}</h1>
          <p>
            {t(
              'Who can sign in, in every company, and what they may do there.',
              'من يمكنه تسجيل الدخول في كل شركة، وما يمكنه عمله فيها.',
            )}
          </p>
        </div>
        {addButton}
      </div>
      <p role="status" className={done ? 'adDone' : 'srOnly'}>
        {done}
      </p>
      <section className="box lmPanel" aria-busy={loading}>
        <div className="lmTools adTools">
          <SearchBox
            label={t('Search users', 'البحث في المستخدمين')}
            placeholder={t('Name or email', 'الاسم أو البريد الإلكتروني')}
            value={text}
            onChange={setText}
          />
          <div className="flex adFilter">
            <CompanyPicker
              ariaLabel={t('Filter by company', 'تصفية حسب الشركة')}
              value={company}
              placeholder={t('All companies', 'كل الشركات')}
              onChange={filter}
            />
            {company ? (
              <button
                type="button"
                className="adClear"
                aria-label={t('Show all companies', 'عرض كل الشركات')}
                onClick={() => filter(null)}
              >
                <Icon name="close" />
              </button>
            ) : null}
          </div>
        </div>
        {list.failed ? (
          <LoadFailure
            text={t('Could not load users.', 'تعذر تحميل المستخدمين.')}
            again={list.reload}
          />
        ) : !loading && !rows?.length ? (
          <div className="empty">
            <h3>
              {q
                ? t('No matching users', 'لا يوجد مستخدمون مطابقون')
                : t('No users yet', 'لا يوجد مستخدمون بعد')}
            </h3>
            <p>
              {q
                ? t('Try part of a name or an email.', 'جرّب جزءًا من الاسم أو البريد الإلكتروني.')
                : companyId
                  ? t(
                      'Nobody belongs to this company yet. Add its first user.',
                      'لا ينتمي أحد إلى هذه الشركة بعد. أضف أول مستخدم لها.',
                    )
                  : t('Add the first user.', 'أضف أول مستخدم.')}
            </p>
            {filtered ? (
              <button
                type="button"
                onClick={() => {
                  clear();
                  filter(null);
                }}
              >
                {t('Clear filters', 'مسح عوامل التصفية')}
              </button>
            ) : null}
            {q ? null : addButton}
          </div>
        ) : (
          <div className="lmScroll scrollbar-clean">
            <table className={'lmTable adTable' + (loading && rows?.length ? ' lmDim' : '')}>
              <caption className="srOnly">{t('Users', 'المستخدمون')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('Name', 'الاسم')}</th>
                  <th scope="col">{t('Company', 'الشركة')}</th>
                  <th scope="col">{t('Access', 'الصلاحيات')}</th>
                  <th scope="col">{t('Status', 'الحالة')}</th>
                  <th scope="col" className="lmActionsCol">
                    <span className="srOnly">{t('Actions', 'الإجراءات')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows?.length
                  ? rows.map((user) => (
                      <tr key={user.id} data-hidden={!user.isActive || undefined}>
                        <td className="lmName adWho">
                          <bdi className="words">{user.displayName}</bdi>
                          {user.id === me ? (
                            <span className="adYou"> {t('(you)', '(أنت)')}</span>
                          ) : null}
                          <small dir="ltr">{user.email}</small>
                        </td>
                        <td className="adCompany">
                          <bdi className="words">{localName(user.company, ar)}</bdi>
                        </td>
                        <td className="adAccess">{access(user)}</td>
                        <td className="lmStatus">
                          <span
                            className={
                              'status' +
                              (!user.isActive ? ' off' : user.mustChangePassword ? ' away' : '')
                            }
                          >
                            {!user.isActive
                              ? t('Deactivated', 'موقوف')
                              : user.mustChangePassword
                                ? t('Temporary password', 'كلمة مرور مؤقتة')
                                : t('Active', 'نشط')}
                          </span>
                        </td>
                        <td className="lmActionsCol lmActions">
                          <RowMenu
                            label={t(
                              `Actions for ${user.displayName}`,
                              `إجراءات ${user.displayName}`,
                            )}
                            items={actions(user)}
                          />
                        </td>
                      </tr>
                    ))
                  : Array.from({ length: 5 }, (_, i) => (
                      <tr key={i} aria-hidden="true" className="lmSkeletonRow">
                        {['lmName adWho', 'adCompany', 'adAccess', 'lmStatus', 'lmActions'].map(
                          (cell) => (
                            <td key={cell} className={cell}>
                              <span className="lmSkeleton" />
                            </td>
                          ),
                        )}
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
        )}
        {list.failed && total === null ? null : (
          <Pagination
            page={page}
            size={size}
            total={total}
            busy={loading}
            onPage={(next) => changeAddress({ page: pageValue(next) }, 'replace')}
            onSize={(next) =>
              changeAddress({ page: null, size: next === 20 ? null : String(next) }, 'replace')
            }
          />
        )}
      </section>
      {open?.what === 'add' ? (
        <UserDialog company={company} own={false} onSaved={saved} onClose={() => setOpen(null)} />
      ) : null}
      {open?.what === 'edit' ? (
        <UserDialog
          user={open.user}
          company={open.user.company}
          own={open.user.id === me}
          onSaved={saved}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open?.what === 'password' ? (
        <PasswordDialog user={open.user} onSaved={saved} onClose={() => setOpen(null)} />
      ) : null}
      {open?.what === 'access' ? (
        <AccessDialog user={open.user} onSaved={saved} onClose={() => setOpen(null)} />
      ) : null}
    </>
  );
}
