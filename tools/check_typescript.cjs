/* Проверка покрытия TypeScript и актуальности сборки без изменения файлов. */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const normalize = value => value.replace(/\r\n/g, '\n');
const relative = file => path.relative(root, file).split(path.sep).join('/');
const errors = [], exceptions = [];
const configPath = path.join(root, 'tsconfig.json');
const loaded = ts.readConfigFile(configPath, ts.sys.readFile);
if (loaded.error) throw new Error(ts.flattenDiagnosticMessageText(loaded.error.messageText, '\n'));
const config = ts.parseJsonConfigFileContent(loaded.config, ts.sys, root);
if (!config.options.strict || config.options.allowJs || !config.options.noEmitOnError) errors.push('Ожидаются strict=true, noEmitOnError=true и отсутствие allowJs.');
const program = ts.createProgram(config.fileNames, config.options);
const diagnostics = [...config.errors, ...ts.getPreEmitDiagnostics(program)];
const outputs = new Map();
program.emit(undefined, (file, content) => outputs.set(path.resolve(file), content));
for (const diagnostic of diagnostics) errors.push(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
for (const [file, expected] of outputs) {
  if (!fs.existsSync(file)) errors.push('Нет результата сборки: ' + relative(file));
  else if (normalize(fs.readFileSync(file, 'utf8')) !== normalize(expected)) errors.push('Устаревшая сборка: ' + relative(file));
}
function walk(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
    if (entry.isSymbolicLink() || ['node_modules','.git','.venv','venv','work','__pycache__'].includes(entry.name)) continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...walk(file)); else result.push(file);
  }
  return result;
}
const files = walk(root);
for (const file of files) {
  const rel = relative(file);
  if (/\.(?:js|cjs|mjs)$/.test(rel)) {
    if (outputs.has(file)) continue;
    let reason;
    if (rel.startsWith('static/vendor/')) reason = 'сторонняя библиотека';
    else if (rel.startsWith('main/data/archive/') || rel.startsWith('docs/spot-ids/archive/')) reason = 'архив';
    else if (rel.startsWith('tests/')) reason = 'Node.js-тест';
    else if (rel.startsWith('tools/')) reason = 'служебный Node.js-скрипт';
    if (reason) exceptions.push(rel + ' — ' + reason);
    else errors.push('JavaScript без TypeScript-источника: ' + rel);
  }
  if (rel.endsWith('.html')) {
    const html = fs.readFileSync(file, 'utf8');
    if (rel.startsWith('docs/spot-ids/archive/')) {
      if (/<script\b/i.test(html)) exceptions.push(rel + ' — архивная HTML-страница со скриптом');
      continue;
    }
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      const attrs=match[1], body=match[2].trim();
      if (/\btype\s*=\s*["'](?:application\/(?:ld\+)?json|text\/template)["']/i.test(attrs)) continue;
      const src = /\bsrc\s*=\s*"([^"]*)"/i.exec(attrs) || /\bsrc\s*=\s*'([^']*)'/i.exec(attrs);
      if (body) errors.push('Встроенный исполняемый скрипт: ' + rel);
      if (!src) continue;
      const django = /\{%\s*static\s+['"]([^'"]+)['"]\s*%\}/.exec(src[1]);
      const url = src[1].split('?')[0];
      if (/^(?:https?:)?\/\//.test(url)) { errors.push('Внешний скрипт требует отдельной проверки: ' + rel + ' → ' + url); continue; }
      const target = django ? path.resolve(root,'static',django[1]) : url.startsWith('/') ? path.resolve(root,'.'+url) : path.resolve(path.dirname(file),url);
      if (!fs.existsSync(target)) errors.push('Не найден подключённый скрипт: ' + rel + ' → ' + relative(target));
      else if (!outputs.has(target) && !relative(target).startsWith('static/vendor/')) errors.push('Подключён скрипт без TypeScript-источника: ' + relative(target));
    }
    if (/\bon[a-z]+\s*=\s*["']|\bhref\s*=\s*["']javascript:/i.test(html)) errors.push('Встроенный обработчик JavaScript: ' + rel);
  }
}
for (const file of program.getSourceFiles()) {
  if (file.isDeclarationFile || file.fileName.includes('node_modules')) continue;
  if (/@ts-(?:nocheck|ignore)\b/.test(file.text)) errors.push('Подавление проверки типов: ' + relative(file.fileName));
}
console.log('Скомпилированных скриптов приложения: ' + outputs.size);
console.log('JavaScript вне миграции интерфейса:');
for (const item of exceptions.sort()) console.log('  ' + item);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log('PASS: все рабочие скрипты приложения имеют TypeScript-источник; сборка актуальна; активные HTML без встроенного JavaScript.');
