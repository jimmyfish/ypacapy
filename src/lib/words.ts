// Lists in words, for the lines the panes say. Pure: no React, no store.

/** a list in words, the last joined with `last`: "a", "a and b", "a, b and c" */
const listIn = (last: string) => (w: string[]) => (w.length < 2 ? w.join("") : `${w.slice(0, -1).join(", ")} ${last} ${w[w.length - 1]}`);

/** "a", "a and b", "a, b and c" */
export const listAnd = listIn("and");

/** "tables, views or functions": the last joined with "or" */
export const listOr = listIn("or");
