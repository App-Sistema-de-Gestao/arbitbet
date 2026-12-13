// Playwright com dois armazenamentos independentes. Não importa SDK nem configuração Firebase.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');
const read = name => fs.readFileSync(require('node:path').join(__dirname,'..',name),'utf8');
const html = read('index.html');
const ui = read('firebase-ui.js');
const sync = read('firebase-sync.js');
function trecho(src, inicio, fim) {
    const a = src.indexOf(inicio), b = src.indexOf(fim,a);
    assert.ok(a>=0 && b>a,inicio);
    return src.slice(a,b);
}
const data='2026-12-03', casaId='c1';
const legado={
    casas:[{id:casaId,nome:'Teste A',conta:'Ana',bancaInicial:100},
        {id:'c2',nome:'Teste B',conta:'Bia',bancaInicial:50}],
    entradas:['GREEN','RED'].map((resultado,i)=>({id:'e'+i,casaId:i?'c2':casaId,data,mercado:'Teste',
        categoria:'AVULSA',stake:i?5:10,odd:2,resultado,finalizadaEm:data})),
    movimentacoes:['DEPOSITO','SAQUE'].map((tipo,i)=>({id:'m'+i,casaId,data,tipo,valor:i?10:30}))
};
let nuvem={...structuredClone(legado),revisao:1};
let tentativas=0;
const erros=[];
const dados=p=>p.evaluate(()=>{
    const s=arbitbetCloudBridge.get();
    s.freebets?.sort((x,y)=>x.id.localeCompare(y.id));
    return s;
});
const saldo=p=>p.evaluate(()=>['cardPatrimonio','cardPatrimonioSub','cardLucro'].map(id=>document.getElementById(id).textContent));
const ciclo=p=>p.evaluate(()=>safeSync());
const paralelo=(a,b)=>Promise.all([ciclo(a),ciclo(b)]);
async function restaurar(p,obj) {
    const download=p.waitForEvent('download');
    await p.locator('#arquivoImportacao').setInputFiles({name:'teste.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))});
    await download;
    await p.waitForFunction(n=>(arbitbetCloudBridge.get().freebets||[]).length===n,obj.freebets?.length||0);
}
async function dispositivo(browser) {
    const ctx=await browser.newContext({serviceWorkers:'block'});
    await ctx.route('**/*',r=>{
        const url=r.request().url();
        if(url==='http://localhost/')return r.fulfill({contentType:'text/html',body:html});
        if(url==='https://cdn.tailwindcss.com/')return r.fulfill({contentType:'text/javascript',body:'window.tailwind={}'});
        return r.abort();
    });
    const p=await ctx.newPage();
    p.setDefaultTimeout(5000);
    p.on('pageerror',e=>erros.push(e.message));
    p.on('dialog',d=>{
        if(d.type()==='confirm')return d.accept();
        erros.push(d.message());return d.dismiss();
    });
    await p.clock.setFixedTime(new Date('2026-12-04T12:00:00Z'));
    await p.goto('http://localhost/#sec-freebets');
    await p.addStyleTag({content:'.hidden,#loginOverlay{display:none!important}'});
    await restaurar(p,legado);
    assert.deepEqual(await dados(p),legado);
    await p.exposeFunction('ler',()=>structuredClone(nuvem));
    await p.exposeFunction('gravar',(versao,novo)=>{
        if(nuvem.revisao!==versao){tentativas++;return false;}
        assert.equal(novo.revisao,versao+1);
        nuvem=novo;return true;
    });
    await p.addScriptTag({content:`
        const {sincronizarTresVias,conciliarTresVias,testarConciliacaoEmMemoria}=(()=>{
        ${trecho(sync,'let auth, db;', 'const laboratorioRef').replaceAll('export ','')}
        auth={currentUser:{uid:'simulado'}};db={};
        return {sincronizarTresVias,conciliarTresVias,testarConciliacaoEmMemoria};
        })();
        const doc=()=> 'teste';
        async function runTransaction(_,fn){
            for(let i=0;i<5;i++){
                if(!navigator.onLine)throw Object.assign(Error('offline'),{code:'unavailable'});
                const copia=await ler();
                let novo;
                const retorno=await fn({get:async()=>({exists:()=>true,data:()=>copia}),set:(_,s)=>novo=s});
                if(!novo)return retorno;
                await new Promise(resolve=>setTimeout(resolve,40));
                if(await gravar(copia.revisao,novo)){
                    if(window.perderResposta){
                        window.perderResposta=false;
                        throw Object.assign(Error('timeout'),{code:'deadline-exceeded'});
                    }
                    return retorno;
                }
            }
            throw Error('Conflitos excessivos');
        }
        const maintenance=()=>false, maintenanceBusy=false,uploadBusy=false,autoUploadEnabled=false;
        const currentUid='simulado',email='teste',info=m=>window.aviso=m,resumo=()=>'', $=()=>({});
        let syncBaseline, syncRevision, syncBusy=false, syncRunToken=0, syncTimer,remote;
        ${trecho(ui,'const clone =','const button =')}
        ${trecho(ui,'function canonical(', 'function diagnosticText(')}
        ${trecho(ui,'function setBaseline(', 'async function aguardarSincronizacaoParaCorrecao')}
        setBaseline({...arbitbetCloudBridge.get(),revisao:1});
    `});
    return p;
}
async function salvar(p,nome,obs) {
    if(obs)await p.locator('#fbLista > div').filter({hasText:nome}).locator('button').click();
    else {
        await p.click('#fbNova');
        await p.selectOption('#fbCadastro [name=casaId]',casaId);
        await p.fill('#fbCadastro [name=descricao]',nome);
        await p.fill('#fbCadastro [name=valor]','999.99');
    }
    if(obs)await p.fill('#fbCadastro [name=obs]',obs);
    await p.locator('#fbCadastro button').last().click();
}
async function testar(){
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
    try{
        const [a,b]=await Promise.all([dispositivo(browser),dispositivo(browser)]);
        const inicial=await saldo(a);
        assert.match(inicial[0],/175,00/);
        const contas=await a.locator('#listaCasas').textContent();
        assert.match(contas,/130,00/);
        assert.match(contas,/45,00/);
        console.log('Backup legado e saldos',inicial);
        assert.deepEqual(erros,[]);
        const suite=await a.evaluate(()=>testarConciliacaoEmMemoria());
        assert.equal(suite.aprovados,suite.total);
        console.log('Cenários internos',suite.aprovados);
        await Promise.all([salvar(a,'Alfa'),salvar(b,'Beta')]);
        await paralelo(a,b);await paralelo(a,b);
        assert.deepEqual(await dados(a),await dados(b));
        assert.equal(nuvem.freebets.length,2);
        assert.equal(nuvem.revisao,3);
        await Promise.all([salvar(a,'Alfa','edição A'),salvar(b,'Beta','edição B')]);
        await paralelo(a,b);await paralelo(a,b);
        assert.ok(nuvem.freebets.every(f=>f.historico.length===1));
        assert.deepEqual(await dados(a),await dados(b));
        console.log('Inclusões e edições paralelas, novas tentativas por revisão',tentativas);
        const anterior=nuvem.revisao;
        await a.context().setOffline(true);
        await salvar(a,'Alfa','offline');
        await ciclo(a);
        assert.ok(!nuvem.freebets.some(f=>f.obs==='offline'));
        await salvar(b,'Beta','online');await ciclo(b);
        await a.context().setOffline(false);
        await a.waitForFunction(n=>!syncBusy && syncRevision===n,anterior+2);
        await ciclo(b);
        assert.ok(nuvem.freebets.some(f=>f.obs==='offline'),'Edição offline ausente após reconexão');
        assert.deepEqual(await dados(a),await dados(b));
        await salvar(a,'Gama');
        await a.evaluate(()=>window.perderResposta=true);
        await ciclo(a);
        const revisao=nuvem.revisao;
        await ciclo(a);await ciclo(b);
        assert.equal(nuvem.revisao,revisao);
        assert.equal(nuvem.freebets.length,3);
        assert.deepEqual(await dados(a),await dados(b));
        console.log('Reconexão e perda da confirmação após gravação sem duplicidade');
        await assert.rejects(a.evaluate(()=>{
            const s=arbitbetCloudBridge.get();
            s.freebets.push(s.freebets[0]);
            arbitbetCloudBridge.replace(s);
        }),/Confira os dados/);
        assert.deepEqual(await dados(a),await dados(b));
        const download=a.waitForEvent('download');
        await a.evaluate(()=>document.getElementById('btnExportar').click());
        const backup=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));
        const antes=await dados(a);
        await restaurar(b,legado);
        await restaurar(b,backup);
        assert.deepEqual(await dados(b),antes);
        assert.equal(antes.freebets.find(f=>f.descricao==='Alfa').historico[1].obs,'edição A');
        for(const p of [a,b]){
            assert.deepEqual(await saldo(p),inicial);
            assert.equal(await p.locator('#listaCasas').textContent(),contas);
            for(const k of Object.keys(legado)){
                assert.deepEqual((await dados(p))[k],legado[k]);
                assert.deepEqual(nuvem[k],legado[k]);
            }
        }
        console.log('Exportação, restauração, histórico e valores financeiros preservados');
        await Promise.all([salvar(a,'Alfa','versão A'),salvar(b,'Alfa','versão B')]);
        await paralelo(a,b);
        const avisos=await Promise.all([a,b].map(p=>p.evaluate(()=>window.aviso)));
        assert.equal(avisos.filter(m=>m?.includes('Edição concorrente')).length,1);
        assert.equal(nuvem.revisao,revisao+1);
        for(const [p,v] of [[a,'A'],[b,'B']]){
            assert.equal((await dados(p)).freebets.find(f=>f.descricao==='Alfa').obs,'versão '+v);
        }
        await assert.rejects(a.evaluate(()=>{
            const s=arbitbetCloudBridge.get();
            s.freebets.push(s.freebets[0]);return conciliarTresVias(s,s,s);
        }),/duplicado/);
        assert.deepEqual(erros,[]);
        console.log('Conflito preservou as duas versões locais. ID duplicado rejeitado.');
    }finally{await browser.close();}
}
testar().catch(e=>{console.error(e);process.exitCode=1;});
