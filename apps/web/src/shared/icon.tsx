'use client';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  Calendar03Icon,
  Cancel01Icon,
  Delete02Icon,
  FilterHorizontalIcon,
  IdentityCardIcon,
  Logout01Icon,
  Money03Icon,
  Moon02Icon,
  PlusSignIcon,
  RefreshIcon,
  Search01Icon,
  Sun03Icon,
  Tick02Icon,
  Upload04Icon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';

const ICONS = {
  users: UserGroupIcon,
  money: Money03Icon,
  logout: Logout01Icon,
  caretUp: ArrowUp01Icon,
  caretDown: ArrowDown01Icon,
  caretRight: ArrowRight01Icon,
  caretLeft: ArrowLeft01Icon,
  close: Cancel01Icon,
  plus: PlusSignIcon,
  check: Tick02Icon,
  calendar: Calendar03Icon,
  idCard: IdentityCardIcon,
  filters: FilterHorizontalIcon,
  search: Search01Icon,
  upload: Upload04Icon,
  retry: RefreshIcon,
  trash: Delete02Icon,
  sun: Sun03Icon,
  moon: Moon02Icon,
} as const satisfies Record<string, IconSvgElement>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 18,
  strokeWidth = 1.9,
  className,
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <HugeiconsIcon
      icon={ICONS[name]}
      size={size}
      strokeWidth={strokeWidth}
      className={className}
      aria-hidden="true"
    />
  );
}
