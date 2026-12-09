import type { ReactNode } from "react";
import { FORMATS, FORMAT_EXT, render } from "../lib/cells";
import { copyText } from "../lib/copyText";
import { saveText } from "../lib/saveText";
import { useStore } from "../store";
import type { DocFormat, DocFormats, ResultSet } from "../types";
import { MenuButton } from "./MenuList";
import { Copy, Download, ico } from "./Icon";

/**
 * Copy and export of results (ResultGrid.tsx and the document panes): the formats, the toolbar's menus, and Copy and
 * Export of the rows or documents on the page. Their rules are in ResultGrid.css.
 */

/** The grid's own formats, from its rows, when the results bring none of their own */
export const TABLE_DOCS: DocFormats = { noun: "row", list: FORMATS.map((name) => ({ name, ext: FORMAT_EXT[name] })) };

/** A format's text for some documents, or rows when it is the table's own */
export const renderFormat = (f: DocFormat, set: ResultSet, idx: number[]) => {
  const rows = idx.map((i) => set.rows[i]);
  if (f.docs === undefined) return render(f.name, set.columns, rows);
  // an engine's format on results that came without documents: the rows as JSON
  return set.docs ? f.docs(idx.map((i) => set.docs![i])) : render("JSON", set.columns, rows);
};

/** A small menu next to the results: columns to jump to, copy and export formats (MenuList.tsx). */
export { MenuButton };

/**
 * Copy and Export of a page's rows (the grid's toolbar) or documents (the cards, shown without the grid), in the
 * results' formats: the grid's own, or an engine's (MONGO_DOCS, ES_DOCS, QD_DOCS: what a document is called and how
 * it copies). order: the rows as shown (the grid's sort), every one; by default as they came. children: more menus
 * before them (the grid's Columns).
 */
export function DocsActions({ set, order, exportName, formats, children }: { set: ResultSet; order?: number[]; exportName: string; formats: DocFormats; children?: ReactNode }) {
  const showToast = useStore((s) => s.showToast);
  const idx = order ?? set.rows.map((_, i) => i);
  const text = (f: DocFormat) => renderFormat(f, set, idx);
  const plural = `${formats.noun}s`;
  const n = `${set.rows.length} ${set.rows.length === 1 ? formats.noun : plural}`;
  const run = async (what: "Copy" | "Export", f: DocFormat) => {
    if (what === "Copy") return copyText(text(f), `${n} as ${f.name}`);
    if (await saveText(exportName, f.ext, `Export ${plural} as ${f.name}`, text(f))) showToast(`Exported ${n}`);
  };
  return (
    <div className="res-actions">
      {children}
      {(["Copy", "Export"] as const).map((what) => (
        <MenuButton
          key={what}
          label={`${what} ${plural}`}
          title={what}
          icon={what === "Copy" ? <Copy {...ico} /> : <Download {...ico} />}
          menuLabel={`${what} as`}
          items={[{ note: `${what} as` }, ...formats.list.map((f) => ({ label: f.name, run: () => void run(what, f) }))]}
        />
      ))}
    </div>
  );
}
