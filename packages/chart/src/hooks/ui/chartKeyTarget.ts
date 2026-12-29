/**
 * The widgets that keep their own keys: dialogs (a kit `Dialog` is a `<dialog>`, a kit
 * `Popover` a `role="dialog"`), menus and option lists.
 */
export const KEY_OWNING_WIDGETS =
  'dialog, [role="dialog"], [role="alertdialog"], [role="menu"], [role="menubar"], [role="listbox"]';

/** What the check reads of the focused element and the chart's root; a DOM `Element` fits it. */
export type KeyTargetNode<Node> = {
  closest(selectors: string): Node | null;
  contains(other: Node | null): boolean;
};

/**
 * Whether a key pressed with focus on `target` goes to the chart's shortcuts: not while focus
 * is in a dialog, a menu or an option list (Delete or Esc on a button of the drawing template
 * name dialog stay there), unless that widget holds the chart itself (a chart shown in a
 * dialog). `null` (no element) is the page. Text fields are left out by the kit's `useHotkey`.
 */
export function keyReachesChart<Node extends KeyTargetNode<Node>>(
  target: Node | null,
  chartRoot: Node | null
): boolean {
  const widget = target?.closest(KEY_OWNING_WIDGETS) ?? null;
  return widget === null || (chartRoot !== null && widget.contains(chartRoot));
}
