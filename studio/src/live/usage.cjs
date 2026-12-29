'use strict'
function tables(db){
 db.exec("CREATE TABLE IF NOT EXISTS studio_daily_usage(day TEXT PRIMARY KEY,calls INTEGER NOT NULL,tokens INTEGER NOT NULL,known INTEGER NOT NULL,ms INTEGER NOT NULL);CREATE TABLE IF NOT EXISTS studio_monthly_budget(id INTEGER PRIMARY KEY CHECK(id=1),amount REAL NOT NULL)")
}
function recordInference(db,value){
 tables(db)
 const known=Number.isSafeInteger(value?.tokens)&&value.tokens>=0
 db.prepare("INSERT INTO studio_daily_usage VALUES(date('now','localtime'),1,?,?,?) ON CONFLICT(day) DO UPDATE SET calls=calls+1,tokens=tokens+excluded.tokens,known=known+excluded.known,ms=ms+excluded.ms").run(known?value.tokens:0,Number(known),Number.isSafeInteger(value?.ms)?Math.max(value.ms,0):0)
}
const hour=3600000,day=24*hour
const fields=['input','output','tokens','spent','usd','failures','cached','cacheBase']
function summary(available){
 const result={calls:available?0:null,samples:{},cacheRate:null}
 for(const name of fields){result[name]=null;result.samples[name]=0}
 return result
}
function combine(result,row){
 result.calls+=row.calls
 for(const name of fields){
  const count=row[name+'Count']
  if(!count)continue
  result.samples[name]+=count
  result[name]=(result[name]??0)+row[name]
 }
 result.cacheRate=result.cacheBase>0?result.cached/result.cacheBase:null
}

