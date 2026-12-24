// Writes profile/preview.html: the README in light and dark, at GitHub's width.
// The cards are embedded, so the page works as a single file.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (path) => new URL(path, import.meta.url);
const readme = readFileSync(here('../README.md'), 'utf8').split('<details>')[0];
const embed = (path) => `data:image/svg+xml;base64,${readFileSync(here(`../${path}`)).toString('base64')}`;
const show = (theme) =>
  readme.replace(/<picture><source [^>]*srcset="([^"]+)"><img src="([^"]+)"/g, (_, dark, light) => `<picture><img src="${embed(theme === 'dark' ? dark : light)}"`);

writeFileSync(
  here('preview.html'),
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Profile preview</title>
<style>body{margin:0;font:16px/1.5 system-ui}section{padding:32px 16px}section>div{max-width:846px;margin:auto}p{margin:0 0 16px}img{max-width:100%;vertical-align:middle}.light{background:#fff;color:#1f2328}.dark{background:#0d1117;color:#f0f6fc}</style>
<section class="dark"><div><h2>Dark</h2>${show('dark')}</div></section>
<section class="light"><div><h2>Light</h2>${show('light')}</div></section></html>\n`,
);
console.log(`Open file://${fileURLToPath(here('preview.html'))}`);
