import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sources = readdirSync('test/reel');
const films = {
  A: [
    '01-2018-Women',
    '02-2018-San',
    '03-Hong',
    '04-02019',
    '05-A-Billion',
    '06-A-Marcha',
    '08-Boston',
    '10-Berlin',
  ],
  B: [
    '11-Don-t-Iraq',
    '11-Governor',
    '12-Gaza',
    '14-Chichibu',
    '15-Manifestation-Aix',
    '16-Manifestation-du',
    '17-Manifestacao',
    '18-March-on',
  ],
};
mkdirSync('test/rendu', { recursive: true });
for (const [clip, prefixes] of Object.entries(films)) {
  const list = prefixes.map((prefix) => {
    const matches = sources.filter((f) => f.startsWith(prefix) && /^[a-zA-Z0-9-]+\.mp4$/.test(f));
    if (matches.length !== 1) throw Error('Extrait absent ou ambigu ' + prefix);
    return "file '" + resolve('test/reel', matches[0]).replaceAll('\\', '/').replaceAll("'", "'\\''") + "'";
  });
  const base = 'test/rendu/' + clip;
  writeFileSync(base + '.txt', list.join('\n') + '\n');
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-n',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      base + '.txt',
      '-an',
      '-vf',
      'scale=1280:720',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '22',
      '-movflags',
      '+faststart',
      base + '.mp4',
    ],
    { stdio: 'inherit' },
  );
}
