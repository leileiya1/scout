// Developer-only AST inspection. Does not load the reviewed modules.
import {readdirSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
const ts=createRequire(import.meta.url)(resolve(process.argv[2]))
if(ts.version!=='5.9.3')throw Error('Expected local TypeScript 5.9.3')
const root='core/m1/'
const allowed={
  'audit.ts':['./validation','./registry'],
  'evidence.ts':['./validation','./registry'],
  'registry.ts':['./validation'],
  'session.ts':['./audit','./evidence','./registry','./validation'],
  'validation.ts':[],
}
const blocked=new Set(['Bun','process','require','fetch','XMLHttpRequest','WebSocket','Worker',
  'eval','Function','globalThis','Deno','WebAssembly','window','document','$'])
const issues=[],modules={}
const files=readdirSync(root,{withFileTypes:true}).filter(x=>x.name!=='.DS_Store')
for(const f of files){
  if(!f.isFile()){issues.push('unexpected directory or non-regular entry: '+f.name);continue}
  if(f.name==='tsconfig.json')continue
  if(!Object.hasOwn(allowed,f.name)){issues.push('unreviewed core entry: '+f.name);continue}
  const ast=ts.createSourceFile(f.name,readFileSync(root+f.name,'utf8'),ts.ScriptTarget.Latest,true)
  if(ast.parseDiagnostics.length)issues.push('parse error: '+f.name)
  const deps=new Set()
  function walk(n){
    const issue=what=>issues.push(f.name+':'+(ast.getLineAndCharacterOfPosition(n.getStart()).line+1)+': '+what)
    if(ts.isImportDeclaration(n)||ts.isExportDeclaration(n)){
      if(n.moduleSpecifier){
        const target=n.moduleSpecifier.text;deps.add(target)
        if(!allowed[f.name].includes(target))issue('unreviewed dependency: '+target)
      }
    }
    if(ts.isImportEqualsDeclaration(n)||n.kind===ts.SyntaxKind.ImportKeyword||ts.isMetaProperty(n))
      issue('dynamic/indirect module access')
    if(ts.isIdentifier(n)&&blocked.has(n.text))issue('review required for '+n.text)
    ts.forEachChild(n,walk)
  }
  walk(ast);modules[f.name]=Array.from(deps)
}
for(const file of Object.keys(allowed))if(!Object.hasOwn(modules,file))issues.push('missing reviewed module: '+file)
console.log(JSON.stringify({scope:root,typescript:ts.version,modules,issues}))
if(issues.length)process.exitCode=1
