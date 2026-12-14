const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const cwd = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'arbitbet-'));
const review = 'preparacao/bets365-neudson-revisao.json';
const production = ['firebase-ui.js','firebase-sync.js','sw.js',review];
const common = ['calculadoras.html','icon-192.png','icon-512.png','manifest.webmanifest'];
const read = name => fs.readFileSync(path.join(cwd,'public',name),'utf8');
try {
  for (const file of [...common,...production,'index.html']) {
    const dest = path.join(cwd,file);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.copyFileSync(path.join(root,file),dest);
  }
  for (const mode of ['production','preview','production']) {
    execFileSync(process.execPath,[path.join(root,'preview.cjs')],{cwd,env:{...process.env,VERCEL_ENV:mode}});
    for (const file of production) {
      assert.equal(fs.existsSync(path.join(cwd,'public',file)),mode==='production',file);
    }
    if (mode==='preview') {
      assert.match(read('index.html'),/Dados fictícios/);
      assert.doesNotMatch(read('index.html'),/firebase-ui|serviceWorker/);
    } else {
      assert.ok(read('firebase-ui.js').includes('./'+review));
      const p = JSON.parse(read(review));
      assert.deepEqual([p.confirmacoes.saldoDisponivel,p.apostas.length,p.depositos.length],[1,9,2]);
    }
  }
  console.log('Produção, prévia isolada e nova produção validadas.');
} finally {
  fs.rmSync(cwd,{recursive:true,force:true});
}
