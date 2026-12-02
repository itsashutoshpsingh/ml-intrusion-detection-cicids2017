// Copies data/results.json into docs/index.html so the static page needs no fetch.
import { readFileSync, writeFileSync } from 'node:fs';

const page = new URL('../docs/index.html', import.meta.url);
const json = JSON.stringify(JSON.parse(readFileSync(new URL('../data/results.json', import.meta.url))));
const re = /(<script id="results" type="application\/json">)[\s\S]*?(<\/script>)/;
const html = readFileSync(page, 'utf8');
if (!re.test(html)) throw new Error('results block not found in docs/index.html');
writeFileSync(page, html.replace(re, (_, a, b) => a + json + b));
