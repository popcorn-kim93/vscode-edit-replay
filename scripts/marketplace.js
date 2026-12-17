const fs = require('fs');
const { publisher, name, version } = require('../package.json');

const id = `${publisher}.${name}`;
const command = process.argv[2];

async function listedVersions() {
  const res = await fetch('https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json;api-version=7.2-preview.1' },
    body: JSON.stringify({ filters: [{ criteria: [{ filterType: 7, value: id }] }], flags: 1 }),
  });
  if (!res.ok) return [];
  const ext = (await res.json()).results?.[0]?.extensions?.[0];
  return ext ? ext.versions.map((v) => v.version) : [];
}

async function check() {
  const listed = (await listedVersions().catch(() => [])).includes(version);
  console.log(listed ? `${id} ${version} is already on the Marketplace, the upload is skipped.` : `${id} ${version} is not on the Marketplace yet.`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `listed=${listed}\n`);
}

async function wait() {
  const limitMinutes = Number(process.env.WAIT_MINUTES || 20);
  const started = Date.now();
  for (;;) {
    const versions = await listedVersions().catch(() => []);
    const listed = versions.join(', ') || 'none';
    if (versions.includes(version)) {
      console.log(`${id} ${version} is live on the Marketplace.`);
      return;
    }
    if (Date.now() - started > limitMinutes * 60000) {
      console.log(`::error::${id} ${version} is not on the Marketplace after ${limitMinutes} minutes (listed: ${listed}). The upload was accepted but validation did not pass: check the publisher hub.`);
      process.exit(1);
    }
    console.log(`Waiting for ${version} to pass validation (listed: ${listed})`);
    await new Promise((r) => setTimeout(r, 30000));
  }
}

const commands = { check, wait };
if (!commands[command]) {
  console.error('Usage: node scripts/marketplace.js check|wait');
  process.exit(2);
}
commands[command]();
