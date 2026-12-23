// A production bundle must not contain what only development builds may show.
import { readdirSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';

const assets = new URL('../ui/dist/assets/', import.meta.url);
const forbidden = ['Draft, not approved', 'Cloudinary: uploaded PDF files'];

const leaks = readdirSync(assets)
  .filter((file) => file.endsWith('.js'))
  .flatMap((file) => {
    const source = readFileSync(new URL(file, assets), 'utf8');
    return forbidden.filter((text) => source.includes(text)).map((text) => `${file}: ${text}`);
  });

if (leaks.length > 0) {
  process.stderr.write(`Unapproved text in the production bundle:\n${leaks.join('\n')}`);
  process.exit(1);
}
process.stdout.write('ui bundle: no development-only text\n');
