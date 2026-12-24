'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Dialog } from 'radix-ui';
import type { Session } from '@cottonil/shared';
import { Icon } from '@/shared/icon';
import { useText } from '@/shared/locale';
import { Brand } from './display-controls';
import { areas, locate } from './navigation';

interface MenuProps {
  actor: Session;
  busy: boolean;
  onSignOut: () => void;
}

/**
 * The menu: the areas the operator may use, then who they are and sign out. One markup for all
 * three places it shows; the stylesheet ("Shell") turns it into an icon rail on tablets.
 */
export function SideMenu({
  actor,
  busy,
  onSignOut,
  onNavigate,
}: MenuProps & { onNavigate?: () => void }) {
  const { t, ar } = useText();
  const here = locate(usePathname());
  const lang = ar ? 'ar' : 'en';
  return (
    <>
      <small className="menuTitle">{t('Workspace', 'مساحة العمل')}</small>
      <nav className="menuNav scrollbar-clean" aria-label={t('Main menu', 'القائمة الرئيسية')}>
        {areas
          .filter((area) => actor.permissions.includes(area.grant))
          .map((area) => (
            <div className="group" key={area.grant}>
              <div className={'flex groupHead' + (area === here?.area ? ' on' : '')}>
                <Icon name={area.icon} />
                <div className="grow">{area.label[lang]}</div>
              </div>
              {area.pages.map((page) => {
                const on = page === here?.page;
                const label = page.label[lang];
                return (
                  <Link
                    key={page.path}
                    className={'navLink sub' + (on ? ' active' : '')}
                    href={`/${lang}${page.path}`}
                    title={label}
                    aria-current={on ? 'page' : undefined}
                    onClick={onNavigate}
                  >
                    <Icon name={page.icon} className="navIcon" />
                    <span className="navText">{label}</span>
                    {on && <i className="dot" />}
                  </Link>
                );
              })}
            </div>
          ))}
      </nav>
      <div className="flex account">
        <div className="avatar" aria-hidden="true">
          {actor.displayName.slice(0, 1)}
        </div>
        <b className="grow" dir="auto">
          {actor.displayName}
        </b>
        <button
          type="button"
          disabled={busy}
          aria-label={t('Sign out', 'خروج')}
          title={t('Sign out', 'خروج')}
          onClick={onSignOut}
        >
          <Icon name="logout" />
        </button>
      </div>
    </>
  );
}

/**
 * Phones: a menu button that opens the same menu in a drawer from the start edge. Escape, the
 * backdrop, the close button and choosing a page close it; focus stays inside while it is open and
 * goes back to the menu button after.
 */
export function MenuDrawer({ feedback, ...menu }: MenuProps & { feedback: ReactNode }) {
  const { t } = useText();
  const pathname = usePathname();
  // Open for one address only, so any navigation (Back included) closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const close = () => setOpenAt(null);

  // Turning the phone brings up the icon rail; the drawer steps aside for it.
  useEffect(() => {
    if (!open) return;
    const wide = window.matchMedia('(min-width: 621px)');
    const step = () => wide.matches && setOpenAt(null);
    wide.addEventListener('change', step);
    return () => wide.removeEventListener('change', step);
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => setOpenAt(next ? pathname : null)}>
      <Dialog.Trigger className="menuBtn" aria-label={t('Open menu', 'فتح القائمة')}>
        <Icon name="menu" size={22} />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay drawerBack" />
        <Dialog.Content className="drawer" aria-describedby={undefined}>
          <Dialog.Title className="srOnly">{t('Menu', 'القائمة')}</Dialog.Title>
          <div className="flex drawerHead">
            <Brand />
            <div className="grow" />
            <Dialog.Close aria-label={t('Close menu', 'إغلاق القائمة')}>
              <Icon name="close" size={20} />
            </Dialog.Close>
          </div>
          {feedback}
          <SideMenu {...menu} onNavigate={close} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
