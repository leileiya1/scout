// Developer check; walks only the product TS dependency graph, never executes those sources.
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const ts=createRequire(import.meta.url)(process.argv[2])
if(ts.version!=='5.9.3')throw Error('Unexpected TypeScript')
const contract={
 'core/m4/catalog.ts':[],
 'core/m4/session.ts':['../m1/registry','../m1/validation','../m3/wire','./catalog'],
 'core/m1/registry.ts':['./validation'],'core/m1/validation.ts':[],'core/m3/wire.ts':[]
}
const forbidden=new Set('eval Function fetch XMLHttpRequest WebSocket Worker process globalThis require Bun Deno window document importScripts navigator WebTransport WebAssembly Proxy constructor __proto__'.split(' '))
for(const [file,expect] of Object.entries(contract)){
 const src=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true)
 const deps=[]
 function walk(n){
   if(ts.isImportDeclaration(n)||ts.isExportDeclaration(n)&&n.moduleSpecifier)deps.push(n.moduleSpecifier.text)
   if(n.kind===ts.SyntaxKind.ImportKeyword||ts.isImportEqualsDeclaration(n)||ts.isIdentifier(n)&&forbidden.has(n.text))
     throw Error('unexpected host/dynamic identifier in '+file)
   ts.forEachChild(n,walk)
 }
 walk(src)
 if(src.parseDiagnostics.length||JSON.stringify(deps)!==JSON.stringify(expect)||
    deps.some(d=>!Object.hasOwn(contract,path.normalize(path.join(path.dirname(file),d+'.ts')))))throw Error(file)
 console.log('PASS source/import surface',file,JSON.stringify(deps))
}
