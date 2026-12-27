const fs = require('node:fs');
const { setTimeout: sleep } = require('node:timers/promises');
const { publisher, name, version } = require('../package.json');

const id = publisher + '.' + name;
const [command, registry = 'marketplace'] = process.argv.slice(2);

async function listed() {
  const signal = AbortSignal.timeout(15000);
  if (registry === 'openvsx') {
    const response = await fetch('https://open-vsx.org/api/' + publisher + '/' + name, { signal });
    if (response.status === 404) return false;
    if (!response.ok) throw Error('Open VSX HTTP ' + response.status);
    const extension = await response.json();
    return extension.version === version || Object.hasOwn(extension.allVersions || {}, version);
  }
  const response = await fetch('https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json;api-version=7.2-preview.1' },
    body: JSON.stringify({ filters: [{ criteria: [{ filterType: 7, value: id }] }], flags: 1 }),
  });
  if (!response.ok) throw Error('Marketplace HTTP ' + response.status);
  const extension = (await response.json()).results[0].extensions[0];
  return !!extension?.versions.some((v) => v.version === version);
}

async function main() {
  if (!['marketplace', 'openvsx'].includes(registry) || !['check', 'wait'].includes(command)) {
    throw Error('Usage: node scripts/marketplace.js check|wait marketplace|openvsx');
  }
  const deadline = Date.now() + (command === 'check' ? 60000 : 20 * 60000);
  const label = [registry, id, version].join(' ');
  for (;;) {
    try {
      const live = await listed();
      console.log(label, live ? 'listed' : 'not yet listed');
      if (command === 'check') {
        if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'listed=' + live + '\n');
        return;
      }
      if (live) return;
    } catch (err) {
      console.warn(label, err.message);
    }
    if (Date.now() >= deadline) throw Error('Could not verify ' + label + '. Check the registry and retry the failed job.');
    await sleep(command === 'check' ? 5000 : 15000);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
