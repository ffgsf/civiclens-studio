import {build} from 'esbuild';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
process.chdir(dirname(fileURLToPath(import.meta.url)));
const shared={absWorkingDir:process.cwd(),bundle:true,minify:true,legalComments:"inline",platform:"browser",target:"es2022",format:"iife",define:{"process.env.NODE_ENV":'"production"'}};
fs.copyFileSync('src/vault.css','../web/vault.css');
await build({...shared, entryPoints:['src/vault.tsx'],outfile:'../web/vault.js'});
if(process.argv.includes('--browser')){
 await build({...shared, entryPoints:['src/browser.ts'],outfile:'../web/browser.js'});
}
