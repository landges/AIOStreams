// Hooks for the pinned 2.39.3 image. Fail closed if its layout changes.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

function patch(file, changes, imports = '') {
  const path = '/app/packages/' + file;
  let source = readFileSync(path, 'utf8');
  for (const [needle, replacement] of changes) {
    if (source.split(needle).length !== 2)
      throw new Error('Review invitation hook in ' + file + ': ' + needle);
    source = source.replace(needle, replacement);
  }
  writeFileSync(path, imports + '\n' + source);
  execFileSync(process.execPath, ['--check', path]);
}

// The invitation claim and the user insert must commit or roll back together.
patch('core/dist/db/repositories/users.js', [
  [
    'static async createUser(config, password) {',
    'static async createUser(config, password, claimInvitation) {',
  ],
  [
    /await tx\.exec\(\s*sql\s*`INSERT INTO users \(uuid, password_hash, config, config_salt\)/,
    'if (claimInvitation) await claimInvitation(tx, uuid);\n            $&',
  ],
]);
patch(
  'server/dist/app.js',
  [
    [
      'const apiRouter = express.Router();',
      "app.use('/invitations', invitationAdmin);\nconst apiRouter = express.Router();",
    ],
  ],
  "import { invitationAdmin } from './invitations/routes.mjs';"
);
patch(
  'server/dist/routes/jellyfin/index.js',
  [
    [
      'router.use(jellyfinContext);',
      'router.use(jellyfinContext);\n    router.use(invitationRoutes);',
    ],
    [
      'users\\/authenticatebyname|',
      'users\\/registerbyinvite|users\\/authenticatebyname|',
    ],
  ],
  "import { invitationRoutes } from '../../invitations/routes.mjs';"
);
patch('server/dist/routes/jellyfin/context.js', [
  ['users\\/authenticatebyname$/i', 'users\\/(authenticatebyname|registerbyinvite)$/i'],
]);
patch('server/dist/routes/jellyfin/system.js', [
  [
    'features: FEATURES,',
    'features: mountOf(req) ? FEATURES : { ...FEATURES, invitations: 1 },',
  ],
]);
