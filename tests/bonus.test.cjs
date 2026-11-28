const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
function setup(saved, blocked=false){
 let now=Date.UTC(2026,10,27,12);const handlers={},events=[],messages=[];
 class Clock extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const c=vm.createContext({Date:Clock,localStorage:{getItem(){if(blocked)throw Error();return saved??null;},setItem(k,v){if(blocked)throw Error();saved=v;}},state:{user:null,gps:null},DEMO:true,MX:100000,MY:100000,zone:()=>({bc:[[27,54]]}),act:(k,f)=>handlers[k]=f,emit:(k,d)=>events.push([k,d]),toast:m=>messages.push(m),AUTH:{needAccount:m=>messages.push(m)},render(){},stamp:()=> '27.11, 12:00',esc:s=>String(s).replaceAll('<','&lt;'),A:()=>''});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../static/js/features/bonus/bonus.js'),'utf8'),c);
 return {c,handlers,events,messages,advance:ms=>now+=ms,saved:()=>JSON.parse(saved)};
}
const mark=(id='one')=>({zone:'z',sp:true,spotId:id,kind:'free',hour:12,day:'wd',time:'12:00'});
test('Начисление сохраняется, повтор одного ID блокируется на 30 минут',()=>{const h=setup(),m=mark();assert.equal(h.c.BONUS.award(m,0).pts,10);h.advance(120000);assert.equal(h.c.BONUS.award(m,1).why,'cool');h.advance(28*60000);assert.equal(h.c.BONUS.award(m,0).pts,10);assert.equal(h.saved().pts,20);});
test('Разные постоянные ID имеют общий двухминутный интервал',()=>{const h=setup();h.c.BONUS.award(mark(),0);assert.equal(h.c.BONUS.award(mark('two'),0).why,'fast');h.advance(120000);assert.equal(h.c.BONUS.award(mark('two'),0).pts,10);});
test('Пять отметок в день, новый день снимает лимит',()=>{const h=setup();for(let i=0;i<5;i++){assert.equal(h.c.BONUS.award(mark(String(i)),0).pts,10);h.advance(120000);}assert.equal(h.c.BONUS.award(mark('six'),0).why,'cap');h.advance(86400000);assert.equal(h.c.BONUS.award(mark('six'),0).pts,10);});
test('Отмена возвращает баллы и возможность начисления для места',()=>{const h=setup(),m=mark();m.award=h.c.BONUS.award(m,0).pts;h.c.BONUS.revoke(m);assert.equal(h.c.BONUS.points(),0);assert.equal(h.c.BONUS.award(mark(),0).pts,10);});
test('Отмена отметки без награды не меняет баланс',()=>{const h=setup();h.c.BONUS.award(mark(),0);h.c.BONUS.revoke(mark('other'));assert.equal(h.c.BONUS.points(),10);});
test('При DEMO=false награда требует GPS рядом с зоной',()=>{const h=setup();h.c.DEMO=false;assert.equal(h.c.BONUS.award(mark(),0).why,'far');h.c.state.gps={lng:28,lat:55};assert.equal(h.c.BONUS.award(mark(),0).why,'far');h.c.state.gps={lng:27,lat:54};assert.equal(h.c.BONUS.award(mark(),0).pts,10);});
for(const saved of ['broken','null','{"pts":-1}','{"pts":"100"}'])test('Некорректное сохранение восстанавливает нулевой баланс: '+saved,()=>{assert.equal(setup(saved).c.BONUS.points(),0);});
test('Повреждённые купоны, счётчик и время не ломают карточку',()=>{const h=setup(JSON.stringify({pts:110,coupons:[null,5,{partner:3}],day:'bad',seen:{a:'bad'},last:'bad'}));assert.doesNotThrow(()=>h.c.BONUS.card());assert.equal(h.c.BONUS.points(),110);assert.equal(h.c.BONUS.award(mark(),0).pts,10);});
test('Недоступный localStorage не мешает текущей сессии',()=>{const h=setup(null,true);assert.equal(h.c.BONUS.award(mark(),0).pts,10);assert.equal(h.c.BONUS.points(),10);});
test('Гость не получает купон; вход и достаточный баланс позволяют обмен',()=>{const h=setup('{"pts":120}');h.handlers.coupon('pizza');assert.equal(h.c.BONUS.points(),120);h.c.state.user={id:1};h.handlers.coupon('pizza');assert.equal(h.c.BONUS.points(),20);assert.equal(h.saved().coupons.length,1);assert.match(h.saved().coupons[0].code,/^ME-[A-Z2-9]{4}-\d{4}$/);h.handlers.coupon('wash');assert.equal(h.c.BONUS.points(),20);});
test('Перезагрузка восстанавливает баланс и полученные купоны',()=>{const h=setup('{"pts":150}');h.c.state.user={id:1};h.handlers.coupon('wash');const next=setup(JSON.stringify(h.saved()));assert.equal(next.c.BONUS.points(),0);assert.match(next.c.BONUS.card(),/Автомойка/);assert.equal(next.saved().coupons.length,1);});
