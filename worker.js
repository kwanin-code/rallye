const day=86400000,hour=3600000,today=()=>Math.floor((Date.now()+7*hour)/day)*day-7*hour
function processClub(db,a,token){
const fail=m=>{throw Error(m)},id=()=>crypto.randomUUID(),now=Date.now()
let u=db.users.find(x=>x.session===token&&x.exp>now),key=u?.email||'guest:'+token
if(a.op==='register'||a.op==='login'){
let email=String(a.email).trim().toLowerCase(),found=db.users.find(x=>x.email===email)
if(!/^[^@ ]+@[^@ ]+\.[^@ ]+$/.test(email)||!a.hash)fail('Check your email and password.')
if(a.op==='register'){
if(found||!String(a.name||'').trim())fail('Enter your name or sign in to an existing account.')
found={name:String(a.name).trim().slice(0,35),email,hash:a.hash,balance:0}
db.users.push(found)
}
if(!found||found.hash!==a.hash)fail('Check your email and password.')
found.session=id();found.exp=now+30*day
return {token:found.session}
}
if(a.op==='logout'&&u){delete u.session;u=null}
if(a.op==='topup'){
if(!u||![500,1000,2000,5000].includes(a.amount))fail('Sign in and choose a valid amount.')
u.balance+=a.amount
}
if(a.op==='book'){
let {court,start,h,rate,p,method}=a,end=start+h*hour
if(![court,start,h,rate,p].every(Number.isSafeInteger)||court<1||court>6||h<1||h>18||start%hour||start<=now||start>=today()+15*day||(start-today())%day<6*hour||end>start-(start-today())%day+day||![0,1200,1600,2000].includes(rate)||p<1||!['Wallet','QR','Card'].includes(method))fail('Check your date, time and session details.')
if(db.books.some(x=>!x.cancel&&x.court===court&&start<x.end&&end>x.start))fail('That slot is taken. Please choose another time.')
let total=h*(500+rate+(rate?300*(p-1):0))
if(!Number.isSafeInteger(total))fail('Invalid amount.')
if(method==='Wallet'){
if(!u||u.balance<total)fail('Insufficient funds. Top up your wallet first.')
u.balance-=total
}
let booking={id:id(),key,court,start,end,h,rate,p,total,method}
db.books.unshift(booking)
return {booking}
}
if(a.op==='cancel'){
let x=db.books.find(x=>x.key===key&&x.id===a.id)
if(!x||x.cancel||x.start<=now)fail('This booking cannot be cancelled.')
let refund=x.start-now>=day?x.total:0
if(refund!==a.refund)fail('Refund window changed. Reopen your booking.')
if(refund&&x.method==='Wallet')u.balance+=refund
x.cancel=true;x.refund=refund
}
return {user:u&&{name:u.name,balance:u.balance},mine:db.books.filter(x=>x.key===key),busy:db.books.filter(x=>!x.cancel&&x.end>now).map(({court,start,end})=>({court,start,end}))}
}
// UI
export default {async fetch(req,env){
if(new URL(req.url).pathname!='/api')return env.ASSETS.fetch(req)
return env.CLUB.get(env.CLUB.idFromName('rallye')).fetch(req)
}}
export class Club{
constructor(ctx){this.ctx=ctx}
async fetch(req){
try{
const token=(req.headers.get('Authorization')||'').replace(/^Bearer /,'')
if(req.method!=='POST'||!/^[-a-f0-9]{36}$/.test(token))throw Error('Invalid request')
const a=await req.json()
delete a.hash
if(['login','register'].includes(a.op)){
if(typeof a.password!=='string'||a.password.length<8)throw Error('Use at least eight characters.')
const enc=new TextEncoder(),k=await crypto.subtle.importKey('raw',enc.encode(a.password),'PBKDF2',false,['deriveBits'])
a.hash=Array.from(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(a.email.trim().toLowerCase()),iterations:100000,hash:'SHA-256'},k,256))).join('.')
}
return await this.ctx.blockConcurrencyWhile(async()=>{
const db=await this.ctx.storage.get('demo')||{users:[],books:[]}
try{
const result=processClub(db,a,token)
if(a.op)await this.ctx.storage.put('demo',db)
return Response.json(result)
}catch(e){return Response.json({error:e.message},{status:400})}
})
}catch(e){return Response.json({error:'Unable to process request.'},{status:400})}
}}
