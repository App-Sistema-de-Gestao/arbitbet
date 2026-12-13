// A Vercel serve public/ em ambos os ambientes. Prévia sempre isolada.
const fs = require('node:fs');
fs.mkdirSync('public',{recursive:true});
for(const nome of ['calculadoras.html','icon-192.png','icon-512.png','manifest.webmanifest']) fs.copyFileSync(nome,'public/'+nome);
if (process.env.VERCEL_ENV === 'production') {
    fs.mkdirSync('public/preparacao',{recursive:true});
    const revisao = 'preparacao/bets365-neudson-revisao.json';
    fs.copyFileSync(revisao,'public/'+revisao);
    for (const nome of ['index.html','firebase-ui.js','firebase-sync.js','sw.js']) {
        fs.copyFileSync(nome,'public/'+nome);
    }
    process.exit(0);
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
const html = fs.readFileSync('index.html','utf8')
    .replace(/const dadosIniciais =[\s\S]*?let estado = carregarEstado\(\);/,
        'const dadosIniciais = '+JSON.stringify(base)+';\nlet estado = carregarEstado();')
    .replaceAll('arbitbet_terminal_v3_conferencia','freebets_preview_v1')
    .replace(/^.*serviceWorker.*\n/m,'')
    .replace('<script type="module" src="./firebase-ui.js"></script>','')
    .replace('</head>',`<meta http-equiv="Content-Security-Policy" content="connect-src 'none'; form-action 'none'; worker-src 'none'">
        <style>#loginOverlay,#btnSair,#btnImportar{display:none!important}</style></head>`)
    .replace('<div id="fbCards"', '<p class="text-amber-300 mt-3">Homologação · Dados fictícios · Alterações salvas apenas neste navegador</p><div id="fbCards"')
    .replace('let estado = carregarEstado();',`
        if (!localStorage.getItem(STORAGE_KEY)) localStorage.setItem(STORAGE_KEY, JSON.stringify(dadosIniciais));
        if (!location.hash) location.hash='sec-freebets';
        let estado = carregarEstado();`);
if (/firebase-ui|firebase-sync|arbitbet_terminal_v3|serviceWorker/.test(html) || !html.includes('teste-5')) throw Error('Prévia não isolada');
fs.writeFileSync('public/index.html',html);
