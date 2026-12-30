import { hashPasscode } from '../lib/crypto.js';

const input = process.argv.slice(2).join(' ');
if (!input) {
  console.error('Usage: npm run hash-passcode -- "YourPasscode"');
  process.exit(1);
}

console.log(hashPasscode(input));
