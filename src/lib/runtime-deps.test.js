const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { builtinModules } = require('node:module');

test('every package required by src/lib is imported in runtime-deps.mjs', () => {
    const listed = fs.readFileSync(path.join(__dirname, 'runtime-deps.mjs'), 'utf8');
    const libFiles = fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && !f.endsWith('.test.js'));
    for (const file of libFiles) {
        const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
        for (const [, pkg] of src.matchAll(/require\(\s*['"]([^'".][^'"]*)['"]\s*\)/g)) {
            if (pkg.startsWith('node:') || builtinModules.includes(pkg)) continue;
            assert.ok(listed.includes(`import '${pkg}';`), `${file} requires '${pkg}', add it to runtime-deps.mjs`);
        }
    }
});
