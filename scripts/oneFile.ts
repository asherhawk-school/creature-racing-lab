import type { Plugin } from 'vite';

/**
 * Puts the scripts and styles inside index.html, so the finished game is one
 * file. It opens with a double click: no server and no internet.
 */
export function oneFile(): Plugin {
  return {
    name: 'one-file',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      // After Vite's own steps, which still fill in parts of the code.
      order: 'post',
      handler(_, bundle) {
        const page = bundle['index.html'];
        if (page?.type !== 'asset') throw new Error('The build has no index.html.');
        let html = String(page.source);
        for (const [name, file] of Object.entries(bundle)) {
          if (file === page) continue;
          if (file.type === 'chunk' && file.isEntry) {
            const unfinished = /__VITE_[A-Z_]+__/.exec(file.code);
            if (unfinished) throw new Error(`Vite was not done with the code yet: ${unfinished[0]}`);
            // "</script" and "<!--" inside the code would end or change the script tag.
            const code = file.code.replace(/<\/(script)/gi, '<\\/$1').replaceAll('<!--', '\\x3C!--');
            html = swap(html, new RegExp(`<script[^>]*src="[^"]*${escape(name)}"[^>]*></script>`), `<script type="module">${code}</script>`);
          } else if (file.type === 'asset' && name.endsWith('.css')) {
            html = swap(html, new RegExp(`<link[^>]*href="[^"]*${escape(name)}"[^>]*>`), `<style>${String(file.source)}</style>`);
          } else {
            throw new Error(`${name} would be left out of the single file.`);
          }
          delete bundle[name];
        }
        page.source = html;
      },
    },
  };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function swap(html: string, find: RegExp, put: string): string {
  if (!find.test(html)) throw new Error(`${find} is not in index.html.`);
  return html.replace(find, () => put);
}
