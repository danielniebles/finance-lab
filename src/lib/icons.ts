// The app's icon registry: the only module allowed to import the icon library
// (ESLint `no-restricted-imports` enforces it). Everything else imports a
// semantic name from here, so swapping or tuning the library is a change to
// this file alone. Names describe the role (AddIcon, VaultIcon) where one
// exists, the object otherwise (category icons, chevrons, arrows).
// Lives in lib (not components/ds) because lib/category-style.ts uses it too.
//
// Set: Phosphor, regular weight; `weight="fill"` only for the current state
// (ADR-076, DESIGN.md §7 Icons). Imported from the SSR entry so server
// components can render icons without an IconContext provider.

import { createElement, forwardRef } from "react";
import type { Icon, IconProps, IconWeight } from "@phosphor-icons/react";
import * as Ph from "@phosphor-icons/react/ssr";
import { MERCHANT_LOGO_PATHS, OWN_GLYPHS, type GlyphPaths } from "@/lib/icon-paths";

export type IconComponent = Icon;
export type { IconProps, IconWeight };

// Phosphor defaults to 1em; keep the 24px default the app was built on, so
// icons not sized by a class or their parent's svg rules render as before.
function icon(Base: Icon): IconComponent {
  const Wrapped = forwardRef<SVGSVGElement, IconProps>(function RegistryIcon(props, ref) {
    return createElement(Base, { size: 24, ...props, ref });
  });
  Wrapped.displayName = Base.displayName;
  return Wrapped;
}

// Stroke width per weight on the 256 grid (Phosphor regular = 16). Bold is
// for a glyph on a coloured fill only (ADR-076).
const STROKE: Record<IconWeight, number> = { thin: 8, light: 12, regular: 16, bold: 24, fill: 16, duotone: 16 };

// The app's own glyphs and merchant logos, with Phosphor's props (size,
// weight, color, mirrored) so they drop in wherever a Phosphor icon goes.
// `weight="fill"` uses the solid version when the glyph has one.
function glyph(name: string, paths: GlyphPaths): IconComponent {
  const Glyph = forwardRef<SVGSVGElement, IconProps>(function RegistryGlyph(
    { size = 24, weight = "regular", color = "currentColor", mirrored = false, alt, children, style, ...rest },
    ref
  ) {
    const solid = weight === "fill" && paths.fill;
    const shape = solid || !paths.stroke
      ? createElement("path", { d: solid || paths.fill, fill: color, fillRule: "evenodd" })
      : createElement("path", {
          d: paths.stroke,
          fill: "none",
          stroke: color,
          strokeWidth: STROKE[weight],
          strokeLinecap: "round",
          strokeLinejoin: "round",
        });
    return createElement(
      "svg",
      {
        ref,
        xmlns: "http://www.w3.org/2000/svg",
        width: size,
        height: size,
        viewBox: paths.viewBox,
        fill: color,
        style: mirrored ? { transform: "scaleX(-1)", ...style } : style,
        ...rest,
      },
      alt ? createElement("title", null, alt) : null,
      children,
      shape
    );
  });
  Glyph.displayName = name;
  return Glyph;
}

// Actions
export const AddIcon = icon(Ph.PlusIcon);
export const CloseIcon = icon(Ph.XIcon);
export const DeleteIcon = icon(Ph.TrashIcon);
export const EditIcon = icon(Ph.PencilSimpleIcon);
export const SearchIcon = icon(Ph.MagnifyingGlassIcon);
export const FiltersIcon = icon(Ph.SlidersHorizontalIcon);
export const ShareIcon = icon(Ph.ShareNetworkIcon);
export const AttachImageIcon = icon(Ph.ImageIcon);
export const UploadIcon = icon(Ph.UploadSimpleIcon);
export const RefreshIcon = icon(Ph.ArrowsClockwiseIcon);
export const NotificationIcon = icon(Ph.BellIcon);
export const UndoIcon = icon(Ph.ArrowUUpLeftIcon);
export const SendIcon = icon(Ph.PaperPlaneRightIcon);
export const ExpandIcon = icon(Ph.ArrowsOutSimpleIcon);
export const MoreIcon = icon(Ph.DotsThreeIcon);
export const ShowIcon = icon(Ph.EyeIcon);
export const HideIcon = icon(Ph.EyeSlashIcon);
export const TransferIcon = icon(Ph.ArrowsLeftRightIcon);
export const StatementIcon = icon(Ph.ScrollIcon);
export const HistoryIcon = icon(Ph.ClockCounterClockwiseIcon);
export const LightThemeIcon = icon(Ph.SunIcon);
export const DarkThemeIcon = icon(Ph.MoonIcon);
export const SidebarIcon = icon(Ph.SidebarSimpleIcon);

// Status and feedback
export const CheckIcon = icon(Ph.CheckIcon);
export const MinusIcon = icon(Ph.MinusIcon);
export const InfoIcon = icon(Ph.InfoIcon);
export const WarningIcon = icon(Ph.WarningIcon);
export const SpinnerIcon = icon(Ph.CircleNotchIcon);
export const ClockIcon = icon(Ph.ClockIcon);
export const CircleIcon = icon(Ph.CircleIcon);
export const CircleDashedIcon = icon(Ph.CircleDashedIcon);
export const CircleCheckIcon = icon(Ph.CheckCircleIcon);
export const CircleXIcon = icon(Ph.XCircleIcon);
export const ShieldCheckIcon = icon(Ph.ShieldCheckIcon);
export const TrendUpIcon = icon(Ph.TrendUpIcon);
export const TrendDownIcon = icon(Ph.TrendDownIcon);

