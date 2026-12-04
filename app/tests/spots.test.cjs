const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarizeSpots, spotsUrl, fetchParkingSummary } = require(process.env.MESTO_TEST_BUILD + '/api/spots.js');
const spot = (id, occupied, updated) => ({type:'Feature', properties:{id, is_occupied:occupied, updated_at:updated}});
const data = {type:'FeatureCollection',dataset:'canonical-v1',zones:[{}],features:[spot('a',false,null),spot('b',false,'2026-12-01T10:00:00Z'),spot('c',true,'2026-12-01T10:00:00Z')]};
test('unknown is not counted as observed free', () => assert.deepEqual(summarizeSpots(data),{dataset:'canonical-v1',places:3,zones:1,observedFree:1,observedOccupied:1,unknown:1}));
test('reject malformed or duplicate spots', () => {assert.throws(()=>summarizeSpots({}));assert.throws(()=>summarizeSpots({...data,features:[data.features[0],data.features[0]]}));});
test('only configured HTTPS origin accepted', () => {assert.equal(spotsUrl('https://demo.example.org'), 'https://demo.example.org/api/spots/');for(const url of [undefined,'http://demo.example.org','https://example.invalid','https://a:b@demo.example.org','https://demo.example.org/map']) assert.throws(()=>spotsUrl(url));});
test('fetch handles success and HTTP error without credentials', async () => {const old=global.fetch;try {global.fetch=async (url,options)=>{assert.equal(options.credentials,'omit');assert.equal(url,'https://demo.example.org/api/spots/');return new Response(JSON.stringify(data));};assert.equal((await fetchParkingSummary('https://demo.example.org',new AbortController().signal)).places,3);global.fetch=async()=>new Response('',{status:503});await assert.rejects(fetchParkingSummary('https://demo.example.org',new AbortController().signal),/503/);}finally{global.fetch=old;}});
