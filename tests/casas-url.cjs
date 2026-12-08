// Execute com Playwright instalado. CHROMIUM_PATH e TAILWIND_PATH são opcionais.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const baseUrl = 'http://127.0.0.1:39112/';
const casaAntiga = { id: 'antiga', nome: 'Granawin', conta: 'Titular legado', bancaInicial: 0 };
const backupAntigo = { casas: [casaAntiga], entradas: [], movimentacoes: [] };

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
            if (url.startsWith('https://example.test/')) {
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
        assert.equal((await dados()).casas.at(-1).url, undefined);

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
        assert.equal((await dados()).casas.at(-1).url, undefined);
        assert.equal(await cartao('Titular sem URL').locator('a').count(), 0);
        await campo('ordenacaoCasas').selectOption('alfabetica');
        assert.match(await page.locator('#listaCasas > div').first().textContent(), /Alfa sem URL/);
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
