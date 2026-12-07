'use strict';

/**
 * Render a JC's Knowledge Commons collection picture: the ReproducibiliTea
 * badge with a second ribbon carrying the JC name, as a PNG (KCWorks only
 * takes PNG/JPEG logos).
 *
 * The logo, font and wasm are read from disk at runtime; netlify.toml's
 * `included_files` ships them with the functions.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.env.LAMBDA_TASK_ROOT || process.cwd();
const LOGO_FILE = path.join(ROOT, '_includes/reproducibiliTea-logo');
const FONT_FILE = path.join(ROOT, 'src/lib/assets/Montserrat-Bold.ttf');
const WASM_FILE = path.join(ROOT, 'node_modules/@resvg/resvg-wasm/index_bg.wasm');

const SIZE = 1000;
const FONT_SIZE = 80;
const MIN_ONE_LINE = 56; // below this, wrap instead
const RIBBON = { top: 745, height: 120, notch: 27, padding: 90, minWidth: 480, maxWidth: 960 };

let ready;
function load() {
    ready ??= (async () => {
        // Dynamic import (not require): dual ESM/CJS package, see runtime-deps.mjs.
        const resvg = await import('@resvg/resvg-wasm');
        await resvg.initWasm(fs.readFileSync(WASM_FILE));
        return {
            Resvg: resvg.Resvg,
            font: fs.readFileSync(FONT_FILE),
            logo: fs.readFileSync(LOGO_FILE, 'utf8').trim().replace(/^data:img\//, 'data:image/')
        };
    })();
    return ready;
}

function escapeXml(s) {
    return s.replace(/[<>&"']/g, c => `&#${c.charCodeAt(0)};`);
}

function textSvg(lines, size, x, y) {
    const tspans = lines.map((line, i) => `<tspan x="${x}" dy="${i ? size * 1.1 : 0}">${escapeXml(line)}</tspan>`).join('');
    return `<text x="${x}" y="${y}" font-family="Montserrat" font-weight="700" font-size="${size}" fill="#ffffff" text-anchor="middle">${tspans}</text>`;
}

/** Split into two lines at the word break that makes the longer line shortest. */
function twoLines(name) {
    const words = name.split(/\s+/);
    let best = [name];
    let bestLen = Infinity;
    for (let i = 1; i < words.length; i++) {
        const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
        const len = Math.max(pair[0].length, pair[1].length);
        if (len < bestLen) { best = pair; bestLen = len; }
    }
    return best;
}

/**
 * @param name {string} the JC name, e.g. "Geneva"
 * @return {Promise<Buffer>} PNG bytes
 */
async function renderCollectionLogo(name) {
    const { Resvg, font, logo } = await load();
    const opts = { font: { fontBuffers: [font], loadSystemFonts: false, defaultFontFamily: 'Montserrat' } };
    const measure = lines => {
        const r = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="400">${textSvg(lines, FONT_SIZE, 2000, 150)}</svg>`, opts);
        const w = r.getBBox()?.width || 0;
        r.free();
        return w;
    };

    // Full size on one line if it fits; shrink it a little if not, and wrap
    // onto two lines rather than shrink it a lot.
    const maxText = RIBBON.maxWidth - 2 * RIBBON.padding;
    // The top ribbon already says ReproducibiliTea.
    let lines = [name.trim().replace(/^ReproducibiliTea\s+/i, '') || name.trim()];
    let measured = measure(lines);
    if (measured * MIN_ONE_LINE / FONT_SIZE > maxText && lines[0].includes(' ')) {
        lines = twoLines(lines[0]);
        measured = measure(lines);
    }
    const size = measured > maxText ? Math.floor(FONT_SIZE * maxText / measured) : FONT_SIZE;
    const textWidth = measured * size / FONT_SIZE;
    const width = Math.min(RIBBON.maxWidth, Math.max(RIBBON.minWidth, textWidth + 2 * RIBBON.padding));
    const height = RIBBON.height + (lines.length - 1) * size * 1.1;

    const l = (SIZE - width) / 2, r = l + width, t = RIBBON.top, b = t + height, m = t + height / 2;
    const firstBaseline = m - (lines.length - 1) * size * 0.55 + size * 0.36;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <rect width="${SIZE}" height="${SIZE}" fill="#ffffff"/>
  <image href="${logo}" x="100" y="40" width="800" height="779"/>
  <polygon points="${l},${t} ${r},${t} ${r - RIBBON.notch},${m} ${r},${b} ${l},${b} ${l + RIBBON.notch},${m}" fill="#404040"/>
  ${textSvg(lines, size, SIZE / 2, firstBaseline)}
</svg>`;
    const resvg = new Resvg(svg, opts);
    const png = Buffer.from(resvg.render().asPng());
    resvg.free();
    return png;
}

module.exports = { renderCollectionLogo };
