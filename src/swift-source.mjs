import Prism from 'prismjs/components/prism-core.js';
import 'prismjs/components/prism-swift.js';

// Keep offsets and interpolation expressions while removing non-code examples.
export function swiftSource(text) {
  function visit(value,masked=false) {
    if(typeof value==='string')return masked?value.replace(/[^\r\n]/g,' '):value;
    if(Array.isArray(value))return value.map(child=>visit(child,masked)).join('');
    return visit(value.content,value.type==='interpolation'?false:masked||['comment','string','interpolation-punctuation'].includes(value.type));
  }
  return visit(Prism.tokenize(text,Prism.languages.swift));
}

// shortcut: unqualified Swift symbols are indexed only at file scope, use a compiler index for member resolution and same-name types in different modules.
export function swiftExports(source) {
  const out=[],seen=new Set();let depth=0;
  for(const match of source.matchAll(/\b(class|struct|enum|protocol|actor|typealias|func|let|var)\s+(`?[A-Za-z_]\w*`?)|[{}]/g)) {
    if(match[0]==='{'){depth++;continue;}
    if(match[0]==='}'){depth=Math.max(0,depth-1);continue;}
    if(depth)continue;
    const prefix=source.slice(Math.max(source.lastIndexOf('\n',match.index-1),source.lastIndexOf(';',match.index-1),source.lastIndexOf('}',match.index-1))+1,match.index);
    if(/\b(private|fileprivate)\b/.test(prefix))continue;
    const name=match[2].replaceAll('`','');
    if(name.length<2||seen.has(name))continue;
    seen.add(name);out.push({name,line:source.slice(0,match.index).split('\n').length,kind:match[1]==='func'?'function':'symbol'});
  }
  return out.slice(0,120);
}
