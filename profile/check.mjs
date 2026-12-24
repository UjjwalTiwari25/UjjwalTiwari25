// Fails if a card is broken, unsafe for GitHub, or missing from the README.
import { readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';

const here = (path) => new URL(path, import.meta.url);
const readme = readFileSync(here('../README.md'), 'utf8');
const files = readdirSync(here('cards/')).filter((f) => f.endsWith('.svg'));
const problems = [];

await Promise.all(
  files.map(async (file) => {
    const svg = readFileSync(here(`cards/${file}`), 'utf8');
    if (/<(script|foreignObject|image|a)\b|\son\w+=/i.test(svg)) problems.push(`${file}: has something GitHub blocks`);
    if (/(?:href=|url\()["']?(?!data:|#)/i.test(svg)) problems.push(`${file}: loads an outside file`);
    if (/NaN|undefined|Infinity/.test(svg.replace(/base64,[^)]+/g, ''))) problems.push(`${file}: has a broken number`);
    if (!readme.includes(`profile/cards/${file}`)) problems.push(`${file}: not used in README.md`);
    await sharp(Buffer.from(svg)).png().toBuffer().catch((error) => problems.push(`${file}: ${error.message}`));
  }),
);
for (const [, file] of readme.matchAll(/profile\/cards\/([\w-]+\.svg)/g)) if (!files.includes(file)) problems.push(`README.md: ${file} is missing`);
for (const [tag] of readme.matchAll(/<img [^>]*>/g)) if (!/alt="[^"]+"/.test(tag)) problems.push(`README.md: no alt text on ${tag}`);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else console.log(`${files.length} cards are fine.`);
