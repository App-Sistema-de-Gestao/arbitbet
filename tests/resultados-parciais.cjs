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
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        // Sirva somente o HTML local e bloqueie dependências externas, inclusive Firebase.
        await context.route('**/*', route => {
            const url = route.request().url();
            if (url === baseUrl) return route.fulfill({ contentType: 'text/html', body: html });
            if (url === 'https://cdn.tailwindcss.com/') {
                return route.fulfill({ contentType: 'text/javascript', body: 'window.tailwind = {};' });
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

        const carregar = entradas => page.evaluate(
            estado => window.arbitbetCloudBridge.replace(estado), { casas, entradas, movimentacoes: [] }
        );
        const dados = () => page.evaluate(() => window.arbitbetCloudBridge.get());
        const campo = id => page.locator('#' + id);
        const valor = id => campo(id).inputValue();
        const texto = async seletor => (await page.locator(seletor).textContent()).replace(/\s+/g, ' ');
        const acionar = seletor => page.locator(seletor).evaluate(el => el.click());
        const digitar = (id, novoValor) => campo(id).evaluate((el, v) => {
            el.value = v;
            el.dispatchEvent(new Event('input'));
        }, novoValor);
        const enviar = id => campo(id).evaluate(form => form.requestSubmit());

        await carregar([entrada('verde', 91.13, 2.420), entrada('vermelha', 110, 1.980)]);
        await acionar('[data-final="verde"]');
        await campo('liquidarResultado').selectOption('MEIO_GREEN');
        assert.equal(await valor('liquidarRetorno'), '155.83');
        assert.match(await texto('#liquidarPreview'), /\+R\$ 64,70/);
        await enviar('formLiquidar');

        await acionar('[data-final="vermelha"]');
        await campo('liquidarResultado').selectOption('MEIO_RED');
        assert.equal(await valor('liquidarRetorno'), '55.00');
        assert.match(await texto('#liquidarPreview'), /-R\$ 55,00/);
        await enviar('formLiquidar');
        assert.match(await texto('#cardLucro'), /\+R\$ 9,70/);
        assert.match(await texto('#totalDisponivel'), /R\$ 1\.009,70/);
        assert.match(await texto('#resumoMesCalendario'), /\+R\$ 9,70/);
        assert.match(await texto('#gridCalendario'), /\+9,70/);
        await acionar('#desktopSidebar [data-nav="sec-casas"]');
        assert.match(await texto('#sec-casas'), /R\$ 1\.009,70/);
        await acionar('#desktopSidebar [data-nav="sec-resumo"]');
        await page.waitForFunction(() => {
            const canvas = document.getElementById('graficoEvolucao');
            const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
            return pixels.some((v, i) => i % 4 === 0 && v === 0 && pixels[i + 1] === 255 && pixels[i + 2] === 128);
        });

        await acionar('#desktopSidebar [data-nav="sec-entradas"]');
        await campo('filtroResultado').selectOption('MEIO_GREEN');
        assert.equal(await page.locator('.arb-status.status-green').filter({ hasText: 'MEIO GREEN' }).count(), 1);
        assert.equal(await page.locator('[data-edit="vermelha"]').count(), 0);
        await campo('filtroResultado').selectOption('MEIO_RED');
        assert.equal(await page.locator('.arb-status.status-red').filter({ hasText: 'MEIO RED' }).count(), 1);
        await campo('filtroResultado').selectOption('TODOS');

        await acionar('[data-edit="verde"]');
        assert.equal(Number(await valor('entradaRetorno')), 155.83);
        await digitar('entradaRetorno', '150.00');
        assert.match(await texto('#previewPnlEntrada'), /\+R\$ 58,87/);
        await enviar('formEntrada');
        assert.match(await texto('#cardLucro'), /\+R\$ 3,87/);
        await acionar('[data-edit="verde"]');
        assert.equal(Number(await valor('entradaRetorno')), 150);
        await campo('entradaResultado').selectOption('PENDENTE');
        await enviar('formEntrada');
        const reaberta = (await dados()).entradas.find(e => e.id === 'verde');
        assert.equal(reaberta.resultado, 'PENDENTE');
        assert.equal(reaberta.retornoRecebido, undefined);
        assert.equal(reaberta.finalizadaEm, undefined);
        assert.match(await texto('#totalReservado'), /R\$ 91,13/);
        await acionar('[data-final="verde"]');
        await campo('liquidarResultado').selectOption('MEIO_GREEN');
        await enviar('formLiquidar');

        const exportar = page.waitForEvent('download');
        await acionar('#btnExportar');
        const exportado = JSON.parse(await readFile(await (await exportar).path(), 'utf8'));
        assert.deepEqual(exportado.entradas.map(e => [e.resultado, e.retornoRecebido]), [
            ['MEIO_GREEN', 155.83], ['MEIO_RED', 55]
        ]);
        const importar = async backup => {
            const download = page.waitForEvent('download');
            await campo('arquivoImportacao').setInputFiles({
                name: 'simulado.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup))
            });
            await download;
            await page.waitForFunction(() => document.querySelector('#feedbackTexto').textContent.includes('Backup restaurado'));
        };
        await carregar([]);
        await importar(exportado);
        assert.deepEqual((await dados()).entradas, exportado.entradas);
        assert.match(await texto('#cardLucro'), /\+R\$ 9,70/);

        const legado = entrada('antiga', 10, 2, { resultado: 'GREEN' });
        await importar({ casas, entradas: [legado], movimentacoes: [] });
        assert.deepEqual((await dados()).entradas, [legado]);
        assert.match(await texto('#cardLucro'), /\+R\$ 10,00/);

        await acionar('#btnAbrirEntrada');
        await digitar('entradaMercado', 'Nova entrada simulada');
        await digitar('entradaStake', '0.29');
        await campo('entradaResultado').selectOption('MEIO_RED');
        assert.equal(await valor('entradaRetorno'), '0.15');
        await digitar('entradaStake', '110');
        assert.equal(await valor('entradaRetorno'), '55.00');
        await digitar('entradaRetorno', '50.00');
        await digitar('entradaStake', '100');
        assert.equal(Number(await valor('entradaRetorno')), 50);
        await enviar('formEntrada');
        assert.match(await texto('#cardLucro'), /-R\$ 40,00/);

        for (const [categoria, sufixo] of [['ARBITRAGEM', ''], ['DUPLO_GREEN', 'DG']]) {
            const perna = (id, resultado, retornoRecebido, extra = {}) =>
                entrada(id, 10, 2, { categoria, arbitragemId: 'grupo', resultado, retornoRecebido, ...extra });
            const lista = '#listaArbitragens' + sufixo;
            const resumo = () => texto(lista + ' tr:first-child');
            const integral = perna('integral', 'GREEN', 20);
            const parcial = perna('parcial', 'MEIO_GREEN', 15);
            const perda = perna('perda', 'MEIO_RED', 5);
            const cashout = perna('cashout', 'CASHOUT', 12);
            await carregar([integral, perda]);
            assert.doesNotMatch(await resumo(), /Duplo Green|Triplo Green/);
            await carregar([integral, perda, parcial]);
            assert.match(await resumo(), /Duplo Green/);
            assert.doesNotMatch(await resumo(), /Triplo Green/);
            await carregar([integral, perda, parcial, cashout]);
            assert.match(await resumo(), /Duplo Green.*Triplo Green/);

            await carregar([
                perna('integral', 'GREEN', 20),
                perna('adiantado', 'GREEN_PA', 20),
                perna('parcial', 'PENDENTE', undefined, { tipoAposta: 'LAY', odd: 3, comissao: 0.1 }),
                perna('perda', 'MEIO_RED', 5),
                perna('cashout', 'CASHOUT', 12)
            ]);
            const secao = sufixo ? 'sec-duplogreen' : 'sec-arbitragens';
            await acionar(`#desktopSidebar [data-nav="${secao}"]`);
            assert.match(await texto(lista + ' tr:first-child'), /Duplo Green.*Triplo Green/);
            assert.doesNotMatch(await texto(lista + ' tr:first-child'), /Quádruplo Green/);
            await acionar('#toggleArbitragem' + sufixo);
            await acionar(lista + ' button[aria-label="Finalizar"]');
            await campo('liquidarResultado').selectOption('MEIO_RED');
            assert.equal(await valor('liquidarRetorno'), '10.00');
            await campo('liquidarResultado').selectOption('MEIO_GREEN');
            assert.equal(await valor('liquidarRetorno'), '24.50');
            await enviar('formLiquidar');
            assert.match(await texto(lista + ' tr:first-child'), /Quádruplo Green/);
            assert.doesNotMatch(await texto(lista + ' tr:first-child'), /Quíntuplo Green/);
            await campo('filtroResultadoArbitragem' + sufixo).selectOption('MEIO_GREEN');
            assert.equal(await page.locator(lista + ' .status-green').filter({ hasText: 'MEIO GREEN' }).count(), 1);
            assert.doesNotMatch(await texto(lista), /MEIO RED/);
            await acionar(lista + ' button[aria-label="Editar liquidação"]');
            assert.equal(Number(await valor('liquidarRetorno')), 24.5);
            await digitar('liquidarRetorno', '0');
            await enviar('formLiquidar');
            assert.match(await texto(lista + ' tr:first-child'), /Duplo Green.*Triplo Green/);
            assert.doesNotMatch(await texto(lista + ' tr:first-child'), /Quádruplo Green/);
        }

        assert.equal(await campo('cardPatrimonioAjustes').getAttribute('hidden'), '');

        // Reproduz a diferença do painel com dois ajustes simulados.
        const baseMov = { casaId: 'sim', data };
        await page.evaluate(estado => window.arbitbetCloudBridge.replace(estado), {
            casas: [{ ...casas[0], bancaInicial: 0 }],
            entradas: [entrada('resultado-simulado', 100, 20, { resultado: 'GREEN', retornoRecebido: 1959.65 })],
            movimentacoes: [
                { ...baseMov, id: 'dep-sim', tipo: 'DEPOSITO', valor: 9760 },
                { ...baseMov, id: 'saq-sim', tipo: 'SAQUE', valor: 8760 },
                { ...baseMov, id: 'ajuste-1', tipo: 'RODADAS_GRATIS', valor: 0.47, obs: 'Ajuste de conciliação' },
                { ...baseMov, id: 'ajuste-2', tipo: 'RODADAS_GRATIS', valor: 1.50, obs: 'Ajuste de conciliação de saldo' }
            ]
        });
        await acionar('#desktopSidebar [data-nav="sec-resumo"]');
        await acionar('[data-painel-periodo="tudo"]');
        await acionar('[data-painel-modalidade="todas"]');
        assert.match(await texto('#cardPatrimonio'), /R\$ 2\.861,62/);
        assert.match(await texto('#cardLucro'), /R\$ 1\.859,65/);
        assert.match(await texto('#totalDisponivel'), /R\$ 2\.861,62/);
        assert.equal(await texto('#cardPatrimonioAjustes'), 'Ajustes de conciliação: +R$ 1,97');
        assert.equal(await campo('cardPatrimonioAjustes').getAttribute('hidden'), null);
        await acionar('#btnDeposito');
        assert.equal(await texto('#tituloMov'), 'Registrar depósito');
        assert.equal(await texto('#salvarMov'), 'Confirmar depósito');
        await digitar('movValor', '75');
        await acionar('#fecharMov');
        await acionar('#btnSaque');
        assert.equal(await texto('#tituloMov'), 'Registrar saque');
        assert.equal(await texto('#salvarMov'), 'Confirmar saque');
        assert.equal(await valor('movValor'), '');
        assert.equal(await campo('movTipo').count(), 0);
        await digitar('movValor', '1000');
        await enviar('formMov');
        assert.equal((await dados()).movimentacoes.at(-1).tipo, 'SAQUE');
        assert.match(await texto('#totalDepositos'), /R\$ 9\.760,00/);
        assert.match(await texto('#totalSaques'), /R\$ 9\.760,00/);
        assert.match(await texto('#cardPatrimonio'), /R\$ 1\.861,62/);
        assert.match(await texto('#totalDisponivel'), /R\$ 1\.861,62/);
        assert.match(await texto('#cardLucro'), /R\$ 1\.859,65/);
        await page.clock.setFixedTime(new Date('2026-12-06T12:00:01Z'));
        await acionar('#btnDeposito');
        await digitar('movValor', '12');
        await enviar('formMov');
        assert.equal((await dados()).movimentacoes.at(-1).tipo, 'DEPOSITO');
        assert.match(await texto('#totalDepositos'), /R\$ 9\.772,00/);
        assert.match(await texto('#totalSaques'), /R\$ 9\.760,00/);
        const antesDaRetirada = await dados();
        await page.evaluate(() => {
            // A interface é exercitada com uma cópia local e sem Firebase.
            window.arbitbetCorrigirMovimentacao = (movimento, valor) => {
                if (valor !== null) throw Error('Ajustes devem permitir somente exclusão.');
                const estado = window.arbitbetCloudBridge.get();
                estado.movimentacoes = estado.movimentacoes.filter(item => item.id !== movimento.id);
                window.arbitbetCloudBridge.replace(estado, 'acao');
            };
            window.arbitbetDesfazerAcao = (anterior, esperado) => {
                const ponte = window.arbitbetCloudBridge;
                if (JSON.stringify(ponte.get()) !== JSON.stringify(esperado)) throw Error('Estado alterado.');
                ponte.replace(anterior, 'desfazer');
            };
        });
        const linhasAjuste = page.locator('#historicoMov tr').filter({ hasText: 'Ajuste de conciliação' });
        assert.equal(await linhasAjuste.count(), 2);
        assert.equal(await linhasAjuste.locator('button', { hasText: 'Editar' }).count(), 0);
        for (const valor of ['R$ 0,47', 'R$ 1,50']) {
            await linhasAjuste.filter({ hasText: valor }).locator('button', { hasText: 'Excluir' })
                .evaluate(el => el.click());
            await linhasAjuste.filter({ hasText: valor }).waitFor({ state: 'detached' });
        }
        assert.deepEqual(await dados(), {
            ...antesDaRetirada,
            movimentacoes: antesDaRetirada.movimentacoes.filter(m => !['ajuste-1', 'ajuste-2'].includes(m.id))
        });
        assert.equal(await campo('cardPatrimonioAjustes').getAttribute('hidden'), '');
        assert.match(await texto('#cardLucro'), /R\$ 1\.859,65/);

        assert.equal(await campo('btnDesfazer').isEnabled(), true);
        assert.equal((await texto('#btnDesfazer')).trim(), '');
        await acionar('#btnDesfazer');
        await page.waitForFunction(() => window.arbitbetCloudBridge.get().movimentacoes.some(m => m.id === 'ajuste-2'));
        assert.equal(await texto('#cardPatrimonioAjustes'), 'Ajustes de conciliação: +R$ 1,50');
        await acionar('#btnDesfazer');
        await page.waitForFunction(() => window.arbitbetCloudBridge.get().movimentacoes.some(m => m.id === 'ajuste-1'));
        assert.deepEqual(await dados(), antesDaRetirada);
        assert.equal(await texto('#cardPatrimonioAjustes'), 'Ajustes de conciliação: +R$ 1,97');
        assert.match(await texto('#cardLucro'), /R\$ 1\.859,65/);

        await page.evaluate(estado => window.arbitbetCloudBridge.replace({
            ...estado, movimentacoes: estado.movimentacoes.slice(1)
        }), antesDaRetirada);
        assert.equal(await campo('btnDesfazer').isDisabled(), true);

        console.log('Ações de depósito e saque e conciliação simulada de R$ 1,97 validadas.');

        assert.deepEqual(erros, []);
        console.log('Resultados parciais, agregados, filtros, edição, reabertura e backups validados.');
    } finally {
        await browser.close();
    }
}

testar().catch(erro => {
    console.error(erro);
    process.exitCode = 1;
});
