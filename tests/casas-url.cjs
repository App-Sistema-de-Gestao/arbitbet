// Execute com Playwright instalado. CHROMIUM_PATH e TAILWIND_PATH são opcionais.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const baseUrl = 'http://127.0.0.1:39112/';
const casaAntiga = { id: 'antiga', nome: 'Granawin', conta: 'Titular legado', bancaInicial: 0 };
const backupAntigo = { casas: [casaAntiga], entradas: [], movimentacoes: [] };

// Dimensões e SHA-256 calculados a partir dos quatro PNGs originais do ZIP.
const logos = [
    ['Bingo em casa', 86, 73, 'f1e2ba54dbe1eec0af3fc37ab9eedf1063c6874e521d2e04c5fd00052394b700'],
    ['Gurubets', 330, 81, 'aaf4e1b04b121f6262b4763483d58cd8edfcea595a59122f7688ff501b2909ea'],
    ['Sorte Ganha', 218, 66, '1a67a49758b1e4e3592739a69b3c95a6ad110b2b3fbf0c87abb3b335085d3c5a'],
    ['Vemdebet', 147, 70, 'cf13751ce405bc402ee9cb6e2be5f594c16b7e60dbc7cd1f7c4d0c3dedfc5a93']
];

async function testarLogos(page, url) {
    const casas = logos.flatMap(([nome], indice) => [
        { id: `logo-${indice}-com-url`, nome, conta: `Conta ${indice} com URL`, bancaInicial: 0, url },
        { id: `logo-${indice}-sem-url`, nome, conta: `Conta ${indice} sem URL`, bancaInicial: 0, url: '' }
    ]);
    await page.evaluate(estado => window.arbitbetCloudBridge.replace(estado),
        { casas, entradas: [], movimentacoes: [] });

    for (const largura of [320, 360, 1024]) {
        await page.setViewportSize({ width: largura, height: 800 });
        for (const modo of ['cards', 'lista']) {
            await page.locator(`[data-casas-modo="${modo}"]`).evaluate(el => el.click());
            for (const [indice, [nome, larguraPng, alturaPng, hash]] of logos.entries()) {
                for (const temUrl of [true, false]) {
                    const conta = `Conta ${indice} ${temUrl ? 'com' : 'sem'} URL`;
                    const card = page.locator('#listaCasas > div').filter({ hasText: conta });
                    assert.equal(await card.getByText(nome, { exact: !temUrl }).count(), 1);
                    assert.equal(await card.locator('a').count(), Number(temUrl));
                    const marca = await card.evaluate(async el => {
                        const camada = getComputedStyle(el, '::before');
                        const url = camada.backgroundImage.match(/^url\("(data:image\/png;base64,[^"]+)"\)$/)?.[1];
                        if (!url) return null;
                        const imagem = new Image();
                        imagem.src = url;
                        await imagem.decode();
                        return {
                            dados: url.split(',')[1],
                            dimensoes: [imagem.naturalWidth, imagem.naturalHeight],
                            tamanho: camada.backgroundSize,
                            mascara: camada.maskImage,
                            opacidade: Number(camada.opacity),
                            corte: getComputedStyle(el).overflow,
                            raio: getComputedStyle(el).borderRadius
                        };
                    });
                    if (modo === 'lista') {
                        assert.equal(marca, null);
                        assert.equal(await card.evaluate(el => el.classList.contains('casa-com-logo')), false);
                    } else {
                        assert.ok(marca, nome);
                        assert.equal(createHash('sha256').update(Buffer.from(marca.dados, 'base64')).digest('hex'), hash);
                        assert.deepEqual(marca.dimensoes, [larguraPng, alturaPng]);
                        assert.equal(marca.tamanho, 'contain');
                        assert.match(marca.mascara, /linear-gradient/);
                        assert.equal(marca.opacidade, 0.2);
                        assert.equal(marca.corte, 'hidden');
                        if (process.env.TAILWIND_PATH) assert.ok(parseFloat(marca.raio) > 0);
                    }
                }
            }
        }
    }
    console.log('OK quatro PNGs originais, marcas-d’água responsivas em Cards e ausência de logos em Lista');
}

const enderecosLegados = [
    ['BETBOA', 'https://betboa.net/'],
    ['Tr4partners', 'https://tr4partners.com/'],
    ['Chute da Sorte', 'https://br-chutedasorte.win/'],
    ['1Win', 'https://1win.com/pt/betting'],
    ['Bingo em casa', 'https://www.bingoemcasa18.com/pt-BR'],
    ['Partiu Bet', 'https://partiubet.io/pt-BR'],
    ['Vemdebet', 'https://vemdebet.co/'],
    ['Gurubets', 'https://www.gurubets.live/'],
    ['Sorte Ganha', 'https://sorteganha.io/pt-BR']
];

