import {
  ArrowsClockwiseIcon,
  ArrowsLeftRightIcon,
  ArrowUUpLeftIcon,
  BankIcon,
  CalendarPlusIcon,
  ChatCircleIcon,
  ClockIcon,
  PlugsIcon,
  ReceiptIcon,
  ScalesIcon,
  TrendUpIcon,
  UserIcon,
  UserMinusIcon,
  UserPlusIcon,
  WarningIcon,
} from "@phosphor-icons/react";

/**
 * Color says what kind of thing it is, the icon says which one: clay for money, moss for people and
 * seats, plum for moves between teams, sky for MCP, ochre for waiting, red for trouble, slate for
 * messages and people leaving. White icons on them, and they on a card, are at least 3:1.
 */
const KINDS = {
  organization: [BankIcon, "bg-anchor-clay"],
  bill: [ReceiptIcon, "bg-anchor-clay"],
  renewal: [ArrowsClockwiseIcon, "bg-anchor-clay"],
  plan: [CalendarPlusIcon, "bg-anchor-clay"],
  refund: [ArrowUUpLeftIcon, "bg-anchor-clay"],
  seat: [UserIcon, "bg-anchor-moss"],
  new_seat: [UserPlusIcon, "bg-anchor-moss"],
  upgrade: [TrendUpIcon, "bg-anchor-moss"],
  leaving: [UserMinusIcon, "bg-anchor-slate"],
  transfer: [ArrowsLeftRightIcon, "bg-anchor-plum"],
  mcp: [PlugsIcon, "bg-anchor-sky"],
  mismatch: [ScalesIcon, "bg-anchor-ochre"],
  waiting: [ClockIcon, "bg-anchor-ochre"],
  trouble: [WarningIcon, "bg-anchor-red"],
  message: [ChatCircleIcon, "bg-anchor-slate"],
} as const;
export type AnchorKind = keyof typeof KINDS;

/** For lists that mix kinds of things, and for the HCB organization that pays. A list of only people has none. */
export function Anchor({ kind }: { kind: AnchorKind }) {
  const [Icon, color] = KINDS[kind];
  return (
    <span
      aria-hidden
      className={`grid size-6 shrink-0 place-items-center rounded-md text-white ${color}`}
    >
      <Icon size={16} weight="bold" />
    </span>
  );
}
