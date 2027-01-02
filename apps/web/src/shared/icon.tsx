'use client';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import {
  ArrowDown01Icon,
  ArrowLeftDoubleIcon,
  ArrowRightDoubleIcon,
  Building03Icon,
  City01Icon,
  LockPasswordIcon,
  UserSettings01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  Alert02Icon,
  Award01Icon,
  BankIcon,
  Book02Icon,
  Calculator01Icon,
  Clock01Icon,
  Invoice01Icon,
  PercentIcon,
  Settings02Icon,
  Calendar03Icon,
  Cancel01Icon,
  Delete02Icon,
  Download04Icon,
  File02Icon,
  FilterHorizontalIcon,
  IdentityCardIcon,
  Logout01Icon,
  Menu01Icon,
  MoreHorizontalIcon,
  PencilEdit02Icon,
  Money03Icon,
  Moon02Icon,
  PlusMinusIcon,
  PlusSignIcon,
  RefreshIcon,
  Search01Icon,
  Sun03Icon,
  Tick02Icon,
  Upload04Icon,
  UserGroupIcon,
  ViewIcon,
  ViewOffSlashIcon,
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
  download: Download04Icon,
  file: File02Icon,
  sun: Sun03Icon,
  moon: Moon02Icon,
  first: ArrowLeftDoubleIcon,
  last: ArrowRightDoubleIcon,
  building: Building03Icon,
  companies: City01Icon,
  accounts: UserSettings01Icon,
  password: LockPasswordIcon,
  more: MoreHorizontalIcon,
  edit: PencilEdit02Icon,
  show: ViewIcon,
  hide: ViewOffSlashIcon,
  menu: Menu01Icon,
  plusMinus: PlusMinusIcon,
  clock: Clock01Icon,
  alert: Alert02Icon,
  award: Award01Icon,
  settings: Settings02Icon,
  book: Book02Icon,
  percent: PercentIcon,
  invoice: Invoice01Icon,
  calculator: Calculator01Icon,
  bank: BankIcon,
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
