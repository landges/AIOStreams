// Apply only to the pinned home image. Stop the build on upstream changes.
const fs = require('node:fs');
const path = '/app/packages/core/dist/builtins/prowlarr/addon.js';
const source = fs.readFileSync(path, 'utf8');
const join = /const allResults = await Promise\.all\(searchPromises\);\s*return allResults\.flat\(\);/;
if (source.split(join).length !== 2) throw new Error('Review Prowlarr search patch');
fs.writeFileSync(path, "import { collectSearch } from './collect-search.mjs';\n" +
    source.replace(join, 'return collectSearch(searchPromises);'));
