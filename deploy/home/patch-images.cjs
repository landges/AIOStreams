// The pinned 2.39.3 release uses bare fetch for artwork, ignoring ADDON_PROXY.
// Fail the build on upstream changes instead of silently shipping a broken relay.
const fs = require('node:fs');
const path = '/app/packages/server/dist/routes/jellyfin/images.js';
const source = fs.readFileSync(path, 'utf8');
const original = 'const upstream = await fetch(url, { headers, signal: controller.signal });';
if (source.split(original).length !== 2) throw new Error('Review Jellyfin image relay patch');
const patched = `const { dispatcher } = resolveDispatcher(new URL(url));
        const upstream = await fetch(url, {
            headers, signal: controller.signal, dispatcher,
            redirect: dispatcher ? 'error' : 'follow',
        });`;
fs.writeFileSync(path, "import { resolveDispatcher } from '@aiostreams/core';\n" +
    source.replace(original, patched));
