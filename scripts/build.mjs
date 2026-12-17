import { build } from 'esbuild';
import components from 'prismjs/components.js';
import getLoader from 'prismjs/dependencies.js';
import {resolve} from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const manifest=JSON.parse(await readFile('.codex-plugin/plugin.json','utf8'));
const pkg=JSON.parse(await readFile('package.json','utf8'));
if(manifest.version!==pkg.version)throw Error('Plugin and npm package versions must match.');
await mkdir('dist', { recursive: true });
const languages=Object.keys(components.languages).filter(id=>id!=='meta');
const ordered=[];getLoader(components,languages,[]).load(id=>ordered.push(id));
const allLanguages={name:'prism-all-languages',setup(builder){
  builder.onLoad({filter:/prism-languages\.mjs$/},()=>({
    contents:ordered.map(id=>`import 'prismjs/components/prism-${id}.js';`).join('\n'),
    loader:'js',resolveDir:resolve('src'),
  }));
}};
const app = await build({plugins:[allLanguages], entryPoints: ['src/app.mjs'], bundle: true, write: false, format: 'iife', target: 'es2022', minify: true, outfile:'app.js',define:{'process.env.NODE_ENV':'"production"'} });
const mermaidScript=await readFile('node_modules/@mermaid-js/tiny/dist/mermaid.tiny.js','utf8');
const logo=await readFile('assets/logo.svg','utf8');
const reviewStyles=await readFile('src/review.css','utf8');
const html = (await readFile('src/app.html', 'utf8'))
  .replace('<!-- LOGO -->',()=>logo)
  .replace('<!-- VERSION -->',()=>manifest.version)
  .replace('/* REVIEW_STYLES */',()=>reviewStyles)
  .replace('/* MERMAID_SCRIPT */',()=>mermaidScript.replaceAll('</script','<\\/script')).replace('/* APP_SCRIPT */', () => app.outputFiles.find(file=>file.path.endsWith('.js')).text.replaceAll('</script', '<\\/script'));
const styledHtml=html.replace('/* UI_STYLES */',()=>(app.outputFiles.find(file=>file.path.endsWith('.css'))?.text||'').replace(/@theme static\s*\{/g,':root{'));
await writeFile('dist/app.html', styledHtml);
await build({ entryPoints: ['src/server.mjs'], bundle: true, outfile: 'dist/server.mjs', platform: 'node', format: 'esm', target: 'node22', packages: 'bundle', define: { REVIEW_GRAPH_HTML: JSON.stringify(styledHtml) }, banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
console.log('Built self-contained dist/server.mjs and dist/app.html');
