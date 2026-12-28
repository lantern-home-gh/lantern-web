// category-icon.tsx: a budget category's icon by its key (BUDGET_ICONS in @app/shared), drawn from Lucide, the default
// tag for none (#1721).

import { DEFAULT_BUDGET_ICON, type BudgetIcon } from "@app/shared";
import {
  BabyIcon,
  BriefcaseIcon,
  BusIcon,
  CarIcon,
  CoffeeIcon,
  CreditCardIcon,
  DumbbellIcon,
  FuelIcon,
  Gamepad2Icon,
  GiftIcon,
  GraduationCapIcon,
  HammerIcon,
  HeartIcon,
  HouseIcon,
  LandmarkIcon,
  LightbulbIcon,
  MusicIcon,
  PackageIcon,
  PawPrintIcon,
  PiggyBankIcon,
  PillIcon,
  PlaneIcon,
  PlusIcon,
  ReceiptIcon,
  RepeatIcon,
  ShirtIcon,
  ShoppingBagIcon,
  ShoppingCartIcon,
  SmartphoneIcon,
  SparklesIcon,
  StethoscopeIcon,
  TagIcon,
  TrendingUpIcon,
  TvIcon,
  UtensilsIcon,
  WifiIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

/** Each key's Lucide icon. */
const ICONS: Readonly<Record<BudgetIcon, LucideIcon>> = {
  briefcase: BriefcaseIcon,
  wrench: WrenchIcon,
  "trending-up": TrendingUpIcon,
  gift: GiftIcon,
  "piggy-bank": PiggyBankIcon,
  plus: PlusIcon,
  house: HouseIcon,
  lightbulb: LightbulbIcon,
  wifi: WifiIcon,
  smartphone: SmartphoneIcon,
  "shopping-cart": ShoppingCartIcon,
  utensils: UtensilsIcon,
  coffee: CoffeeIcon,
  bus: BusIcon,
  car: CarIcon,
  fuel: FuelIcon,
  plane: PlaneIcon,
  stethoscope: StethoscopeIcon,
  pill: PillIcon,
  "credit-card": CreditCardIcon,
  landmark: LandmarkIcon,
  "shopping-bag": ShoppingBagIcon,
  shirt: ShirtIcon,
  repeat: RepeatIcon,
  tv: TvIcon,
  gamepad: Gamepad2Icon,
  music: MusicIcon,
  dumbbell: DumbbellIcon,
  sparkles: SparklesIcon,
  baby: BabyIcon,
  "graduation-cap": GraduationCapIcon,
  "paw-print": PawPrintIcon,
  heart: HeartIcon,
  hammer: HammerIcon,
  receipt: ReceiptIcon,
  package: PackageIcon,
  tag: TagIcon,
};

/**
 * A category's icon, decorative beside its name, which says what it is.
 *
 * @param props - The icon and its classes.
 * @param props.icon - Its key, or null for the default tag.
 * @param props.className - Size and colour classes; 16 px in the muted ink by default.
 */
export function CategoryIcon({
  icon,
  className,
}: {
  readonly icon: BudgetIcon | null;
  readonly className?: string;
}) {
  const Icon = ICONS[icon ?? DEFAULT_BUDGET_ICON];
  return <Icon aria-hidden className={cn("size-4 shrink-0 text-text-muted", className)} />;
}
