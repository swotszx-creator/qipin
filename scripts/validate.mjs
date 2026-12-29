import { checkAll, companies } from './lib.mjs';
const e = checkAll();
if (e.length) { console.error(e.join('\n')); process.exit(1); }
console.log(`通过：${companies.length} 家企业`);
