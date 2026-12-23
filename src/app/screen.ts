/** One page of the game. */
export interface Screen {
  readonly element: HTMLElement;
  /** Called when the page opens. `id` is the creature it is about, if any. */
  show(id: string | null): void | Promise<void>;
  hide(): void;
}

export type Page = 'home' | 'build' | 'train' | 'race' | 'cups' | 'records';

/** Opens a page. The address bar keeps track, so Back works. */
export function go(page: Page, id?: string): void {
  location.hash = id ? `${page}/${id}` : page;
}
