import Prism from 'prismjs/components/prism-core.js';
import './prism-languages.mjs';
import components from 'prismjs/components.js';
import * as linguist from 'linguist-languages';
Prism.manual=true;
const normalize=value=>value.toLowerCase().replace(/\s+/g,'');
const aliases=new Map(),extensions=new Map(),filenames=new Map(),interpreters=new Map();
export const languageCount=Object.keys(components.languages).filter(id=>typeof Prism.languages[id]==='object').length;
for(const [id,entry]of Object.entries(components.languages)) {
  if(id==='meta'||typeof Prism.languages[id]!=='object')continue;
  for(const name of [id,entry.title,...[entry.alias||[]].flat()])aliases.set(normalize(name),id);
}
for(const entry of Object.values(linguist)) {
  const id=[entry.name,...entry.aliases||[]].map(name=>aliases.get(normalize(name))).find(Boolean);
  if(!id)continue;
  for(const [map,values]of [[extensions,entry.extensions],[filenames,entry.filenames],[interpreters,entry.interpreters]])
    for(const value of values||[])if(!map.has(value.toLowerCase()))map.set(value.toLowerCase(),id);
}
export function languageForFile(path,text='') {
  const name=path.replaceAll('\\','/').split('/').at(-1).toLowerCase();
  if(filenames.has(name))return filenames.get(name);
  for(let at=name.indexOf('.');at>=0;at=name.indexOf('.',at+1)) {
    const suffix=name.slice(at),id=aliases.get(normalize(suffix.slice(1)))||extensions.get(suffix);
    if(id)return id;
  }
  const direct=aliases.get(normalize(name));if(direct)return direct;
  const interpreter=/^#!\s*(?:\/\S*\/)?(?:env\s+(?:-S\s+)?)?([^\s/]+)(?:\s|$)/.exec(text)?.[1]?.toLowerCase();
  return interpreters.get(interpreter)||'';
}
// ponytail: cap UI-thread tokenization; use a worker before raising this limit.
export const MAX_HIGHLIGHT_CHARS=200000;
export function highlightLines(text,path) {
  const language=languageForFile(path,text);
  if(!language || text.length>MAX_HIGHLIGHT_CHARS) return null;
  try {
    const lines=[[]];
    function visit(value,types=[]) {
      if(typeof value==='string') {
        const pieces=value.split('\n');
        for(let i=0;i<pieces.length;i++) {
          if(i)lines.push([]);
          if(pieces[i])lines.at(-1).push({text:pieces[i],types});
        }
      } else if(Array.isArray(value)) for(const child of value)visit(child,types);
      else visit(value.content,[...types,value.type,...(Array.isArray(value.alias)?value.alias:value.alias?[value.alias]:[])]);
    }
    visit(Prism.tokenize(text,Prism.languages[language]));
    return lines;
  } catch {return null;}
}
