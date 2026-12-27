const fs = require('node:fs');
const { version } = require('../package.json');
const lock = require('../package-lock.json');

function notesFor(version, text) {
  const sections = text.replace(/\r/g, '').split(/^## /m).slice(1);
  const section = sections.find((s) => s.split('\n', 1)[0].trim() === version);
  const notes = section?.slice(section.indexOf('\n') + 1).trim();
  if (!notes || !section.includes('\n')) throw new Error('No changelog notes for ' + version);
  return notes + '\n';
}

if (require.main === module) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || process.env.GITHUB_REF !== 'refs/tags/v' + version) {
    throw new Error('Publish from the tag v' + version + ' matching package.json.');
  }
  if (lock.version !== version || lock.packages[''].version !== version) throw new Error('Lock file version mismatch');
  process.stdout.write(notesFor(version, fs.readFileSync('CHANGELOG.md', 'utf8')));
}

module.exports = { notesFor };
