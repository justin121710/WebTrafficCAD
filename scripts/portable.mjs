// 把正式建置的相同程式、背景計算與授權文字打包成離線檔。
// 新增獨立資源或更改 Vite 輸出格式時，拒絕產生缺件的離線版本。
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const read = path => readFile(path, 'utf8');
const asset = name => read(join(dist, 'assets', name));
const assets = await readdir(join(dist, 'assets'));
const workers = assets.filter(name => name.includes('.worker-') && name.endsWith('.js'));
const scripts = assets.filter(name => name.endsWith('.js') && !workers.includes(name));
const styles = assets.filter(name => name.endsWith('.css'));
if (scripts.length !== 1 || styles.length !== 1 || workers.length < 2 || workers.length + 2 !== assets.length) {
  throw new Error('無法辨識建置資源，請檢查離線打包設定。');
}

let code = await asset(scripts[0]);
const workerUrls = [];
for (const worker of workers) {
  const source = await asset(worker);
  const path = JSON.stringify('/WebTrafficCAD/assets/' + worker);
  if (!code.includes(path)) throw new Error('未找到背景程式引用 ' + worker);
  const key = '__webtraffic_worker_' + workerUrls.length;
  workerUrls.push(`const ${key}=URL.createObjectURL(new Blob([${JSON.stringify(source)}],{type:'text/javascript'}));`);
  code = code.replaceAll(path, key);
}
const js = [...workerUrls, code].join('\n').replace(/<\/script/gi, '<\\/script');
const css = await asset(styles[0]);
const icon = (await readFile(join(dist, 'favicon.svg'))).toString('base64');
const dependencies = ['react','react-dom','scheduler','lucide-react','polygon-clipping','robust-predicates','splaytree','tailwindcss','clipper-lib'];
const notices = (await Promise.all(dependencies.map(async name => {
  const dir = join(root, 'node_modules', name);
  const meta = JSON.parse(await read(join(dir, 'package.json')));
  const license = name === 'clipper-lib' ? await read(join(root,'docs/clipper-notices.txt')) :
    name === 'splaytree' ? (await read(join(dir,'Readme.md'))).split('## License').at(-1)
    : await read(join(dir, name === 'polygon-clipping' ? 'LICENSE.md' : 'LICENSE'));
  return name + ' ' + meta.version + '\n' + license.trim();
}))).join('\n\n');
const html = (await read(join(dist, 'index.html')))
  .replace('/WebTrafficCAD/favicon.svg', 'data:image/svg+xml;base64,' + icon)
  .replace(/<script type="module"[^>]+><\/script>/, '')
  .replace(/<link rel="stylesheet"[^>]+>/, () => '<style>' + css + '</style>')
  .replace('</body>', () => '<script type="text/plain" id="third-party-notices">' + notices + '</script>\n' +
    '<script type="module">' + js + '</script>\n</body>');
if (html.includes('/WebTrafficCAD/assets/') || !html.includes('<style>') || !html.includes('<script type="module">')) {
  throw new Error('離線檔仍有外部依賴。');
}
await writeFile(join(dist, 'THIRD-PARTY-NOTICES.txt'), notices);
await writeFile(join(dist, 'WebTrafficCAD.html'), html);
console.log('已產生 dist/WebTrafficCAD.html 和第三方授權清單。');
