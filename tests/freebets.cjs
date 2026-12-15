// Execute com Playwright instalado e Chromium disponível.
// CHROMIUM_PATH permite usar o Chromium do sistema.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const baseUrl = 'http://127.0.0.1:39111/';
const data = '2026-12-06';
const casas = [{ id: 'sim', nome: 'Casa simulada', conta: 'Teste', bancaInicial: 1000 }];
const entrada = (id, stake, odd, extra = {}) => ({
    id, stake, odd, data, casaId: 'sim', mercado: id, categoria: 'AVULSA',
    resultado: 'PENDENTE', ...extra
});

async function testar() {
    const html = await readFile(path.join(__dirname, '../index.html'), 'utf8');
    const tailwind = process.env.TAILWIND_PATH ? await readFile(process.env.TAILWIND_PATH,'utf8') : 'window.tailwind = {};';
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        // Sirva somente o HTML local e bloqueie dependências externas, inclusive Firebase.
        await context.route('**/*', route => {
            const url = route.request().url();
            if (url === baseUrl) return route.fulfill({ contentType: 'text/html', body: html });
            if (url === 'https://cdn.tailwindcss.com/') {
                return route.fulfill({ contentType: 'text/javascript', body: tailwind });
            }
            return route.abort();
        });
        const page = await context.newPage();
        const erros = [];
        page.setDefaultTimeout(5000);
        page.on('pageerror', erro => erros.push(erro.message));
        page.on('dialog', dialog => {
            if (dialog.type() === 'confirm') return dialog.accept();
            erros.push(dialog.message());
            return dialog.dismiss();
        });
        await page.clock.setFixedTime(new Date('2026-12-06T12:00:00Z'));
        await page.goto(baseUrl);
        await page.addStyleTag({ content: '.hidden,#loginOverlay{display:none!important} #graficoEvolucao{width:500px;height:190px}' });
        const legado = { casas, entradas:[entrada('origem',10,2)], movimentacoes:[] };
        const dados = () => page.evaluate(()=>window.arbitbetCloudBridge.get());
        await page.evaluate(s=>window.arbitbetCloudBridge.replace(s),legado);
        assert.equal(await page.locator('[data-nav="sec-duplogreen"] + [data-nav="sec-freebets"]').count(),2);
        await page.evaluate(()=>document.querySelector('[data-nav="sec-freebets"]').click());
        const campo = nome => page.locator('#fbCadastro [name="'+nome+'"]');
        const salvar = () => page.locator('#fbCadastro button').last().click();
        const editar = () => page.locator('#fbLista button').first().click();
        const cards = () => page.locator('#fbCards strong').allTextContents();
        const card = page.locator('#listaCasas > div').first();
        const credito = card.locator('span').filter({hasText:/^FREEBET/});
        assert.equal(await credito.textContent(),'FREEBET');
        assert.match(await credito.locator('..').textContent(),/0,00/);
        assert.equal(await card.locator('[data-casa-editar] button').textContent(),'✎ Editar');
        await page.click('#fbNova');
        await campo('casaId').selectOption('sim');
        await campo('origemId').selectOption('origem');
        await campo('descricao').fill('Promoção simulada');
        await campo('valor').fill('100');
        await campo('vencimento').fill('2026-12-07');
        await salvar();
        assert.match((await cards())[0],/100,00/);
        for (const [situacao,indice] of [['Recebida',1],['Utilizada',2],['Liquidada',4],['Liquidada',4]]) {
            await editar();
            await campo('situacao').selectOption(situacao);
            if(indice===4) await campo('resultado').fill('31.45');
            await salvar();
            assert.match((await cards())[indice],indice===4?/31,45/:/100,00/);
            const rotulo = indice===1?'FREEBET GANHA':indice===2?'FREEBET EM USO':'FREEBET';
            assert.equal(await credito.textContent(),rotulo);
            assert.match(await credito.locator('..').textContent(),indice===4?/\s0,00/:/100,00/);
            const {freebets,...financeiro} = await dados();
            assert.deepEqual(financeiro,legado);
            assert.equal(freebets.length,1);
        }
        const atual = await dados();
        assert.equal(atual.freebets[0].historico.length,4);
        assert.equal(atual.freebets[0].origemId,'origem');
        await page.reload();
        await page.addStyleTag({ content: "#loginOverlay{display:none!important}" });
        assert.deepEqual(await dados(),atual);
        const outra = {...atual.freebets[0], id:'outra', descricao:'Vencida', historico:[],
            situacao:'Recebida',resultado:null,vencimento:'2026-12-05'};
        const importar = async backup => {
            const download = page.waitForEvent('download');
            await page.locator('#arquivoImportacao').setInputFiles({
                name:'simulado.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))
            });
            await download;
        };
        await importar(legado);
        assert.deepEqual(await dados(),legado);
        await importar({...atual,freebets:[...atual.freebets,outra]});
        await page.evaluate(()=>document.querySelector('[data-nav="sec-freebets"]').click());
        assert.match((await cards())[3],/100,00/);
        if (process.env.TAILWIND_PATH) {
            for (const width of [320,360,768,1024,1366]) {
                await page.setViewportSize({width,height:800});
                const descricao = page.locator('#fbLista > div > div:first-child').first();
                assert.ok((await descricao.boundingBox()).width>=150, 'Descrição estreita em '+width);
                await editar();
                for (const seletor of ['#fbLista','#fbDialog','#fbFiltros']) {
                    assert.ok(await page.locator(seletor).evaluate(el=>el.scrollWidth<=el.clientWidth),
                        seletor+' ultrapassou a largura em '+width);
                }
                await page.click('#fbCancelar');
            }
        }
        await page.selectOption('#fbFiltros [name=ordem]','+vencimento');
        assert.match(await page.locator('#fbLista > div').first().innerText(),/Vencida/);
        await page.fill('#fbFiltros [name=de]','2026-12-06');
        assert.equal(await page.locator('#fbLista button').count(),1);
        await page.selectOption('#fbFiltros [name=situacao]','Prevista');
        assert.equal(await page.locator('#fbLista button').count(),0);
        assert.deepEqual(erros,[]);

        // Nenhum SDK é carregado. A transação opera em uma cópia fictícia em memória.
        const src = await readFile(path.join(__dirname,'../firebase-sync.js'),'utf8');
        let remoto = structuredClone({...legado,revisao:1});
        let gravacoes = 0;
        const transacao = {
            get: async () => ({exists:()=>true,data:()=>structuredClone(remoto)}),
            set: (_,novo) => { remoto=structuredClone(novo); gravacoes++; }
        };
        const modulo = src.slice(src.indexOf('let auth, db;'),src.indexOf('export function testarConciliacaoEmMemoria'))
            .replaceAll('export ','');
        const {merge,sync,desfazer} = require('node:vm').runInNewContext(modulo+
            '\nauth={currentUser:{uid:"simulado"}}; db={};'+
            '({merge:conciliarTresVias,sync:sincronizarTresVias,desfazer:desfazerAcaoConfirmada})',
            {structuredClone,doc:()=> 'simulado',runTransaction:(_,operacao)=>operacao(transacao)});
        await sync(legado,atual,1);
        assert.deepEqual(remoto.freebets,atual.freebets);
        assert.equal((await sync(atual,atual,2)).semAlteracoes,true);
        assert.equal(gravacoes,1);
        await assert.rejects(desfazer(legado,atual,1,true),/mudaram/);
        assert.equal(gravacoes,1);
        await desfazer(legado,atual,2,true);
        assert.deepEqual(remoto.freebets,[]);
        assert.deepEqual(remoto.entradas,legado.entradas);
        assert.equal(remoto.revisao,3);
        assert.equal(merge(legado,atual,{...legado,freebets:[outra]}).freebets.length,2);
        assert.throws(()=>merge(legado,atual,{...legado,freebets:[{...atual.freebets[0],resultado:10}]}),/concorrente/);
        assert.throws(()=>merge(atual,atual,legado),/ausentes/);
        console.log('Freebets, histórico, filtros, isolamento financeiro, backups e sincronização validados.');
    } finally { await browser.close(); }
}
testar().catch(e=>{console.error(e);process.exitCode=1;});
