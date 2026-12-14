// A Vercel serve public/ em ambos os ambientes. Prévia sempre isolada.
const fs = require('node:fs');
fs.mkdirSync('public',{recursive:true});
for(const nome of ['calculadoras.html','icon-192.png','icon-512.png','manifest.webmanifest']) fs.copyFileSync(nome,'public/'+nome);
const revisao = 'preparacao/bets365-neudson-revisao.json';
const exclusivos = ['firebase-ui.js','firebase-sync.js','sw.js'];
if (process.env.VERCEL_ENV === 'production') {
    fs.mkdirSync('public/preparacao',{recursive:true});
    fs.copyFileSync(revisao,'public/'+revisao);
    for (const nome of ['index.html',...exclusivos]) {
        fs.copyFileSync(nome,'public/'+nome);
    }
    process.exit(0);
}

// Uma prévia pode reutilizar a pasta de saída da produção.
for (const nome of [...exclusivos, revisao, 'index.html']) {
    fs.rmSync('public/'+nome,{force:true});
}
const hoje = new Date();
const data = dias => new Date(+hoje + dias*86400000).toISOString().slice(0,10);
const casas = ['Ana','Bruno'].map((conta,i)=>({id:'demo'+i,nome:'Casa Teste '+(i+1),conta,bancaInicial:500}));
const freebets = ['Prevista','Recebida','Utilizada','Liquidada','Expirada','Não concedida'].map((situacao,i)=>({
    id:'teste-'+i, casaId:casas[i%2].id, descricao:'Promoção simulada '+(i+1),
    valor:10*(i+1), condicao:'Sempre', origemId:'', registro:data(-7),
    recebimento:[0,5].includes(i)?'':data(-5), vencimento:data(i===4?-1:7+i),
    situacao, resultado:i===3?28.50:null, obs:'Exemplo fictício', historico:[], alteradoEm:hoje.toISOString()
}));
const entradas=casas.map((c,i)=>({id:'origem-'+i,casaId:c.id,mercado:'Operação fictícia '+(i+1),
    categoria:'AVULSA',stake:10,odd:2,resultado:'PENDENTE',data:data(0)}));
Object.assign(freebets[0],{automatica:true,origemId:entradas[0].id,condicao:'Se perder'});
freebets[1].vencimento=data(2);
const base = {casas,entradas,movimentacoes:[],freebets};
// Cenários interativos exclusivos da prévia. Nenhuma ação de salvar é disparada.
const demo = `<div class="my-4 bg-voidbg border border-darkborder rounded-xl p-4">
    <strong class="text-amber-300">Homologação · Dados fictícios</strong>
    <p class="mt-2 text-slate-300">Compare uma aposta em dinheiro que pode gerar um crédito com o uso de uma freebet já recebida. As alterações ficam neste navegador.</p>
    <div class="flex flex-wrap gap-2 mt-3">
        <button id="demoEntrada" class="rounded-xl border border-cyan-800 px-3 py-2 text-cyan-300">Ver entrada de R$ 50</button>
        <button id="demoComparar" class="rounded-xl border border-purple-800 px-3 py-2 text-purple-300">Comparar na calculadora</button>
    </div>
</div>`;
const exemplos = `<script>
document.getElementById('demoEntrada').onclick=()=>{
    const el=id=>document.getElementById(id);
    el('btnAbrirEntrada').click();
    el('tituloEntrada').textContent='Nova entrada · Simulação';
    el('entradaCasa').value='demo0';
    el('entradaMercado').value='Partida fictícia · Vitória da equipe A';
    el('entradaOdd').value='2.00';
    el('entradaStake').value='50.00';
    el('entradaStake').dispatchEvent(new Event('input'));
    el('promoAtiva').click();
    el('promoValor').value='25.00';
    el('promoVencimento').value='${data(7)}';
    el('promoAtiva').scrollIntoView({block:'center'});
};
document.getElementById('demoComparar').onclick=()=>{
    const frame=document.getElementById('calculadoraFrame');
    if(frame.contentWindow?.exemploPromocao)frame.contentWindow.exemploPromocao();
    else frame.addEventListener('load',()=>frame.contentWindow.exemploPromocao(),{once:true});
    document.querySelector('[data-nav="sec-calculadoras"]').click();
};
</script>`;
const exemploCalc = `<script>
window.exemploPromocao=()=>{
    const credito=appBridge().disponiveis('demo1').find(f=>f.id==='teste-1');
    rows=[
        {...fresh(0),name:'Casa Teste 1 / Ana',accountId:'demo0',market:'Equipe A',odd:'2.00',
         promo:true,promocao:{valor:'25.00',condicao:'Se perder',vencimento:'${data(7)}'}},
        {...fresh(1),name:'Casa Teste 2 / Bruno',accountId:'demo1',market:'Equipe B',odd:'3.00',
         free:true,freebetId:credito?.id||'',fixed:true,stake:'20.00'}
    ];
    $('count').value='2';
    totalFixed=false;
    build();
    document.querySelector('h1').textContent='Homologação · Gerar ou usar freebet';
};
</script>`;
fs.writeFileSync('public/calculadoras.html',fs.readFileSync('calculadoras.html','utf8').replace('</html>',exemploCalc+'</html>'));
const html = fs.readFileSync('index.html','utf8')
    .replace(/const dadosIniciais =[\s\S]*?let estado = carregarEstado\(\);/,
        'const dadosIniciais = '+JSON.stringify(base)+';\nlet estado = carregarEstado();')
    .replaceAll('arbitbet_terminal_v3_conferencia','freebets_preview_v1')
    .replace(/^.*serviceWorker.*\n/m,'')
    .replace('<script type="module" src="./firebase-ui.js"></script>','')
    .replace('</head>',`<meta http-equiv="Content-Security-Policy" content="connect-src 'none'; form-action 'none'; worker-src 'none'">
        <style>#loginOverlay,#btnSair,#btnImportar{display:none!important}</style></head>`)
    .replace('<div id="fbCards"',demo+'<div id="fbCards"')
    .replace('</body>',exemplos+'</body>')
    .replace('let estado = carregarEstado();',`
        if (!localStorage.getItem(STORAGE_KEY)) localStorage.setItem(STORAGE_KEY, JSON.stringify(dadosIniciais));
        if (!location.hash) location.hash='sec-freebets';
        let estado = carregarEstado();`);
if (/firebase-ui|firebase-sync|arbitbet_terminal_v3|serviceWorker/.test(html) || !html.includes('teste-5')) throw Error('Prévia não isolada');
fs.writeFileSync('public/index.html',html);
