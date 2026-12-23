// Sets the password of the opening: asks for it twice without showing it and
// writes its salted hash to data/password.json. An empty answer removes the
// password.
// Usage: npm run set-password
import fs from 'node:fs';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { createLock } from '../src/password.js';

const FILE = new URL('../data/password.json', import.meta.url);
const silent = new Writable({ write: (chunk, encoding, done) => done() });
const terminal = readline.createInterface({ input: process.stdin, output: silent, terminal: true });
terminal.on('SIGINT', () => process.exit(1));
const answers = terminal[Symbol.asyncIterator]();

async function ask(question) {
  process.stdout.write(question);
  const { value = '' } = await answers.next();
  process.stdout.write('\n');
  return value;
}

const password = await ask('Yeni şifre (yazarken görünmez, boş bırakılırsa şifre kaldırılır): ');
const repeated = await ask('Aynı şifre bir daha: ');
terminal.close();
if (password !== repeated) {
  console.error('İki şifre aynı değil, hiçbir şey değişmedi.');
  process.exit(1);
}
const lock = password ? await createLock(password) : {};
fs.writeFileSync(FILE, `${JSON.stringify(lock, null, 2)}\n`);
console.log(password
  ? 'Şifre ayarlandı. Yayına çıkması için data/password.json commit edilip gönderilmeli.'
  : 'Şifre kaldırıldı: açılışta ne yazılırsa yazılsın dünya açılır.');
