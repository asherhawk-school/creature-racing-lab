type Child = Node | string | number | null | undefined | false;
type Props<K extends keyof HTMLElementTagNameMap> =
  Partial<Omit<HTMLElementTagNameMap[K], 'style' | 'dataset'>> & {
    class?: string;
    /** Extra attributes, such as aria-label. */
    attrs?: Record<string, string>;
    on?: { [E in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[E]) => void };
  };

/** Makes an element. Text children are always plain text, never HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Props<K> = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  const { class: className, attrs, on, ...rest } = props;
  if (className) element.className = className;
  Object.assign(element, rest);
  for (const [name, value] of Object.entries(attrs ?? {})) element.setAttribute(name, value);
  for (const [name, listener] of Object.entries(on ?? {})) {
    element.addEventListener(name, listener as EventListener);
  }
  element.append(...children.filter((c) => c !== null && c !== undefined && c !== false).map((c) =>
    c instanceof Node ? c : String(c)));
  return element;
}

export function button(label: string, onClick: () => void, props: Props<'button'> = {}): HTMLButtonElement {
  return h('button', { type: 'button', ...props, on: { ...props.on, click: onClick } }, label);
}

/** A row of buttons where exactly one is chosen. */
export function choice<T extends string>(
  label: string, options: readonly (readonly [T, string])[], selected: T, onPick: (value: T) => void,
): HTMLElement & { select(value: T): void } {
  const buttons = new Map<T, HTMLButtonElement>();
  const select = (value: T) => {
    for (const [key, b] of buttons) b.setAttribute('aria-pressed', String(key === value));
  };
  for (const [value, text] of options) {
    buttons.set(value, button(text, () => { select(value); onPick(value); }));
  }
  const row = h('div', { class: 'choice', attrs: { role: 'group', 'aria-label': label } }, ...buttons.values());
  select(selected);
  return Object.assign(row, { select });
}

const SVG = 'http://www.w3.org/2000/svg';
export function s(tag: string, attrs: Record<string, string | number> = {}, ...children: (Node | string)[]): SVGElement {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, String(value));
  element.append(...children);
  return element;
}
