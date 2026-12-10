const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = readFileSync(path.join(__dirname, '../firebase-ui.js'), 'utf8');
const trecho = (inicio, fim) => source.slice(source.indexOf(inicio), source.indexOf(fim));
const saque = { id: 'saque-simulado', casaId: 'partiu', tipo: 'SAQUE', valor: 100 };
const antes = { casas: [{ id: 'partiu' }], entradas: [], movimentacoes: [] };
const depois = { ...antes, movimentacoes: [saque] };

function simular(remoto) {
    let local = depois;
    const backups = [];
    const operacoes = vm.runInNewContext(
        trecho('async function aguardarSincronizacaoParaCorrecao(', 'function startSafeSync(') +
        trecho('function canonical(', 'function diagnosticText(') +
        '\n({ corrigir: aguardarSincronizacaoParaCorrecao, temUmaMovimentacaoPendente })',
        {
            currentUid: 'conta-simulada', authEpoch: 1, maintenance: () => false,
            maintenanceBusy: false, uploadBusy: false, autoUploadEnabled: false,
            syncBusy: false, syncBaseline: null, remote: null,
            valid: e => [e.casas, e.entradas, e.movimentacoes].every(Array.isArray),
            consultarNuvem: async ({ somenteServidor }) => {
                assert.equal(somenteServidor, true);
                return { ...remoto, existe: true, revisao: 12 };
            },
            window: { arbitbetCloudBridge: { get: () => local, replace: novo => { local = novo; } } },
            startSafeSync: cloud => assert.deepEqual(cloud.movimentacoes, local.movimentacoes),
            downloadJson: (estado, nome) => backups.push({ estado, nome }),
            $: () => ({}), resumo: () => ''
        }
    );
    return { ...operacoes, dados: () => local, backups };
}

async function testar() {
    const reversao = { anterior: antes, esperado: depois, origem: 'desfazer', backup: 'arbitbet-antes-desfazer' };
    const apenasLocal = simular(antes);
    assert.equal(apenasLocal.temUmaMovimentacaoPendente(depois, antes), true);
    assert.equal(await apenasLocal.corrigir(reversao), true);
    assert.deepEqual(apenasLocal.dados(), antes);
    assert.deepEqual(apenasLocal.backups[0].estado, depois);

    const jaSincronizado = simular(depois);
    assert.equal(await jaSincronizado.corrigir(reversao), false);
    assert.deepEqual(jaSincronizado.dados(), depois);

    const outroLancamento = { ...antes, movimentacoes: [{ ...saque, id: 'movimento-remoto' }] };
    const divergente = simular(outroLancamento);
    assert.equal(divergente.temUmaMovimentacaoPendente(depois, outroLancamento), false);
    await assert.rejects(divergente.corrigir(reversao), /outras diferenças/);
    assert.deepEqual(divergente.dados(), depois);
    assert.equal(divergente.backups.length, 0);
}

testar().then(() => console.log('Saque apenas local, saque sincronizado e divergência remota validados.')).catch(erro => {
    console.error(erro);
    process.exitCode = 1;
});
