// Candidate-only verification: this branch retains the video client from a742863.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const baseline = require('../.github/native-onboarding-baseline.json');
if (baseline.base !== 'a74286340b14720e411adba7837b325e9a4d4eea') throw new Error('Unexpected native baseline commit');
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const read = file => fs.readFileSync(path.join(root, file));
const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: root, encoding: 'utf8' }).trim();
// Keep reviewed album wording and catalog presentation pinned byte-for-byte.
const revisedFiles = {
  'miniapp/pages/album/index.wxml': '81ed8707457183b2754054e74ae0fd3f46f7eef26cf41f8c4977407b641fb32d',
  'miniapp/pages/manage/index.js': '078a543a8042e638bf27ad8afc7626a99282a008cf6e86b7fbbf22f0b8603bc5',
  'miniapp/pages/manage/index.wxml': 'eb6a493f7c2718b140a4d05555261611a77d052c3c00da5ffbbaf28bc782f323',
  'miniapp/pages/media/index.js': 'c5f3ecb9c43cbca51dfce3983e35e33c6d1c02eaffd848858c793f053598cd24',
  'miniapp/pages/media/index.json': 'ba0d6ffadb2476b64608a29d69ffabbd91099032fa5badc4d274d522f1701819',
  'miniapp/pages/media/index.wxml': '6d9516907d92abd8cb6bdba10ff4a3f20384ecdd68ebe782dda78d24f91e6a70',
  'miniapp/utils/album.js': 'f52c0477b06d4b03edc45027e509a2b14bb85e77d8bd03c5a11940f9eba73279',
  'miniapp/utils/catalog-download.js': '779b8f042820f4397faec743f719a1a5400de90fc20dc40114e32534a1d6dc4c',
  'miniapp/utils/catalog.js': '9e560da259c018bdb11fb2f2464495dec19baf39136d7150f64c1eb783448c6c',
  'miniapp/utils/save.js': 'a59f986b1ce2a6b5ebd880d69e72d0a6b361e1d6c2a61ca79af02b2d5a268a09',
  'miniapp/utils/upload.js': '9933008d6707cfc28e378a154735ac2849dd7d032255934eded19582542f1b16',
};
const allowed = new Set([
  ...Object.keys(revisedFiles),
  'miniapp/config.js', 'miniapp/project.config.json',
  'miniapp/pages/entry/index.js', 'miniapp/pages/entry/index.wxml', 'miniapp/pages/entry/index.wxss',
  'miniapp/utils/auth.js', 'miniapp/pages/workbench/index.js', 'miniapp/pages/workbench/index.wxml',
  'miniapp/pages/workbench/index.wxss',
  'miniapp/pages/catalog/index.js', 'miniapp/pages/catalog/index.wxml',
  'miniapp/test/entry-workbench.test.js', 'miniapp/test/public-entry.test.js', 'miniapp/test/onboarding.test.js',
  '.github/native-onboarding-baseline.json', '.github/workflows/native-onboarding.yml', 'scripts/check-native-onboarding.js'
]);
const changed = [...new Set([
  ...git('diff', '--name-only', baseline.base).split('\n'),
  ...git('ls-files', '--others', '--exclude-standard').split('\n')
].filter(Boolean))];
const unexpected = changed.filter(file => !allowed.has(file));
if (unexpected.length) throw new Error(`Unexpected changes outside native candidate allowlist: ${unexpected.join(', ')}`);
// Pin the reviewed header and sign-out layout, without allowing future style drift.
if (sha256(read('miniapp/pages/workbench/index.wxss')) !== 'c7f97a7de763f4bc021e4f7d6976cc7296d7abcdb325bd9728f77a61e9118097') {
  throw new Error('Unexpected change to the workbench stylesheet');
}
for (const [file, expected] of Object.entries(revisedFiles)) {
  if (sha256(read(file)) !== expected) throw new Error(`Unexpected change to reviewed client file: ${file}`);
}
let unchanged = 0;
for (const row of baseline.files) {
  const actual = sha256(read(row.path));
  const baselineSource = execFileSync('git', ['show', `${baseline.base}:${row.path}`], {cwd: root});
  if (sha256(baselineSource) !== row.sourceSha256) throw new Error(`Baseline provenance mismatch: ${row.path}`);
  if (['miniapp/config.js', 'miniapp/project.config.json'].includes(row.path)) {
    if (actual !== row.preservedSha256) throw new Error(`Preserved environment mismatch: ${row.path}`);
  } else if (row.preservedSha256 !== row.sourceSha256) {
    throw new Error(`Unexpected preserved baseline difference: ${row.path}`);
  } else if (!allowed.has(row.path)) {
    if (actual !== row.preservedSha256) throw new Error(`Protected native video baseline changed: ${row.path}`);
    unchanged++;
  }
}
// Apart from the display labels, the tab, player and save logic must stay byte-identical.
const protectedRegions = [];
function region(file, start, end) {
  const original = execFileSync('git', ['show', `${baseline.base}:${file}`], {cwd: root, encoding:'utf8'});
  const current = read(file).toString();
  function extract(text) {
    const from = text.indexOf(start), to = end ? text.indexOf(end, from + start.length) : text.length;
    if (from < 0 || to < from) throw new Error(`Protected region missing in ${file}`);
    return text.slice(from, to);
  }
  const expected = extract(original).replaceAll("视频", "录像"), actual = extract(current);
  if (actual !== expected) throw new Error(`Protected catalog media region changed: ${file}: ${start}`);
  protectedRegions.push({path:file, start, end, sha256:sha256(actual)});
}
region('miniapp/pages/catalog/index.js', 'const CASE_GROUPS =', 'Page({');
region('miniapp/pages/catalog/index.js', '  onTab(event)', '  onDownloadError(error)');
region('miniapp/pages/catalog/index.js', '  async onCaseSave(event)', null);
const catalogTemplate = read('miniapp/pages/catalog/index.wxml').toString();
const oldTemplate = execFileSync('git', ['show', `${baseline.base}:miniapp/pages/catalog/index.wxml`], {cwd:root,encoding:'utf8'});
const expectedTemplate = oldTemplate
  .replace('disabled="{{pdfBusy || (loggedIn && !canDownloadSop)}}"', 'disabled="{{pdfBusy}}"')
  .replace('点开参考视频', '播放参考录像')
  .replace('保存视频', '保存录像')
  .replace('案例可免登录预览；保存照片、视频和下载文档需登录主办方账号。', '案例可直接预览。保存照片、录像或下载文档，请先登录主办方账号。');
