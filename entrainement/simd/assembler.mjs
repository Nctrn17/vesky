// Depuis la racine, après compilation du moteur et comparaison des résultats.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const parts = ['wasm', 'bin', 'json'].map(ext => readFileSync('test/rendu/net.' + ext));
const sizes = Buffer.alloc(8);
sizes.writeUInt32LE(parts[0].length, 0);
sizes.writeUInt32LE(parts[1].length, 4);
const bundle = Buffer.concat([sizes, ...parts]);
writeFileSync('models/turbo-v1.bin', bundle);
console.log(createHash('sha256').update(bundle).digest('hex'));