// Direction
export const ChevronUpIcon = icon(Ph.CaretUpIcon);
export const ChevronDownIcon = icon(Ph.CaretDownIcon);
export const ChevronLeftIcon = icon(Ph.CaretLeftIcon);
export const ChevronRightIcon = icon(Ph.CaretRightIcon);
export const ArrowUpIcon = icon(Ph.ArrowUpIcon);
export const ArrowDownIcon = icon(Ph.ArrowDownIcon);
export const ArrowRightIcon = icon(Ph.ArrowRightIcon);
export const ArrowUpRightIcon = icon(Ph.ArrowUpRightIcon);
export const ArrowDownRightIcon = icon(Ph.ArrowDownRightIcon);

// Sections and domain
export const OverviewIcon = icon(Ph.SquaresFourIcon);
export const ExpensesIcon = icon(Ph.ChartBarIcon);
export const TrendsIcon = TrendUpIcon;
export const InstallmentsIcon = glyph("InstallmentsIcon", OWN_GLYPHS.installments);
export const LoansIcon = icon(Ph.HandCoinsIcon);
export const VaultIcon = icon(Ph.VaultIcon);
export const IncomeIcon = icon(Ph.MoneyIcon);
export const AdvisorIcon = glyph("AdvisorIcon", OWN_GLYPHS.advisor);
export const SafeToSpendIcon = icon(Ph.GaugeIcon);
export const IncomeSplitIcon = glyph("IncomeSplitIcon", OWN_GLYPHS.incomeSplit);
export const SubscriptionIcon = glyph("SubscriptionIcon", OWN_GLYPHS.subscription);
export const SettingsIcon = icon(Ph.GearSixIcon);
export const ChatIcon = icon(Ph.ChatCircleIcon);
export const CalendarIcon = icon(Ph.CalendarDotsIcon);
export const SpreadsheetIcon = icon(Ph.FileXlsIcon);
export const DriveIcon = icon(Ph.HardDriveIcon);
export const CarIcon = icon(Ph.CarIcon);

// Category icons (keys in lib/category-keys.ts, mapped in lib/category-style.ts)
export const ShoppingCartIcon = icon(Ph.ShoppingCartIcon);
export const UtensilsIcon = icon(Ph.ForkKnifeIcon);
export const BusIcon = icon(Ph.BusIcon);
export const ReceiptIcon = icon(Ph.ReceiptIcon);
export const HeartPulseIcon = icon(Ph.HeartbeatIcon);
export const PlaneIcon = icon(Ph.AirplaneTiltIcon);
export const ShoppingBagIcon = icon(Ph.ShoppingBagIcon);
export const FilmIcon = icon(Ph.FilmSlateIcon);
export const GraduationCapIcon = icon(Ph.GraduationCapIcon);
export const HomeIcon = icon(Ph.HouseIcon);
export const SmartphoneIcon = icon(Ph.DeviceMobileIcon);
export const DumbbellIcon = icon(Ph.BarbellIcon);
export const GiftIcon = icon(Ph.GiftIcon);
export const PawPrintIcon = icon(Ph.PawPrintIcon);
export const LandmarkIcon = icon(Ph.BankIcon);
export const WalletIcon = icon(Ph.WalletIcon);
export const BeefIcon = icon(Ph.CowIcon);
export const FishIcon = icon(Ph.FishIcon);
export const CarrotIcon = icon(Ph.CarrotIcon);
export const PaintbrushIcon = icon(Ph.PaintBrushIcon);
export const MedicalIcon = icon(Ph.FirstAidKitIcon);
export const DramaIcon = icon(Ph.MaskHappyIcon);
export const GamepadIcon = icon(Ph.GameControllerIcon);
export const HandHeartIcon = icon(Ph.HandHeartIcon);
export const LightningIcon = icon(Ph.LightningIcon);
export const CarProfileIcon = icon(Ph.CarProfileIcon);
export const CreditCardIcon = icon(Ph.CreditCardIcon);
export const GasPumpIcon = icon(Ph.GasPumpIcon);
export const UsersIcon = icon(Ph.UsersThreeIcon);
export const HeartIcon = icon(Ph.HeartIcon);
export const HammerIcon = icon(Ph.HammerIcon);
export const BroomIcon = icon(Ph.BroomIcon);
export const MoneyIcon = IncomeIcon;
export const InvestmentIcon = icon(Ph.ChartLineUpIcon);
export const HandCoinsIcon = LoansIcon;
export const MoneyInIcon = icon(Ph.ArrowCircleDownIcon);
export const MoneyOutIcon = icon(Ph.ArrowCircleUpIcon);
export const WithdrawIcon = icon(Ph.HandWithdrawIcon);
export const ShapesIcon = icon(Ph.ShapesIcon);
export const HandSoapIcon = icon(Ph.HandSoapIcon);
export const PillIcon = icon(Ph.PillIcon);
export const TagIcon = icon(Ph.TagIcon);

// Merchant logos, shown on a transaction whose note names the merchant
// (lib/merchant-logos.ts). Drawn in the row's category colour, never in brand colours.
export const MERCHANT_ICONS: Record<keyof typeof MERCHANT_LOGO_PATHS, IconComponent> = Object.fromEntries(
  Object.entries(MERCHANT_LOGO_PATHS).map(([key, d]) => [key, glyph(`${key}Logo`, { viewBox: "0 0 24 24", fill: d })])
) as Record<keyof typeof MERCHANT_LOGO_PATHS, IconComponent>;