if (catalogTemplate !== expectedTemplate) throw new Error('Catalog template changed beyond reviewed copy and SOP reminder taps');
const miniappFiles = git('ls-files', '--', 'miniapp').split('\n').filter(Boolean);
if (process.argv.includes('--syntax')) {
  for (const file of miniappFiles.filter(file => file.endsWith('.js'))) execFileSync(process.execPath, ['--check', file], {cwd:root,stdio:'pipe'});
  for (const file of miniappFiles.filter(file => file.endsWith('.json'))) JSON.parse(read(file));
}
const manifestIndex = process.argv.indexOf('--manifest');
if (manifestIndex >= 0) {
  if (!process.argv[manifestIndex + 1]) throw new Error('--manifest requires an output path');
  const manifest = {
    base: baseline.base, candidateCommit:git('rev-parse','HEAD'),
    protectedFileCount:unchanged, pinnedRevisions:revisedFiles, protectedRegions,
    // Git runtime paths only: generated files, credentials and dependency folders never enter a package manifest.
    files:miniappFiles.filter(file => !file.startsWith('miniapp/test/')).map(file => ({path:file,sha256:sha256(read(file))}))
  };
  fs.writeFileSync(process.argv[manifestIndex + 1], JSON.stringify(manifest,null,2)+'\n');
}
console.log(`Native candidate integrity: ${unchanged} untouched files match preserved baseline; ${Object.keys(revisedFiles).length} reviewed files pinned; 2 config files match preserved environment; 3 catalog media regions and video template match; ${changed.length} allowlisted changes.`);
