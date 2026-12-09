import "./Icon.css";
import { createLucideIcon } from "lucide-react";

/** Icons: Lucide (lucide-react 1.75.0), one stroke weight everywhere. */
export {
  // About: the Support us note
  HandHeart,
  // Import from clipboard: Home's button and the import list (Paste), the Connect form's note (Check), nothing found (X)
  ClipboardPaste,
  ClipboardCheck,
  ClipboardX,
  // the Task manager (TaskManager.tsx): its button, and Stop on a run
  Activity,
  CircleStop,
  ArrowDown,
  // a tab's menu: Close tabs to the left / right, Close other tabs
  ArrowLeftToLine,
  ArrowRightToLine,
  CopyX,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Braces,
  Brackets,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  // MongoDB JSON view: expand / collapse all, add a field, duplicate a document
  ChevronsDownUp,
  ChevronsUpDown,
  CirclePlus,
  CopyPlus,
  CircleAlert,
  CircleArrowDown,
  CircleCheck,
  CircleDot,
  Columns3,
  Copy,
  Database,
  Download,
  Ellipsis,
  EllipsisVertical,
  ExternalLink,
  Eye,
  Fingerprint,
  Folder,
  FolderInput,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  // the collection's query bar, narrow: the filter's funnel, Options, Reset
  Funnel,
  SlidersHorizontal,
  RotateCcw,
  HardDrive,
  Hash,
  IdCard,
  Info,
  History as HistoryIcon,
  House,
  Key,
  KeyRound,
  Link,
  ListTree,
  LoaderCircle,
  Lock,
  LockOpen,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  PinOff,
  Play,
  PlugZap,
  Pencil,
  Plus,
  RefreshCw,
  // connection status: dropped
  Unplug,
  Search,
  Server,
  Settings2,
  Shield,
  ShieldCheck,
  ShieldOff,
  Shredder,
  Timer,
  SquareCode,
  SquareFunction,
  Table2,
  Terminal,
  // console history: its bar, the chevron that opens it, the heartbeat filter
  SquareTerminal,
  ChevronUp,
  Radio,
  ToggleLeft,
  Trash2,
  TriangleAlert,
  Type,
  // Settings > Appearance: the editor font's glyph
  CodeXml,
  WandSparkles,
  X,
  // ER diagram
  EyeOff,
  FileCode,
  FileDown,
  Image as ImageIcon,
  ListChecks,
  Locate,
  Maximize,
  Network,
  Save,
  Undo2,
  ZoomIn,
  ZoomOut,
  // Info dialogs (Modals.tsx): a collection's kind, the read time
  Layers,
  // Qdrant: a vector (a point's vector rows), Find similar, Create snapshot
  MoveUpRight,
  ScanSearch,
  Camera,
  Clock,
  // empty states (EmptyState.tsx); ArrowDownToLine: Elasticsearch's paging limit
  ArrowDownToLine,
  ChevronsLeft,
  CircleSlash,
  // console history: a failed statement's outcome
  CircleX,
  Inbox,
  MessageSquareText,
  Rows3,
  SearchX,
  TimerOff,
  Unlink,
  // the schema tree: Oracle's packages
  Package,
} from "lucide-react";

/** Lucide 1.x dropped brand icons; GitHub's mark kept from Lucide's last brand set (ISC). */
export const Github = createLucideIcon("Github", [
  [
    "path",
    {
      d: "M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4",
      key: "tonef",
    },
  ],
  ["path", { d: "M9 18c-4.51 2-5-2-7-2", key: "9comsn" }],
]);

/** Spread on any Lucide icon: <Plus {...ico} /> */
export const ico = { size: 16, strokeWidth: 1.75, className: "ico", "aria-hidden": true } as const;
export const icoLg = { size: 22, strokeWidth: 1.75, className: "ico ico-lg", "aria-hidden": true } as const;
/** an icon with an extra class: <Check {...icoC("yes")} /> */
export const icoC = (cls: string) => ({ ...ico, className: `ico ${cls}` });
