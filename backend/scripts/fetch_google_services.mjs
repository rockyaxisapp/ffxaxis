import { readFileSync, writeFileSync } from 'node:fs';
import jwt from 'jsonwebtoken';

const sa = JSON.parse(readFileSync('./service-account.json', 'utf8'));
const project = sa.project_id;
const now = Math.floor(Date.now() / 1000);
const assertion = jwt.sign(
  {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase https://www.googleapis.com/auth/firebase.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  },
  sa.private_key,
  { algorithm: 'RS256' },
);
const token = (
  await (
    await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${assertion}`,
    })
  ).json()
).access_token;
const headers = { Authorization: `Bearer ${token}` };
const apps = await (await fetch(`https://firebase.googleapis.com/v1beta1/projects/${project}/androidApps`, { headers })).json();
const app = apps.apps.find((a) => a.packageName === 'com.axis.ffx');
const cfg = await (await fetch(`https://firebase.googleapis.com/v1beta1/${app.name}/config`, { headers })).json();
const text = Buffer.from(cfg.configFileContents, 'base64').toString('utf8');
writeFileSync(process.argv[2] ?? '../google-services.json', text);
const parsed = JSON.parse(text);
console.log('oauth clients:', JSON.stringify(parsed.client[0].oauth_client.map((c) => ({ id: c.client_id, type: c.client_type }))));
