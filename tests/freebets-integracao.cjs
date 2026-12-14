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
    const calc = await readFile(path.join(__dirname,"../calculadoras.html"),"utf8");
    const tailwind = process.env.TAILWIND_PATH ? await readFile(process.env.TAILWIND_PATH,'utf8') : 'window.tailwind = {};';
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        // Sirva somente o HTML local e bloqueie dependências externas, inclusive Firebase.
        await context.route('**/*', route => {
            const url = route.request().url();
            if (url === baseUrl) return route.fulfill({ contentType: 'text/html', body: html });
            if(url===baseUrl+"calculadoras.html")return route.fulfill({contentType:"text/html",body:calc});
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
        const ir = id=>page.evaluate(id=>document.querySelector('[data-nav="sec-'+id+'"]').click(),id);
        await ir('freebets');
        const campo = nome=>page.locator('#fbCadastro [name="'+nome+'"]');
        await page.click('#fbNova');
        await campo('casaId').selectOption('sim');
        await campo('descricao').fill('Bônus');
        await campo('valor').fill('100');
        await campo('origemId').selectOption('origem');
        await campo('automatica').selectOption('sim');
        await campo('vencimento').fill('2026-12-07');
        await page.locator('#fbCadastro button').last().click();
        const fb=async()=> (await dados()).freebets[0];
        assert.equal((await fb()).situacao,'Prevista');
        const liquidar=(id,r)=>page.evaluate(([id,r])=>{
            document.getElementById('liquidarId').value=id;
            document.getElementById('liquidarResultado').value=r;
            document.getElementById('liquidarRetorno').value='';
            document.getElementById('formLiquidar').dispatchEvent(new Event('submit',{cancelable:true}));
        },[id,r]);
        await liquidar('origem','GREEN');
        assert.equal((await fb()).situacao,'Não concedida');
        await liquidar('origem','RED');
        assert.equal((await fb()).situacao,'Recebida');
        assert.match(await page.textContent('#fbAlertas'),/Bônus/);
        assert.match(await page.textContent('#cardPatrimonio'),/990,00/);
        const antes=await dados();
        await ir('calculadoras');
        const frame=page.frameLocator('#calculadoraFrame');
        for(const i of [0,1]){
            await frame.locator('#account-'+i).fill('simulada');
            await frame.locator('#account-options-'+i+' [role=option]').first().click();
            await frame.locator('[data-k=market]').nth(i).fill('Cobertura '+i);
            await frame.locator('[data-k=odd]').nth(i).fill(i?'2':'3');
        }
        await frame.locator('[data-k=free]').first().check();
        await frame.locator('.fb-select').first().selectOption((await fb()).id);
        await frame.locator('#register').click();
        assert.deepEqual(erros,[]);
        assert.equal((await fb()).situacao,'Utilizada',await frame.locator('#status').textContent());
        const [,credito,cobertura]=(await dados()).entradas;
        assert.equal(credito.stake,100);
        assert.equal(cobertura.stake,100);
        assert.equal(credito.freebetId,(await fb()).id);
        await assert.rejects(page.evaluate(rows=>window.arbitbetCalculadoras.registrar(rows),[credito,cobertura]),/disponibilidade/);
        const uso=await dados();
        const src=await readFile(path.join(__dirname,'../firebase-sync.js'),'utf8');
        const trecho=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
        const merge=require('node:vm').runInNewContext(
            trecho('function validarEstado','// Somente após')+
            trecho('const canonical=', 'export async function excluirEntradaConfirmada').replace('export function','function')+
            '\nconciliarTresVias',{structuredClone});
        // Outro dispositivo corrigiu a origem antes de receber a promoção automática.
        const semPromocao=structuredClone(antes);
        delete semPromocao.freebets;
        const corrigida=structuredClone(semPromocao);
        corrigida.entradas[0].resultado='GREEN';
        assert.throws(()=>merge(semPromocao,antes,corrigida),/promoção/i);
        assert.throws(()=>merge(semPromocao,corrigida,antes),/promoção/i);
        const concorrente=structuredClone(uso);
        concorrente.entradas[1].id='outro-uso';
        concorrente.freebets[0].usoId='outro-uso';
        assert.throws(()=>merge(antes,uso,concorrente),/concorrente/);
        assert.equal(merge(antes,uso,uso).entradas.length,3);
        await liquidar(credito.id,'GREEN');
        assert.equal((await fb()).resultado,null);
        await liquidar(cobertura.id,'RED');
        assert.equal((await fb()).resultado,100);
        assert.match(await page.textContent('#cardPatrimonio'),/1\.090,00/);
        await liquidar(cobertura.id,'RED');
        assert.equal((await fb()).resultado,100);
        await ir('freebets');
        assert.match(await page.textContent('#fbLista'),/Conversão líquida · 100%/);
        assert.deepEqual((await dados()).movimentacoes,[]);
        const gravado=await dados();
        const clienteAntigo=structuredClone(gravado);
        clienteAntigo.entradas[2].resultado='GREEN';
        assert.throws(()=>merge(gravado,clienteAntigo,gravado),/liquidação/i);
        await liquidar(credito.id,'RED');
        assert.equal((await fb()).resultado,-100);
        await liquidar(cobertura.id,'GREEN');
        assert.equal((await fb()).resultado,100);
        assert.match(await page.textContent('#cardPatrimonio'),/1\.090,00/);
        await page.evaluate(s=>window.arbitbetCloudBridge.replace(s),gravado);
        await page.evaluate(id=>{
            document.getElementById('entradaEditId').value=id;
            document.getElementById('entradaCasa').value='sim';
            document.getElementById('entradaMercado').value='Cobertura 1';
            document.getElementById('entradaStake').value='100';
            document.getElementById('entradaOdd').value='2';
            document.getElementById('entradaData').value='2026-12-06';
            document.getElementById('entradaResultado').value='PENDENTE';
            document.getElementById('formEntrada').dispatchEvent(new Event('submit',{cancelable:true}));
        },cobertura.id);
        assert.equal((await fb()).situacao,'Utilizada');
        assert.equal((await fb()).resultado,null);
        await liquidar(cobertura.id,'RED');
        assert.equal((await fb()).resultado,100);
        const alterado=await dados();
        alterado.freebets[0].resultado=500;
        await assert.rejects(page.evaluate(s=>window.arbitbetCloudBridge.replace(s),alterado),/inconsistente/);
        await page.evaluate(s=>window.arbitbetCloudBridge.replace(s),antes);
        await page.clock.setFixedTime(new Date('2026-12-08T12:00:00Z'));
        assert.deepEqual(await page.evaluate(()=>window.arbitbetCalculadoras.disponiveis('sim')),[]);
        assert.deepEqual(erros,[]);
        console.log('Concessão, vencimento, calculadora, uso único e conversão validados.');
    }finally{await browser.close();}
}
testar().catch(e=>{console.error(e);process.exitCode=1;});
