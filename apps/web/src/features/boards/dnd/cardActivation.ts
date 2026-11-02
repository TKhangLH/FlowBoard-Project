// Custom inline-edit/action regions can opt out without coupling to a sensor.
const interactive = 'button, input, textarea, select, option, a, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"], [role="textbox"], [role="checkbox"], [role="combobox"], [role="menuitem"], [role="slider"], [role="switch"], [role="spinbutton"], [data-no-drag], [data-drag-interactive]'

export function isCardDragOrigin(target: EventTarget | null, card: HTMLElement): boolean {
  if (!(target instanceof Element) || !card.contains(target)) return false
  const control = target.closest(interactive)
  return !control
}
