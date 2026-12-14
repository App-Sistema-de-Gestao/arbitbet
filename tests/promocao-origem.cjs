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
        const resumo=()=>page.evaluate(()=>['cardPatrimonio','cardPatrimonioSub','cardLucro','listaCasas']
            .map(id=>document.getElementById(id).textContent));
        const nova=async()=>{
            await page.evaluate(()=>document.getElementById('btnAbrirEntrada').click());
            await page.selectOption('#entradaCasa','sim');
            await page.fill('#entradaMercado','Partida fictícia');
            await page.fill('#entradaStake','50');
        };
        const salvar=()=>page.locator('#formEntrada [type=submit]').click();
        await nova();
        await salvar();
        const controle=await resumo();
        const normal=await dados();
        assert.equal(normal.entradas.length,2);
        await page.evaluate(s=>window.arbitbetCloudBridge.replace(s),legado);
        await nova();
        await page.check('#promoAtiva');
        await page.fill('#promoValor','25');
        await page.fill('#promoVencimento','2026-12-13');
        await salvar();
        const promo=await dados();
        assert.deepEqual(await resumo(),controle);
        assert.equal(promo.freebets.length,1);
        const [f]=promo.freebets;
        assert.equal(f.origemId,promo.entradas[1].id);
        assert.equal(f.valor,25);
        assert.equal(f.condicao,'Se perder');
        assert.equal(f.situacao,'Prevista');
        assert.equal(f.vencimento,'2026-12-13');
        assert.deepEqual(promo.movimentacoes,[]);
        assert.equal(promo.entradas[1].stake,50);
        assert.ok(!promo.entradas[1].freebet);
        await page.evaluate(id=>{
            document.getElementById('liquidarId').value=id;
            document.getElementById('liquidarResultado').value='RED';
            document.getElementById('formLiquidar').requestSubmit();
        },f.origemId);
        const recebido=await dados();
        assert.equal(recebido.freebets[0].situacao,'Recebida');
        assert.equal(recebido.freebets[0].historico[0].situacao,'Prevista');
        assert.match(await page.textContent('#cardPatrimonio'),/950,00/);
        await nova();
        assert.ok(!await page.isChecked('#promoAtiva'));
        await page.click('#cancelarModalEntrada');
        await page.evaluate(s=>window.arbitbetCloudBridge.replace(s),legado);
        await ir('calculadoras');
        const frame=page.frameLocator('#calculadoraFrame');
        for(const i of [0,1]){
            await frame.locator('#account-'+i).fill('simulada');
            await frame.locator('#account-options-'+i+' [role=option]').first().click();
            await frame.locator('[data-k=market]').nth(i).fill('Mercado '+i);
            await frame.locator('[data-k=odd]').nth(i).fill('2');
        }
        const stakes=()=>frame.locator('[data-k=stake]').evaluateAll(els=>els.map(el=>el.value));
        const valores=await stakes();
        const usar=frame.locator('[data-k=free]').first();
        const gerar=frame.locator('[data-k=promo]').first();
        await usar.check();
        assert.ok(await gerar.isDisabled());
        await usar.uncheck();
        await gerar.check();
        assert.ok(await usar.isDisabled());
        await frame.locator('[data-promo=valor]').first().fill('35');
        await frame.locator('[data-promo=vencimento]').first().fill('2026-12-12');
        await frame.locator('[data-promo=condicao]').first().selectOption('Recebimento manual');
        assert.deepEqual(await stakes(),valores);
        await frame.locator('#register').click();
        const arb=await dados();
        assert.equal(arb.entradas.length,3,await frame.locator('#status').textContent());
        assert.equal(arb.freebets[0].origemId,arb.entradas[1].id);
        assert.equal(arb.freebets[0].automatica,false);
        assert.equal(arb.freebets[0].valor,35);
        assert.equal(arb.freebets[0].situacao,'Prevista');
        assert.deepEqual(arb.movimentacoes,[]);
        const linha={casaId:'sim',tipoAposta:'BACK',odd:2,stake:5,comissao:0,mercado:'Teste'};
        const proposta={valor:10,condicao:'Sempre',vencimento:'2026-12-10'};
        await assert.rejects(page.evaluate(rows=>arbitbetCalculadoras.registrar(rows),
            [{...linha,freebet:true,promocao:proposta},linha]),/dinheiro/);
        assert.deepEqual(await dados(),arb);
        await page.evaluate(s=>arbitbetCloudBridge.replace(s),recebido);
        await page.evaluate(rows=>arbitbetCalculadoras.registrar(rows),
            [{...linha,freebet:false,promocao:proposta},{...linha,stake:25,freebet:true,freebetId:f.id}]);
        const combinado=await dados();
        assert.equal(combinado.freebets.length,2);
        assert.equal(combinado.freebets[0].situacao,'Utilizada');
        assert.equal(combinado.freebets[1].situacao,'Prevista');
        assert.equal(combinado.freebets[1].origemId,combinado.entradas.at(-2).id);
        assert.equal(combinado.entradas.at(-1).freebetId,f.id);
        assert.match(await page.textContent('#cardPatrimonio'),/950,00/);
        assert.deepEqual(erros,[]);
        console.log('Promoção na origem, separação de créditos, vínculo e neutralidade financeira validados.');
    } finally {await browser.close();}
}
testar().catch(e=>{console.error(e);process.exitCode=1;});
