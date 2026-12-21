import "./Icon.css";
import type { JSX, SVGProps } from "react";
import { PH, type PhName } from "./phosphor";

/** Icons: Phosphor, duotone weight (MIT, the notice is in phosphor.ts), on its 256 grid; ×, + and ✓ are ours in its style.
 *  The exports keep the Lucide names ypacapy used before. Brand marks for the engines are not here: EngineIcon.tsx. */
export type IconProps = Omit<SVGProps<SVGSVGElement>, "ref" | "children" | "name"> & { size?: number | string };
export type IconType = (props: IconProps) => JSX.Element;

// one component draws every icon; the <g> stops .ico's stroke (a line icon's default) from reaching Phosphor's
// filled shapes. The drawings are fixed strings from phosphor.ts, never user input.
function PhIcon({ name, size = 24, ...rest }: IconProps & { name: PhName }) {
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: callers spread ico (aria-hidden) or pass their own label; a fixed <title> would add a tooltip to every icon
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 256 256" {...rest}>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: PH holds fixed Phosphor SVG strings from phosphor.ts, never user input */}
      <g fill="none" stroke="none" dangerouslySetInnerHTML={{ __html: PH[name] }} />
    </svg>
  );
}

// About: the Support us note
export const HandHeart: IconType = (p) => <PhIcon {...p} name="hand-heart" />;
// Import from clipboard: Home's button and the import list (Paste), the Connect form's note (Check), nothing found (X)
export const ClipboardPaste: IconType = (p) => <PhIcon {...p} name="clipboard-paste" />;
export const ClipboardCheck: IconType = (p) => <PhIcon {...p} name="clipboard-check" />;
export const ClipboardX: IconType = (p) => <PhIcon {...p} name="clipboard-x" />;
// the Task manager (TaskManager.tsx): its button, and Stop on a run
export const Activity: IconType = (p) => <PhIcon {...p} name="activity" />;
export const CircleStop: IconType = (p) => <PhIcon {...p} name="circle-stop" />;
export const ArrowDown: IconType = (p) => <PhIcon {...p} name="arrow-down" />;
// a tab's menu: Close tabs to the left / right, Close other tabs
export const ArrowLeftToLine: IconType = (p) => <PhIcon {...p} name="arrow-left-to-line" />;
export const ArrowRightToLine: IconType = (p) => <PhIcon {...p} name="arrow-right-to-line" />;
export const CopyX: IconType = (p) => <PhIcon {...p} name="copy-x" />;
export const ArrowLeft: IconType = (p) => <PhIcon {...p} name="arrow-left" />;
export const ArrowRight: IconType = (p) => <PhIcon {...p} name="arrow-right" />;
export const ArrowUp: IconType = (p) => <PhIcon {...p} name="arrow-up" />;
export const ArrowUpDown: IconType = (p) => <PhIcon {...p} name="arrow-up-down" />;
export const Bookmark: IconType = (p) => <PhIcon {...p} name="bookmark" />;
export const Braces: IconType = (p) => <PhIcon {...p} name="braces" />;
export const Brackets: IconType = (p) => <PhIcon {...p} name="brackets" />;
export const CalendarClock: IconType = (p) => <PhIcon {...p} name="calendar-clock" />;
export const Check: IconType = (p) => <PhIcon {...p} name="check" />;
export const ChevronDown: IconType = (p) => <PhIcon {...p} name="chevron-down" />;
export const ChevronLeft: IconType = (p) => <PhIcon {...p} name="chevron-left" />;
export const ChevronRight: IconType = (p) => <PhIcon {...p} name="chevron-right" />;
// MongoDB JSON view: expand / collapse all, add a field, duplicate a document
export const ChevronsDownUp: IconType = (p) => <PhIcon {...p} name="chevrons-down-up" />;
export const ChevronsUpDown: IconType = (p) => <PhIcon {...p} name="chevrons-up-down" />;
export const CirclePlus: IconType = (p) => <PhIcon {...p} name="circle-plus" />;
export const CopyPlus: IconType = (p) => <PhIcon {...p} name="copy-plus" />;
export const CircleAlert: IconType = (p) => <PhIcon {...p} name="circle-alert" />;
export const CircleArrowDown: IconType = (p) => <PhIcon {...p} name="circle-arrow-down" />;
export const CircleCheck: IconType = (p) => <PhIcon {...p} name="circle-check" />;
export const CircleDot: IconType = (p) => <PhIcon {...p} name="circle-dot" />;
export const Columns3: IconType = (p) => <PhIcon {...p} name="columns-3" />;
export const Copy: IconType = (p) => <PhIcon {...p} name="copy" />;
export const Database: IconType = (p) => <PhIcon {...p} name="database" />;
export const Download: IconType = (p) => <PhIcon {...p} name="download" />;
export const Ellipsis: IconType = (p) => <PhIcon {...p} name="ellipsis" />;
export const EllipsisVertical: IconType = (p) => <PhIcon {...p} name="ellipsis-vertical" />;
export const ExternalLink: IconType = (p) => <PhIcon {...p} name="external-link" />;
export const Eye: IconType = (p) => <PhIcon {...p} name="eye" />;
export const Fingerprint: IconType = (p) => <PhIcon {...p} name="fingerprint" />;
export const Folder: IconType = (p) => <PhIcon {...p} name="folder" />;
export const FolderInput: IconType = (p) => <PhIcon {...p} name="folder-input" />;
export const FolderMinus: IconType = (p) => <PhIcon {...p} name="folder-minus" />;
export const FolderOpen: IconType = (p) => <PhIcon {...p} name="folder-open" />;
export const FolderPlus: IconType = (p) => <PhIcon {...p} name="folder-plus" />;
// the collection's query bar, narrow: the filter's funnel, Options, Reset
export const Funnel: IconType = (p) => <PhIcon {...p} name="funnel" />;
export const SlidersHorizontal: IconType = (p) => <PhIcon {...p} name="sliders-horizontal" />;
export const RotateCcw: IconType = (p) => <PhIcon {...p} name="rotate-ccw" />;
export const HardDrive: IconType = (p) => <PhIcon {...p} name="hard-drive" />;
export const Hash: IconType = (p) => <PhIcon {...p} name="hash" />;
export const IdCard: IconType = (p) => <PhIcon {...p} name="id-card" />;
export const Info: IconType = (p) => <PhIcon {...p} name="info" />;
export const HistoryIcon: IconType = (p) => <PhIcon {...p} name="history" />;
export const House: IconType = (p) => <PhIcon {...p} name="house" />;
export const Key: IconType = (p) => <PhIcon {...p} name="key" />;
export const KeyRound: IconType = (p) => <PhIcon {...p} name="key-round" />;
export const Link: IconType = (p) => <PhIcon {...p} name="link" />;
export const ListTree: IconType = (p) => <PhIcon {...p} name="list-tree" />;
export const LoaderCircle: IconType = (p) => <PhIcon {...p} name="loader-circle" />;
export const Lock: IconType = (p) => <PhIcon {...p} name="lock" />;
export const LockOpen: IconType = (p) => <PhIcon {...p} name="lock-open" />;
export const PanelLeftClose: IconType = (p) => <PhIcon {...p} name="panel-left-close" />;
export const PanelLeftOpen: IconType = (p) => <PhIcon {...p} name="panel-left-open" />;
export const Pin: IconType = (p) => <PhIcon {...p} name="pin" />;
export const PinOff: IconType = (p) => <PhIcon {...p} name="pin-off" />;
export const Play: IconType = (p) => <PhIcon {...p} name="play" />;
// Run all on the query line: the double play
export const FastForward: IconType = (p) => <PhIcon {...p} name="fast-forward" />;
export const PlugZap: IconType = (p) => <PhIcon {...p} name="plug-zap" />;
export const Pencil: IconType = (p) => <PhIcon {...p} name="pencil" />;
export const Plus: IconType = (p) => <PhIcon {...p} name="plus" />;
export const RefreshCw: IconType = (p) => <PhIcon {...p} name="refresh-cw" />;
// connection status: dropped
export const Unplug: IconType = (p) => <PhIcon {...p} name="unplug" />;
export const Search: IconType = (p) => <PhIcon {...p} name="search" />;
export const Server: IconType = (p) => <PhIcon {...p} name="server" />;
export const Settings2: IconType = (p) => <PhIcon {...p} name="settings-2" />;
export const Shield: IconType = (p) => <PhIcon {...p} name="shield" />;
export const ShieldCheck: IconType = (p) => <PhIcon {...p} name="shield-check" />;
export const ShieldOff: IconType = (p) => <PhIcon {...p} name="shield-off" />;
export const Shredder: IconType = (p) => <PhIcon {...p} name="shredder" />;
export const Timer: IconType = (p) => <PhIcon {...p} name="timer" />;
export const SquareCode: IconType = (p) => <PhIcon {...p} name="square-code" />;
export const SquareFunction: IconType = (p) => <PhIcon {...p} name="square-function" />;
export const Table2: IconType = (p) => <PhIcon {...p} name="table-2" />;
export const Terminal: IconType = (p) => <PhIcon {...p} name="terminal" />;
// console history: its bar, the chevron that opens it, the heartbeat filter
export const SquareTerminal: IconType = (p) => <PhIcon {...p} name="square-terminal" />;
export const ChevronUp: IconType = (p) => <PhIcon {...p} name="chevron-up" />;
export const Radio: IconType = (p) => <PhIcon {...p} name="radio" />;
export const ToggleLeft: IconType = (p) => <PhIcon {...p} name="toggle-left" />;
export const TriangleAlert: IconType = (p) => <PhIcon {...p} name="triangle-alert" />;
export const Type: IconType = (p) => <PhIcon {...p} name="type" />;
// Settings > Appearance: the editor font's glyph
export const CodeXml: IconType = (p) => <PhIcon {...p} name="code-xml" />;
export const WandSparkles: IconType = (p) => <PhIcon {...p} name="wand-sparkles" />;
export const X: IconType = (p) => <PhIcon {...p} name="x" />;
// ER diagram
export const EyeOff: IconType = (p) => <PhIcon {...p} name="eye-off" />;
export const FileCode: IconType = (p) => <PhIcon {...p} name="file-code" />;
export const FileDown: IconType = (p) => <PhIcon {...p} name="file-down" />;
export const ImageIcon: IconType = (p) => <PhIcon {...p} name="image" />;
export const ListChecks: IconType = (p) => <PhIcon {...p} name="list-checks" />;
export const Locate: IconType = (p) => <PhIcon {...p} name="locate" />;
export const Maximize: IconType = (p) => <PhIcon {...p} name="maximize" />;
export const Network: IconType = (p) => <PhIcon {...p} name="network" />;
export const Save: IconType = (p) => <PhIcon {...p} name="save" />;
export const Undo2: IconType = (p) => <PhIcon {...p} name="undo-2" />;
export const ZoomIn: IconType = (p) => <PhIcon {...p} name="zoom-in" />;
export const ZoomOut: IconType = (p) => <PhIcon {...p} name="zoom-out" />;
// Info dialogs (Modals.tsx): a collection's kind, the read time
export const Layers: IconType = (p) => <PhIcon {...p} name="layers" />;
// Qdrant: a vector (a point's vector rows), Find similar, Create snapshot
export const MoveUpRight: IconType = (p) => <PhIcon {...p} name="move-up-right" />;
export const ScanSearch: IconType = (p) => <PhIcon {...p} name="scan-search" />;
export const Camera: IconType = (p) => <PhIcon {...p} name="camera" />;
export const Clock: IconType = (p) => <PhIcon {...p} name="clock" />;
export const Clover: IconType = (p) => <PhIcon {...p} name="clover" />;
// empty states (EmptyState.tsx); ArrowDownToLine: Elasticsearch's paging limit
export const ArrowDownToLine: IconType = (p) => <PhIcon {...p} name="arrow-down-to-line" />;
export const ChevronsLeft: IconType = (p) => <PhIcon {...p} name="chevrons-left" />;
export const CircleSlash: IconType = (p) => <PhIcon {...p} name="circle-slash" />;
// console history: a failed statement's outcome
export const CircleX: IconType = (p) => <PhIcon {...p} name="circle-x" />;
export const Inbox: IconType = (p) => <PhIcon {...p} name="inbox" />;
export const MessageSquareText: IconType = (p) => <PhIcon {...p} name="message-square-text" />;
export const Rows3: IconType = (p) => <PhIcon {...p} name="rows-3" />;
export const SearchX: IconType = (p) => <PhIcon {...p} name="search-x" />;
export const TimerOff: IconType = (p) => <PhIcon {...p} name="timer-off" />;
export const Unlink: IconType = (p) => <PhIcon {...p} name="unlink" />;
// the schema tree: Oracle's packages
export const Package: IconType = (p) => <PhIcon {...p} name="package" />;
/** GitHub's mark, Phosphor's own (About) */
export const Github: IconType = (p) => <PhIcon {...p} name="github" />;

/** Spread on any icon: <Plus {...ico} /> */
export const ico = { size: 16, className: "ico", "aria-hidden": true } as const;
export const icoLg = { size: 22, className: "ico ico-lg", "aria-hidden": true } as const;
/** an icon with an extra class: <Check {...icoC("yes")} /> */
export const icoC = (cls: string) => ({ ...ico, className: `ico ${cls}` });
