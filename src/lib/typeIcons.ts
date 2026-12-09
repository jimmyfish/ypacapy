// A column's type as an icon, by its kind (lib/cells.ts's kindOf): the result grid's column heads and the ER
// diagram's columns draw the same one. The editor's completion list starts from it too.

import type { Kind } from "./cells";
import { Braces, Brackets, CalendarClock, Hash, IdCard, ToggleLeft, Type } from "../components/Icon";

export type TypeIcon = typeof Hash;

/** each kind's icon: a number, a time, a toggle, JSON and documents as braces, arrays as brackets, a MongoDB objectId
 *  as an ID card, the rest as text */
export const TYPE_ICON: Record<Kind, TypeIcon> = { num: Hash, ts: CalendarClock, bool: ToggleLeft, json: Braces, bytes: Type, hex: Type, text: Type, oid: IdCard, doc: Braces, arr: Brackets };
