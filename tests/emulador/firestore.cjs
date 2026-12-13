// Execute exclusivamente com o emulador local demo-freebets em 127.0.0.1:8989.
// Dependências de teste: firebase@11.10.0, @firebase/rules-unit-testing@4, esbuild e playwright.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {chromium} = require('playwright');
const {initializeTestEnvironment,assertFails} = require('@firebase/rules-unit-testing');
const {doc,getDocFromServer,setDoc,updateDoc,setLogLevel} = require('firebase/firestore');
const read = name=>fs.readFileSync(path.resolve(__dirname,'../..',name),'utf8');
const host='127.0.0.1',port=8989,projectId='demo-freebets';
const uid='teste-'+crypto.randomUUID();
const base={casas:[{id:'c',nome:'Simulação',conta:'A',bancaInicial:100}],entradas:[],movimentacoes:[],revisao:1,versaoEsquema:1};
const url='http://127.0.0.1:8989/teste/';
const rules=read('FIREBASE_INTEGRACAO_TESTES.md').match(/rules_version[\s\S]*?\n\}/)[0];
const erros=[];
function bundle(){
    // Substitui só a configuração e a identidade. O SDK e as transações são reais.
    const sync=read('firebase-sync.js').replace(/^[\s\S]*?export async function entrar/, `
        import {initializeApp} from 'firebase/app';
        import {getFirestore,connectFirestoreEmulator,doc,getDoc,getDocFromServer,runTransaction} from 'firebase/firestore';
        let auth,db;
        const pathFor=uid=>doc(db,'users',uid,'state','current');
        export function configurarFirebase(){
            auth={currentUser:{uid:'${uid}',email:'teste@example.invalid'}};
            db=getFirestore(initializeApp({projectId:'${projectId}'}));
            connectFirestoreEmulator(db,'${host}',${port},{mockUserToken:{sub:'${uid}'}});
        }
        export function observarUsuario(fn){fn(auth.currentUser)}
        export async function entrar`);
    const ui=read('firebase-ui.js').replace(/const config = \{[\s\S]*?\};/,'const config={};');
    assert.ok(!ui.includes('arbitbet-v2.firebaseapp.com'));
    const build=require('esbuild').buildSync;
    const js=build({stdin:{contents:sync.replaceAll('export ','').replaceAll('canonical','canonicalSync')+'\n'+ui.replace(/^import .*$/m,'')+'\nwindow.revisaoTeste=()=>!syncBusy&&syncRevision;',
        resolveDir:path.dirname(require.resolve('firebase/app'))},bundle:true,write:false,platform:'browser'}).outputFiles[0].text;
    return js;
}
async function run(){
    setLogLevel('silent');
    const env=await initializeTestEnvironment({projectId,firestore:{host,port,rules}});
    const local=fs.mkdtempSync(path.join(os.tmpdir(),'arbitbet-emulador-'));
    let ctx;
    try{
        const ref=client=>doc(client.firestore(),'users',uid,'state','current');
        const alvo=ref(env.authenticatedContext(uid));
        const estado=async()=> (await getDocFromServer(alvo)).data();
        await setDoc(alvo,base);
        assert.deepEqual(await estado(),base);
        for(const client of [env.unauthenticatedContext(),env.authenticatedContext('outro')]){
            const r=ref(client);
            await assertFails(getDocFromServer(r));
            await assertFails(updateDoc(r,{revisao:100}));
        }
        assert.deepEqual(await estado(),base);
        console.log('Regras: titular autorizado, anônimo e terceiro bloqueados na leitura e escrita');
        const js=bundle();
        async function abrir(bloqueado=false,perfil=local){
            ctx=await chromium.launchPersistentContext(perfil,{executablePath:process.env.CHROMIUM_PATH,serviceWorkers:'block'});
            await ctx.route(u=>!(u.origin==='http://127.0.0.1:8989' && (u.pathname.startsWith('/google.firestore.') || u.pathname.startsWith('/v1/'))),r=>{
                const u=r.request().url();
                if(u===url)return r.fulfill({body:read('index.html'),contentType:'text/html'});
                if(u===url+'firebase-ui.js')return r.fulfill({body:js,contentType:'text/javascript'});
                if(u==='https://cdn.tailwindcss.com/')return r.fulfill({body:'window.tailwind={}',contentType:'text/javascript'});
                return r.abort();
            });
            const p=await ctx.newPage();
            p.on('pageerror',e=>erros.push(e.message));
            p.setDefaultTimeout(7000);
            await p.goto(url+'#sec-freebets');
            if(bloqueado){
                await p.waitForFunction(()=>document.getElementById('loginErro').textContent.includes('Dados locais diferentes'));
                return p;
            }
            try{await p.waitForFunction(()=>document.getElementById('loginOverlay').style.display==='none');}
            catch(e){console.log(erros,p.url(),(await p.locator('body').textContent()).slice(0,150),await p.evaluate(()=>document.getElementById('loginErro')?.textContent));throw e;}
            return p;
        }
        let p=await abrir();
        await ctx.setOffline(true);
        await p.click('#fbNova');
        await p.selectOption('#fbCadastro [name=casaId]','c');
        await p.fill('#fbCadastro [name=descricao]','Offline');
        await p.fill('#fbCadastro [name=valor]','99');
        await p.locator('#fbCadastro button').last().click();
        const dados=()=>p.evaluate(()=>window.arbitbetCloudBridge.get());
        const salvo=await dados();
        assert.equal(salvo.freebets.length,1);
        await ctx.close();
        assert.deepEqual(await estado(),base);
        console.log('Navegador fechado offline, servidor intacto');
        p=await abrir();
        assert.deepEqual(await dados(),salvo);
        assert.deepEqual((await estado()).freebets,salvo.freebets);
        assert.equal((await estado()).revisao,2);
        await ctx.close();
        p=await abrir();
        assert.deepEqual(await dados(),salvo);
        assert.equal((await estado()).revisao,2);
        console.log('Reabertura e segunda inicialização sem duplicidade');
        async function editarOffline(obs){
            await ctx.setOffline(true);
            await p.locator('#fbLista button').first().click();
            await p.fill('#fbCadastro [name=obs]',obs);
            await p.locator('#fbCadastro button').last().click();
            await ctx.close();
        }
        await editarOffline('edição local');
        const outra={...salvo.freebets[0],id:'outra',descricao:'Remota'};
        await updateDoc(alvo,{freebets:[...salvo.freebets,outra],revisao:3});
        p=await abrir();
        const atualizado=await estado();
        assert.equal(atualizado.revisao,4);
        assert.deepEqual(atualizado.freebets,(await dados()).freebets);
        const {historico,...original}=salvo.freebets[0];
        assert.deepEqual(atualizado.freebets[0].historico,[original]);
        assert.deepEqual(atualizado.freebets[1],outra);
        assert.deepEqual(atualizado.casas,base.casas);
        console.log('Edição offline com inclusão remota e histórico preservados');
        await editarOffline('versão local');
        const versao={...atualizado.freebets[0],obs:'versão remota'};
        await updateDoc(alvo,{freebets:[versao,outra],revisao:5});
        p=await abrir(true);
        assert.equal((await dados()).freebets[0].obs,'versão local');
        assert.equal((await estado()).freebets[0].obs,'versão remota');
        assert.equal((await estado()).revisao,5);
        console.log('Conflito após reinício bloqueado, ambas as versões preservadas');
        await ctx.close();
        await updateDoc(alvo,{freebets:atualizado.freebets,revisao:6,movimentacoes:[
            {id:'d',tipo:'DEPOSITO',casaId:'c',valor:5,data:'2026-12-01'}]});
        p=await abrir(true);
        assert.equal((await estado()).revisao,6);
        assert.equal((await estado()).movimentacoes.length,1);
        assert.deepEqual((await dados()).movimentacoes,[]);
        console.log('Divergência financeira impediu a retomada automática');
        assert.deepEqual(erros,[]);
        await ctx.close();
        const historicoGrande=n=>Array.from({length:n},(_,i)=>({...original,obs:String(i).padEnd(1800,'x')}));
        const registro=n=>({...salvo.freebets[0],historico:historicoGrande(n)});
        await updateDoc(alvo,{freebets:[registro(200)],revisao:7});
        const antes=await estado();
        assert.equal(antes.freebets[0].historico.length,200);
        console.log('200 versões, bytes em JSON',Buffer.byteLength(JSON.stringify(antes)));
        const excesso=registro(600);
        await assert.rejects(updateDoc(alvo,{freebets:[excesso],revisao:8}),/too large|size|limit|maximum|exceed/i);
        assert.deepEqual(await estado(),antes);
        console.log('600 versões acima do limite, gravação rejeitada sem substituir a anterior');

        // Um novo perfil lê o crédito no servidor e registra o uso pela ponte da calculadora.
        const credito={...salvo.freebets[0],situacao:'Recebida'};
        await setDoc(alvo,{...base,freebets:[credito],revisao:8});
        p=await abrir(false,path.join(local,'dispositivo-b'));
        const aguardar=async revisao=>{
            await p.waitForFunction(n=>window.revisaoTeste()===n,revisao);
            assert.equal((await estado()).revisao,revisao);
        };
        await p.evaluate(id=>{
            const linha={casaId:'c',tipoAposta:'BACK',odd:2,comissao:0,pa:false,feito:false};
            window.arbitbetCalculadoras.registrar([
                {...linha,mercado:'Crédito',stake:99,freebet:true,freebetId:id},
                {...linha,mercado:'Cobertura',stake:49.5,freebet:false}
            ]);
        },credito.id);
        await aguardar(9);
        assert.equal((await estado()).freebets[0].situacao,'Utilizada');
        for(const [i,r] of ['GREEN','RED'].entries()){
            await p.evaluate(([i,r])=>{
                document.getElementById('liquidarId').value=arbitbetCloudBridge.get().entradas[i].id;
                document.getElementById('liquidarResultado').value=r;
                document.getElementById('formLiquidar').requestSubmit();
            },[i,r]);
            await aguardar(10+i);
        }
        const final=await estado();
        assert.equal(final.freebets[0].resultado,49.5);
        assert.equal(final.freebets[0].historico.length,3);
        assert.deepEqual(final.movimentacoes,[]);
        await ctx.close();
        p=await abrir(false,path.join(local,'dispositivo-c'));
        assert.deepEqual((await dados()).freebets,final.freebets);
        assert.match(await p.textContent('#cardPatrimonio'),/149,50/);
        assert.deepEqual(erros,[]);
        console.log('Crédito de 99,00 convertido em 49,50 e recuperado em outro perfil com histórico');
    }finally{
        if(ctx)await ctx.close();
        await env.cleanup();
        fs.rmSync(local,{recursive:true,force:true});
    }
}
run().catch(e=>{console.error(e);process.exitCode=1});
