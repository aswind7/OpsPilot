import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';
await mkdir('dist',{recursive:true});
await build({entryPoints:['web/App.tsx'],bundle:true,outfile:'dist/app.js',jsx:'automatic',loader:{'.css':'css'},minify:true,define:{'process.env.NODE_ENV':'"production"'}});
await copyFile('web/index.html','dist/index.html');
console.log('Built OpsPilot web UI in dist/');
