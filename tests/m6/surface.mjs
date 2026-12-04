// Static regression gate for the staged code, not a proof of security against malicious source.
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const ts=createRequire(import.meta.url)(process.argv[2]),dir=process.argv[3]
if(ts.version!=='5.9.3')throw Error('unexpected tsc')
const graph={'hooks/register.ts':['claude-code','../core/m6/workflow','../core/m6/display'],
 'core/m6/workflow.ts':['./policy'],'core/m6/display.ts':['./workflow'],'core/m6/policy.ts':['../m1/registry','../m1/validation'],
 'core/m1/registry.ts':['./validation'],'core/m1/validation.ts':[]}
const never=new Set('process require Bun Deno globalThis fetch WebSocket XMLHttpRequest Worker Function eval WebAssembly constructor __proto__'.split(' '))
const allowed=new Set(['$.clock.after','$.command.register','$.ui.open','$.ui.resolve','$.ui.invalidate'])
const calls=new Set()
for(const [file,imports] of Object.entries(graph)){
 const s=ts.createSourceFile(file,fs.readFileSync(path.join(dir,file),'utf8'),ts.ScriptTarget.Latest,true),deps=[]
 function walk(n){
  if(ts.isImportDeclaration(n)){
    deps.push(n.moduleSpecifier.text)
    if(n.moduleSpecifier.text==='claude-code'&&!n.importClause?.isTypeOnly)throw Error('unexpected runtime host import')
  }
  if(ts.isExportDeclaration(n)&&n.moduleSpecifier||n.kind===ts.SyntaxKind.ImportKeyword||
      ts.isImportEqualsDeclaration(n)||ts.isIdentifier(n)&&never.has(n.text))throw Error(file)
  if(ts.isCallExpression(n)){
    const key=n.expression.getText(s)
    if(key.startsWith('$.')){if(!allowed.has(key))throw Error('unexpected host call');calls.add(key)}
  }
  ts.forEachChild(n,walk)
 }
 walk(s)
 if(s.parseDiagnostics.length||JSON.stringify(deps)!==JSON.stringify(imports))throw Error(file+' imports changed')
}
if(calls.size!==allowed.size)throw Error('missing expected calls')
console.log('PASS six staged product TS files, exact import graph and host calls:',[...calls].sort().join(', '))
