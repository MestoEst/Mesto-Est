/* Проверяет ядро с настоящими скриптами приложения и тестовыми ответами Django. */
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');
const { open: openApp } = require('./helpers/browser_app.cjs');
let browser;
before(async () => {
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
});
after(async () => { if (browser) await browser.close(); });
async function open(t, options) {
  const h = await openApp(browser, t, options);
  t.after(() => assert.deepEqual(h.errors, []));
  return h.page;
}

test('Выбор постоянного ID, сохранение отметки через API и отмена', async t=>{
 const page=await open(t,{pathname:'/map',loggedIn:true,apiHandler:(p,req)=>p === '/api/spots/spot-test/status/' ? {body:{is_occupied:req.postDataJSON().is_occupied}} : undefined});
 await page.locator('[data-a="spot"][data-v="spot-test"]').click();
 await page.locator('[data-a="mark"][data-v="busy"]').click();
 await page.waitForFunction(()=>!API.spotPending);
 assert.equal(await page.evaluate(()=>state.last.spotId),'spot-test');
 assert.equal(await page.evaluate(()=>state.over['spot-test'].busy),true);
 assert.equal(await page.evaluate(()=>BONUS.points()),10);
 await page.locator('[data-a="undo"]').click();
 assert.equal(await page.evaluate(()=>state.over['spot-test'].busy),false);
 assert.equal(await page.evaluate(()=>BONUS.points()),0);
});
test('Прогноз скрывает отметки, возвращение к сейчас восстанавливает кнопки',async t=>{
 const page=await open(t,{pathname:'/map'});
 await page.locator('[data-a="more"]').click();
 await page.locator('#hour').fill('18');
 await page.locator('[data-a="fcday"][data-v="we"]').click();
 await page.locator('[data-a="fcmap"]').click();
 assert.equal(await page.locator('[data-a="mark"]').count(),0);
 assert.match(await page.locator('#dockwrap').innerText(),/текущего момента/);
 await page.evaluate(()=>{const b=document.createElement('button');b.dataset.a='mark';b.dataset.v='busy';document.body.append(b);b.click();b.remove();});
 assert.equal(await page.evaluate(()=>state.last),null);
 await page.locator('[data-a="gonow"]').first().click();
 assert.equal(await page.locator('[data-a="mark"]').count(),2);
});
test('Слои улиц, зарядок и специальных мест переключаются без карты Leaflet',async t=>{
 const page=await open(t,{pathname:'/map'});
 for(const [layer,label] of [['streets','Улицы района'],['ev','Места с зарядкой'],['access','Места для людей с инвалидностью']]){
 await page.locator('[data-a="layer"][data-v="'+layer+'"]').click();assert.match(await page.locator('#dockwrap').innerText(),new RegExp(label));}
 await page.locator('[data-a="layer"][data-v="places"]').click();assert.equal(await page.locator('[data-a="spot"]').count(),1);
});
test('Пустая выбранная зона безопасна, незнакомый слой игнорируется',async t=>{
 const page=await open(t,{pathname:'/map'});
 assert.match(await page.evaluate(()=>{state.sel='deleted';return dock();}),/Выберите зону/);
 await page.evaluate(()=>{const b=document.createElement('button');b.dataset.a='layer';b.dataset.v='invalid';document.body.append(b);b.click();b.remove();});
 assert.equal(await page.evaluate(()=>state.layer),'places');
});
test('Окно неизвестного документа не падает и закрывается',async t=>{
 const page=await open(t,{pathname:'/map'});
 for(const id of ['missing','constructor','__proto__']){
 await page.evaluate(id=>{const b=document.createElement('button');b.dataset.a='doc';b.dataset.v=id;document.body.append(b);b.click();b.remove();},id);
 assert.match(await page.locator('#msheet').innerText(),/Документ не найден/);await page.keyboard.press('Escape');}
});
test('Согласия разделены по формам, сброс не удаляет первое принятие документа',async t=>{
 const page=await open(t,{pathname:'/map'});
 await page.evaluate(()=>openModal(consentHtml('one',['terms','privacy'])+consentHtml('two',['terms'])));
 await page.locator('[data-cons="one"][data-ck="terms"]').check();
 assert.equal(await page.evaluate(()=>consentCheck('one',['terms'])),'');
 assert.match(await page.evaluate(()=>consentCheck('two',['terms'])),/соглашение/);
 const stamp=await page.evaluate(()=>state.accepted.terms);
 await page.evaluate(()=>consentReset('one'));
 assert.match(await page.evaluate(()=>consentCheck('one',['terms'])),/соглашение/);
 assert.equal(await page.evaluate(()=>state.accepted.terms),stamp);
});
test('Посторонние change-события и неизвестные документы не меняют согласия',async t=>{
 const page=await open(t,{pathname:'/map'});
 await page.evaluate(()=>{document.dispatchEvent(new Event('change',{bubbles:true}));for(const [form,key] of [['__proto__','terms'],['one','missing']]){const input=document.createElement('input');input.type='checkbox';input.dataset.cons=form;input.dataset.ck=key;input.checked=true;document.body.append(input);input.dispatchEvent(new Event('change',{bubbles:true}));input.remove();}});
 assert.deepEqual(await page.evaluate(()=>state.cons),{});
});
test('Выбор своего места возвращает постоянный ID в форму владельца',async t=>{
 const page=await open(t,{pathname:'/account',loggedIn:true});
 await page.evaluate(()=>{const b=document.createElement('button');b.dataset.a='pickmap';b.dataset.v='owner';document.body.append(b);b.click();b.remove();});
 assert.equal(await page.locator('[data-a="pickdone"]').isDisabled(),true);
 await page.evaluate(()=>{state.spot='spot-test';refreshMap();});
 await page.locator('[data-a="pickdone"]').click();
 assert.equal(await page.evaluate(()=>state.tab),'account');
 assert.equal(await page.evaluate(()=>state.user.owner.spotId),'spot-test');
});
test('Ошибка сохранения отметки возвращает статус и бонусы',async t=>{
 const page=await open(t,{pathname:'/map',loggedIn:true,apiHandler:p=>p === '/api/spots/spot-test/status/' ? {status:400,body:{error:'Тестовый отказ отметки'}} : undefined});
 await page.locator('[data-a="spot"][data-v="spot-test"]').click();
 await page.locator('[data-a="mark"][data-v="busy"]').click();
 await page.waitForFunction(()=>!API.spotPending && state.last===null);
 assert.equal(await page.evaluate(()=>state.over['spot-test'].busy),false);
 assert.equal(await page.evaluate(()=>BONUS.points()),0);
 assert.equal(await page.evaluate(()=>state.helped),0);
});
