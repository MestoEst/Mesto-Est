const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {open:openApp}=require('./helpers/browser_app.cjs');
const {canonicalResponse}=require('./helpers/spot_fixture.cjs');
let browser;
before(async()=>{browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});});
after(async()=>{await browser?.close();});
async function open(t,options={}){const h=await openApp(browser,t,{pathname:'/map?map=flat',leaflet:true,styles:true,spotsData:canonicalResponse(),...options});t.after(()=>assert.deepEqual(h.errors,[]));await h.page.waitForFunction(()=>MAP.map?.());return h.page;}
test('Сброс карты освобождает старый контейнер и ResizeObserver',async t=>{
 const p=await open(t,{beforeLoad:()=>{window.observerStats={active:0};const Native=ResizeObserver;window.ResizeObserver=class extends Native{constructor(cb){super(cb);this.counted=false;}observe(el){if(!this.counted){window.observerStats.active++;this.counted=true;}super.observe(el);}disconnect(){if(this.counted){window.observerStats.active--;this.counted=false;}super.disconnect();}};}});
 const result=await p.evaluate(()=>{const old=MAP.map(),holder=old.getContainer();window.disposedMaps=[];for(let i=0;i<4;i++){disposedMaps.push(MAP.map());MAP.reset();MAP.attach();}return{same:old===MAP.map(),attached:holder.isConnected,containers:document.querySelectorAll('.mapbox').length,observers:observerStats.active,polygons:Object.values(MAP.map()._layers).filter(l=>l instanceof L.Polygon).length};});
 await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 assert.equal(await p.evaluate(()=>disposedMaps.every(m=>m._containerId===undefined)),true);
 assert.deepEqual(result,{same:false,attached:false,containers:1,observers:1,polygons:734});
});
test('Переход на другую вкладку и обратно сохраняет экземпляр карты',async t=>{
 const p=await open(t);await p.evaluate(()=>{window.firstMap=MAP.map();});await p.locator('#nav [data-v="rent"]').click();await p.locator('#nav [data-v="map"]').click();assert.equal(await p.evaluate(()=>window.firstMap===MAP.map()),true);assert.equal(await p.locator('.leaflet-container').count(),1);
});
function deferredLocation(){window.pendingPositions=[];Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(ok,fail){window.pendingPositions.push({ok,fail});}}});Object.defineProperty(navigator,'permissions',{configurable:true,value:{query:()=>Promise.resolve({state:'denied'})}});}
test('Ответ геолокации от удалённой карты не меняет новую карту',async t=>{
 const p=await open(t,{beforeLoad:deferredLocation});const result=await p.evaluate(()=>{MAP.locate(false);const callback=pendingPositions[0].ok;MAP.reset();MAP.attach();const selected=state.sel;callback({coords:{latitude:53.95,longitude:27.66,accuracy:5}});return{gps:state.gps,selected,same:state.sel===selected};});assert.equal(result.gps,null);assert.equal(result.same,true);
});
test('Тихая геолокация не сбивает выбор и масштаб после ручного перемещения',async t=>{
 const p=await open(t,{beforeLoad:deferredLocation});const result=await p.evaluate(()=>{MAP.locate(true);const z=ZS[ZS.length-1];state.sel=z.id;MAP.focusZone(z.id);const before=MAP.map().getCenter(),zoom=MAP.map().getZoom(),c=ZS[0].bc[0];pendingPositions[0].ok({coords:{latitude:c[1],longitude:c[0],accuracy:5}});return{sel:state.sel,expected:z.id,unchanged:MAP.map().getCenter().equals(before),distance:MAP.map().getCenter().distanceTo(before),zoom:MAP.map().getZoom(),oldZoom:zoom,gps:state.gps!==null};});assert.equal(result.sel,result.expected);assert.ok(result.distance < 1, 'Допускается только округление Leaflet до пикселя: '+JSON.stringify(result));assert.equal(result.zoom,result.oldZoom);assert.equal(result.gps,true);
});
test('Ручная геолокация выбирает ближайшую зону и показывает маркер',async t=>{
 const p=await open(t,{beforeLoad:deferredLocation});const result=await p.evaluate(()=>{const z=ZS[0],c=z.bc[0];MAP.locate(false);pendingPositions[0].ok({coords:{latitude:c[1],longitude:c[0],accuracy:5.4}});return{sel:state.sel,expected:z.id,accuracy:state.gps.acc,marker:Object.values(MAP.map()._layers).some(l=>l instanceof L.CircleMarker && l.options.fillColor==='#1a73e8')};});assert.equal(result.sel,result.expected);assert.equal(result.accuracy,5);assert.equal(result.marker,true);
});
test('Недоступная геолокация показывает сообщение без ошибки',async t=>{
 const p=await open(t,{beforeLoad:()=>Object.defineProperty(navigator,'geolocation',{configurable:true,value:undefined})});await p.locator('[data-a="locate"]').click();assert.match(await p.locator('#toast').innerText(),/Геолокация недоступна/);
});
test('Ошибка загрузки плиток оставляет рабочую карту на ровном фоне',async t=>{
 const p=await open(t,{pathname:'/map?map=osm'});await p.waitForFunction(()=>Object.values(MAP.map()._layers).every(l=>!(l instanceof L.TileLayer)));assert.equal(await p.evaluate(()=>Object.values(MAP.map()._layers).filter(l=>l instanceof L.Polygon).length),734);
});
test('Отсутствие Leaflet оставляет заглушку, повторная попытка не сохраняет сломанный контейнер',async t=>{
 const h=await openApp(browser,t,{pathname:'/map',leaflet:false});t.after(()=>assert.deepEqual(h.errors,[]));const p=h.page;await p.waitForSelector('.mapph');await p.evaluate(()=>mapAttachOrPlaceholder());assert.equal(await p.locator('.mapbox').count(),0);assert.equal(await p.locator('.mapph').count(),1);assert.equal(await p.locator('#strip .bay').count(),1);
});
test('Событие click без Element и несуществующие ID безопасны',async t=>{
 const p=await open(t);await p.evaluate(()=>{document.dispatchEvent(new Event('click'));MAP.focusZone('missing');MAP.focusStreet('missing');MAP.focusSpot('missing','missing');MAP.focusSpot(state.sel,'missing');});assert.equal(await p.locator('.leaflet-container').count(),1);
});
test('Статическая HTML-страница загружает отдельную конфигурацию hash-маршрутов',async t=>{
 const p=await open(t,{standalone:true,pathname:'/frontend/index.html?map=flat#/map'});assert.equal(await p.evaluate(()=>MESTO_CONFIG.router),'hash');assert.equal(await p.evaluate(()=>MESTO_CONFIG.api.spots),true);await p.locator('#nav [data-v="rent"]').click();assert.equal(new URL(p.url()).hash,'#/rent');
});
