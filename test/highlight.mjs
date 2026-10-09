import assert from 'node:assert/strict';
import {highlightLines,MAX_HIGHLIGHT_CHARS,languageForFile,languageCount} from '../src/highlight.mjs';
const plain=lines=>lines.map(parts=>parts.map(part=>part.text).join('')).join('\n');
const swift='/*\nlet ignored = 1\n*/\nlet title = "Hello"\n';
const result=highlightLines(swift,'App/Example.swift');
assert.equal(plain(result),swift);
assert.ok(result[1].every(part=>part.types.includes('comment')),'multiline comments keep their state on later lines');
assert.ok(result[3].some(part=>part.types.includes('keyword')&&part.text==='let'));
assert.ok(result[3].some(part=>part.types.includes('string')));
const string='let text = """\n<script>alert(1)</script>\n"""\n';
const multiline=highlightLines(string,'Example.swift');
assert.equal(plain(multiline),string);
assert.ok(multiline[1].every(part=>part.types.includes('string')));
for(const [file,text,token] of [
 ['a.js','const value = 1;','keyword'],['a.ts','const value: number = 1;','keyword'],
 ['a.jsx','const view = <div>Hello</div>;','tag'],['a.tsx','const view = <div>Hello</div>;','tag'],
 ['a.py','def greet():\n    return "hi"','keyword'],['a.json','{"value": 1}','property'],
 ['a.css','body { color: red; }','property'],['a.html','<script>alert(1)</script>','tag'],
 ['a.yml','key: true','key'],['a.md','# Heading','title'],['a.sh','echo "$HOME"','builtin'],
]) {
 const lines=highlightLines(text,file);assert.equal(plain(lines),text,file);
 assert.ok(lines.flat().some(part=>part.types.includes(token)),file+' should have '+token);
}
assert.equal(highlightLines('plain <script> & text','unknown.xyz'),null);
assert.equal(highlightLines('a'.repeat(MAX_HIGHLIGHT_CHARS+1),'a.swift'),null,'large code falls back before tokenizing');
assert.equal(plain(highlightLines('','a.swift')),'');
assert.equal(plain(highlightLines('const café = "你好";\r\n\t\n','a.js')),'const café = "你好";\r\n\t\n');
console.log('PASS highlighter: Swift/multiline state, common languages, exact text/line preservation, unknown language and size fallback');

assert.equal(languageCount,292);
for(const [path,language]of [['test.rs','rust'],['test.cpp','cpp'],['test.cs','csharp'],['test.go','go'],['test.java','java'],['test.kt','kotlin'],['test.rb','ruby'],['test.php','php'],['test.lua','lua'],['test.sql','sql'],['Dockerfile','docker'],['Makefile','makefile'],['Podfile','ruby'],['.bashrc','bash'],['.editorconfig','editorconfig'],['declarations.d.ts','typescript'],['test.R','r'],['App/test.SWIFT','swift']])assert.equal(languageForFile(path),language,path);
assert.equal(languageForFile('script','#!/usr/bin/env python3\nprint(1)'), 'python');
assert.equal(languageForFile('script','#!/bin/bash\necho hi'),'bash');
assert.equal(languageForFile('script','#!/usr/bin/env -S node --no-warnings\nconst value = 1'),'javascript');
assert.equal(languageForFile('unknown.constructor'),'');
for(const [path,text]of [['a.rs','fn main() { println!("hi"); }'],['a.cpp','int main() { return 0; }'],['a.rb','def greet; puts "hi"; end'],['Dockerfile','FROM alpine\nRUN echo hi'],['Makefile','all:\n\techo hi']]) {
 const lines=highlightLines(text,path);assert.equal(plain(lines),text);assert.ok(lines.flat().some(part=>part.types.length),path);
}
console.log('PASS all Prism grammars and Linguist file/extension/interpreter recognition');

const Prism=(await import('prismjs/components/prism-core.js')).default;
const components=(await import('prismjs/components.js')).default;
for(const id of Object.keys(components.languages))if(typeof Prism.languages[id]==='object')assert.equal(plain(highlightLines('sample code',id)),'sample code',id);
console.log('PASS all 292 usable grammar IDs resolve and tokenize');
