'use client';
import { useEffect, useId, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Dialog } from 'radix-ui';
import type { Permission, Session } from '@cottonil/shared';
import { Icon } from '@/shared/icon';
import { useText } from '@/shared/locale';
import { Brand, remember } from './display-controls';
import { areas, locate } from './navigation';

export interface MenuGroups {
  closed: readonly string[];
  toggle: (grant: Permission) => void;
}

/**
 * Which groups are folded away, remembered in a cookie so the server draws the menu as it was left.
 * One state for the sidebar and the drawer.
 */
export function useMenuGroups(initial: string): MenuGroups {
  const [closed, setClosed] = useState<readonly string[]>(() => initial.split('.').filter(Boolean));
  function toggle(grant: Permission) {
    const next = closed.includes(grant) ? closed.filter((g) => g !== grant) : [...closed, grant];
    setClosed(next);
    remember('cottonil_menu', next.join('.'));
  }
  return { closed, toggle };
}

interface MenuProps {
  actor: Session;
  groups: MenuGroups;
  busy: boolean;
  onSignOut: () => void;
}

/**
 * The menu: the areas the operator may use, then who they are and sign out. One markup for all
 * three places it shows; the stylesheet ("Shell") turns it into an icon rail on tablets, where the
 * group headings are gone and every page shows, folded or not.
 */
export function SideMenu({
  actor,
  groups,
  busy,
  onSignOut,
  onNavigate,
}: MenuProps & { onNavigate?: () => void }) {
  const { t, ar } = useText();
  const here = locate(usePathname());
  const id = useId();
  const lang = ar ? 'ar' : 'en';
  const usable = areas.filter((area) => actor.permissions.includes(area.grant));
  return (
    <>
      {usable.length ? <small className="menuTitle">{t('Workspace', 'مساحة العمل')}</small> : null}
      <nav className="menuNav scrollbar-clean" aria-label={t('Main menu', 'القائمة الرئيسية')}>
        {usable.map((area) => {
          const open = !groups.closed.includes(area.grant);
          const pagesId = `${id}-${area.grant}`;
          return (
            <div
              className={'group' + (open ? '' : ' closed')}
              key={area.grant}
              role="group"
              aria-label={area.label[lang]}
            >
              <button
                type="button"
                className={'groupHead' + (area === here?.area ? ' on' : '')}
                aria-expanded={open}
                aria-controls={pagesId}
                onClick={() => groups.toggle(area.grant)}
              >
                <Icon name={area.icon} />
                <span className="grow">{area.label[lang]}</span>
                <Icon name="caretDown" className="groupCaret" />
              </button>
              <div className="groupPages" id={pagesId}>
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
            </div>
          );
        })}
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
          <Icon name="logout" className="arrow" />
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
