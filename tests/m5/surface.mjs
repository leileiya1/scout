// Development AST check. This is an import/ambient API regression gate, not proof against malicious code.
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const ts=createRequire(import.meta.url)(process.argv[2])
if(ts.version!=='5.9.3')throw Error('unverified compiler')
const graph={'core/m5/registry.ts':['../m1/validation'],'core/m5/resolver.ts':['../m1/validation','../m1/registry','./registry'],
 'core/m1/registry.ts':['./validation'],'core/m1/validation.ts':[]}
const forbidden=new Set('eval Function fetch XMLHttpRequest WebSocket Worker process globalThis require Bun Deno window document importScripts navigator WebTransport WebAssembly Proxy constructor __proto__'.split(' '))
for(const [file,deps] of Object.entries(graph)){
 const s=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true),found=[]
 function walk(n){
  if(ts.isImportDeclaration(n)||ts.isExportDeclaration(n)&&n.moduleSpecifier)found.push(n.moduleSpecifier.text)
  if(n.kind===ts.SyntaxKind.ImportKeyword||ts.isImportEqualsDeclaration(n)||ts.isIdentifier(n)&&forbidden.has(n.text))throw Error(file)
  ts.forEachChild(n,walk)
 }
 walk(s)
 if(s.parseDiagnostics.length||JSON.stringify(found)!==JSON.stringify(deps)||
  found.some(x=>!Object.hasOwn(graph,path.normalize(path.join(path.dirname(file),x+'.ts')))))throw Error(file)
 console.log('PASS TS import/ambient boundary',file)
}