async function testar() {
    const html = await readFile(path.join(__dirname, '../index.html'), 'utf8');
    const tailwind = process.env.TAILWIND_PATH
        ? await readFile(process.env.TAILWIND_PATH, 'utf8')
        : 'window.tailwind = {};';
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        await context.route('**/*', route => {
            const url = route.request().url();
            if (url === baseUrl) return route.fulfill({ contentType: 'text/html', body: html });
            if (url === 'https://cdn.tailwindcss.com/') {
                return route.fulfill({ contentType: 'text/javascript', body: tailwind });
            }
            if (url.startsWith('https://example.test/') || url === 'https://betboa.net/') {
                return route.fulfill({ contentType: 'text/html', body: '<title>Site simulado</title>' });
            }
            return route.abort();
        });
        await context.addInitScript(() => {
            document.addEventListener('DOMContentLoaded', () => {
                const overlay = document.getElementById('loginOverlay');
                if (overlay) overlay.style.display = 'none';
            });
        });
        const erros = [];
        async function novaPagina() {
            const pagina = await context.newPage();
            pagina.setDefaultTimeout(5000);
            pagina.on('pageerror', erro => erros.push(erro.stack));
            pagina.on('dialog', dialog => {
                if (dialog.type() === 'confirm') return dialog.accept();
                erros.push(dialog.message());
                return dialog.dismiss();
            });
            return pagina;
        }
        let page = await novaPagina();
        const campo = id => page.locator('#' + id);
        const acionar = seletor => page.locator(seletor).evaluate(el => el.click());
        const enviar = () => campo('formCasa').evaluate(form => form.requestSubmit());
        const definir = (id, valor) => campo(id).evaluate((el, value) => {
            el.value = value;
            el.dispatchEvent(new Event('input'));
        }, valor);
        const dados = () => page.evaluate(() => window.arbitbetCloudBridge.get());
        const modo = nome => acionar(`[data-casas-modo="${nome}"]`);
        const cartao = titular => page.locator('#listaCasas > div').filter({ hasText: titular });
        const abrirCasas = () => acionar('#desktopSidebar [data-nav="sec-casas"]');
        const abrirEdicao = () => cartao('Titular novo').locator('button').evaluate(el => el.click());
        const urlPersonalizada = 'https://example.test/conta?perfil=teste&origem=arbitbet';
        const urlEditada = 'http://example.test/conta-editada';

        await page.goto(baseUrl);
        await page.evaluate(backup => window.arbitbetCloudBridge.replace(backup), backupAntigo);
        await abrirCasas();
        await acionar('#btnNovaCasaSecao');
        assert.equal(await campo('casaUrl').inputValue(), '');
        await definir('casaNome', 'Granawin');
        await definir('casaConta', 'Titular novo');

        for (const invalida of ['example.test', 'https://', 'https:///example.test', 'https://exa mple.test', 'ftp://example.test', 'javascript:alert(1)']) {
            await definir('casaUrl', invalida);
            await enviar();
            assert.equal((await dados()).casas.length, 1, invalida);
            assert.equal(await campo('casaUrl').evaluate(el => el.validity.valid), false, invalida);
        }
        await definir('casaUrl', urlPersonalizada);
        await enviar();
        assert.equal((await dados()).casas.at(-1).url, urlPersonalizada);
        assert.deepEqual((await dados()).casas[0], casaAntiga);
        console.log('OK cadastro opcional e rejeição de formatos e protocolos inválidos');

        for (const largura of [1024, 360]) {
            await page.setViewportSize({ width: largura, height: 800 });
            for (const visual of ['cards', 'lista']) {
                await modo(visual);
                const novo = cartao('Titular novo');
                const link = novo.locator('a');
                assert.equal(await link.count(), 1);
                assert.equal(await link.getAttribute('href'), urlPersonalizada);
                assert.equal(await link.getAttribute('target'), '_blank');
                assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
                assert.equal(await link.locator('[aria-hidden="true"]').textContent(), '↗');
                assert.equal(await cartao('Titular legado').locator('a').count(), 0);
                assert.equal(await page.locator('#listaCasas .casa-com-logo').count(), visual === 'cards' ? 2 : 0);
                if (process.env.TAILWIND_PATH) {
                    assert.notEqual(await link.evaluate(el => getComputedStyle(el).color),
                        await cartao('Titular legado').getByText('Granawin', { exact: true }).evaluate(el => getComputedStyle(el).color));
                    if (visual === 'cards') {
                        assert.equal(await novo.evaluate(el => getComputedStyle(el, '::before').opacity), '0.2');
                    } else {
                        const pnl = novo.getByText('P&L', { exact: true });
                        const alinhamento = await pnl.evaluate(rotulo => {
                            const coluna = rotulo.parentElement;
                            const valor = rotulo.nextElementSibling;
                            return {
                                texto: getComputedStyle(rotulo).textAlign,
                                distancia: coluna.getBoundingClientRect().right - valor.getBoundingClientRect().right
                            };
                        });
                        assert.equal(alinhamento.texto, 'right');
                        assert.ok(Math.abs(alinhamento.distancia) < 1);
                    }
                }
            }
        }
        const [popup] = await Promise.all([
            page.waitForEvent('popup'),
            cartao('Titular novo').locator('a').evaluate(el => el.click())
        ]);
        await popup.waitForLoadState();
        assert.equal(popup.url(), urlPersonalizada);
        assert.equal(await popup.evaluate(() => window.opener), null);
        assert.equal(page.url(), baseUrl);
        await popup.close();
        console.log('OK Cards e Lista em dois tamanhos, marca existente, ícone e abertura protegida em nova aba');

        await campo('ordenacaoCasas').selectOption('zerado');
        await definir('buscaCasas', 'Titular novo');
        assert.equal(await page.locator('#listaCasas > div').count(), 1);
        await definir('buscaCasas', '');
        assert.equal(await page.locator('#listaCasas > div').count(), 2);

        await abrirEdicao();
        assert.equal(await campo('casaUrl').inputValue(), urlPersonalizada);
        await enviar();
        assert.equal((await dados()).casas.at(-1).url, urlPersonalizada);
        await abrirEdicao();
        await definir('casaUrl', urlEditada);
        await enviar();
        await page.reload();
        await abrirCasas();
        assert.equal(await cartao('Titular novo').locator('a').getAttribute('href'), urlEditada);
        assert.equal(await campo('ordenacaoCasas').inputValue(), 'zerado');
        assert.equal(await page.locator('[data-casas-modo="lista"]').getAttribute('aria-pressed'), 'true');
        const antesDeFechar = await dados();
        await page.close();
        page = await novaPagina();
        await page.goto(baseUrl);
        await abrirCasas();
        assert.deepEqual(await dados(), antesDeFechar);
        console.log('OK busca, filtro, modo, edição, recarga e reabertura');

        const estadoExportado = await dados();
        const [download] = await Promise.all([page.waitForEvent('download'), acionar('#btnExportar')]);
        const arquivoAtual = await readFile(await download.path());
        assert.equal(JSON.parse(arquivoAtual).casas.at(-1).url, urlEditada);

        await abrirEdicao();
        await definir('casaUrl', '');
        await enviar();
        assert.equal(await cartao('Titular novo').locator('a').count(), 0);
        await page.reload();
        await abrirCasas();
        assert.equal((await dados()).casas.at(-1).url, '');

        async function restaurar(backup) {
            await Promise.all([
                page.waitForEvent('download'),
                campo('arquivoImportacao').setInputFiles({
                    name: 'backup-simulado.json', mimeType: 'application/json', buffer: backup
                })
            ]);
        }
        await restaurar(arquivoAtual);
        await page.waitForFunction(url => window.arbitbetCloudBridge.get().casas.at(-1).url === url, urlEditada);
        assert.deepEqual(await dados(), estadoExportado);

        const backupInseguro = { ...backupAntigo, casas: [{ ...casaAntiga, url: 'javascript:alert(1)' }] };
        await restaurar(Buffer.from(JSON.stringify(backupInseguro)));
        await page.waitForFunction(() => window.arbitbetCloudBridge.get().casas.length === 1);
        assert.equal(await cartao('Titular legado').locator('a').count(), 0);

        await restaurar(Buffer.from(JSON.stringify(backupAntigo)));
        await page.waitForFunction(() => !('url' in window.arbitbetCloudBridge.get().casas[0]));
        await page.reload();
        assert.deepEqual(await dados(), backupAntigo);

        await abrirCasas();
        await acionar('#btnNovaCasaSecao');
        await definir('casaNome', 'Alfa sem URL');
        await definir('casaConta', 'Titular sem URL');
        assert.equal(await campo('casaUrl').inputValue(), '');
        await enviar();
        assert.equal((await dados()).casas.at(-1).nome, 'Alfa sem URL');
        assert.equal((await dados()).casas.at(-1).url, '');
        assert.equal(await cartao('Titular sem URL').locator('a').count(), 0);
        await campo('ordenacaoCasas').selectOption('alfabetica');
        assert.match(await page.locator('#listaCasas > div').first().textContent(), /Alfa sem URL/);
        const legadoComMarcas = {
            casas: enderecosLegados.map(([nome], indice) => ({
                id: `legado-${indice}`, nome, conta: `Conta legada ${indice}`, bancaInicial: 0
            })),
            entradas: [{
                id: 'entrada-ficticia', casaId: 'legado-0', mercado: 'Teste', data: '2026-12-06',
                stake: 10, odd: 2, resultado: 'MEIO_GREEN', retornoRecebido: 15
            }],
            movimentacoes: [{
                id: 'deposito-ficticio', casaId: 'legado-0', valor: 100, tipo: 'DEPOSITO', data: '2026-12-06'
            }]
        };
        await restaurar(Buffer.from(JSON.stringify(legadoComMarcas)));
        await page.waitForFunction(() => window.arbitbetCloudBridge.get().casas.length === 9);
        for (const visual of ['cards', 'lista']) {
            await modo(visual);
            for (const [indice, [nome, url]] of enderecosLegados.entries()) {
                const link = cartao(`Conta legada ${indice}`).getByRole('link', { name: nome });
                assert.equal(await link.getAttribute('href'), url);
                assert.equal(await link.getAttribute('target'), '_blank');
                assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
            }
        }
        assert.deepEqual(await dados(), legadoComMarcas);
        const contaBetboa = cartao('Conta legada 0');
        const [abaBetboa] = await Promise.all([
            page.waitForEvent('popup'),
            contaBetboa.getByRole('link', { name: 'BETBOA' }).evaluate(el => el.click())
        ]);
        await abaBetboa.waitForLoadState();
        assert.equal(abaBetboa.url(), 'https://betboa.net/');
        await abaBetboa.close();

        const editarBetboa = () => contaBetboa.locator('button').evaluate(el => el.click());
        await editarBetboa();
        assert.equal(await campo('casaUrl').inputValue(), 'https://betboa.net/');
        await definir('casaUrl', urlPersonalizada);
        await enviar();
        await page.reload();
        await abrirCasas();
        assert.equal(await contaBetboa.locator('a').getAttribute('href'), urlPersonalizada);

        await editarBetboa();
        assert.equal(await campo('casaUrl').inputValue(), urlPersonalizada);
        await definir('casaUrl', '');
        await enviar();
        await page.reload();
        await abrirCasas();
        assert.equal(await contaBetboa.locator('a').count(), 0);
        const semLink = await dados();
        assert.deepEqual(semLink, {
            ...legadoComMarcas,
            casas: [{ ...legadoComMarcas.casas[0], url: '' }, ...legadoComMarcas.casas.slice(1)]
        });

        const [backupRemocao] = await Promise.all([page.waitForEvent('download'), acionar('#btnExportar')]);
        await restaurar(Buffer.from(JSON.stringify(legadoComMarcas)));
        await contaBetboa.getByRole('link', { name: 'BETBOA' }).waitFor({ state: 'attached' });
        await restaurar(await readFile(await backupRemocao.path()));
        await page.waitForFunction(() => window.arbitbetCloudBridge.get().casas[0].url === '');
        assert.equal(await contaBetboa.locator('a').count(), 0);
        assert.deepEqual(await dados(), semLink);

        await acionar('#btnNovaCasaSecao');
        await definir('casaNome', '  partiu BET  ');
        assert.equal(await campo('casaUrl').inputValue(), 'https://partiubet.io/pt-BR');
        await definir('casaUrl', '');
        await definir('casaNome', 'Partiu Bet');
        await definir('casaConta', 'Nova conta sem link');
        await enviar();
        assert.equal((await dados()).casas.at(-1).url, '');
        assert.equal(await cartao('Nova conta sem link').locator('a').count(), 0);
        console.log('OK nove endereços padrão, URL personalizada, remoção em backup e dados financeiros preservados');

        await testarLogos(page, urlPersonalizada);
        assert.deepEqual(erros, []);
        console.log('OK remoção persistente, exportação, restauração atual e legada e bloqueio de link inseguro importado');
    } finally {
        await browser.close();
    }
}

testar().catch(erro => {
    console.error(erro);
    process.exitCode = 1;
});
