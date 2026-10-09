import english from './locales/en.json' with {type:'json'};
let current='en';
export function language(locale='en'){return /^zh(?:[-_]|$)/i.test(locale)?'zh':'en';}
export function setLocale(locale){current=language(locale);}
export function getLocale(){return current;}
const escape=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const reverse=Object.fromEntries(Object.entries(english).map(([key,value])=>[value,key]));
const makeTemplates=catalog=>Object.entries(catalog).filter(([key])=>/\{\d+\}/.test(key)).map(([key,value])=>({value,pattern:new RegExp('^'+key.split(/\{\d+\}/).map(escape).join('([\\s\\S]*?)')+'$')}));
const templates=makeTemplates(english),reverseTemplates=makeTemplates(reverse);
export function t(source,locale=current){
  if(typeof source!=='string')return source;
  const catalog=language(locale)==='zh'?reverse:english,patterns=language(locale)==='zh'?reverseTemplates:templates;
  if(Object.hasOwn(catalog,source))return catalog[source];
  for(const {pattern,value}of patterns){const match=pattern.exec(source);if(match)return value.replace(/\{(\d+)\}/g,(_,i)=>match[Number(i)+1]);}
  return source;
}
const originalTexts=[],originalAttributes=[];
export function localizeDOM(){
  if(!originalTexts.length){
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){const node=walker.currentNode;if(!node.parentElement.closest('script,style,textarea,pre')&&/[一-龥]/.test(node.data))originalTexts.push([node,node.data]);}
    for(const el of document.body.querySelectorAll('*'))for(const attr of ['aria-label','placeholder','title']){const value=el.getAttribute(attr);if(value&&/[一-龥]/.test(value))originalAttributes.push([el,attr,value]);}
  }
  document.documentElement.lang=current==='zh'?'zh-CN':'en';document.title=t('Codex 审图');
  for(const [node,source]of originalTexts)if(node.isConnected)node.data=t(source.trim());
  for(const [el,attr,source]of originalAttributes)if(el.isConnected)el.setAttribute(attr,t(source));
}
export function callTool(app,request,options){return app.callServerTool({...request,arguments:{locale:getLocale(),...request.arguments}},options);}
export function localizedResult(result,locale){
  const data=result.structuredContent;
  return {...result,content:result.content?.map(item=>item.type==='text'?{...item,text:t(item.text,locale)}:item),...(data?{structuredContent:{...data,
    ...(data.graph?{graph:localizedResult({structuredContent:data.graph},locale).structuredContent}:{}),
    ...(data.scopeLabel?{scopeLabel:t(data.scopeLabel,locale)}:{}),...(data.warning?{warning:t(data.warning,locale)}:{}),
    ...(data.warnings?{warnings:data.warnings.map(value=>t(value,locale))}:{}),
    ...(data.patches?{patches:Object.fromEntries(Object.entries(data.patches).map(([path,patch])=>[path,{...patch,error:t(patch.error,locale),...(patch.text==='二进制文件，无法显示文本差异。'?{text:t(patch.text,locale)}:{})}]))}:{}),
  }}:{})};
}
