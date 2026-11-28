const fs = require('node:fs');
const path = require('node:path');
// Файл импорта не содержит изменяемых полей API; добавляем их только в тестовом ответе.
function canonicalResponse() {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../../main/data/spots.geojson'), 'utf8'));
  for (const f of data.features) Object.assign(f.properties, {code:f.properties.id, block:'', is_occupied:null, updated_at:null, usual_free_percent:null});
  return data;
}
module.exports = {canonicalResponse};
