'use strict'
function tables(db){
 db.exec("CREATE TABLE IF NOT EXISTS studio_daily_usage(day TEXT PRIMARY KEY,calls INTEGER NOT NULL,tokens INTEGER NOT NULL,known INTEGER NOT NULL,ms INTEGER NOT NULL);CREATE TABLE IF NOT EXISTS studio_monthly_budget(id INTEGER PRIMARY KEY CHECK(id=1),amount REAL NOT NULL)")
}
function recordInference(db,value){
 tables(db)
 const known=Number.isSafeInteger(value?.tokens)&&value.tokens>=0
 db.prepare("INSERT INTO studio_daily_usage VALUES(date('now','localtime'),1,?,?,?) ON CONFLICT(day) DO UPDATE SET calls=calls+1,tokens=tokens+excluded.tokens,known=known+excluded.known,ms=ms+excluded.ms").run(known?value.tokens:0,Number(known),Number.isSafeInteger(value?.ms)?Math.max(value.ms,0):0)
}
function usage(db,p){
 tables(db)
 if(p.action==='budget'){
  if(!Number.isFinite(p.amount)||p.amount<0||p.amount>10000000||Math.abs(p.amount*100-Math.round(p.amount*100))>1e-6)throw Error('请输入有效预算，最多两位小数')
  db.prepare('INSERT OR REPLACE INTO studio_monthly_budget VALUES(1,?)').run(p.amount)
 }else if(p.action!=='state')throw Error('未知用量操作')
 const amount=db.prepare('SELECT amount FROM studio_monthly_budget WHERE id=1').get()?.amount??0
 const logs=db.prepare("SELECT sum(cost_cny) spent,sum(prompt_tokens+completion_tokens) tokens,count(*) calls,sum(CASE WHEN ok=0 THEN 1 ELSE 0 END) failures FROM usage_logs WHERE strftime('%Y-%m',created_at,'localtime')=strftime('%Y-%m','now','localtime')").get()
 const local=db.prepare("SELECT sum(calls) localCalls,sum(tokens) localTokens,sum(known) reported,sum(ms) ms FROM studio_daily_usage WHERE substr(day,1,7)=strftime('%Y-%m','now','localtime')").get()
 const data=Object.fromEntries(Object.entries({...logs,...local}).map(([key,v])=>[key,v??0]))
 return {...data,amount,over:amount>0&&data.spent>amount}
}
module.exports={recordInference,usage}
