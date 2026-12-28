'use strict'
const assets=require('./marks/index.json')
// An explicit, known application ID always wins over a model or a vendor.
// A vendor name provided by a relay is not a claim of verified affiliation.
const agents={
 antigravity:['antigravity','AG'],'gemini-cli':['gemini','Gm'],'claude-code':['claude','Cl'],
 codex:['openai','Co'],'cursor-cli':['cursor','Cu'],opencode:['opencode','OC'],
 aider:['aider','ai'],pi:['pi','Pi'],'deepseek-harness':['deepseek','DS'],zcode:['','Zc'],
 'kimi-code':['kimi','Ki'],codebuddy:['','CB'],codearts:['','CA'],'trae-cli':['','Tr'],omp:['','op'],
 'hermes-agent':['hermes','He'],workbuddy:['','WB'],'minimax-code':['minimax','MM'],
 'qoder-global':['','Qo'],'qoder-cn':['','Qo'],'kiro-cli':['','Ki'],'doubao-cli':['','豆'],
 xiaohuanxiong:['','浣'],openclaw:['openclaw','OC']
}
const models=[
 [/^claude(?:$|[-. ])/,'claude','Cl'],[/^(gpt|o[134]|codex)(?:$|[-. ])/,'openai','AI'],
 [/^minimax(?:$|[-. ])/,'minimax','MM'],[/^deepseek(?:$|[-. ])/,'deepseek','DS'],
 [/^kimi(?:$|[-. ])/,'kimi','Ki'],[/^glm(?:$|[-. ])/,'zai','GL'],[/^gemini(?:$|[-. ])/,'','Gm'],
 [/^qwen(?:$|[-. 0-9])/,'','Qw'],[/^doubao(?:$|[-. ])/,'','豆']
]
const providers={openai:['openai','AI'],anthropic:['claude','An'],cursor:['cursor','Cu'],opencode:['opencode','OC'],minimax:['minimax','MM'],deepseek:['deepseek','DS'],moonshot:['kimi','Ki'],'z.ai':['zai','ZA']}
function identity({id='',name='',model='',provider=''}) {
 const norm=s=>String(s||'').trim().toLowerCase()
 const local=norm(id).replace(/^local:/,'').replace(/^ext:/,'')
 const hint=String(name||model||provider||local||'·').trim()
 const fallback=['',Array.from(hint).filter(c=>/[\p{L}\p{N}]/u.test(c)).slice(0,2).join('')||'·']
 if(Object.hasOwn(agents,local))return agents[local]
 if(norm(id).startsWith('ext:'))return fallback
 const item=models.find(([match])=>match.test(norm(model)))
 if(item)return item.slice(1)
 if(Object.hasOwn(providers,norm(provider)))return providers[norm(provider)]
 const alias=norm(name).replace(/（.*?）/g,'').replace(/^本机\s*/,'').trim().replace(/ +/g,'-')
 return Object.hasOwn(agents,alias)?agents[alias]:fallback
}
module.exports={identity,agents,assets}