// Keep the scan bounded by the created_at index, allowing a calendar day
// either side for ISO offsets. Aggregate in SQLite, never fetch log bodies.
function readGroups(db,columns,start,end,monthStart){
 const field=key=>columns.has(key)?key:'NULL'
 const defaultZero=key=>/^\(?0(?:\.0+)?\)?$/.test(columns.get(key)?.dflt_value)
 const count=key=>{
  const value=field(key)
  return `CASE WHEN typeof(${value}) IN ('integer','real') AND ${value} BETWEEN 0 AND 9007199254740991
   AND ${value}=CAST(${value} AS INTEGER) THEN ${value} END`
 }
 const money=key=>{
  const value=field(key)
  // Legacy routes write zero when no price is available. Gateway writes
  // zero even if the upstream charges. Never present these as free calls.
  return `CASE WHEN typeof(${value}) IN ('integer','real') AND ${value} BETWEEN 0 AND 9007199254740991
   AND (${value}>0 OR ${defaultZero(key)?'0':"origin<>'gateway'"}) THEN ${value} END`
 }
 const source=field('source'),ok=field('ok')
 const boundary=ms=>new Date(ms).toISOString().slice(0,10)
 const lower=Math.min(monthStart,start)
 const aggregates=fields.map(k=>`total(${k}) AS ${k},count(${k}) AS ${k}Count`).join(', ')
 const zeroMissing=defaultZero('prompt_tokens')||defaultZero('completion_tokens')
 // Reuse the validated columns for the counts and sums. Inlining this
 // projection repeats date parsing and numeric checks for every aggregate.
 const sql=`WITH raw AS MATERIALIZED (
   SELECT round(unixepoch(created_at,'subsec')*1000) AS stamp,
    CASE WHEN ${source} IN ('chat','gateway','arena','ensemble') THEN ${source} ELSE 'unknown' END AS origin,
    ${count('prompt_tokens')} AS pin, ${count('completion_tokens')} AS pout,
    ${count('cached_tokens')} AS hits,
    ${field('cost_cny')} AS cost_cny, ${field('official_usd')} AS official_usd,
    CASE WHEN ${ok} IN (0,1) THEN 1-${ok} END AS failures
   FROM usage_logs WHERE created_at>=? AND created_at<?
  ), normalized AS (
   SELECT *, (coalesce(pin,0)+coalesce(pout,0)>0 OR ${zeroMissing?'0':"origin<>'gateway'"}) AS hasTokens,
    pin>0 AND hits BETWEEN ${defaultZero('cached_tokens')?1:0} AND pin AS hasCache
   FROM raw WHERE stamp>=? AND stamp<=?
  ), samples AS (
   SELECT origin, stamp>=? AS inMonth,
    CASE WHEN stamp>? THEN CAST((stamp-?-1)/${hour} AS INTEGER) ELSE -1 END AS bucket,
    CASE WHEN hasTokens THEN pin END AS input,
    CASE WHEN hasTokens THEN pout END AS output,
    CASE WHEN hasTokens THEN pin+pout END AS tokens,
    ${money('cost_cny')} AS spent, ${money('official_usd')} AS usd, failures,
    CASE WHEN hasCache THEN hits END AS cached, CASE WHEN hasCache THEN pin END AS cacheBase
   FROM normalized
  )
  SELECT origin,bucket,inMonth,count(*) AS calls,${aggregates}
  FROM samples GROUP BY origin,bucket,inMonth`
 return db.prepare(sql).all(boundary(lower-day),boundary(end+2*day),lower,end,monthStart,start,start)
}
// The model router records a semantic hit per routing decision. It is
// independent of providers' cached input tokens, prices and request counts.
function readRouting(db,start,end,hours){
 const columns=new Set(db.prepare('PRAGMA table_info(model_routing_logs)').all().map(col=>col.name))
 const available=columns.has('created_at')&&columns.has('cache_hit')
 const empty=()=>({available,calls:available?0:null,samples:0,hits:null,rate:null})
 const result=empty()
 for(const h of hours)h.routing=empty()
 if(!available)return result
 const rows=db.prepare(`WITH events AS (
   SELECT CASE WHEN created_at BETWEEN 1000000000 AND 9999999999 THEN created_at*1000
    ELSE created_at END AS stamp,
    CASE WHEN cache_hit IN (0,1) THEN cache_hit END AS hit
   FROM model_routing_logs WHERE typeof(created_at)='integer'
  )
  SELECT CAST((stamp-?-1)/${hour} AS INTEGER) AS bucket,count(*) AS calls,
   count(hit) AS samples,sum(hit) AS hits
  FROM events WHERE stamp>? AND stamp<=? GROUP BY bucket`).all(start,start,end)
 for(const row of rows){
  for(const item of [result,hours[row.bucket].routing]){
   item.calls+=row.calls
   if(!row.samples)continue
   item.samples+=row.samples
   item.hits=(item.hits??0)+row.hits
   item.rate=item.hits/item.samples
  }
 }
 return result
}
function report(db,end,monthStart){
 const columns=new Map(db.prepare('PRAGMA table_info(usage_logs)').all().map(col=>[col.name,col]))
 const available=columns.has('created_at'),start=end-day
 const month=summary(available),total=summary(available),sources=new Map()
 // (start, end] includes the event at refresh time. Each interval spans
 // exactly 3600 seconds, including when the local clock changes.
 const hours=Array.from({length:24},(_,i)=>({...summary(available),start:start+i*hour,end:start+(i+1)*hour}))
 if(available)for(const row of readGroups(db,columns,start,end,monthStart)){
  if(row.inMonth)combine(month,row)
  if(row.bucket<0)continue
  combine(hours[row.bucket],row)
  combine(total,row)
  if(!sources.has(row.origin))sources.set(row.origin,{source:row.origin,...summary(true)})
  combine(sources.get(row.origin),row)
 }
 const last24={start,end,available,cacheField:columns.has('cached_tokens'),total,hours,routing:readRouting(db,start,end,hours),
  sources:[...sources.values()].sort((a,b)=>b.calls-a.calls)}
 return {month,last24}
}
function usage(db,p,now=Date.now()){
 tables(db)
 if(p.action==='budget'){
  if(!Number.isFinite(p.amount)||p.amount<0||p.amount>10000000||Math.abs(p.amount*100-Math.round(p.amount*100))>1e-6)throw Error('请输入有效预算，最多两位小数')
  db.prepare('INSERT OR REPLACE INTO studio_monthly_budget VALUES(1,?)').run(p.amount)
 }else if(p.action!=='state')throw Error('未知用量操作')
 const amount=db.prepare('SELECT amount FROM studio_monthly_budget WHERE id=1').get()?.amount??0
 const date=new Date(now)
 const {month,last24}=report(db,now,new Date(date.getFullYear(),date.getMonth(),1).getTime())
 const local=db.prepare("SELECT sum(calls) localCalls,sum(tokens) localTokens,sum(known) reported,sum(ms) ms FROM studio_daily_usage WHERE substr(day,1,7)=strftime('%Y-%m',?,'unixepoch','localtime')").get(now/1000)
 // Keep existing monthly fields for old clients. The dashboard uses the
 // nullable values and coverage in month and last24 instead of these zeros.
 const {spent,tokens,calls,failures}=month
 const data=Object.fromEntries(Object.entries({spent,tokens,calls,failures,...local}).map(([key,v])=>[key,v??0]))
 return {...data,month,last24,amount,over:amount>0&&data.spent-amount>1e-9}
}
module.exports={recordInference,usage}
