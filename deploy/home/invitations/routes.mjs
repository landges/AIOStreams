import { Router } from 'express';
import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  UserRepository,
  config,
  decryptString,
  getConfigAccessKey,
  getDb,
  resolveConfigAlias,
} from '@aiostreams/core';
import { requireAdmin } from '../middlewares/auth.js';
import { credentials, openStore } from './store.mjs';

let ready;
function store() {
  return (ready ??= openStore(getDb()).catch((error) => {
    ready = undefined;
    throw error;
  }));
}

// Keep the media password separate from credentials accepted by the config API.
// The existing repository hashes this internal password and encrypts the config.
function configPassword(name, password) {
  return createHmac('sha256', config.bootstrap.secretKey)
    .update('home-media-v1\0' + name + '\0' + password)
    .digest('hex');
}

export const invitationAdmin = Router();
invitationAdmin.use(requireAdmin, (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
  );
  next();
});
invitationAdmin.get('/', (_req, res) => {
  res.sendFile(fileURLToPath(new URL('./admin.html', import.meta.url)));
});
invitationAdmin.get('/list', async (_req, res) => {
  res.json(await (await store()).list());
});
invitationAdmin.post('/', async (req, res) => {
  if (
    !req.is('application/json') ||
    req.get('X-Home-Admin') !== '1' ||
    (req.get('Origin') &&
      req.get('Origin') !== req.protocol + '://' + req.get('host'))
  )
    return res.sendStatus(403);
  const db = await store();
  if (req.body?.action === 'issue') {
    if (!(await resolveConfigAlias('home'))) return res.sendStatus(503);
    return res.status(201).json({ code: await db.issue() });
  }
  if (req.body?.action === 'revoke' && Number.isSafeInteger(req.body.id))
    return res.sendStatus((await db.revoke(req.body.id)) ? 204 : 409);
  res.sendStatus(400);
});

export const invitationRoutes = Router();
invitationRoutes.post('/Users/RegisterByInvite', async (req, res) => {
  if (req.jfMount || !req.is('application/json')) return res.sendStatus(404);
  const input = credentials(req.body);
  if (!input)
    return res.status(400).json({ Message: 'Invalid registration details' });
  const { name, password, code } = input;
  const unavailable = () =>
    res.status(403).json({ Message: 'Invitation unavailable' });
  const taken = () => res.status(409).json({ Message: 'Name unavailable' });
  try {
    const db = await store();
    if (!(await db.active(code))) return unavailable();
    if ((await db.lookup(name)) || (await resolveConfigAlias(name)))
      return taken();
    const home = await resolveConfigAlias('home');
    const parent = home && decryptString(home.encryptedPassword);
    if (!parent?.success || !parent.data) return res.sendStatus(503);
    try {
      await UserRepository.createUser(
        {
          accessKey: getConfigAccessKey(),
          parentConfig: { uuid: home.uuid, password: parent.data },
          profiles: [{ id: '', name }],
        },
        configPassword(name, password),
        (tx, uuid) => db.claim(tx, code, name, uuid)
      );
    } catch (error) {
      // The final transaction also checks revocation, expiry and competing requests.
      if (!(await db.active(code))) return unavailable();
      if (await db.lookup(name)) return taken();
      throw error;
    }
    res.status(201).json({ Username: name });
  } catch {
    res.status(503).json({ Message: 'Registration unavailable' });
  }
});

// Hand the normal login handler a real UUID. Token creation and password
// verification stay with Jellyfin, including for previously installed clients.
invitationRoutes.post('/Users/AuthenticateByName', async (req, _res, next) => {
  if (req.jfMount) return next();
  const body = req.body ?? {};
  const name = String(body.Username ?? body.username ?? '')
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(name)) return next();
  const uuid = await (await store()).lookup(name);
  if (uuid) {
    const pw = String(
      body.Pw ?? body.pw ?? body.Password ?? body.password ?? ''
    );
    req.body = { Username: uuid, Pw: configPassword(name, pw) };
  }
  next();
});
