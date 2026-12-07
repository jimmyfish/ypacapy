// A menu's separator, apart from SideRow so a menu elsewhere (Home's) takes it without SideRow's CSS

/** a line between a menu's groups of items */
export interface MenuSep {
  sep: true;
}
export const SEP: MenuSep = { sep: true };
