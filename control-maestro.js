(function controlMaestroSublicuentas(){
  'use strict';

  // Evita montar dos instancias de Control Maestro si el bundle se evalúa dos veces.
  if(window.__SUBLICHAT_CONTROL_MAESTRO_INSTANCE__) return;
  window.__SUBLICHAT_CONTROL_MAESTRO_INSTANCE__='20260926-68';

  const API='/api/importar';
  const INVENTORY_API='/api/inventario';
  const RENEW_API='/api/renovar';
  const BUILD='CONTROL-MAESTRO-COMPARTIDO-20261023-72';
  // Regla de negocio: Sublicuentas y Geisell tienen control maestro; la
  // auditoría por cuenta cada 15 días (R285: vuelve a 15 días por pedido del dueño).
  const REVIEW_CYCLE_DAYS=15;
  // Dibujar miles de filas de una sola vez bloqueaba el hilo principal y hacía
  // que hasta el botón de pantalla completa pareciera averiado. El conteo y la
  // búsqueda siguen usando TODAS las cuentas; solamente el DOM se pagina.
  const DEFAULT_ACCOUNT_LIMIT=120;
  const ACCOUNT_PAGE_SIZE=120;
  let accountSearchTimer=null,clientSearchTimer=null,accountLoadObserver=null,mutationReloadTimer=null;
  const state={
    booted:false,installed:false,loading:false,busy:false,status:'',statusType:'',meta:null,
    templateBase64:'',analysis:null,filter:'revision',query:'',visible:[],autoTried:false,
    accountAudit:null,accountPlatform:'all',accountStatus:'all',accountQuery:'',accountVisible:[],accountLimit:DEFAULT_ACCOUNT_LIMIT,revealedAccounts:new Set(),expandedAccountKey:'',accountView:'home',
    reviewSavingKey:'',accountFeedback:null,uiSize:loadUiSize(),refreshing:false,lastRefreshAt:'',fullscreenReturnY:0,editingNoteKey:'',
    controlExpanded:false,fullscreenParent:null,fullscreenNextSibling:null,pendingSyncMessage:'',filteredAccountsCache:null,
    metaRetryCount:0,metaRetryTimer:0
  };

  function loadUiSize(){
    try{
      const saved=localStorage.getItem('sublichat_control_text_size_v1');
      return ['normal','large','xlarge'].includes(saved)?saved:'large';
    }catch(_){return 'large';}
  }

  function setUiSize(size){
    if(!['normal','large','xlarge'].includes(size))return;
    state.uiSize=size;
    try{localStorage.setItem('sublichat_control_text_size_v1',size);}catch(_){}
    render();
  }

  const esc=(v)=>String(v??'').replace(/[&<>"']/g,(m)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const norm=(v)=>String(v??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9@.+\s_-]/g,' ').replace(/\s+/g,' ').trim();
  const phone=(v)=>String(v??'').replace(/\D/g,'').replace(/^00/,'').replace(/^504(?=\d{8}$)/,''); // internacionales completos
  const email=(v)=>String(v??'').normalize('NFKC').replace(/[\u200B-\u200D\u2060\uFEFF]/g,'').trim().toLowerCase().replace(/\s+/g,'');
  // Varias plataformas usan usuario, número o identificador en vez de correo.
  // Control Maestro los trata igualmente como "cuenta" para no descartarlos.
  const excelEmail=(v)=>{
    const x=email(valueText(v));
    if(!x||['correo','email','cuenta','usuario','n/a','na','-','—'].includes(x))return '';
    return x;
  };
  const fileDate=()=>{
    const d=new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}_${String(d.getHours()).padStart(2,'0')}${String(d.getMinutes()).padStart(2,'0')}`;
  };
  const serverDateKey=()=>{
    try{
      const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
      const get=(type)=>parts.find(x=>x.type===type)?.value||'';
      return `${get('year')}-${get('month')}-${get('day')}`;
    }catch(_){return new Date().toISOString().slice(0,10);}
  };
  const root=()=>document.getElementById('rbac-control-cuentas');
  const screenActive=()=>!!document.getElementById('screen-control-cuentas')?.classList.contains('active');

  function refreshTimeLabel(){
    if(!state.lastRefreshAt)return 'Lee los cambios nuevos de Firebase y Telegram';
    const d=new Date(state.lastRefreshAt);if(isNaN(d))return 'Datos actualizados';
    try{return `Actualizado ${d.toLocaleTimeString('es-HN',{timeZone:'America/Tegucigalpa',hour:'2-digit',minute:'2-digit',second:'2-digit'})}`;}
    catch(_){return `Actualizado ${d.toLocaleTimeString('es-HN')}`;}
  }

  function captureControlView(){
    const screen=document.getElementById('screen-control-cuentas');
    const host=root();
    const fullscreen=!!screen&&(state.controlExpanded||document.fullscreenElement===screen||screen.classList.contains('cm-control-expanded'));
    const active=document.activeElement;
    const roster=host?.querySelector('.cm-ledger-account.is-open .cm-roster');
    const viewportTop=fullscreen&&screen?screen.getBoundingClientRect().top:0;
    const cards=host?[...host.querySelectorAll('.cm-ledger-account[data-cm-account-key]')]:[];
    let anchor=state.expandedAccountKey?cards.find((el)=>el.dataset.cmAccountKey===state.expandedAccountKey):null;
    if(!anchor)anchor=cards.find((el)=>el.getBoundingClientRect().bottom>viewportTop+70)||cards[0]||null;
    return {
      accountView:state.accountView,accountPlatform:state.accountPlatform,accountStatus:state.accountStatus,accountQuery:state.accountQuery,
      accountLimit:state.accountLimit,expandedAccountKey:state.expandedAccountKey,
      screenTop:screen?.scrollTop||0,windowX:window.scrollX||0,windowY:window.scrollY||0,
      ledgerLeft:host?.querySelector('.cm-ledger-scroll')?.scrollLeft||0,rosterTop:roster?.scrollTop||0,
      historicalOpen:!!host?.querySelector('.cm-details[open]'),fullscreen,
      anchorKey:anchor?.dataset.cmAccountKey||'',anchorOffset:anchor?anchor.getBoundingClientRect().top-viewportTop:0,
      focusId:active&&host?.contains(active)?active.id||'':'',selectionStart:active?.selectionStart,selectionEnd:active?.selectionEnd
    };
  }

  function restoreControlView(view,{keepExpanded=false}={}){
    if(!view)return;
    state.accountView=view.accountView||'home';state.accountPlatform=view.accountPlatform||'all';state.accountStatus=view.accountStatus||'all';
    state.accountQuery=String(view.accountQuery||'');state.accountLimit=Number(view.accountLimit)||DEFAULT_ACCOUNT_LIMIT;
    if(!keepExpanded)state.expandedAccountKey=String(view.expandedAccountKey||'');
    if(view.fullscreen&&screenActive()){
      state.controlExpanded=true;
      ensureControlExpanded();
    }
    const apply=()=>{
      const screen=document.getElementById('screen-control-cuentas');const host=root();if(!host)return;
      const details=host.querySelector('.cm-details');if(details&&view.historicalOpen)details.open=true;
      const ledger=host.querySelector('.cm-ledger-scroll');if(ledger)ledger.scrollLeft=view.ledgerLeft||0;
      const roster=host.querySelector('.cm-ledger-account.is-open .cm-roster');if(roster)roster.scrollTop=view.rosterTop||0;
      if(view.fullscreen&&screen)screen.scrollTop=view.screenTop||0;else window.scrollTo(view.windowX||0,view.windowY||0);
      if(view.anchorKey){
        const anchor=[...host.querySelectorAll('.cm-ledger-account[data-cm-account-key]')].find((el)=>el.dataset.cmAccountKey===view.anchorKey);
        if(anchor){
          const viewportTop=view.fullscreen&&screen?screen.getBoundingClientRect().top:0;
          const delta=anchor.getBoundingClientRect().top-viewportTop-Number(view.anchorOffset||0);
          if(Math.abs(delta)>1){
            if(view.fullscreen&&screen)screen.scrollTop+=delta;else window.scrollBy(0,delta);
          }
        }
      }
      if(view.focusId){
        const field=document.getElementById(view.focusId);if(field){field.focus({preventScroll:true});
          if(typeof field.setSelectionRange==='function'&&Number.isInteger(view.selectionStart))field.setSelectionRange(view.selectionStart,Number.isInteger(view.selectionEnd)?view.selectionEnd:view.selectionStart);
        }
      }
    };
    requestAnimationFrame(()=>requestAnimationFrame(apply));
    setTimeout(apply,120);
    setTimeout(apply,260);
  }
  const activeUser=()=>{
    for(const k of ['sublichat_user','subli_usuario','usuario','subli_user','active_user']){
      const v=localStorage.getItem(k);if(v&&String(v).trim())return norm(v);
    }
    return '';
  };
  const isAdmin=()=>['sublicuentas','naara','geisell','geissel'].includes(activeUser());
  const controlUserLabel=()=>['geisell','geissel'].includes(activeUser())?'Geisell':'Sublicuentas';

  function source(){
    try{
      const x=typeof window.sublichatControlData==='function'?window.sublichatControlData():{};
      return {version:Number(x.version)||0,ready:x.ready===true,error:String(x.error||''),servicios:Array.isArray(x.servicios)?x.servicios:[],cuentas:Array.isArray(x.cuentas)?x.cuentas:[],cuentasBaja:Array.isArray(x.cuentasBaja)?x.cuentasBaja:[]};
    }catch(_){return {version:0,ready:false,error:'',servicios:[],cuentas:[]};}
  }

  async function api(payload,endpoint=API){
    const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload||{})});
    const j=await r.json().catch(()=>({ok:false,error:'Respuesta inválida del servidor.'}));
    if(!r.ok||!j.ok)throw new Error(j.error||`Error ${r.status}`);
    return j;
  }

  function paintStatus(){
    const el=root()?.querySelector?.('.cm-status');if(!el)return false;
    el.textContent=state.status||'';
    el.classList.toggle('err',state.statusType==='error');
    el.classList.toggle('good',state.statusType==='good');
    return true;
  }

  // Un mensaje de estado no debe reconstruir 120+ filas. Antes cada "Copiar",
  // bloque descargado o paso de guardado ejecutaba render() completo.
  function setStatus(text,type){state.status=String(text||'');state.statusType=type||'';paintStatus();}

  function base64ToBuffer(raw){
    const binary=atob(String(raw||''));
    const bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    return bytes.buffer;
  }

  function bufferToBase64(buffer){
    const bytes=new Uint8Array(buffer);
    const step=0x8000;
    let out='';
    for(let i=0;i<bytes.length;i+=step)out+=String.fromCharCode.apply(null,bytes.subarray(i,i+step));
    return btoa(out);
  }

  function saveBuffer(buffer,filename){
    const blob=new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  }

  function valueText(v){
    if(v==null)return '';
    if(v instanceof Date)return v;
    if(typeof v==='object'){
      if(v.result!=null)return valueText(v.result);
      if(v.text!=null)return String(v.text);
      if(Array.isArray(v.richText))return v.richText.map(x=>x.text||'').join('');
      if(v.formula!=null&&v.result!=null)return valueText(v.result);
      return '';
    }
    return String(v).trim();
  }

  function fieldText(v){
    if(v==null)return '';
    if(Array.isArray(v))return v.map(fieldText).filter(Boolean).join(' · ');
    if(typeof v==='object'){
      for(const key of ['perfil','slot','nombre','name','label','value','numero','número','index','id']){
        if(v[key]!=null&&typeof v[key]!=='object'){const out=String(v[key]).trim();if(out)return out;}
      }
      const out=valueText(v);return out==='[object Object]'?'':out;
    }
    return String(v).trim();
  }

  // Algunas versiones históricas del Excel guardaron clones de fórmula antes
  // de su celda maestra (por ejemplo K83 apuntando a K84). Excel los acepta,
  // pero ExcelJS exige que la maestra esté arriba o a la izquierda y se niega
  // a volver a guardar el archivo. Convertir cada fórmula compartida en una
  // fórmula independiente conserva el cálculo y elimina esa dependencia rota.
  function normalizeSharedFormulas(workbook){
    let repaired=0,fallbacks=0;
    (workbook?.worksheets||[]).forEach((ws)=>{
      ws.eachRow({includeEmpty:false},(row)=>{
        row.eachCell({includeEmpty:false},(cell)=>{
          const value=cell.value;
          if(!value||typeof value!=='object')return;
          const sharedClone=!!value.sharedFormula;
          const sharedMaster=value.shareType==='shared'&&!!value.formula;
          if(!sharedClone&&!sharedMaster)return;
          const result=cell.result;
          let formula=value.formula||'';
          if(!formula&&sharedClone){
            try{formula=cell.formula||'';}catch(_){formula='';}
          }
          if(formula){
            const standalone={formula};
            if(result!==undefined)standalone.result=result;
            cell.value=standalone;
            repaired++;
          }else{
            // Solo se usa cuando la maestra realmente no existe. Se conserva
            // el último resultado visible para no perder el dato de la celda.
            cell.value=result===undefined?null:result;
            fallbacks++;
          }
        });
      });
    });
    if(repaired||fallbacks){
      workbook.calcProperties=workbook.calcProperties||{};
      workbook.calcProperties.fullCalcOnLoad=true;
    }
    return {repaired,fallbacks};
  }

  function dateValue(v){
    if(v==null||v==='')return null;
    if(v instanceof Date&&!isNaN(v))return v;
    if(typeof v==='object'&&v.result!=null)return dateValue(v.result);
    if(typeof v==='number'&&v>20000&&v<90000){const d=new Date(Date.UTC(1899,11,30)+Math.round(v*86400000));return isNaN(d)?null:d;}
    const s=String(v).trim();
    let m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return new Date(+m[1],+m[2]-1,+m[3]);
    m=s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);if(m)return new Date(+m[3],+m[2]-1,+m[1]);
    const d=new Date(s);return isNaN(d)?null:d;
  }

  function dateKey(v){
    const d=dateValue(v);if(!d)return '';
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }

  function dateLabel(v){
    const d=dateValue(v);if(!d)return '—';
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
  }

  function canonPlatform(v){
    const k=norm(v).replace(/[^a-z0-9]/g,'');
    const aliases={
      netflix:'netflix',netflixpremium:'netflix',netflixbelice:'netflix',extra:'netflix',extras:'netflix',
      vip:'vipnetflix',vipnetflix:'vipnetflix',netflixvip:'vipnetflix',
      disneyp:'disneyp',disneypremium:'disneyp',disneys:'disneys',disneystandard:'disneys',disney:'disney',
      hbomax:'hbomax',hbo:'hbomax',max:'hbomax',prime:'primevideo',primevideo:'primevideo',
      paramount:'paramount',paramountp:'paramount',crunchy:'crunchyroll',crunchyroll:'crunchyroll',
      vix:'vix',viki:'viki',vikirakuten:'viki',universal:'universal',universalp:'universal',
      spotify:'spotify',spotifyfamiliar:'spotifyfamiliar',spotifyfamilia:'spotifyfamiliar',spotifyfamily:'spotifyfamiliar',youtube:'youtube',youtubepremium:'youtube',deezer:'deezer', // R196f
      canva:'canva',canvapro:'canva',gemini:'gemini',geminipro:'gemini',
      duolingo:'duolingo',duolingoplus:'duolingo',chatgpt:'chatgpt',chatgptplus:'chatgpt',openai:'chatgpt',
      appletv:'appletv',apple:'appletv',star:'star',starplus:'star',
      office:'office',office365:'office',office2021:'office2021',microsoft:'office',microsoft365:'office',
      windows10:'windows10',win10:'windows10',windows11:'windows11',win11:'windows11',
      adobeexpress:'adobeexpress',adobe:'adobeexpress',eset:'eset',esetnod32:'eset',nod32:'eset',
      magis:'magis',magistv:'magis',stellatv:'stellatv',stella:'stellatv',oleada:'oleada',oleadatv:'oleada',latintv:'latintv',liontv:'liontv',iptv:'iptv',nanotech:'evoutouch',evoutouch:'evoutouch',icomplay:'icomplay',icomplaymax:'icomplay'
    };
    if(aliases[k])return aliases[k];
    // Compatibilidad con códigos históricos o etiquetas extendidas de Bodega.
    // La cuenta no debe separarse de Clientes solo porque una versión antigua
    // guardó, por ejemplo, primevideo5 / primepremium / hbomaxpremium.
    if(k.startsWith('prime'))return 'primevideo';
    if(k.startsWith('hbomax')||k==='hbo'||k==='max')return 'hbomax';
    if(k.startsWith('paramount'))return 'paramount';
    if(k.startsWith('crunch'))return 'crunchyroll';
    if(k.startsWith('canva'))return 'canva';
    if(k.startsWith('office2021'))return 'office2021';
    if(k.startsWith('office')||k.startsWith('microsoft365'))return 'office';
    if(k.startsWith('windows10'))return 'windows10';
    if(k.startsWith('windows11'))return 'windows11';
    if(k.startsWith('adobeexpress'))return 'adobeexpress';
    if(k.startsWith('eset')||k.startsWith('nod32'))return 'eset';
    const stella=k.match(/^stella(?:tv)?([123])(?:dispositivos?)?$/);if(stella)return `stellatv${stella[1]}`;
    const oleada=k.match(/^oleada(?:tv)?([13])$/);if(oleada)return `oleadatv${oleada[1]}`;
    if(/^latintv[1234]$/.test(k)||/^liontv[1235]$/.test(k)||/^iptv[134]$/.test(k))return k;
    const nano=k.match(/^(?:nanotech|evoutouch)([1-4])$/);if(nano)return `evoutouch${nano[1]==='4'?'1':nano[1]}`;
    if(k.startsWith('nanotech')||k.startsWith('evoutouch'))return 'evoutouch';
    const icom=k.match(/^icomplay(?:max)?([12357])$/);if(icom)return `icomplay${icom[1]}`;
    if(k.startsWith('icomplay'))return 'icomplay';
    if(k.startsWith('stellatv')||k.startsWith('stella'))return 'stellatv';
    if(k.startsWith('oleada'))return 'oleada';
    if(k.startsWith('latintv'))return 'latintv';
    if(k.startsWith('liontv'))return 'liontv';
    if(k.startsWith('iptv'))return 'iptv';
    return k;
  }

  function platformsForSheet(name){
    const n=norm(name);
    // ⚠️ FIX: antes solo reconocía "netflix vip" en ese orden exacto, así que
    // una hoja llamada "VIP Netflix" (VIP primero, como la tuya) no calzaba y
    // esas cuentas terminaban cayendo en la Netflix normal o sin plataforma.
    // Ahora detecta "vip" junto a "netflix" sin importar el orden, y las hojas
    // "Extras..." (confirmado con el usuario: Extras 2026 Perú, Extras 2026
    // Bolo y Trap, Netflix vip) son siempre VIP Netflix, no ambiguas.
    const esVip=/\bvip\b/.test(n);
    if(n.includes('netflix')&&esVip)return ['vipnetflix'];
    if(esVip)return ['vipnetflix'];
    if(n.includes('extra'))return ['vipnetflix'];
    if(n.includes('netflix'))return ['netflix'];
    if(n.includes('disney'))return ['disneyp','disneys','disney'];
    if(n.includes('hbo')||n==='max')return ['hbomax'];
    if(n.includes('prime'))return ['primevideo'];
    if(n.includes('paramount'))return ['paramount'];
    if(n.includes('crunch'))return ['crunchyroll'];
    const vixFamily=[];
    if(/\bvix\b/.test(n))vixFamily.push('vix');
    if(n.includes('viki'))vixFamily.push('viki');
    if(n.includes('universal'))vixFamily.push('universal');
    if(vixFamily.length)return vixFamily;
    if(n.includes('spotify'))return [/famil/.test(n)?'spotifyfamiliar':'spotify']; // R196f
    if(n.includes('youtube'))return ['youtube'];
    if(n.includes('deezer'))return ['deezer'];
    if(n.includes('canva'))return ['canva'];
    if(n.includes('gemini'))return ['gemini'];
    if(n.includes('chatgpt')||n.includes('openai'))return ['chatgpt'];
    if(n.includes('duolingo'))return ['duolingo'];
    if(n.includes('apple'))return ['appletv'];
    if(/\bstar\b/.test(n))return ['star'];
    if(n.includes('office 2021'))return ['office2021'];
    if(n.includes('office')||n.includes('microsoft'))return ['office'];
    if(n.includes('windows 10')||n.includes('win 10'))return ['windows10'];
    if(n.includes('windows 11')||n.includes('win 11'))return ['windows11'];
    if(n.includes('adobe'))return ['adobeexpress'];
    if(n.includes('eset')||n.includes('nod32'))return ['eset'];
    if(n.includes('stella')){
      const m=n.match(/stella(?:\s*tv)?\s*([123])\b/);
      return m?[`stellatv${m[1]}`]:['stellatv1','stellatv2','stellatv3'];
    }
    if(n.includes('latin tv')||n.includes('latintv')){
      const m=n.match(/(?:latin\s*tv|latintv)\s*([1234])\b/);
      return m?[`latintv${m[1]}`]:['latintv1','latintv2','latintv3','latintv4'];
    }
    if(n.includes('lion tv')||n.includes('liontv')){
      const m=n.match(/(?:lion\s*tv|liontv)\s*([1235])\b/);
      return m?[`liontv${m[1]}`]:['liontv1','liontv2','liontv3','liontv5'];
    }
    if(n.includes('oleada')){
      const m=n.match(/oleada(?:\s*tv)?\s*([13])\b/);
      return m?[`oleadatv${m[1]}`]:['oleadatv1','oleadatv3'];
    }
    if(n.includes('nanotech')||n.includes('evoutouch')||n.includes('evotouch')){
      const m=n.match(/(?:nanotech|evoutouch|evotouch)\s*([123])\b/);
      return m?[`evoutouch${m[1]}`]:['evoutouch1','evoutouch2','evoutouch3'];
    }
    if(n.includes('icomplay')){
      const m=n.match(/icomplay(?:\s*max)?\s*([12357])\b/);
      return m?[`icomplay${m[1]}`]:['icomplay1','icomplay2','icomplay3','icomplay5','icomplay7'];
    }
    const tvFamily=[];
    if(n.includes('magis'))tvFamily.push('magis');
    if(n.includes('iptv'))tvFamily.push('iptv');
    if(tvFamily.length)return tvFamily;
    return [];
  }

  function headerKey(v){return norm(valueText(v)).replace(/[^a-z0-9]/g,'').toUpperCase();}
  function firstCol(map,names){for(const n of names){const a=map[n];if(a&&a.length)return a[0];}return 0;}

  function findHeader(ws){
    let best=null;
    const max=Math.min(Math.max(ws.actualRowCount||ws.rowCount||20,20),80);
    for(let r=1;r<=max;r++){
      const map={};
      ws.getRow(r).eachCell({includeEmpty:false},(cell,col)=>{const k=headerKey(cell.value);if(k)(map[k]||(map[k]=[])).push(col);});
      const has=(names)=>names.some((name)=>map[name]?.length);
      const score=(has(['NOMBRE','CLIENTE','NOMBRECLIENTE','NOMBREDELCLIENTE','CLIENTENOMBRE'])?3:0)+
        (has(['CELULAR','TELEFONO','TELEFONOCLIENTE','TELEFONOWHATSAPP','WHATSAPP','NUMERO','NUMEROTELEFONO','NUMERODETELEFONO'])?3:0)+
        (has(['CORREO','EMAIL','CORREOELECTRONICO','EMAILCUENTA','EMAILDECUENTA','CORREOCUENTA','CORREODECUENTA','CUENTA','USUARIO'])?4:0)+
        (has(['CLAVE','CONTRASENA','PASSWORD','CLAVEDECUENTA','CLAVEDELACUENTA'])?2:0)+
        (has(['PERFIL','PERFILES','NOMBREDEPERFIL','SLOT','CUPO'])?1:0)+
        (has(['EXPIRACION','RENOVACION','VENCIMIENTO','FECHAVENCIMIENTO','FECHADEVENCIMIENTO','FECHARENOVACION','FECHADERENOVACION'])?1:0)+
        (has(['PLATAFORMA','SERVICIO','APLICACION','APP','PRODUCTO'])?2:0);
      if(!best||score>best.score)best={row:r,map,score};
    }
    if(!best||best.score<3)return null;
    const m=best.map;
    return {
      row:best.row,map:m,
      name:firstCol(m,['NOMBRE','CLIENTE','NOMBRECLIENTE','NOMBREDELCLIENTE','CLIENTENOMBRE']),seller:firstCol(m,['VENDEDOR','ASESOR']),
      phone:firstCol(m,['CELULAR','TELEFONO','TELEFONOCLIENTE','TELEFONOWHATSAPP','WHATSAPP','NUMEROTELEFONO','NUMERODETELEFONO','NUMERO']),
      profile:firstCol(m,['PERFIL','PERFILES','NOMBREDEPERFIL','SLOT','CUPO']),pin:firstCol(m,['PIN','PINPERFIL']),
      email:firstCol(m,['CORREO','EMAIL','CORREOELECTRONICO','EMAILCUENTA','EMAILDECUENTA','CORREOCUENTA','CORREODECUENTA','CUENTA','USUARIO']),
      password:firstCol(m,['CLAVE','CONTRASENA','PASSWORD','CLAVEDECUENTA','CLAVEDELACUENTA']),
      price:firstCol(m,['PRECIO','VALOR','MONTO']),expiry:firstCol(m,['RENOVACION','EXPIRACION','VENCIMIENTO','FECHAVENCIMIENTO','FECHADEVENCIMIENTO','FECHARENOVACION','FECHADERENOVACION']),
      alert:firstCol(m,['ALERTA','ESTADO']),days:firstCol(m,['DIAS','DIASRESTANTES']),
      platform:firstCol(m,['PLATAFORMA','SERVICIO','APLICACION','APP','PRODUCTO'])
    };
  }

  // Identidad de auditoría. Bodega histórica no siempre guarda los mismos
  // campos que la ficha CRM: algunas filas tienen "Perfil Walter Pineda",
  // otras solo PIN/teléfono y las más nuevas pueden traer IDs estables.
  // Nunca se debe declarar "Solo en Clientes" por una diferencia cosmética
  // de nombre si existe una coincidencia inequívoca dentro de la MISMA cuenta.
  function auditPersonKey(v){
    return norm(v).replace(/^(?:(?:perfil|cliente|titular|usuario)\s+)+/,'').trim();
  }
  function auditStable(v){return String(v??'').trim();}
  function auditIdentity(x,service=false){
    return {
      clienteId:auditStable(x?.clienteId||x?.clientId),
      compraId:auditStable(x?.compraId),
      perfilId:auditStable(x?.perfilId||x?.profileId),
      name:auditPersonKey(x?.nombre||x?.nombreCliente||x?.cliente||x?.titular||x?.name),
      phone:phone(x?.telefono||x?.celular||x?.phone||x?.whatsapp),
      pin:norm(fieldText(service?(x?.pinPerfil||x?.pin):(x?.pin||x?.pinPerfil))),
      profile:auditPersonKey(fieldText(service?(x?.perfil||x?.slot):(x?.slot??x?.perfil??x?.profile??x?.cupo)))
    };
  }
  function auditIdentityScore(invRow,service){
    const a=auditIdentity(invRow,false),b=auditIdentity(service,true);
    // Si ambos lados traen un mismo tipo de ID y no coincide, esa fila no es
    // la persona buscada. Esto evita que un PIN repetido gane por accidente.
    if(a.perfilId&&b.perfilId&&a.perfilId!==b.perfilId)return -1;
    if(a.compraId&&b.compraId&&a.compraId!==b.compraId)return -1;
    if(a.clienteId&&b.clienteId&&a.clienteId!==b.clienteId)return -1;
    let score=0;
    if(a.perfilId&&b.perfilId&&a.perfilId===b.perfilId)score+=1000;
    if(a.compraId&&b.compraId&&a.compraId===b.compraId)score+=800;
    if(a.clienteId&&b.clienteId&&a.clienteId===b.clienteId)score+=500;
    if(a.name&&b.name&&a.name===b.name)score+=300;
    if(a.phone&&b.phone&&a.phone===b.phone)score+=260;
    if(a.pin&&b.pin&&a.pin===b.pin)score+=150;
    if(a.profile&&b.profile&&a.profile===b.profile)score+=80;
    return score;
  }
  function bestServiceMatch(invRow,services,used){
    const ranked=[];
    (services||[]).forEach((service,index)=>{
      if(used?.has(index))return;
      const score=auditIdentityScore(invRow,service);
      if(score>0)ranked.push({index,score});
    });
    ranked.sort((a,b)=>b.score-a.score);
    if(!ranked.length)return -1;
    // Nombre/teléfono/ID son evidencia fuerte. PIN solo se acepta si es único.
    if(ranked[0].score<150)return -1;
    if(ranked[1]&&ranked[1].score===ranked[0].score)return -1;
    return ranked[0].index;
  }

  function buildInventoryMap(src){
    const byKey=new Map();
    const duplicates=new Set();
    const rows=[];
    (src.cuentas||[]).forEach((account)=>{
      const plat=canonPlatform(account.plataforma),acc=email(account.correo);
      (account.clientes||[]).forEach((p)=>{
        const key=`${plat}|${auditPersonKey(p.nombre)}`;
        const item={...p,account:acc,slot:p.slot??'',pin:p.pin||'',accountId:account.id||'',_plat:plat};
        rows.push(item);
        if(byKey.has(key))duplicates.add(key);else byKey.set(key,item);
      });
    });
    return {byKey,duplicates,rows};
  }

  const AUDIT_PLATFORM_LABELS={
    netflix:'Netflix',vipnetflix:'VIP Netflix',disney:'Disney+',hbomax:'HBO Max',primevideo:'Prime Video',
    paramount:'Paramount+',crunchyroll:'Crunchyroll',vix:'ViX',viki:'Viki Rakuten',universal:'Universal+',
    spotify:'Spotify',spotifyfamiliar:'Spotify Familiar',youtube:'YouTube',deezer:'Deezer',canva:'Canva',gemini:'Gemini',duolingo:'Duolingo',chatgpt:'ChatGPT',
    appletv:'Apple TV',star:'Star+',office:'Office 365',office2021:'Office 2021',windows10:'Windows 10',windows11:'Windows 11',
    adobeexpress:'Adobe Express',eset:'ESET NOD32',magis:'Magis TV',stellatv:'Stella TV',stellatv1:'Stella TV (1)',stellatv2:'Stella TV (2)',stellatv3:'Stella TV (3)',oleada:'Oleada TV',oleadatv1:'Oleada TV (1)',oleadatv3:'Oleada TV (3)',
    latintv:'LatinTV',latintv1:'LatinTV (1)',latintv2:'LatinTV (2)',latintv3:'LatinTV (3)',latintv4:'LatinTV (4)',
    liontv:'LionTV',liontv1:'LionTV (1)',liontv2:'LionTV (2)',liontv3:'LionTV (3)',liontv5:'LionTV (5)',evoutouch:'Nanotech',evoutouch1:'Nanotech (1)',evoutouch2:'Nanotech (2)',evoutouch3:'Nanotech (3)',icomplay:'ICOMPLAY',icomplay1:'ICOMPLAY (1)',icomplay2:'ICOMPLAY (2)',icomplay3:'ICOMPLAY (3)',icomplay5:'ICOMPLAY (5)',icomplay7:'ICOMPLAY (7)',iptv:'IPTV anterior',
    vixmix:'ViX / Viki / Universal+'
  };

  function auditFamily(v){
    const p=canonPlatform(v);
    if(['disneyp','disneys','disney'].includes(p))return 'disney';
    // Control Maestro muestra una sola categoría por proveedor IPTV. Las variantes
    // de dispositivos siguen existiendo en cada cuenta; solo se unifica la tarjeta.
    if(['oleada','oleadatv','oleadatv1','oleadatv2','oleadatv3','oleadatv4'].includes(p))return 'oleada';
    if(['liontv','liontv1','liontv2','liontv3','liontv4','liontv5'].includes(p))return 'liontv';
    if(['latintv','latintv1','latintv2','latintv3','latintv4','latintv5'].includes(p))return 'latintv';
    if(['stellatv','stellatv1','stellatv2','stellatv3'].includes(p))return 'stellatv';
    if(['evoutouch','evoutouch1','evoutouch2','evoutouch3','evoutouch4'].includes(p))return 'evoutouch';
    if(['icomplay','icomplay1','icomplay2','icomplay3','icomplay5','icomplay7'].includes(p))return 'icomplay';
    return p||'sin_plataforma';
  }

  // No todas las plataformas se controlan con correo + clave. Las cuentas por
  // invitación (Canva, Gemini, etc.) no deben aparecer como si les faltara una
  // contraseña, y las licencias de Windows/ESET se identifican por su serial,
  // no por un correo. Estas reglas solo afectan el diagnóstico interno; no
  // ocultan ningún dato real que sí esté guardado.
  const AUDIT_NO_PASSWORD=new Set(['canva','gemini','chatgpt','duolingo','adobeexpress']);
  const AUDIT_NO_EMAIL=new Set(['windows10','windows11','eset']);
  function auditRequiresPassword(v){return !AUDIT_NO_PASSWORD.has(auditFamily(v));}
  function auditRequiresEmail(v){return !AUDIT_NO_EMAIL.has(auditFamily(v));}

  function auditPlatformLabel(v){
    const p=auditFamily(v);
    return AUDIT_PLATFORM_LABELS[p]||String(v||p||'Sin plataforma').replace(/[_-]+/g,' ').replace(/(^|\s)\S/g,x=>x.toUpperCase());
  }

  function daysSince(v){
    const d=new Date(v||'');if(isNaN(d))return 99999;
    const today=new Date();today.setHours(0,0,0,0);d.setHours(0,0,0,0);
    return Math.max(0,Math.floor((today-d)/86400000));
  }

  function isExpired(v){
    const d=dateValue(v);if(!d)return false;
    const today=new Date();today.setHours(0,0,0,0);d.setHours(0,0,0,0);
    return d<today;
  }

  function excelAuditFamily(sheet,row,item,src){
    if(item?.service)return auditFamily(item.service._plat||item.service.plataforma||item.service.plataformaLabel);
    const allowed=[...new Set(((row?.platforms?.length?row.platforms:sheet.platforms)||[]).map(auditFamily))];
    const mail=excelEmail(row.accountEmail);
    if(mail){
      const found=new Set();
      (src.servicios||[]).forEach((s)=>{if(email(s.correo)===mail&&allowed.includes(auditFamily(s.plataforma||s.plataformaLabel)))found.add(auditFamily(s.plataforma||s.plataformaLabel));});
      (src.cuentas||[]).forEach((a)=>{if(email(a.correo)===mail&&allowed.includes(auditFamily(a.plataforma)))found.add(auditFamily(a.plataforma));});
      if(found.size===1)return [...found][0];
    }
    const name=norm(sheet.ws?.name||row.sheet);
    // ⚠️ FIX: mismo problema de orden que en platformsForSheet — "vip" se
    // busca junto a "netflix" sin importar cuál va primero.
    if(name.includes('extra')||(name.includes('netflix')&&/\bvip\b/.test(name))||/\bvip\b/.test(name))return 'vipnetflix';
    if(name.includes('netflix belice'))return 'netflix';
    if(name.includes('netflix'))return 'netflix';
    if(name.includes('vix')&&name.includes('viki'))return 'vix'; // Una sola tarjeta ViX: Viki ya tiene la suya (las filas de Viki se reconocen por correo arriba).
    return allowed[0]||'sin_plataforma';
  }

  // R196q · Tipo de venta de la cuenta (solo reconocimiento, autorizado 14/11/2026). Sale de la modalidad GUARDADA en la compra
  // (tipoVenta) y de la marca de exclusividad que deja la conversión en Bodega; NUNCA de «tiene 1 perfil ocupado».
  //   cuenta_completa → una sola compra «cuenta completa» y nadie más en la cuenta · perfil → ninguna compra «cuenta completa»
  //   revisar → datos que no cuadran (p. ej. cuenta completa + perfiles de otros, o marca exclusiva sin su compra): no se convierte nada.
  function accountSaleType(g){
    const cc=new Set(),otros=new Set();
    (g.services||[]).forEach((s)=>{const k=String(s.compraId||`${s.clienteId}|${s.servicioIndex}`);(String(s.tipoVenta||'')==='cuenta_completa'?cc:otros).add(k);});
    const marcas=new Set((g.inventoryAccounts||[]).filter((a)=>String(a.modalidadVenta||'')==='cuenta_completa'&&a.exclusivaCompraId).map((a)=>String(a.exclusivaCompraId)));
    (g.invClients||[]).forEach((p)=>{const k=String(p.compraId||'');if(!k||!cc.has(k))otros.add(k||`inv|${p.nombre||''}`);});
    otros.forEach((k)=>{if(cc.has(k))otros.delete(k);});
    if(!cc.size&&!marcas.size)return {code:'perfil',label:'PERFIL COMPARTIDO'};
    if(cc.size===1&&!otros.size&&(!marcas.size||[...marcas].every((m)=>cc.has(m))))return {code:'cuenta_completa',label:'CUENTA COMPLETA'};
    return {code:'revisar',label:'REVISAR TIPO'};
  }
  function saleTypeTag(a){const t=a&&a.saleType;return t&&t.code!=='perfil'?`<span class="cm-sale-type ${esc(t.code)}">${esc(t.label)}</span>`:'';}
  function buildAccountAudit(src,analysis){
    const groups=new Map();
    const hasExcelAudit=!!analysis?.sheets?.length;
    const allServices=(src.servicios||[]).map((s,i)=>({
      ...s,_auditIndex:i,_family:auditFamily(s.plataforma||s.plataformaLabel),_email:email(s.correo),
      _name:norm(s.nombre),_titular:String(s.titular||s.nombre||''),_phone:phone(s.telefono),_date:dateKey(s.fecha)
    }));
    const assignmentCounts=new Map();
    (src.cuentas||[]).forEach((account)=>{
      const family=auditFamily(account.plataforma);
      (account.clientes||[]).forEach((p)=>{
        const name=auditPersonKey(p.nombre);if(!name)return;
        const key=`${family}|${name}`;assignmentCounts.set(key,(assignmentCounts.get(key)||0)+1);
      });
    });

    const ensureGroup=(family,mail,key)=>{
      if(!groups.has(key))groups.set(key,{
        key,family,email:mail,platform:auditPlatformLabel(family),rawPlatforms:new Set(),inventoryAccounts:[],accountIds:[],
        clave:'',capacidad:0,disponibles:0,estado:'',invClients:[],services:[],excelRows:[],excelAccountHeaders:[],excelSheets:new Set()
      });
      return groups.get(key);
    };

    (src.cuentas||[]).forEach((account,i)=>{
      const family=auditFamily(account.plataforma),mail=email(account.correo);
      const key=mail?`${family}|${mail}`:`${family}|__sin_correo_inventario_${account.id||i}`;
      const g=ensureGroup(family,mail,key);
      g.rawPlatforms.add(canonPlatform(account.plataforma));g.inventoryAccounts.push(account);g.accountIds.push(account.id||'');
      if(!g.clave&&account.clave!=null)g.clave=String(account.clave);
      g.capacidad+=Math.max(0,Number(account.capacidad)||0);g.disponibles+=Math.max(0,Number(account.disponibles)||0);
      if(!g.estado&&account.estado)g.estado=String(account.estado);
      (account.clientes||[]).forEach((p,clientIndex)=>g.invClients.push({...p,_accountId:account.id||'',_clientIndex:clientIndex,_family:family,_email:mail}));
    });

    allServices.forEach((s)=>{
      // Los servicios sin correo ya no se amontonan en una sola "cuenta" por
      // plataforma. Se agrupan por compra/servicio y cada cuenta real conserva
      // su propia fila para que ninguna oculte a las demás.
      const logicalAccount=norm(s.compraId||`${s.clienteId||'cliente'}_${s.servicioIndex??s._auditIndex}`)||String(s._auditIndex);
      const key=s._email?`${s._family}|${s._email}`:`${s._family}|__sin_cuenta_clientes_${logicalAccount}`;
      const g=ensureGroup(s._family,s._email,key);g.rawPlatforms.add(canonPlatform(s.plataforma||s.plataformaLabel));g.services.push(s);
      if(!g.clave&&s.clave!=null)g.clave=String(s.clave);
    });

    // R196n · Baja desde Telegram (autorizado 12/11/2026): una cuenta que el bot pasó a la Papelera ya no existe en Bodega,
    // pero sus clientes conservan el correo en su ficha y aquí se reconstruía como «cuenta». Si NO queda ninguna cuenta viva
    // de Bodega con esa plataforma + correo, el grupo deja de mostrarse como activo. Fichas, ventas y pagos no se tocan.
    //   (el filtro se aplica al final, después de Clientes y del Excel de respaldo, para que ninguno la reconstruya)
    // ⚠️ FIX: hojas de Excel tipo "solo lista de nombres" (NETFLIX VIP,
    // EXTRAS...) no tienen columna de correo por fila, así que antes cada
    // nombre quedaba en su propio grupo aislado sin cuenta en vivo y se
    // descartaba entero (ver filtro más abajo). Ahora, si el nombre coincide
    // sin ambigüedad con un cliente ya asignado en Bodega/Clientes de la misma
    // plataforma, la fila del Excel se ata a esa cuenta real en vez de perderse.
    const nameToAccountKey=new Map();
    groups.forEach((g,key)=>{
      if(!g.inventoryAccounts.length&&!g.services.length)return;
      const names=new Set([...g.invClients.map((p)=>auditPersonKey(p.nombre)),...g.services.map((s)=>auditPersonKey(s.nombre))]);
      names.forEach((name)=>{
        if(!name)return;
        const k=`${g.family}|${name}`;
        nameToAccountKey.set(k,nameToAccountKey.has(k)?null:key);
      });
    });

    const itemByRow=new Map((analysis?.items||[]).filter((x)=>x.row).map((x)=>[x.row,x]));
    const allExcelRows=[];
    (analysis?.sheets||[]).forEach((sheet)=>{
      // Algunas hojas son un inventario de cuentas (correo + clave) sin nombre
      // de cliente. Antes esas cuentas nunca llegaban al panel. Se registran
      // como encabezados de cuenta, sin inventar un cliente "Sin nombre".
      (sheet.rows||[]).filter((r)=>r.directEmail&&!r.name&&!r.tel).forEach((row)=>{
        const family=excelAuditFamily(sheet,row,null,src);
        const mail=excelEmail(row.accountEmail);if(!mail)return;
        const key=`${family}|${mail}`;
        const g=ensureGroup(family,mail,key);
        g.rawPlatforms.add(family);g.excelSheets.add(row.sheet);
        g.excelAccountHeaders.push({sheet:row.sheet,row:row.row,email:mail,password:String(row.accountPassword||'').trim()});
        if(!g.clave&&row.accountPassword)g.clave=String(row.accountPassword).trim();
      });
      (sheet.rows||[]).filter((r)=>r.name||r.tel).forEach((row)=>{
        const item=itemByRow.get(row)||null;
        const family=excelAuditFamily(sheet,row,item,src);
        const mail=excelEmail(row.accountEmail);
        const entry={
          key:`${row.sheet}|${row.row}`,sheet:row.sheet,row:row.row,family,email:mail,
          name:String(row.name||'').trim(),phone:phone(row.tel),profile:String(row.profile||'').trim(),pin:String(row.pin||'').trim(),
          date:dateKey(row.expiry),password:String(row.accountPassword||'').trim(),item
        };
        allExcelRows.push(entry);
        const orphanKey=`${family}|__excel_${norm(row.sheet)}_${row.row}`;
        const key=mail?`${family}|${mail}`:(nameToAccountKey.get(`${family}|${norm(entry.name)}`)||orphanKey);
        const g=ensureGroup(family,mail,key);g.rawPlatforms.add(family);g.excelRows.push(entry);g.excelSheets.add(row.sheet);
        if(key===orphanKey)g.orphanExcelOnly=true;
        if(!g.clave&&entry.password)g.clave=entry.password;
      });
    });

    const bajas=new Set((src.cuentasBaja||[]).map((b)=>`${auditFamily(b.plataforma)}|${email(b.correo)}`).filter((k)=>!k.endsWith('|')));
    if(bajas.size)groups.forEach((g,key)=>{if(!g.inventoryAccounts.length&&bajas.has(key))groups.delete(key);});
    const revisions=new Map((state.meta?.revisiones||[]).map((r)=>[String(r.accountKey||`${auditFamily(r.plataforma)}|${email(r.correo)}`),r]));
    const accounts=[];
    groups.forEach((g)=>{
      // ⚠️ FIX: antes esto ocultaba CUALQUIER cuenta que estuviera solo en el
      // Excel y no también en Clientes/Bodega — con o sin correo propio, daba
      // igual. Esa es justo la gente que hay que revisar para darla de alta,
      // así que ya no se descarta: toda fila del Excel sin coincidencia en
      // vivo se muestra como "Solo Excel" en vez de desaparecer sin rastro.
      if(!g.inventoryAccounts.length&&!g.services.length&&!g.excelRows.length&&!g.excelAccountHeaders.length)return;
      const used=new Set(),usedExcel=new Set(),roster=[];
      const takeExcel=(target)=>{
        const targetName=norm(target?.name),targetPhone=phone(target?.phone),targetProfile=norm(fieldText(target?.profile));
        let best=-1,bestScore=0;
        g.excelRows.forEach((x,i)=>{
          if(usedExcel.has(i))return;
          let score=0;
          if(targetName&&norm(x.name)===targetName)score+=120;
          if(targetPhone&&x.phone===targetPhone)score+=105;
          if(targetProfile&&norm(x.profile)===targetProfile)score+=32;
          if(score>bestScore){best=i;bestScore=score;}
        });
        if(best<0)return null;usedExcel.add(best);return g.excelRows[best];
      };
      g.invClients.forEach((p,invIndex)=>{
        const name=auditPersonKey(p.nombre),duplicate=(assignmentCounts.get(`${g.family}|${name}`)||0)>1;
        const matchIndex=bestServiceMatch(p,g.services,used);
        let service=null,status='solo_bodega',level='bad',detail=hasExcelAudit?'Está asignado en Bodega, pero no tiene servicio activo en Clientes ni fila coincidente en Excel.':'Está asignado en Bodega, pero no tiene servicio activo en Clientes.';
        if(matchIndex>=0){
          used.add(matchIndex);service=g.services[matchIndex];status='ok';level='ok';detail='Coincide entre Clientes y Bodega.';
          if(duplicate){status='duplicado';level='bad';detail='El cliente aparece asignado en más de una cuenta de esta plataforma.';}
          else if(isExpired(service.fecha)){status='vencido';level='warn';detail='El cliente coincide, pero su fecha está vencida.';}
        }else{
          const other=allServices.find((s)=>s._family===g.family&&name&&auditPersonKey(s.nombre)===name);
          if(duplicate){status='duplicado';detail='La asignación está repetida en Bodega.';}
          else if(other){status='otra_cuenta';detail=`El servicio activo está registrado en ${other._email||'otra cuenta'}.`;service=other;}
        }
        const excel=takeExcel({name:p.nombre||service?.nombre,phone:service?._phone,profile:service?.perfil||p.slot});
        if(status==='ok'&&excel)detail='Coincide entre Clientes, Bodega y el respaldo Excel.';
        else if(status==='ok'&&hasExcelAudit&&!excel)detail='Coincide entre Clientes y Bodega. El Excel es un respaldo histórico y no modifica ni duplica la base actual.';
        else if(!service&&excel){status='excel_bodega';level='warn';detail='Aparece en Excel y Bodega, pero no tiene servicio activo en Clientes.';}
        // ⚠️ FIX: si Bodega tenía guardado un teléfono en el propio registro del
        // cliente (p.telefono), antes se ignoraba por completo — el teléfono solo
        // se tomaba de Clientes o del Excel. Si no había servicio coincidente en
        // Clientes, el teléfono desaparecía aunque siguiera guardado en Bodega.
        roster.push({inv:p,service,excel,status,level,detail,name:service?.nombre||p.nombre||excel?.name||'Sin nombre',payer:fieldText(service?.pagadoPor||service?.titular||''),phone:service?._phone||excel?.phone||fieldText(p.telefono)||'',profile:fieldText(service?.perfil)||fieldText(p.slot)||fieldText(excel?.profile),pin:fieldText(service?.pinPerfil)||fieldText(p.pin)||fieldText(excel?.pin),date:service?._date||excel?.date||'',actualAccount:service?._email||'',invIndex:Number.isInteger(Number(p._clientIndex))?Number(p._clientIndex):invIndex});
      });
      g.services.forEach((service,i)=>{
        if(used.has(i))return;
        const excel=takeExcel({name:service.nombre,phone:service._phone,profile:service.perfil});
        const expired=isExpired(service.fecha);
        // La cuenta puede estar perfectamente vinculada por correo aunque la
        // fila del cliente no esté dentro de inventario.clientes[]. Antes ambos
        // casos se rotulaban como "Solo en Clientes/Falta en Bodega", dando a
        // entender que la CUENTA no existía. Se separan las dos situaciones.
        const linkedAccount=!!g.inventoryAccounts.length&&!!service._email&&service._email===g.email;
        let status,detail;
        if(expired){
          status='vencido_sin_bodega';
          detail=linkedAccount?'Servicio vencido. La cuenta sí está vinculada, pero este perfil no figura en los cupos de Bodega.':'Servicio vencido y la cuenta no está vinculada en Bodega.';
        }else if(linkedAccount){
          status=hasExcelAudit&&!excel?'vinculado_sin_cupo_sin_excel':'vinculado_sin_cupo';
          detail=excel?'La cuenta está vinculada y el cliente coincide con el Excel, pero no encontré este perfil dentro de los cupos de Bodega.':'La cuenta está vinculada correctamente por correo, pero no encontré este perfil dentro de inventario.clientes[]; revise/sincronice el cupo de Bodega.';
        }else{
          status=hasExcelAudit&&!excel?'falta_excel_bodega':'falta_bodega';
          detail=excel?'Coincide entre Clientes y Excel, pero no existe una cuenta vinculada en Bodega.':(hasExcelAudit?'El servicio está en Clientes, pero no existe una cuenta vinculada en Bodega ni fila coincidente en el Excel.':'El servicio está en Clientes, pero no existe una cuenta vinculada en Bodega.');
        }
        roster.push({inv:null,service,excel,status,level:expired?'bad':'warn',detail,name:service.nombre||excel?.name||'Sin nombre',payer:fieldText(service.pagadoPor||service.titular||''),phone:service._phone||excel?.phone||'',profile:fieldText(service.perfil)||fieldText(excel?.profile),pin:fieldText(service.pinPerfil)||fieldText(excel?.pin),date:service._date||excel?.date||'',actualAccount:service._email||''});
      });
      g.excelRows.forEach((excel,i)=>{
        if(usedExcel.has(i))return;
        const expired=isExpired(excel.date);
        roster.push({inv:null,service:null,excel,status:expired?'solo_excel_vencido':'solo_excel',level:expired?'bad':'warn',detail:expired?'Permanece en el Excel con fecha vencida, pero ya no está en Clientes ni Bodega.':'Está en el Excel, pero no aparece en Clientes ni en Bodega.',name:excel.name||`Sin nombre · fila ${excel.row}`,payer:'',phone:excel.phone||'',profile:excel.profile||'',pin:excel.pin||'',date:excel.date||'',actualAccount:''});
      });

      const missingInventory=!g.inventoryAccounts.length;
      const inventoryPlatformCounts={};
      g.inventoryAccounts.forEach((a)=>{const p=canonPlatform(a.plataforma);inventoryPlatformCounts[p]=(inventoryPlatformCounts[p]||0)+1;});
      const duplicateDocs=Object.values(inventoryPlatformCounts).some((n)=>n>1);
      const overCapacity=!!g.capacidad&&Math.max(g.invClients.length,g.services.length)>g.capacidad;
      // Vista operativa simplificada: por perfil solo importa que el cliente
      // esté registrado en la cuenta correcta dentro de Clientes/TG. La falta
      // de vínculo de la CUENTA en Bodega se informa una sola vez a nivel de
      // cuenta, no como el mismo aviso repetido en cada perfil.
      const requiresPassword=auditRequiresPassword(g.family);
      const requiresEmail=auditRequiresEmail(g.family);
      const rosterIssues=roster.filter((r)=>{
        const service=r.service||null;
        if(!service)return true;
        if(isExpired(service.fecha))return true;
        const expected=email(g.email);
        const actual=email(service._email||service.correo);
        if(requiresEmail&&expected&&actual!==expected)return true;
        return false;
      }).length;
      const missingEmail=requiresEmail&&!g.email;
      // Las licencias sin correo conservan la llave estable creada al agrupar
      // la cuenta, de modo que también puedan marcarse como revisadas.
      const revisionKey=g.email?`${g.family}|${g.email}`:(!requiresEmail?g.key:'');
      const revision=revisionKey?revisions.get(revisionKey)||null:null;
      const missingPassword=requiresPassword&&!String(g.clave||'').trim();
      const recordedIncident=revision?.resultado==='incidencia';
      const internalIssueCount=rosterIssues+Number(missingInventory)+Number(duplicateDocs)+Number(overCapacity)+Number(missingEmail)+Number(missingPassword);
      const issueCount=internalIssueCount+Number(recordedIncident);
      const reviewAge=revision?daysSince(revision.revisadoAt):99999;
      // Una diferencia administrativa corregida no invalida la revisión real del
      // proveedor. Sí se solicita otra revisión si cambian los clientes o aparecen
      // más diferencias que las guardadas anteriormente.
      // R285 · vender o quitar un cliente NO borra la revisión: la cuenta sigue revisada hasta que se cumplan los 15 días.
      // Solo se pide otra revisión antes si aparecen MÁS diferencias que las que había al revisarla.
      const reviewDataChanged=!!revision&&internalIssueCount>Number(revision.diferencias||0);
      const reviewDue=!revision||reviewAge>=REVIEW_CYCLE_DAYS||reviewDataChanged;
      const occupied=g.inventoryAccounts.length?g.invClients.length:(g.services.length||g.excelRows.length);
      const maxExcelProfile=Math.max(0,...g.excelRows.map((x)=>Number(x.profile)||0));
      const capacity=g.capacidad||Math.max(occupied,maxExcelProfile);
      accounts.push({
        ...g,rawPlatforms:[...g.rawPlatforms],excelSheets:[...g.excelSheets],roster,missingInventory,duplicateDocs,overCapacity,rosterIssues,issueCount,
        requiresPassword,requiresEmail,missingEmail,missingPassword,recordedIncident,internalIssueCount,revisionKey,revision,reviewAge,reviewDataChanged,reviewDue,occupied,capacity,free:Math.max(0,capacity-occupied),clean:issueCount===0,
        saleType:accountSaleType(g),
        planHbo:/hbo/i.test(String(g.family||''))?((g.inventoryAccounts||[]).map((x)=>String(x.planHbo||'')).find(Boolean)||'sin_plan'):'' // R196v · planHbo solo consulta: Standard 3 / Platinum 5 (PDF 15/11/2026)
      });
    });

    accounts.sort((a,b)=>a.platform.localeCompare(b.platform)||Number(b.issueCount>0)-Number(a.issueCount>0)||String(a.email).localeCompare(String(b.email)));
    const clients=new Set(allServices.map(s=>s.clienteId||`${s._name}|${s._phone}`));
    const platforms={},platformRows={};accounts.forEach(a=>{platforms[a.family]=(platforms[a.family]||0)+1;platformRows[a.family]=(platformRows[a.family]||0)+a.roster.length;});
    return {
      accounts,platforms,platformRows,
      metrics:{clientes:clients.size,servicios:allServices.length,filasExcel:allExcelRows.length,registros:accounts.reduce((n,a)=>n+a.roster.length,0),cuentas:accounts.length,limpias:accounts.filter(a=>a.clean).length,conProblemas:accounts.filter(a=>a.issueCount>0).length,pendientesRevision:accounts.filter(a=>a.reviewDue).length,hasExcelAudit}
    };
  }

  function parseWorkbook(workbook,src){
    const sheets=[];
    const excelRows=[];
    workbook.worksheets.forEach((ws)=>{
      const sheetKey=norm(ws.name).replace(/[^a-z0-9_]/g,'');
      if(['revision','__sublichat_ids','resumen','dashboard','portada','instrucciones','configuracion'].includes(sheetKey))return;
      const h=findHeader(ws);if(!h)return;
      let platforms=platformsForSheet(ws.name);
      // También acepta hojas futuras cuyo nombre aún no esté en el catálogo,
      // siempre que tengan una columna de cuenta/correo. Si la hoja incluye
      // "Plataforma", cada fila usa su propio valor.
      if(!platforms.length&&!h.platform){
        const generic=h.email?canonPlatform(ws.name):'';
        if(!generic)return;
        platforms=[generic];
      }
      const rows=[];
      const seenPlatforms=new Set(platforms);
      let currentAccount='',currentPassword='',currentPlatforms=[...platforms];
      const rowNumbers=[];
      // eachRow visita todas las filas con contenido, incluso después de la
      // 2200. Así no se pierden cuentas y tampoco se recorren cientos de miles
      // de filas vacías que solo traen formato de Excel.
      ws.eachRow({includeEmpty:false},(row,rowNumber)=>{if(rowNumber>h.row)rowNumbers.push(rowNumber);});
      for(const r of rowNumbers){
        const row=ws.getRow(r);
        const directEmail=h.email?excelEmail(valueText(row.getCell(h.email).value)):'';
        const directPassword=h.password?String(valueText(row.getCell(h.password).value)||'').trim():'';
        if(directEmail){currentAccount=directEmail;currentPassword=directPassword;}
        const platformValue=h.platform?String(valueText(row.getCell(h.platform).value)||'').trim():'';
        if(platformValue){
          const detected=platformsForSheet(platformValue);
          const canonical=detected.length?detected:[canonPlatform(platformValue)].filter(Boolean);
          if(canonical.length)currentPlatforms=canonical;
        }
        const rowPlatforms=currentPlatforms.length?[...new Set(currentPlatforms)]:[...platforms];
        if(!rowPlatforms.length)continue;
        rowPlatforms.forEach((p)=>seenPlatforms.add(p));
        const name=h.name?String(valueText(row.getCell(h.name).value)||'').trim():'';
        const tel=h.phone?phone(valueText(row.getCell(h.phone).value)):'';
        const profile=h.profile?String(valueText(row.getCell(h.profile).value)||'').trim():'';
        const record={
          ws,sheet:ws.name,row:r,header:h,platforms:rowPlatforms,accountEmail:directEmail||currentAccount,directEmail,
          accountPassword:directPassword||currentPassword,
          name,tel,profile,pin:h.pin?String(valueText(row.getCell(h.pin).value)||'').trim():'',
          price:h.price?Number(valueText(row.getCell(h.price).value)||0)||0:0,
          expiry:h.expiry?dateKey(row.getCell(h.expiry).value):'',
          blank:!name&&!tel
        };
        rows.push(record);
        if(name||tel)excelRows.push(record);
      }
      platforms=[...seenPlatforms];
      if(rows.length)sheets.push({ws,header:h,platforms,rows});
    });

    const inv=buildInventoryMap(src);
    const live=(src.servicios||[]).map((s,i)=>{
      const plat=canonPlatform(s.plataforma||s.plataformaLabel);
      const invKey=`${plat}|${auditPersonKey(s.nombre)}`;
      let invItem=inv.byKey.get(invKey)||null;
      if(!invItem){
        const candidates=(inv.rows||[]).filter((row)=>row._plat===plat).map((row)=>({row,score:auditIdentityScore(row,s)})).filter((x)=>x.score>=150).sort((a,b)=>b.score-a.score);
        if(candidates.length&&(!candidates[1]||candidates[0].score!==candidates[1].score))invItem=candidates[0].row;
      }
      return {...s,_index:i,_used:false,_plat:plat,_name:auditPersonKey(s.nombre),_phone:phone(s.telefono),_email:email(s.correo),_date:dateKey(s.fecha),_inv:invItem,_invDuplicate:inv.duplicates.has(invKey)};
    });
    const livePhoneCount=new Map();
    live.forEach(s=>{if(s._phone){const k=`${s._plat}|${s._phone}`;livePhoneCount.set(k,(livePhoneCount.get(k)||0)+1);}});

    const exactRows=new Set(excelRows.filter(row=>live.some(s=>row.platforms.includes(s._plat)&&row.accountEmail&&s._email===row.accountEmail&&((row.name&&norm(row.name)===s._name)||(row.tel&&row.tel===s._phone)))));
    const orderedExcelRows=[...excelRows].sort((a,b)=>Number(exactRows.has(b))-Number(exactRows.has(a)));
    const items=[];
    const matched=[];
    for(const row of orderedExcelRows){
      let best=null,bestScore=-1;
      for(const s of live){
        if(s._used||!row.platforms.includes(s._plat))continue;
        const nameMatch=!!row.name&&!!s._name&&norm(row.name)===s._name;
        const phoneMatch=!!row.tel&&!!s._phone&&row.tel===s._phone;
        if(!nameMatch&&!phoneMatch)continue;
        if(phoneMatch&&!nameMatch&&(livePhoneCount.get(`${s._plat}|${s._phone}`)||0)>1&&row.accountEmail!==s._email)continue;
        let score=100+(nameMatch?45:0)+(phoneMatch?38:0);
        if(row.accountEmail&&s._email&&row.accountEmail===s._email)score+=55;
        if(row.profile&&s.perfil&&norm(row.profile)===norm(s.perfil))score+=8;
        if(score>bestScore){best=s;bestScore=score;}
      }
      if(!best){
        items.push({kind:'solo_excel',level:'bad',status:'Solo en Excel',detail:'No aparece como servicio activo en la base actual.',name:row.name||'Sin nombre',phone:row.tel,platform:row.platforms[0]||'',excelAccount:row.accountEmail,liveAccount:'',inventoryAccount:'',excelDate:row.expiry,liveDate:'',row});
        continue;
      }
      best._used=true;
      const accountDiff=!!row.accountEmail&&!!best._email&&row.accountEmail!==best._email;
      const inventoryDiff=!!best._inv&&!!best._inv.account&&!!best._email&&best._inv.account!==best._email;
      const dateDiff=!!row.expiry&&!!best._date&&row.expiry!==best._date;
      const duplicate=best._invDuplicate;
      let kind='ok',level='ok',status='Correcto',detail='Cliente, cuenta y fecha coinciden.';
      if(duplicate){kind='duplicado';level='bad';status='Duplicado';detail='El cliente aparece asignado en más de una cuenta del inventario.';}
      else if(inventoryDiff||accountDiff){kind='cuenta';level='bad';status='Revisar cuenta';detail=inventoryDiff?'La cuenta del servicio no coincide con la asignación del inventario.':'La cuenta del Excel no coincide con Sublichat.';}
      else if(dateDiff){kind='fecha';level='warn';status='Actualizar fecha';detail='La fecha del Excel es diferente a la fecha vigente en Sublichat.';}
      const item={kind,level,status,detail,name:best.nombre||row.name,phone:best._phone||row.tel,platform:best.plataformaLabel||best.plataforma||best._plat,excelAccount:row.accountEmail,liveAccount:best._email,inventoryAccount:best._inv?.account||'',excelDate:row.expiry,liveDate:best._date,row,service:best};
      items.push(item);matched.push(item);
    }

    for(const s of live.filter(x=>!x._used)){
      const invDiff=!!s._inv&&!!s._inv.account&&!!s._email&&s._inv.account!==s._email;
      const currentOk=!!s._inv&&!!s._inv.account&&!!s._email&&s._inv.account===s._email&&!s._invDuplicate;
      items.push({kind:'solo_sublichat',level:invDiff?'bad':(currentOk?'ok':'warn'),status:invDiff?'Revisar cuenta':(currentOk?'Base actual coincide':'Falta en Bodega'),detail:invDiff?'La cuenta del servicio difiere de la asignación en Bodega.':(currentOk?'Existe una sola vez en Clientes y está asignado a la misma cuenta en Bodega. El Excel se conserva únicamente como respaldo histórico.':'El servicio está activo en Clientes, pero todavía no está asignado en Bodega.'),currentOk,name:s.nombre||'Sin nombre',phone:s._phone,platform:s.plataformaLabel||s.plataforma||s._plat,excelAccount:'',liveAccount:s._email,inventoryAccount:s._inv?.account||'',excelDate:'',liveDate:s._date,service:s});
    }

    const correct=items.filter(x=>x.kind==='ok'||x.currentOk).length;
    const metrics={
      clientes:new Set(live.map(x=>x.clienteId||`${x._name}|${x._phone}`)).size,
      servicios:live.length,cuentas:(src.cuentas||[]).length,filasExcel:excelRows.length,correctos:correct,
      revision:items.length-correct,soloExcel:items.filter(x=>x.kind==='solo_excel').length,
      soloSublichat:items.filter(x=>x.kind==='solo_sublichat').length,fechaDistinta:items.filter(x=>x.kind==='fecha').length,
      cuentaDistinta:items.filter(x=>['cuenta','duplicado'].includes(x.kind)).length
    };
    return {workbook,sheets,items,matched,metrics};
  }

  async function readStoredFile(id,{showProgress=true}={}){
    if(!id)throw new Error('No se indicó qué archivo debe leerse.');
    const first=await api({accion:'control_leer_archivo',id,metaOnly:true});
    if(first.base64)return {base64:first.base64,archivo:first.archivo||null};
    const total=Math.max(0,Number(first.totalChunks||first.archivo?.chunks)||0);
    const expectedLength=Math.max(0,Number(first.base64Length)||0);
    if(!first.chunked||!total)throw new Error('El archivo respondió sin contenido. Actualice la página e intente nuevamente.');

    const parts=new Array(total);
    const concurrency=4;
    for(let start=1;start<=total;start+=concurrency){
      const indexes=[];for(let index=start;index<=Math.min(total,start+concurrency-1);index++)indexes.push(index);
      const loaded=await Promise.all(indexes.map((chunkIndex)=>api({accion:'control_leer_archivo',id,chunkIndex})));
      loaded.forEach((result,position)=>{
        const index=Number(result.chunkIndex)||indexes[position];
        const chunk=String(result.base64||'');
        if(!chunk)throw new Error(`El bloque ${index} del Excel llegó vacío.`);
        parts[index-1]=chunk;
      });
      if(showProgress){
        state.status=`Leyendo el Excel completo… ${Math.min(total,start+concurrency-1)} de ${total} bloques`;
        state.statusType='';paintStatus();
      }
    }
    if(parts.filter(Boolean).length!==total)throw new Error('El Excel no llegó completo. Vuelva a intentar.');
    const base64=parts.join('');
    if(expectedLength&&base64.length!==expectedLength)throw new Error('El Excel llegó incompleto. Vuelva a intentar.');
    return {base64,archivo:first.archivo||null};
  }

  async function loadTemplateBase64(force){
    if(state.templateBase64&&!force)return state.templateBase64;
    const id=state.meta?.plantilla?.id;if(!id)throw new Error('Primero cargue su Excel actual como plantilla.');
    const file=await readStoredFile(id,{showProgress:true});
    state.templateBase64=file.base64||'';
    return state.templateBase64;
  }

  async function analyze(force){
    if(!window.ExcelJS)throw new Error('No cargó el lector de Excel. Revise la conexión e intente nuevamente.');
    const src=source();
    if(!src.servicios.length&&!src.cuentas.length)throw new Error('La base actual de Clientes y Bodega todavía no terminó de cargar. Presione “Actualizar base”.');
    const raw=await loadTemplateBase64(force);
    const workbook=new ExcelJS.Workbook();
    await workbook.xlsx.load(base64ToBuffer(raw));
    state.analysis=parseWorkbook(workbook,src);state.accountAudit=null;
    return state.analysis;
  }

  function resultClass(item){return item.level==='ok'?'ok':(item.level==='warn'?'warn':'bad');}
  function resultFilter(item){
    if(state.filter==='all')return true;
    if(state.filter==='ok')return item.kind==='ok'||item.currentOk;
    if(state.filter==='revision')return item.kind!=='ok'&&!item.currentOk;
    if(state.filter==='solo_excel')return item.kind==='solo_excel';
    if(state.filter==='solo_sublichat')return item.kind==='solo_sublichat';
    if(state.filter==='cuenta')return ['cuenta','duplicado'].includes(item.kind);
    return true;
  }

  function maskAccount(v){return v||'—';}
  function filteredItems(){
    const q=norm(state.query);
    return (state.analysis?.items||[]).filter(resultFilter).filter(x=>!q||norm([x.name,x.phone,x.platform,x.excelAccount,x.liveAccount,x.inventoryAccount,x.status].join(' ')).includes(q));
  }

  const ROSTER_STATUS={
    ok:{label:'Coincide',icon:'✅',tone:'ok'},
    vencido:{label:'Vencido',icon:'⏰',tone:'warn'},
    duplicado:{label:'Duplicado',icon:'⛔',tone:'bad'},
    solo_bodega:{label:'Solo en Bodega',icon:'📦',tone:'bad'},
    otra_cuenta:{label:'Está en otra cuenta',icon:'↔️',tone:'bad'},
    falta_bodega:{label:'Cuenta no vinculada',icon:'⚠️',tone:'warn'},
    vinculado_sin_cupo:{label:'Cuenta vinculada · falta cupo',icon:'🔗',tone:'warn'},
    vinculado_sin_cupo_sin_excel:{label:'Vinculada · falta cupo/Excel',icon:'🔗',tone:'warn'},
    falta_excel:{label:'Falta en Excel',icon:'📘',tone:'warn'},
    excel_bodega:{label:'Excel + Bodega',icon:'🔄',tone:'warn'},
    falta_excel_bodega:{label:'Solo en Clientes',icon:'⚠️',tone:'warn'},
    solo_excel:{label:'Solo en Excel',icon:'📘',tone:'warn'},
    solo_excel_vencido:{label:'Excel vencido',icon:'🗑️',tone:'bad'},
    vencido_sin_bodega:{label:'Vencido y sin Bodega',icon:'🗑️',tone:'bad'}
  };

  function accountDateTime(v){
    const d=new Date(v||'');if(isNaN(d))return '—';
    try{return d.toLocaleString('es-HN',{timeZone:'America/Tegucigalpa',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});}
    catch(_){return d.toLocaleString('es-HN');}
  }

  function accountReviewDates(v){
    const d=new Date(v||'');
    if(isNaN(d))return {reviewed:'—',next:'—'};
    try{
      const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
      const get=(type)=>parts.find((x)=>x.type===type)?.value||'';
      const year=Number(get('year')),month=Number(get('month')),day=Number(get('day'));
      if(!year||!month||!day)throw new Error('Fecha inválida');
      const next=new Date(Date.UTC(year,month-1,day+REVIEW_CYCLE_DAYS,12));
      const pad=(n)=>String(n).padStart(2,'0');
      return {
        reviewed:`${pad(day)}/${pad(month)}/${year}`,
        next:`${pad(next.getUTCDate())}/${pad(next.getUTCMonth()+1)}/${next.getUTCFullYear()}`
      };
    }catch(_){
      const next=new Date(d);next.setDate(next.getDate()+REVIEW_CYCLE_DAYS);
      const format=(x)=>`${String(x.getDate()).padStart(2,'0')}/${String(x.getMonth()+1).padStart(2,'0')}/${x.getFullYear()}`;
      return {reviewed:format(d),next:format(next)};
    }
  }

  function accountReviewSchedule(a){
    if(a?._reviewScheduleCache)return a._reviewScheduleCache;
    const review=a?.revision;
    if(!review){
      const result={tone:'due',label:'🕒 PENDIENTE',rowText:'Nunca revisada',detail:'Esta cuenta aún no se ha revisado.',reviewed:'—',next:'—',isReviewed:false};
      if(a)a._reviewScheduleCache=result;
      return result;
    }
    const dates=accountReviewDates(review.revisadoAt);
    let result;
    if(review.resultado==='incidencia')result={tone:'bad',label:'⚠️ INCIDENCIA',rowText:`Revisada: ${dates.reviewed}`,detail:`Incidencia registrada el ${dates.reviewed}.`,reviewed:dates.reviewed,next:dates.next,isReviewed:false};
    else if(a.reviewDataChanged)result={tone:'due',label:'🕒 TOCA REVISAR',rowText:'Hay diferencias nuevas',detail:`Aparecieron diferencias nuevas después de revisarla el ${dates.reviewed}.`,reviewed:dates.reviewed,next:dates.next,isReviewed:false};
    else if(a.reviewDue)result={tone:'due',label:'🕒 TOCA REVISAR',rowText:`Venció: ${dates.next}`,detail:`Revisada: ${dates.reviewed} · debía revisarse: ${dates.next}`,reviewed:dates.reviewed,next:dates.next,isReviewed:false};
    else result={tone:'ok',label:'✅ REVISADA',rowText:`Próxima: ${dates.next}`,detail:`Revisada: ${dates.reviewed} · próxima revisión: ${dates.next}`,reviewed:dates.reviewed,next:dates.next,isReviewed:true};
    if(a)a._reviewScheduleCache=result;
    return result;
  }

  function reviewProgress(accounts){
    const list=Array.isArray(accounts)?accounts:[];
    const total=list.length;
    const reviewed=list.filter((a)=>accountReviewSchedule(a).isReviewed).length;
    const pending=Math.max(0,total-reviewed);
    // 100% significa que no queda ninguna cuenta pendiente, incluso en listas
    // grandes donde el redondeo de 199/200 antes mostraba 100%.
    const percent=total?(pending?Math.min(99,Math.round((reviewed/total)*100)):100):0;
    const tone=percent===100?'complete':(percent===0?'empty':(percent<50?'urgent':'partial'));
    const label=percent===100?'✅ Completa':(percent===0?'🔴 Sin revisar':(percent<50?'🟠 Urge avanzar':'🟡 Parcial'));
    return {total,reviewed,pending,percent,tone,label};
  }

  function platformSidebarHtml(audit){
    const items=Object.keys(audit.platforms||{}).map((family)=>{
      const accounts=audit.accounts.filter((a)=>a.family===family);
      return {family,name:auditPlatformLabel(family),ctas:audit.platforms[family]||0,...reviewProgress(accounts)};
    }).sort((a,b)=>a.percent-b.percent||b.pending-a.pending||a.name.localeCompare(b.name));
    const overall=reviewProgress(audit.accounts);
    // ⚠️ REDISEÑO 5: panel dividido — la lista de plataformas pasa a ser una
    // barra lateral fija (como un cliente de correo), en vez de una sección
    // que crece hacia abajo. Así nunca empuja la mesa de cuentas, sin importar
    // cuántas plataformas haya. En celular se acuesta arriba como tira
    // horizontal con scroll, por ancho.
    const item=(it,key,color,isTotal)=>`<button type="button" class="cm-split-item ${esc(it.tone)} ${state.accountPlatform===key?'on':''} ${isTotal?'total':''}" data-cm-audit-platform="${esc(key)}" title="${esc(`${it.label} · ${it.reviewed} de ${it.total} revisadas · ${it.ctas} cuentas`)}">
      <span class="cm-platform-dot" style="background:${color}" aria-hidden="true"></span>
      <span class="cm-split-item-name">${esc(it.name)}</span>
      <strong>${it.percent}%</strong>
    </button>`;
    const totalItem=item({...overall,name:'Todas'},'all','#168fd3',true);
    return `<aside class="cm-split-side"><div class="cm-split-side-scroll">${totalItem}${items.map((it)=>item(it,it.family,platformColor(it.family),false)).join('')}</div></aside>`;
  }

  const EXPIRY_SOON_DAYS=3;
  const AUDIT_PLATFORM_COLORS={
    netflix:'#e50914',vipnetflix:'#c9184a',disney:'#1769d2',hbomax:'#6f42c1',primevideo:'#00a8e1',
    paramount:'#1769d2',crunchyroll:'#f47521',vix:'#c000ff',viki:'#00a7c4',universal:'#078b80',
    spotify:'#1db954',spotifyfamiliar:'#1db954',youtube:'#ff0033',deezer:'#a238ff',canva:'#7d2ae8',gemini:'#4285f4',duolingo:'#58cc02',chatgpt:'#10a37f',
    appletv:'#555b66',star:'#7d30c9',office:'#d83b01',office2021:'#d83b01',windows10:'#0078d4',windows11:'#0067c0',adobeexpress:'#e60023',eset:'#008f83',
    magis:'#16a085',stellatv:'#f04438',stellatv1:'#f04438',stellatv2:'#f04438',stellatv3:'#f04438',oleada:'#1297a6',oleadatv1:'#1297a6',oleadatv3:'#1297a6',latintv:'#0f9f82',latintv1:'#0f9f82',latintv2:'#0f9f82',latintv3:'#0f9f82',latintv4:'#0f9f82',liontv:'#b7791f',liontv1:'#b7791f',liontv2:'#b7791f',liontv3:'#b7791f',liontv5:'#b7791f',evoutouch:'#3b5bdb',icomplay:'#e2231a',icomplay1:'#e2231a',icomplay2:'#e2231a',icomplay3:'#e2231a',icomplay5:'#e2231a',icomplay7:'#e2231a',evoutouch1:'#3b5bdb',evoutouch2:'#3b5bdb',evoutouch3:'#3b5bdb',iptv:'#64748b',vixmix:'#9c27b0',sin_plataforma:'#78909c'
  };

  function platformColor(family){return AUDIT_PLATFORM_COLORS[auditFamily(family)]||'#168fd3';}

  function daysUntil(v){
    const d=dateValue(v);if(!d)return null;
    const today=new Date();today.setHours(0,0,0,0);d.setHours(0,0,0,0);
    return Math.round((d-today)/86400000);
  }

  function accountLifecycle(a){
    const dayKey=serverDateKey();
    if(a?._lifecycleCache?.dayKey===dayKey)return a._lifecycleCache.value;
    const dated=(a.roster||[]).map((r)=>({row:r,days:daysUntil(r.date),date:dateValue(r.date)})).filter((x)=>x.days!=null);
    const expired=dated.filter((x)=>x.days<0);
    const soon=dated.filter((x)=>x.days>=0&&x.days<=EXPIRY_SOON_DAYS);
    const active=dated.filter((x)=>x.days>EXPIRY_SOON_DAYS);
    const noDate=Math.max(0,(a.roster||[]).length-dated.length);
    const future=dated.filter((x)=>x.days>=0).sort((x,y)=>x.days-y.days);
    const past=[...expired].sort((x,y)=>y.days-x.days);
    const tone=expired.length?'expired':(soon.length?'soon':(active.length?'active':'nodate'));
    const label=expired.length?'Con vencidos':(soon.length?'Próxima a vencer':(active.length?'Vigente':'Sin fecha'));
    const icon=expired.length?'🔴':(soon.length?'🟡':(active.length?'🟢':'⚪'));
    let nextText='Sin fechas registradas';
    if(future[0])nextText=`Próximo: ${dateLabel(future[0].row.date)}`;
    else if(past[0])nextText=`Último: ${dateLabel(past[0].row.date)}`;
    const value={expired:expired.length,soon:soon.length,active:active.length,noDate,tone,label,icon,nextText,nextDays:future[0]?.days??99999};
    if(a)a._lifecycleCache={dayKey,value};
    return value;
  }

  function accountsForSelectedPlatform(audit=state.accountAudit){
    const accounts=audit?.accounts||[];
    return state.accountPlatform==='all'?accounts.filter((a)=>a.family!=='spotifyfamiliar'):accounts.filter((a)=>a.family===state.accountPlatform); // R196r · Spotify Familiar se revisa por familia (no por «cuentas» genéricas)
  }

  // La tarjeta y su filtro deben usar la misma condición, incluida una cuenta
  // con incidencia pendiente aunque su última revisión sea reciente.
  function accountMatchesStatus(a,status){
    if(status==='reviewed')return accountReviewSchedule(a).isReviewed;
    if(status==='review_due')return !accountReviewSchedule(a).isReviewed;
    if(status==='problems')return !!a.issueCount;
    if(['expired','soon','active'].includes(status))return accountLifecycle(a).tone===status;
    return true;
  }

  function accountStatusCounts(accounts){
    const list=accounts||[];
    const counts={all:list.length,review_due:0,expired:0,reviewed:0};
    for(const a of list){
      for(const status of ['review_due','expired','reviewed']){
        if(accountMatchesStatus(a,status))counts[status]++;
      }
    }
    return counts;
  }

  function filteredAccounts(){
    const audit=state.accountAudit;
    const cacheKey=[state.accountPlatform,state.accountStatus,norm(state.accountQuery)].join('\u001f');
    if(state.filteredAccountsCache?.audit===audit&&state.filteredAccountsCache?.key===cacheKey)return state.filteredAccountsCache.items;
    const q=norm(state.accountQuery);
    const rank={expired:0,soon:1,nodate:2,active:3};
    const items=accountsForSelectedPlatform(audit).filter((a)=>{
      if(!accountMatchesStatus(a,state.accountStatus))return false;
      if(!q)return true;
      return norm([a.platform,a.email,a.clave,...a.roster.flatMap((r)=>[r.name,r.payer,r.phone,r.profile,r.pin,r.actualAccount,dateLabel(r.date)])].join(' ')).includes(q);
    }).sort((a,b)=>{
      const la=accountLifecycle(a),lb=accountLifecycle(b);
      return (rank[la.tone]??9)-(rank[lb.tone]??9)||la.nextDays-lb.nextDays||a.platform.localeCompare(b.platform)||String(a.email).localeCompare(String(b.email));
    });
    state.filteredAccountsCache={audit,key:cacheKey,items};
    return items;
  }

  function accountIssuesHtml(a){
    const list=[];
    if(a.missingEmail)list.push('⛔ Sin correo');
    if(a.missingPassword)list.push('🔑 Sin clave');
    // La falta de vínculo de Bodega se muestra junto al estado de revisión
    // de la cuenta, no repetida dentro de la lista de problemas de perfiles.
    if(a.duplicateDocs)list.push('📦 Cuenta repetida');
    if(a.overCapacity)list.push('🚨 Sobre capacidad');
    if(a.rosterIssues)list.push(`👥 ${a.rosterIssues} por revisar`);
    if(a.recordedIncident)list.push('⚠️ Incidencia manual abierta');
    if(a.reviewDataChanged)list.push('🔄 Diferencias nuevas desde la última revisión');
    if(!list.length)list.push('✅ Base interna coincide');
    return list.map((x)=>`<span class="cm-account-issue ${a.issueCount?'bad':'ok'}">${esc(x)}</span>`).join('');
  }

  // ⚠️ NUEVO: nota de referencia por perfil, guardada SOLO en este navegador
  // (localStorage) — nunca se manda a Firebase. Sirve para poner un recordatorio
  // rápido (ej. "(paga con Manuel)") sin afectar la base viva.
  function localNoteKey(account,row){
    return `cmNota::${account.key}::${norm(row.name||'')}::${norm(fieldText(row.profile)||'')}`;
  }
  function getLocalNote(key){
    try{return localStorage.getItem(key)||'';}catch(_){return '';}
  }
  function setLocalNote(key,value){
    try{value?localStorage.setItem(key,value):localStorage.removeItem(key);}catch(_){}
  }
  function toggleRosterNote(pointer){
    const {account,row}=auditRoster(pointer);if(!account||!row)return;
    const key=localNoteKey(account,row);
    state.editingNoteKey=state.editingNoteKey===key?'':key;
    render();
  }
  function saveRosterNote(pointer){
    const {account,row}=auditRoster(pointer);if(!account||!row)return;
    const key=localNoteKey(account,row);
    const host=root();
    const input=host?.querySelector(`[data-cm-note-input="${pointer}"]`);
    setLocalNote(key,input?String(input.value||'').trim():'');
    state.editingNoteKey='';
    render();
  }
  function cancelRosterNote(){
    state.editingNoteKey='';
    render();
  }

  function rosterRowHtml(r,account,accountIndex,rowIndex){
    const s=rosterMatchSummary(account,r);
    const statusIcon=s.complete?'✅':(s.tone==='warn'?'⚠️':'⛔');
    const rawProfile=fieldText(r.profile);
    const profile=rawProfile?(/^perfil\b/i.test(rawProfile)?rawProfile:`Perfil ${rawProfile}`):'Perfil sin indicar';
    const sources=[r.excel?`📘 Excel · ${r.excel.sheet} fila ${r.excel.row}`:'',r.service?'👤 Clientes':'',r.inv?'📦 Bodega':''].filter(Boolean);
    const pointer=`${accountIndex}:${rowIndex}`;
    const actions=[
      r.service?`<button class="cm-row-action edit" data-cm-edit-service="${pointer}">✏️ Editar</button>`:'',
      (r.inv&&!r.service)?`<button class="cm-row-action edit" data-cm-edit-inventory-client="${pointer}">✏️ Editar en Bodega</button>`:'',
      r.inv?`<button class="cm-row-action move" data-cm-remove-assignment="${pointer}">📤 Sacar</button>`:'',
      r.service?`<button class="cm-row-action delete" data-cm-delete-service="${pointer}">🗑️ Eliminar</button>`:'',
      r.excel&&!r.service&&!r.inv?`<button class="cm-row-action delete" data-cm-delete-excel="${pointer}">🗑️ Borrar del Excel</button>`:''
    ].filter(Boolean).join('');
    const noteKey=localNoteKey(account,r);
    const note=getLocalNote(noteKey);
    const editingNote=state.editingNoteKey===noteKey;
    const noteAction=`<button class="cm-row-action note" data-cm-note-toggle="${pointer}" title="Nota de referencia — se guarda solo en este navegador, no en Firebase">${note?'📝 Nota':'📝 +Nota'}</button>`;
    return `<div class="cm-roster-row ${s.tone}" title="${esc(r.detail||'')}">
      <div class="cm-roster-slot"><b>${esc(profile)}</b><small>${r.pin?`PIN ${esc(r.pin)}`:'Sin PIN'}</small><div class="cm-roster-sources">${sources.map((x)=>`<i>${esc(x)}</i>`).join('')}</div></div>
      <button class="cm-roster-client" data-cm-audit-client="${accountIndex}:${rowIndex}" title="Abrir este cliente"><b>${esc(r.name||'Sin nombre')}</b><small>${esc(r.phone||'Sin teléfono')}${note?` · (${esc(note)})`:''}</small></button>
      <div class="cm-roster-date"><b>${esc(dateLabel(r.date))}</b><small>Vencimiento</small></div>
      <span class="cm-roster-status ${s.tone}" title="${esc(s.detail||'')}">${statusIcon} ${esc(s.label)}</span>
      <div class="cm-roster-actions">${actions}${noteAction}</div>
      ${editingNote?`<div class="cm-roster-note-edit"><input type="text" class="cm-roster-note-input" data-cm-note-input="${pointer}" placeholder="Nota de referencia (solo en este navegador, no toca Firebase)" value="${esc(note)}"><button class="cm-row-action" data-cm-note-save="${pointer}">💾 Guardar</button><button class="cm-row-action" data-cm-note-cancel="1">✖ Cancelar</button></div>`:''}
    </div>`;
  }

  function accountCardHtml(a,i){
    const life=accountLifecycle(a);
    const expanded=state.expandedAccountKey===a.key;
    const review=a.revision;
    const saving=state.reviewSavingKey===a.key;
    const savedCorrect=review?.resultado==='correcta'&&!a.reviewDue;
    const okLabel=saving?'⏳ Guardando…':(savedCorrect?'✅ Coincidencia guardada':'✅ Revisada: coincide');
    const feedback=state.accountFeedback?.key===a.key?state.accountFeedback:null;
    const reviewSchedule=accountReviewSchedule(a);
    const reviewTone=reviewSchedule.tone;
    const excelOnlyAccount=!a.inventoryAccounts.length&&!a.services.length&&!a.excelRows.length&&a.excelAccountHeaders.length>0;
    const password=a.clave?esc(a.clave):(a.requiresPassword?'Sin clave guardada':'No usa clave');
    const identity=a.email||(a.requiresEmail?'CUENTA SIN CORREO':'LICENCIA / SERIAL');
    const roster=expanded?a.roster.map((r,j)=>rosterRowHtml(r,a,i,j)).join(''):'';
    return `<article class="cm-ledger-account ${life.tone} ${expanded?'is-open':''}" data-cm-account-key="${esc(a.key)}" style="--platform-color:${platformColor(a.family)}">
      <div class="cm-ledger-row">
        <div class="cm-ledger-platform-cell"><span class="cm-ledger-platform">${esc(a.platform)}</span><span class="cm-life-state ${life.tone}">${life.icon} ${esc(life.label)}</span></div>
        <div class="cm-ledger-identity"><b title="${esc(identity)}">${esc(identity)}</b><small>🔑 ${password}</small></div>
        <div class="cm-ledger-clients"><b>${a.roster.length}</b><small>${a.occupied}/${a.capacity||'—'} cupos</small></div>
        <div class="cm-ledger-expiry"><div><span class="expired">${life.expired} vencido${life.expired===1?'':'s'}</span><span class="soon">${life.soon} próximo${life.soon===1?'':'s'}</span><span class="active">${life.active} vigente${life.active===1?'':'s'}</span>${life.noDate?`<span class="nodate">${life.noDate} sin fecha</span>`:''}</div><small>${esc(life.nextText)}</small></div>
        <div class="cm-ledger-control"><span class="cm-control-diff ${a.issueCount?'bad':'ok'}">${a.issueCount?`⚠️ ${a.issueCount} diferencia${a.issueCount===1?'':'s'}`:'✅ Sin diferencias'}</span><span class="cm-review-box ${reviewTone}"><b>${esc(reviewSchedule.label)}</b><small>${esc(reviewSchedule.rowText)}</small></span></div>
        <button class="cm-ledger-toggle" data-cm-toggle-account="${esc(a.key)}" aria-expanded="${expanded?'true':'false'}">${expanded?'Cerrar':'Ver clientes'} <i>${expanded?'▲':'▼'}</i></button>
      </div>
      ${expanded?`<div class="cm-ledger-detail">
        <div class="cm-ledger-detail-head"><div><small>${a.excelRows.length} fila${a.excelRows.length===1?'':'s'} Excel · ${a.inventoryAccounts.length} registro${a.inventoryAccounts.length===1?'':'s'} en Bodega · ${a.services.length} servicio${a.services.length===1?'':'s'} en Clientes</small></div><div class="cm-ledger-detail-side"><span class="cm-review-state ${reviewTone}"><b>${esc(reviewSchedule.label)}</b><small>${esc(reviewSchedule.detail)}</small></span>${excelOnlyAccount?`<div class="cm-account-tools"><button class="cm-row-action delete" data-cm-delete-excel-account="${i}">🗑️ Borrar del Excel</button></div>`:''}</div></div>
        <div class="cm-account-issues">${accountIssuesHtml(a)}</div>
        <div class="cm-credentials">
          <div class="cm-credential"><span>${a.requiresEmail?'Correo de acceso':'Tipo de acceso'}</span><code>${esc(a.email||(a.requiresEmail?'—':'Licencia / serial'))}</code><button class="cm-copy" data-cm-copy-email="${i}" ${a.email?'':'disabled'}>📋 Copiar</button></div>
          <div class="cm-credential"><span>${a.requiresEmail?'Clave de la cuenta':'Serial / licencia'}</span><code class="cm-secret shown">${password}</code><button class="cm-copy" data-cm-copy-password="${i}" ${a.clave?'':'disabled'}>📋 Copiar</button></div>
        </div>
        <div class="cm-roster-head"><div><b>Clientes que deben estar aquí</b></div></div>
        <div class="cm-roster">${roster||'<div class="cm-empty cm-roster-empty">Esta cuenta no tiene clientes asignados.</div>'}</div>
        ${review?.nota?`<div class="cm-review-note"><b>Última nota:</b> ${esc(review.nota)}</div>`:''}
        ${feedback?`<div class="cm-review-note ${esc(feedback.type)}"><b>${esc(feedback.text)}</b></div>`:''}
        <div class="cm-account-review"><div><b>Revisión real del proveedor</b><small>Entre a la cuenta y compare. Se guarda en Firebase.</small></div><div class="cm-account-review-actions"><button class="cm-btn good" data-cm-review-ok="${esc(a.key)}" ${state.busy?'disabled':''}>${okLabel}</button><button class="cm-btn warn" data-cm-review-issue="${esc(a.key)}" ${state.busy?'disabled':''}>⚠️ Registrar incidencia</button>${review?.resultado==='incidencia'?`<button class="cm-btn danger" data-cm-review-delete="${esc(a.key)}" ${state.busy?'disabled':''}>🗑️ Eliminar incidencia</button>`:''}</div></div>
      </div>`:''}
    </article>`;
  }

  function platformTileMeta(family){
    const key=auditFamily(family);
    const visuals={
      all:{label:'Todas',short:'★',logo:''},
      netflix:{label:'Netflix',short:'N',logo:'/assets/platformas/netflix.jpg'},
      vipnetflix:{label:'Netflix VIP',short:'NV',logo:'/assets/platformas/netflix.jpg'},
      disney:{label:'Disney+',short:'D+',logo:'/assets/platformas/disney.jpg'},
      hbomax:{label:'HBO Max',short:'HBO',logo:'/assets/platformas/hbo.jpg'},
      primevideo:{label:'Prime Video',short:'PV',logo:'/assets/platformas/prime.jpg'},
      crunchyroll:{label:'Crunchyroll',short:'CR',logo:'/assets/platformas/crunchyroll.jpg'},
      universal:{label:'Universal+',short:'U+',logo:'/assets/platformas/universal.jpg'},
      vix:{label:'ViX',short:'ViX',logo:'/assets/platformas/vix.jpg'},
      vixmix:{label:'ViX / Viki',short:'VI',logo:'/assets/platformas/vix.jpg'},
      paramount:{label:'Paramount+',short:'P+',logo:'/assets/platformas/paramount.jpg'},
      spotify:{label:'Spotify',short:'SP',logo:'/assets/platformas/spotify.jpg'},
      deezer:{label:'Deezer',short:'DZ',logo:'/assets/platformas/deezer.jpg'},
      spotifyfamiliar:{label:'Spotify Familiar',short:'SF',logo:'/assets/platformas/spotify.jpg'}, // R196f
      youtube:{label:'YouTube',short:'YT',logo:'/assets/platformas/youtube.jpg'},
      canva:{label:'Canva',short:'Ca',logo:'/assets/platformas/canva.jpg'},
      gemini:{label:'Gemini',short:'Ge',logo:'/assets/platformas/gemini.jpg'},
      chatgpt:{label:'ChatGPT',short:'AI',logo:'/assets/platformas/chatgpt.jpg'},
      duolingo:{label:'Duolingo',short:'Du',logo:'/assets/platformas/duolingo.jpg'},
      office:{label:'Office 365',short:'Of',logo:'/assets/platformas/office365.jpg'},
      office2021:{label:'Office 2021',short:'O21',logo:'/assets/platformas/office365.jpg'},
      windows10:{label:'Windows 10',short:'W10',logo:'/assets/platformas/windows10.jpg'},
      windows11:{label:'Windows 11',short:'W11',logo:'/assets/platformas/windows11.jpg'},
      adobeexpress:{label:'Adobe Express',short:'Ae',logo:'/assets/platformas/adobeexpress.jpg'},
      eset:{label:'ESET',short:'ES',logo:'/assets/platformas/eset.jpg'},
      viki:{label:'Viki Rakuten',short:'VK',logo:'/assets/platformas/viki.jpg'},
      appletv:{label:'Apple TV',short:'AP',logo:'/assets/platformas/appletv.jpg'},
      oleada:{label:'Oleada TV',short:'OL',logo:'/assets/platformas/oleada-tv.jpg'},
      oleadatv1:{label:'Oleada TV (1)',short:'OL',logo:'/assets/platformas/oleada-tv.jpg'},
      oleadatv3:{label:'Oleada TV (3)',short:'OL',logo:'/assets/platformas/oleada-tv.jpg'},
      stellatv:{label:'Stella TV',short:'ST',logo:'/assets/platformas/stella-tv.jpg'},
      stellatv1:{label:'Stella TV (1)',short:'ST',logo:'/assets/platformas/stella-tv.jpg'},
      stellatv2:{label:'Stella TV (2)',short:'ST',logo:'/assets/platformas/stella-tv.jpg'},
      stellatv3:{label:'Stella TV (3)',short:'ST',logo:'/assets/platformas/stella-tv.jpg'},
      latintv:{label:'LatinTV',short:'LA',logo:'/assets/platformas/latin-tv.jpg'},
      latintv1:{label:'LatinTV (1)',short:'LA',logo:'/assets/platformas/latin-tv.jpg'},
      latintv2:{label:'LatinTV (2)',short:'LA',logo:'/assets/platformas/latin-tv.jpg'},
      latintv3:{label:'LatinTV (3)',short:'LA',logo:'/assets/platformas/latin-tv.jpg'},
      latintv4:{label:'LatinTV (4)',short:'LA',logo:'/assets/platformas/latin-tv.jpg'},
      liontv:{label:'Lion TV',short:'LI',logo:'/assets/platformas/iptv.jpg'},
      liontv1:{label:'Lion TV (1)',short:'LI',logo:'/assets/platformas/iptv.jpg'},
      liontv2:{label:'Lion TV (2)',short:'LI',logo:'/assets/platformas/iptv.jpg'},
      liontv3:{label:'Lion TV (3)',short:'LI',logo:'/assets/platformas/iptv.jpg'},
      liontv5:{label:'Lion TV (5)',short:'LI',logo:'/assets/platformas/iptv.jpg'},
      evoutouch:{label:'Nanotech',short:'NA',logo:'/assets/platformas/iptv.jpg'},
      evoutouch1:{label:'Nanotech (1)',short:'NA',logo:'/assets/platformas/iptv.jpg'},
      evoutouch2:{label:'Nanotech (2)',short:'NA',logo:'/assets/platformas/iptv.jpg'},
      evoutouch3:{label:'Nanotech (3)',short:'NA',logo:'/assets/platformas/iptv.jpg'},
      icomplay:{label:'ICOMPLAY',short:'IC',logo:'/assets/platformas/icomplay.jpg'},
      icomplay1:{label:'ICOMPLAY (1)',short:'IC',logo:'/assets/platformas/icomplay.jpg'},icomplay2:{label:'ICOMPLAY (2)',short:'IC',logo:'/assets/platformas/icomplay.jpg'},icomplay3:{label:'ICOMPLAY (3)',short:'IC',logo:'/assets/platformas/icomplay.jpg'},
      icomplay5:{label:'ICOMPLAY (5)',short:'IC',logo:'/assets/platformas/icomplay.jpg'},icomplay7:{label:'ICOMPLAY (7)',short:'IC',logo:'/assets/platformas/icomplay.jpg'},
      iptv:{label:'IPTV',short:'IP',logo:'/assets/platformas/iptv.jpg'},
      iptv1:{label:'IPTV (1)',short:'IP',logo:'/assets/platformas/iptv.jpg'},
      iptv3:{label:'IPTV (3)',short:'IP',logo:'/assets/platformas/iptv.jpg'},
      iptv4:{label:'IPTV (4)',short:'IP',logo:'/assets/platformas/iptv.jpg'},
      magis:{label:'TV Digital',short:'TV',logo:'/assets/platformas/iptv.jpg'},
      sin_plataforma:{label:'Sin plataforma',short:'?',logo:''}
    };
    return visuals[key]||{label:auditPlatformLabel(family),short:auditPlatformLabel(family).slice(0,2).toUpperCase(),logo:''};
  }

  function platformLogoHtml(meta,cls='cm-platform-tile-logo',color='#64748b'){
    if(meta?.logo)return `<span class="${cls}" style="background:#fff"><img src="${esc(meta.logo)}" alt="${esc(meta.label||'Plataforma')}" loading="lazy" onerror="this.parentNode.classList.add('fallback');this.remove()"><i>${esc(meta.short||'')}</i></span>`;
    return `<span class="${cls} fallback" style="background:${color}"><i>${esc(meta?.short||'')}</i></span>`;
  }

  function platformOrder(items){
    return [...items].sort((a,b)=>a.percent-b.percent||a.name.localeCompare(b.name,'es',{numeric:true}));
  }

  function platformTilesData(audit=state.accountAudit){
    const groups=Object.keys(audit?.platforms||{}).map((family)=>{
      const accounts=(audit.accounts||[]).filter((a)=>a.family===family);
      const meta=platformTileMeta(family);
      const sp=family==='spotifyfamiliar'&&window.SublichatSpotifyCM&&window.SublichatSpotifyCM.resumen?window.SublichatSpotifyCM.resumen():null; // R196r · Spotify Familiar: % de familias revisadas
      return {family,name:meta.label,short:meta.short,logo:meta.logo,color:platformColor(family),count:accounts.length,...reviewProgress(accounts),...(sp&&sp.total?{count:sp.total,percent:sp.percent}:{})};
    });
    return platformOrder(groups);
  }

  function workspaceStatusCards(accounts){
    const counts=accountStatusCounts(accounts);
    return [
      {key:'all',label:'Todas',value:counts.all,icon:'▦'},
      {key:'review_due',label:'Revisar',value:counts.review_due,icon:'◔'},
      {key:'expired',label:'Vencidos',value:counts.expired,icon:'✉'},
      {key:'reviewed',label:'Revisados',value:counts.reviewed,icon:'✓'}
    ];
  }

  function selectedAccountData(){
    const visible=state.accountVisible||[];
    if(!visible.length)return null;
    let account=visible.find((a)=>a.key===state.expandedAccountKey)||null;
    if(!account){ account=visible[0]; state.expandedAccountKey=account.key; }
    return account;
  }

  function accountPrimaryClient(a){
    return (a.roster||[]).find((r)=>norm(r.name)) || a.roster?.[0] || null;
  }

  function accountListRowsHtml(selected){
    return state.accountVisible.map((a,i)=>{
      const primary=accountPrimaryClient(a);
      const life=accountLifecycle(a);
      const review=accountReviewSchedule(a);
      const isSelected=selected&&selected.key===a.key;
      const tone=life.tone==='expired'?'bad':(life.tone==='soon'?'warn':'ok');
      return `<button type="button" class="cm-account-list-row ${isSelected?'is-selected':''}" data-cm-select-account="${esc(a.key)}">
        <span class="cm-account-list-num">${i+1}</span>
        <span class="cm-account-list-main"><b>${esc(a.email||'Sin cuenta')}</b><small>${esc(primary?.name||'Sin cliente principal')}</small>${saleTypeTag(a)}</span>
        <span class="cm-account-list-info">
          <span class="cm-account-list-meta"><small>${a.saleType&&a.saleType.code==='cuenta_completa'?'1 cliente · exclusiva':`${esc(String((a.roster||[]).length))}/${esc(String(a.capacity||0))} perfiles`}</small>${a.planHbo?`<small>${esc({standard:'HBO Standard',platinum:'HBO Platinum',sin_plan:'HBO · plan sin definir'}[a.planHbo]||'')}</small>`:''}<small>${esc(review.rowText)}</small></span><!-- R196v · planHbo (consulta) -->
          <span class="cm-account-list-state ${tone}">${esc(life.label)}</span>
          <span class="cm-account-list-date">${esc(life.nextText)}</span>
        </span>
        <span class="cm-account-list-arrow">›</span>
      </button>`;
    }).join('');
  }

  function rosterMatchSummary(account,row){
    // Regla solicitada para Control Maestro (Sublicuentas y Geisell):
    // el estado visible del PERFIL se basa solo en Clientes/TG + cuenta.
    // Excel y el vínculo general de Bodega ya no convierten cada perfil en
    // "Cuenta no vinculada". Ese aviso pertenece a la cuenta completa.
    const service=row?.service||null;
    const expectedAccount=email(account?.email);
    const tgAccount=email(service?._email||service?.correo);
    const requiresEmail=account?.requiresEmail!==false;

    if(service&&requiresEmail&&expectedAccount&&tgAccount&&tgAccount!==expectedAccount){
      return {label:'OTRA CUENTA',tone:'bad',complete:false,detail:`El cliente sí está en la base de datos del TG, pero figura en ${tgAccount}.`};
    }
    if(service&&requiresEmail&&expectedAccount&&!tgAccount){
      return {label:'REVISAR',tone:'warn',complete:false,detail:'El cliente está en la base de datos del TG, pero su registro no tiene una cuenta asociada para comprobar que pertenece a este correo.'};
    }
    if(service&&isExpired(service.fecha)){
      return {label:'VENCIDO',tone:'warn',complete:false,detail:'El cliente está registrado en esta cuenta y en la base de datos del TG, pero el servicio está vencido.'};
    }
    if(service&&(!requiresEmail||!expectedAccount||tgAccount===expectedAccount)){
      return {label:'COINCIDE',tone:'ok',complete:true,detail:'El cliente está registrado en esta cuenta y en la base de datos del TG.'};
    }
    if(!service&&(row?.inv||row?.excel)){
      return {label:'NO ESTÁ EN TG',tone:'bad',complete:false,detail:'El cliente figura en la cuenta o en su respaldo, pero no aparece como servicio en la base de datos del TG.'};
    }
    return {label:'REVISAR',tone:'warn',complete:false,detail:'No hay información suficiente en la base del TG para confirmar este cliente.'};
  }

  function rosterRowsCompactHtml(account){
    const accountIndex=state.accountVisible.findIndex((x)=>x.key===account.key);
    return (account.roster||[]).map((r,rowIndex)=>{
      const s=rosterMatchSummary(account,r);
      const payer=fieldText(r.payer);
      const showPayer=!!payer&&auditPersonKey(payer)!==auditPersonKey(r.name);
      const pointer=`${accountIndex}:${rowIndex}`;
      const differentAccount=r.actualAccount&&email(r.actualAccount)!==email(account.email);
      return `<div class="cm-client-row ${s.tone}">
        <div class="cm-client-cell num">${rowIndex+1}</div>
        <div class="cm-client-heading">
          <button type="button" class="cm-client-cell link cm-client-name" data-cm-audit-client="${pointer}" title="Ver ficha del cliente"><b>${esc(r.name||'Sin nombre')}</b>${showPayer?`<small class="cm-paid-by">💳 Pagado por: ${esc(payer)}</small>`:''}${getLocalNote(localNoteKey(account,r))?`<small>${esc(getLocalNote(localNoteKey(account,r)))}</small>`:''}</button>
          <span class="cm-roster-status cm-client-match ${s.tone} ${s.complete?'is-complete':''}" title="${esc(s.detail||'')}">${esc(s.label)}</span>
        </div>
        <div class="cm-client-cell cm-client-profile"><small class="cm-field-label">PIN</small><b>${r.pin?esc(r.pin):'Sin PIN'}</b></div>
        <div class="cm-client-cell cm-client-contact"><small class="cm-field-label">Teléfono</small><b>${esc(r.phone||'Sin teléfono')}</b>${differentAccount?`<small class="cm-account-mismatch">Cuenta asignada: ${esc(r.actualAccount)}</small>`:''}</div>
        <div class="cm-client-cell cm-client-expiry"><small class="cm-field-label">Vencimiento</small><b>${esc(r.date?dateLabel(r.date):'Sin fecha')}</b></div>
        <div class="cm-client-cell end"><div class="cm-client-actions">${r.service?`<button class="cm-row-action edit" data-cm-edit-service="${pointer}">Editar</button>`:''}${r.inv?`<button class="cm-row-action move" data-cm-remove-assignment="${pointer}">Sacar</button>`:''}${r.service?`<button class="cm-row-action delete" data-cm-delete-service="${pointer}">Eliminar</button>`:''}${r.excel&&!r.service&&!r.inv?`<button class="cm-row-action delete" data-cm-delete-excel="${pointer}">Borrar Excel</button>`:''}${`<button class="cm-row-action note" data-cm-note-toggle="${pointer}">${getLocalNote(localNoteKey(account,r))?'Nota':'+Nota'}</button>`}</div>${state.editingNoteKey===localNoteKey(account,r)?`<div class="cm-inline-note"><input data-cm-note-input="${pointer}" value="${esc(getLocalNote(localNoteKey(account,r)))}" placeholder="Nota rápida..."><div><button class="cm-row-action edit" data-cm-note-save="${pointer}">Guardar</button><button class="cm-row-action" data-cm-note-cancel>Cancelar</button></div></div>`:''}${s.detail?`<details class="cm-client-review-details"><summary>Detalle de revisión</summary><p>${esc(s.detail)}</p></details>`:''}</div>
      </div>`;
    }).join('');
  }

  function selectedAccountPanelHtml(account){
    if(!account)return `<section class="cm-account-detail"><div class="cm-empty">Seleccione una cuenta para ver a la derecha sus clientes, estado, credenciales y acciones.</div></section>`;
    const life=accountLifecycle(account);
    const review=accountReviewSchedule(account);
    const password=account.clave?esc(account.clave):'Sin clave guardada';
    const index=state.accountVisible.findIndex((x)=>x.key===account.key);
    return `<section class="cm-account-detail">
      <div class="cm-account-detail-head">
        <div>
          <h4>Clientes de esta cuenta</h4>
          <p><b>COINCIDE</b> en verde: el cliente está registrado en esta cuenta y en la base de datos del TG.</p>
        </div>
        <div class="cm-detail-side">
          ${account.saleType&&account.saleType.code==='cuenta_completa'?'<span class="cm-detail-badge">🔐 Cuenta completa · 1 cliente</span>':`<span class="cm-detail-badge">👥 ${(account.roster||[]).length} perfiles</span>`}${saleTypeTag(account)}
          <span class="cm-detail-review ${esc(review.tone)}">${review.isReviewed?'Cuenta revisada':'Cuenta por revisar'}</span>
          ${account.missingInventory?'<span class="cm-detail-review due">Cuenta no vinculada</span>':''}
        </div>
      </div>
      <div class="cm-account-summary">
        <div class="cm-account-summary-main">
          ${platformLogoHtml(platformTileMeta(account.family),'cm-account-logo',platformColor(account.family))}
          <div><b>${esc(account.email||'Sin cuenta')}</b><small>${esc(account.platform||auditPlatformLabel(account.family))} · ${account.saleType&&account.saleType.code==='cuenta_completa'?'CUENTA COMPLETA (exclusiva)':account.saleType&&account.saleType.code==='revisar'?'REVISAR TIPO':`${(account.roster||[]).length}/${account.capacity||0} perfiles · PERFIL COMPARTIDO`}</small></div>
        </div>
        <div class="cm-account-summary-metrics">
          <span class="cm-pill">${esc(life.label)}</span>
          <span class="cm-pill ${esc(review.tone)}">${esc(review.label)}</span>
        </div>
      </div>
      <div class="cm-account-credentials-modern">
        <div class="cm-credential-card"><span>Correo / usuario</span><b>${esc(account.email||'—')}</b><button class="cm-copy" data-cm-copy-email="${index}" ${account.email?'':'disabled'}>Copiar</button></div>
        <div class="cm-credential-card"><span>Clave</span><b class="mono">${password}</b><button class="cm-copy" data-cm-copy-password="${index}" ${account.clave?'':'disabled'}>Copiar</button></div>
      </div>
      <div class="cm-account-detail-actions">
        <button class="cm-btn good" data-cm-review-ok="${esc(account.key)}" ${state.busy?'disabled':''}>✅ Marcar revisada</button>
        <button class="cm-btn warn" data-cm-review-issue="${esc(account.key)}" ${state.busy?'disabled':''}>⚠️ Registrar incidencia</button>
        <button class="cm-btn danger" data-cm-delete-account="${index}" ${state.busy?'disabled':''}>🗑️ Eliminar cuenta</button>
      </div>
      ${review?.nota?`<div class="cm-review-note"><b>Última nota:</b> ${esc(review.nota)}</div>`:''}
      <div class="cm-client-table">
        <div class="cm-client-table-body">${rosterRowsCompactHtml(account)||'<div class="cm-empty cm-roster-empty">Esta cuenta no tiene clientes asignados.</div>'}</div>
      </div>
    </section>`;
  }

  function accountResultsHtml(){
    const all=filteredAccounts();
    state.accountVisible=all.slice(0,Math.max(1,state.accountLimit||DEFAULT_ACCOUNT_LIMIT));
    const selected=selectedAccountData();
    const remaining=Math.max(0,all.length-state.accountVisible.length);
    const next=Math.min(ACCOUNT_PAGE_SIZE,remaining);
    return `<div class="cm-workspace-grid">
      <section class="cm-account-list-panel">
        <div class="cm-account-list-head"><div><h4>Cuentas de ${esc(state.accountPlatform==='all'?'todas las plataformas':auditPlatformLabel(state.accountPlatform))}</h4><p>Seleccione un correo para ver sus clientes.</p></div><div class="cm-account-count-pill">${state.accountVisible.length} / ${all.length}</div></div>
        <div class="cm-account-list-body">${accountListRowsHtml(selected)||'<div class="cm-empty cm-account-no-results">No hay cuentas con este filtro.</div>'}</div>
        ${remaining?`<div class="cm-load-more" data-cm-load-more-sentinel><button class="cm-btn primary" data-cm-action="show-more-accounts">Cargar ${next} cuentas más</button><small>Quedan ${remaining} cuentas. Al llegar aquí se cargarán automáticamente.</small></div>`:''}
      </section>
      ${selectedAccountPanelHtml(selected)}
    </div>`;
  }

  function homeDashboardHtml(audit){
    const tiles=platformTilesData(audit);
    return `<section class="cm-panel cm-home-panel">
      <div class="cm-home-compact">
        <div class="cm-home-compact-copy">
          <h3>🏠 Inicio de Control Maestro</h3>
          <p>Seleccione una plataforma para abrir sus cuentas. El listado detallado solo carga cuando usted entra a trabajar.</p>
        </div>
        <div class="cm-home-compact-actions">
          <button class="cm-btn primary" data-cm-open-workspace="all">Ver todas las cuentas</button>
          <button class="cm-btn" data-cm-action="review">🔎 Revisar ahora</button>
          <button class="cm-btn good" data-cm-action="generate-download" ${state.busy?'disabled':''}>📥 Descargar Excel</button>
          <button class="cm-btn" data-cm-action="save-backup" ${state.busy?'disabled':''}>☁️ Backup ahora</button>
        </div>
      </div>
      <p class="cm-platform-order-hint">Cuentas revisadas: de menor a mayor porcentaje · 100% al final.</p>
      <div class="cm-home-platforms">${tiles.map((it)=>`<button type="button" class="cm-platform-tile" data-cm-open-workspace="${esc(it.family)}" aria-label="Abrir ${esc(it.name)}">${platformLogoHtml(it,'cm-platform-tile-logo',it.color)}<b>${esc(it.percent)}%</b><small>${esc(it.name)}</small><em>Abrir</em></button>`).join('')}</div>
    </section>`;
  }

  function workspaceHeaderHtml(audit){
    const tiles=platformTilesData(audit);
    const scopedAccounts=accountsForSelectedPlatform(audit);
    const selectedName=state.accountPlatform==='all'?'Todas las plataformas':auditPlatformLabel(state.accountPlatform);
    const selectedMeta=platformTileMeta(state.accountPlatform==='all'?'all':state.accountPlatform);
    const selectedColor=state.accountPlatform==='all'?'#2563eb':platformColor(state.accountPlatform);
    const progress=reviewProgress(scopedAccounts);
    const cards=workspaceStatusCards(scopedAccounts);
    return `<section class="cm-panel cm-workspace-panel">
      <div class="cm-workspace-top">
        <button class="cm-btn" data-cm-go-home>← Inicio</button>
      </div>
      <p class="cm-platform-order-hint">Cuentas revisadas: de menor a mayor porcentaje · 100% al final.</p>
      <div class="cm-platform-row">${tiles.map((it)=>`<button type="button" class="cm-platform-tile ${state.accountPlatform===it.family?'on':''}" data-cm-audit-platform="${esc(it.family)}" title="${esc(it.name)}">${platformLogoHtml(it,'cm-platform-tile-logo',it.color)}<b>${esc(it.percent)}%</b><small>${esc(it.name)}</small></button>`).join('')}</div>
      ${state.accountPlatform==='spotifyfamiliar'?'':`<div class="cm-workspace-search"><label class="cm-search"><span aria-hidden="true">⌕</span><input id="cmAccountSearch" aria-label="Buscar cuenta, cliente, correo, perfil o PIN" value="${esc(state.accountQuery)}" placeholder="Buscar cuenta, cliente, correo, perfil o PIN…"></label></div>`}<!-- R196r · Spotify Familiar: familias reales (sin la lista genérica que mezclaba madres e invitados) -->
      <div class="cm-selected-platform">
        <div class="cm-selected-platform-head">
          <div class="cm-selected-platform-main">${platformLogoHtml(selectedMeta,'cm-selected-platform-logo',selectedColor)}<div><h3>${esc(selectedName)}</h3><p>${state.accountPlatform==='spotifyfamiliar'?'Familias reales · revisión por correo':`${scopedAccounts.length} cuentas totales`}</p></div></div>
          ${state.accountPlatform==='spotifyfamiliar'?'':`<div class="cm-selected-progress"><div class="cm-selected-progress-bar"><i style="width:${progress.percent}%"></i></div><b>${progress.percent}%</b></div>`}
        </div>
        ${state.accountPlatform==='spotifyfamiliar'?'':`<div class="cm-status-cards">${cards.map((card)=>`<button type="button" class="cm-status-card ${state.accountStatus===card.key?'on':''}" data-cm-audit-status="${card.key}"><span class="cm-status-icon">${card.icon}</span><span><small>${esc(card.label)}</small><b>${card.value}</b></span></button>`).join('')}</div>`}
      </div>
      ${state.accountPlatform==='spotifyfamiliar'?'<div id="cmSpotifyFamilias"></div>':''}<!-- R196 · solo Spotify Premium Familiar: 5 espacios por correo -->
      <div id="cmAccountResults">${state.accountPlatform==='spotifyfamiliar'?'':accountResultsHtml()}</div>
    </section>`;
  }

  function accountAuditHtml(){
    const audit=state.accountAudit;
    const loadError=source().error;
    if(loadError&&!audit?.accounts?.length)return `<section class="cm-panel"><div class="cm-status err" role="alert">${esc(loadError)} Presione Actualizar datos para reintentar.</div></section>`;
    if(!audit?.accounts?.length)return `<section class="cm-panel"><div class="cm-empty">Todavía no cargaron las cuentas de Firebase. Presione <b>Actualizar datos</b>.</div></section>`;
    const excelNote=audit.metrics.hasExcelAudit?'':`<div class="cm-excel-pending">⏳ El cruce con el Excel histórico todavía no cargó completo; los datos se actualizarán solos al terminar.</div>`;
    return `${loadError?`<div class="cm-status err" role="alert">${esc(loadError)} Se conserva la última lectura completa.</div>`:''}${state.accountView==='home'?homeDashboardHtml(audit):workspaceHeaderHtml(audit)}${excelNote}`;
  }

  function kpisHtml(){
    const m=state.accountAudit?.metrics||{};
    const accounts=state.accountAudit?.accounts||[];
    const life=accounts.map(accountLifecycle);
    const expired=life.filter((x)=>x.tone==='expired').length,soon=life.filter((x)=>x.tone==='soon').length,active=life.filter((x)=>x.tone==='active').length;
    return `<div class="cm-kpis">
      <div class="cm-kpi"><b>${m.cuentas??'—'}</b><span>Cuentas agrupadas</span></div>
      <div class="cm-kpi bad"><b>${expired}</b><span>🔴 Cuentas con vencidos</span></div>
      <div class="cm-kpi warn"><b>${soon}</b><span>🟡 Próximas a vencer</span></div>
      <div class="cm-kpi good"><b>${active}</b><span>🟢 Cuentas vigentes</span></div>
      <div class="cm-kpi ${m.conProblemas?'bad':'good'}"><b>${m.conProblemas??'—'}</b><span>Diferencias internas</span></div>
    </div>`;
  }

  function templateHtml(){
    const t=state.meta?.plantilla;
    return `<section class="cm-panel">
      <div class="cm-panel-head"><div><h3>📘 Formato descargable del respaldo</h3><p>El Excel anterior queda únicamente como formato de salida. Su trabajo diario se hace arriba con la información viva de Firebase.</p></div><span class="cm-template-state ${t?'ok':''}">${t?'✅ Formato activo':'⚠️ Falta formato'}</span></div>
      ${t?`<div class="cm-note"><b>${esc(t.filename)}</b> · ${Number(t.size||0).toLocaleString('es-HN')} bytes · cargado ${esc(String(t.createdAt||'').replace('T',' ').slice(0,16))}</div>`:'<div class="cm-note">Cargue una sola vez el Excel “Sublicuentas streaming”. No se publica dentro de la web; queda protegido para generar sus respaldos.</div>'}
      <div class="cm-actions" style="margin-top:11px">
        <label class="cm-file-btn ${state.busy?'off':''}">📤 ${t?'Reemplazar plantilla':'Cargar Excel actual'}<input id="cmTemplateFile" type="file" accept=".xlsx"></label>
        ${t?'<button class="cm-btn" data-cm-action="download-template">⬇️ Descargar plantilla</button>':''}
        <button class="cm-btn" data-cm-action="refresh-data" ${state.busy?'disabled':''}>${state.refreshing?'⏳ Actualizando…':'🔄 Actualizar datos'}</button>
        ${t?'<button class="cm-btn primary" data-cm-action="review">🔎 Revisar ahora</button>':''}
      </div>
      <div class="cm-hint">Para corregir algo, abra el cliente o la cuenta desde la revisión. Después presione “Revisar ahora”; no necesita escribirlo otra vez en Excel.</div>
    </section>`;
  }

  function reviewHtml(){
    if(!state.analysis)return `<details class="cm-panel cm-details"><summary><span><b>📎 Cruce histórico con el Excel</b><small>Opcional: cargue el formato y presione “Revisar ahora” para comparar también las filas antiguas.</small></span><i>Ver</i></summary></details>`;
    const all=filteredItems();state.visible=all.slice(0,300);
    const filters=[['revision','Revisar'],['cuenta','Cuentas'],['solo_sublichat','Nuevos para respaldo'],['solo_excel','Solo Excel'],['ok','Correctos'],['all','Todos']];
    const rows=state.visible.map((x,i)=>`<tr>
      <td><div class="cm-client"><b>${esc(x.name||'Sin nombre')}</b><small>${esc(x.phone||'Sin teléfono')}</small></div></td>
      <td><span class="cm-platform">${esc(x.platform||'—')}</span></td>
      <td>${esc(maskAccount(x.excelAccount))}</td><td>${esc(maskAccount(x.liveAccount))}</td><td>${esc(maskAccount(x.inventoryAccount))}</td>
      <td>${esc(dateLabel(x.excelDate))}</td><td>${esc(dateLabel(x.liveDate))}</td>
      <td><span class="cm-result ${resultClass(x)}">${esc(x.status)}</span></td>
      <td><div class="cm-inline-actions"><button class="cm-mini" data-cm-client="${i}" title="Abrir cliente">👤</button><button class="cm-mini" data-cm-account="${i}" title="Abrir cuenta">📦</button>${x.kind==='solo_excel'?`<button class="cm-mini" data-cm-delete-historical-excel="${i}" title="Borrar únicamente del Excel">🗑️</button>`:''}</div></td>
    </tr>`).join('');
    return `<details class="cm-panel cm-details">
      <summary><span><b>📎 Cruce histórico con el Excel</b><small>Comparación opcional entre el formato antiguo, Clientes y Bodega.</small></span><i>${state.analysis.metrics.revision?state.analysis.metrics.revision+' diferencias':'Todo coincide'} · Ver</i></summary>
      <div class="cm-details-body">
      <div class="cm-toolbar"><label class="cm-search"><span>⌕</span><input id="cmSearch" value="${esc(state.query)}" placeholder="Cliente, teléfono, plataforma o cuenta…"></label><div class="cm-filters">${filters.map(([k,l])=>`<button class="cm-filter ${state.filter===k?'on':''}" data-cm-filter="${k}">${l}</button>`).join('')}</div></div>
      <div class="cm-table-wrap">${rows?`<table class="cm-table"><thead><tr><th>Cliente</th><th>Plataforma</th><th>Cuenta Excel</th><th>Cuenta Sublichat</th><th>Cuenta inventario</th><th>Fecha Excel</th><th>Fecha actual</th><th>Resultado</th><th>Acciones</th></tr></thead><tbody>${rows}</tbody></table>`:'<div class="cm-empty">No hay registros con este filtro.</div>'}</div>
      ${all.length>state.visible.length?`<div class="cm-hint">Mostrando 300 de ${all.length} resultados. Use la búsqueda para encontrar un cliente específico.</div>`:''}
      <div class="cm-actions" style="margin-top:12px"><button class="cm-btn good" data-cm-action="generate-download">📥 Generar y descargar Excel</button><button class="cm-btn" data-cm-action="save-backup">🛡️ Guardar respaldo sin descargar</button></div>
      </div>
    </details>`;
  }

  function backupsHtml(){
    const list=state.meta?.respaldos||[];
    return `<section class="cm-panel"><div class="cm-panel-head"><div><h3>🛡️ Respaldos privados</h3><p>Se guarda una copia al generar y una copia automática al abrir el módulo; máximo ${state.meta?.dailyLimit||2} por día.</p></div><span class="cm-template-state">${list.length} versiones</span></div>
      <div class="cm-backups">${list.length?list.slice(0,12).map((b)=>`<div class="cm-backup"><div><b>${esc(b.filename)}</b><small>${esc(String(b.createdAt||'').replace('T',' ').slice(0,16))} · ${b.metricas?.servicios??'—'} servicios · ${b.metricas?.revision??'—'} para revisar</small></div><div class="cm-backup-actions"><button class="cm-mini" data-cm-download="${esc(b.id)}" title="Descargar">⬇️</button><button class="cm-mini" data-cm-restore="${esc(b.id)}" title="Usar como plantilla">↩️</button></div></div>`).join(''):'<div class="cm-empty">Todavía no hay respaldos generados.</div>'}</div>
    </section>`;
  }

  function render(){
    const host=root();if(!host)return;
    if(!state.busy&&state.pendingSyncMessage){
      state.accountAudit=null;state.accountFeedback=null;
      state.status=state.pendingSyncMessage;state.statusType='good';state.pendingSyncMessage='';
    }
    if(!isAdmin()){host.innerHTML='<div class="cm-empty">Este módulo está habilitado únicamente para Sublicuentas y Geisell.</div>';return;}
    const liveSource=source();
    const needsHistoricalAnalysis=!!state.meta?.plantilla;
    const initialReady=!!state.meta&&liveSource.ready&&(!needsHistoricalAnalysis||!!state.analysis);
    if(!initialReady){
      if(liveSource.error&&!liveSource.ready){host.innerHTML=`<div class="cm-empty">⚠️ ${esc(liveSource.error)}<br><small>Control Maestro no mostrará porcentajes parciales. Vuelva a intentarlo cuando regrese la conexión.</small><div style="margin-top:12px"><button class="cm-btn primary" id="cmInitialRetry">🔄 Reintentar</button></div></div>`;const retry=host.querySelector('#cmInitialRetry');if(retry)retry.onclick=()=>{state.status='';state.statusType='';state.metaRetryCount=0;state.booted=false;boot();};return;}
      if(state.statusType==='error'&&state.status){host.innerHTML=`<div class="cm-empty">⚠️ ${esc(state.status.replace(/^⚠️\s*/,''))}<br><small>No se mostrará una vista parcial ni porcentajes provisionales.</small><div style="margin-top:12px"><button class="cm-btn primary" id="cmInitialRetry">🔄 Reintentar carga completa</button></div></div>`;const retry=host.querySelector('#cmInitialRetry');if(retry)retry.onclick=()=>{state.status='';state.statusType='';state.metaRetryCount=0;if(!state.meta)state.booted=false;if(state.meta?.plantilla&&!state.analysis)autoAnalyzeWithRetry(0);else boot();render();};return;}
      host.innerHTML='<div class="cm-loading"><div><div class="cm-spinner"></div>Cargando datos reales de Control Maestro…<small style="display:block;margin-top:8px">Clientes + Bodega + cruce histórico</small></div></div>';return;
    }
    if(!state.accountAudit||state.accountAudit._forAnalysis!==state.analysis||state.accountAudit._sourceVersion!==liveSource.version){
      state.accountAudit=buildAccountAudit(liveSource,state.analysis);
      state.accountAudit._forAnalysis=state.analysis;
      state.accountAudit._sourceVersion=liveSource.version;
    }
    const controlScreen=document.getElementById('screen-control-cuentas');
    const expanded=state.controlExpanded||document.fullscreenElement===controlScreen||controlScreen?.classList.contains('cm-control-expanded');
    host.innerHTML=`<div class="cm-shell cm-size-${esc(state.uiSize)}" data-build="${BUILD}">
      <header class="cm-hero cm-hero-modern">
        <div class="cm-title">
          <div class="cm-title-icon">💠</div>
          <div>
            <h2>Hola, ${esc(controlUserLabel())} 👋</h2>
            <p>Gestione sus cuentas por plataforma de forma simple y centralizada. <span class="cm-build-tag" title="Si sube un archivo nuevo y este texto no cambia, el navegador está mostrando una copia guardada. Haga Ctrl+Shift+R para forzar la versión nueva.">v.${esc(BUILD.slice(-8))}</span></p>
          </div>
        </div>
        <div class="cm-hero-actions">
          <div class="cm-refresh-top-wrap">
            <button class="cm-btn primary cm-refresh-top ${state.refreshing?'is-loading':''}" data-cm-action="refresh-data" ${state.busy?'disabled':''}>${state.refreshing?'⏳ Actualizando datos…':'🔄 Actualizar datos'}</button>
            <small>${esc(refreshTimeLabel())}</small>
          </div>
          <button class="cm-btn cm-expand" data-cm-action="toggle-fullscreen">${expanded?'↙️ Modo normal':'⛶ Pantalla completa'}</button>
          <span class="cm-private">🔒 ${esc(controlUserLabel())}</span>
        </div>
      </header>
      <div class="cm-reading-bar"><div><b>👓 Tamaño de lectura</b><small>Puede ajustarlo sin cambiar el tamaño del resto de Sublichat.</small></div><div class="cm-size-options" role="group" aria-label="Tamaño del texto"><button data-cm-size="normal" class="${state.uiSize==='normal'?'on':''}" aria-pressed="${state.uiSize==='normal'}">Normal</button><button data-cm-size="large" class="${state.uiSize==='large'?'on':''}" aria-pressed="${state.uiSize==='large'}">Grande</button><button data-cm-size="xlarge" class="${state.uiSize==='xlarge'?'on':''}" aria-pressed="${state.uiSize==='xlarge'}">Muy grande</button></div></div>
      ${accountAuditHtml()}
      <div class="cm-status ${state.statusType==='error'?'err':(state.statusType==='good'?'good':'')}" role="status" aria-live="polite">${esc(state.status)}</div>
      <details class="cm-details cm-tools-details">
        <summary><span><b>Herramientas, revisión y respaldos</b><small>Formato Excel e historial de copias guardadas.</small></span><i>Presione para abrir</i></summary>
        <div class="cm-details-body">${templateHtml()}${reviewHtml()}${backupsHtml()}</div>
      </details>
    </div>`;
    bind();
    if(state.accountPlatform==='spotifyfamiliar'&&window.SublichatSpotifyCM)window.SublichatSpotifyCM.montar(host.querySelector('#cmSpotifyFamilias')); // R196
    if(expanded){
      state.controlExpanded=true;
      requestAnimationFrame(persistControlExpanded);
      setTimeout(persistControlExpanded,60);
    }
  }

  function armAccountAutoLoad(container){
    try{accountLoadObserver?.disconnect();}catch(_){}
    accountLoadObserver=null;
    const sentinel=container?.querySelector?.('[data-cm-load-more-sentinel]');
    if(!sentinel||typeof IntersectionObserver==='undefined')return;
    accountLoadObserver=new IntersectionObserver((entries)=>{
      if(!entries.some((entry)=>entry.isIntersecting)||state.busy||state.refreshing)return;
      try{accountLoadObserver?.disconnect();}catch(_){}
      accountLoadObserver=null;
      handleAction('show-more-accounts');
    },{root:null,rootMargin:'420px 0px 420px 0px',threshold:0.01});
    accountLoadObserver.observe(sentinel);
  }

  // Vuelve a atar únicamente los botones que viven dentro de la mesa de cuentas
  // (#cmAccountResults). Se llama tanto en el render completo como en la
  // actualización liviana que dispara la búsqueda, para no tener que reconstruir
  // toda la pantalla ni el campo de búsqueda cada vez que se filtra.
  function bindAccountResults(container){
    if(!container)return;
    // En algunos navegadores el menú principal de Sublichat detiene la propagación
    // antes de que llegue al listener delegado del Control Maestro. Por eso estas
    // acciones críticas se enlazan también directamente a cada elemento.
    container.querySelectorAll('[data-cm-select-account]').forEach(b=>b.onclick=(ev)=>{ev.preventDefault();ev.stopPropagation();selectAccount(b.dataset.cmSelectAccount);});
    container.querySelectorAll('[data-cm-action="show-more-accounts"],[data-cm-action="show-all-accounts"]').forEach(b=>b.onclick=()=>handleAction(b.dataset.cmAction));
    container.querySelectorAll('[data-cm-reveal-account]').forEach(b=>b.onclick=()=>toggleAccountSecret(Number(b.dataset.cmRevealAccount)));
    container.querySelectorAll('[data-cm-copy-email]').forEach(b=>b.onclick=()=>copyAccountValue(Number(b.dataset.cmCopyEmail),'email'));
    container.querySelectorAll('[data-cm-copy-password]').forEach(b=>b.onclick=()=>copyAccountValue(Number(b.dataset.cmCopyPassword),'password'));
    container.querySelectorAll('[data-cm-open-audit]').forEach(b=>b.onclick=()=>openAuditAccount(Number(b.dataset.cmOpenAudit)));
    container.querySelectorAll('[data-cm-audit-client]').forEach(b=>b.onclick=()=>openAuditClient(b.dataset.cmAuditClient));
    container.querySelectorAll('[data-cm-edit-service]').forEach(b=>b.onclick=()=>editAuditService(b.dataset.cmEditService));
    container.querySelectorAll('[data-cm-delete-service]').forEach(b=>b.onclick=()=>deleteAuditService(b.dataset.cmDeleteService));
    container.querySelectorAll('[data-cm-delete-excel]').forEach(b=>b.onclick=()=>askDeleteExcelBackupRow(b,b.dataset.cmDeleteExcel));
    container.querySelectorAll('[data-cm-remove-assignment]').forEach(b=>b.onclick=()=>askRemoveAuditAssignment(b,b.dataset.cmRemoveAssignment));
    container.querySelectorAll('[data-cm-edit-inventory-client]').forEach(b=>b.onclick=()=>editAuditInventoryClient(b.dataset.cmEditInventoryClient));
    container.querySelectorAll('[data-cm-edit-account]').forEach(b=>b.onclick=()=>editAuditAccount(Number(b.dataset.cmEditAccount)));
    container.querySelectorAll('[data-cm-delete-account]').forEach(b=>b.onclick=()=>deleteAuditAccount(Number(b.dataset.cmDeleteAccount)));
    container.querySelectorAll('[data-cm-delete-excel-account]').forEach(b=>b.onclick=()=>deleteExcelOnlyAccount(Number(b.dataset.cmDeleteExcelAccount)));
    armAccountAutoLoad(container);
    container.querySelectorAll('[data-cm-review-ok]').forEach(b=>b.onclick=()=>saveAccountReview(b.dataset.cmReviewOk,'correcta'));
    container.querySelectorAll('[data-cm-review-issue]').forEach(b=>b.onclick=()=>saveAccountReview(b.dataset.cmReviewIssue,'incidencia'));
    container.querySelectorAll('[data-cm-review-delete]').forEach(b=>b.onclick=()=>deleteAccountIncident(b.dataset.cmReviewDelete));
    container.querySelectorAll('[data-cm-note-toggle]').forEach(b=>b.onclick=()=>toggleRosterNote(b.dataset.cmNoteToggle));
    container.querySelectorAll('[data-cm-note-save]').forEach(b=>b.onclick=()=>saveRosterNote(b.dataset.cmNoteSave));
    container.querySelectorAll('[data-cm-note-cancel]').forEach(b=>b.onclick=()=>cancelRosterNote());
  }

  // Actualiza solamente la mesa de cuentas (conteo + tarjetas) sin tocar el
  // resto de la pantalla ni el campo de búsqueda. Así el input nunca se destruye
  // mientras la persona escribe y el teclado del celular no se cierra.
  function updateAccountResults(){
    const host=root();if(!host)return;
    const results=host.querySelector('#cmAccountResults');if(!results)return;
    results.innerHTML=accountResultsHtml();
    bindAccountResults(results);
  }

  function openWorkspace(platform='all'){
    state.accountView='workspace';
    state.accountPlatform=platform||'all';
    state.accountStatus='all';
    state.accountQuery='';
    state.accountLimit=DEFAULT_ACCOUNT_LIMIT;
    state.expandedAccountKey='';
    state.filteredAccountsCache=null;
    // Fuerza a reconstruir el cruce con la fuente viva antes de pintar la lista.
    // Evita el caso en que el inicio muestra porcentajes pero la vista de cuentas
    // se abre con una colección cacheada vacía.
    const liveSource=source();
    if(!state.accountAudit||state.accountAudit._sourceVersion!==liveSource.version){
      state.accountAudit=buildAccountAudit(liveSource,state.analysis);
      state.accountAudit._forAnalysis=state.analysis;
      state.accountAudit._sourceVersion=liveSource.version;
    }
    render();
  }

  const CM_ACCIONES_ESCRITURA='[data-cm-review-ok],[data-cm-review-issue],[data-cm-review-delete],[data-cm-delete-account],[data-cm-delete-service],[data-cm-delete-excel],[data-cm-delete-excel-account],[data-cm-delete-historical-excel],[data-cm-remove-assignment],[data-cm-edit-service],[data-cm-edit-inventory-client],[data-cm-note-toggle],[data-cm-note-save],[data-cm-restore],[data-cm-action="save-backup"],[data-cm-action="review"],[data-sp-revisada],[data-sp-incidencia],[data-sp-resync],.cm-excel-delete-ok';
  function cmSoloLecturaMovil(){try{return window.matchMedia('(max-width: 767.98px)').matches;}catch(_){return false;}}
  window.SublichatCMSoloLecturaMovil=cmSoloLecturaMovil;
  function controlDelegatedClick(event){
    const host=root();
    if(!host||!host.contains(event.target))return;
    const el=event.target.closest('[data-cm-size],[data-cm-go-home],[data-cm-open-workspace],[data-cm-audit-platform],[data-cm-audit-status],[data-cm-select-account]');
    if(!el||!host.contains(el))return;
    event.preventDefault();
    event.stopPropagation();
    if(el.dataset.cmSize){setUiSize(el.dataset.cmSize);return;}
    if(el.hasAttribute('data-cm-go-home')){state.accountView='home';state.accountQuery='';state.expandedAccountKey='';state.filteredAccountsCache=null;render();return;}
    if(el.dataset.cmOpenWorkspace!=null){openWorkspace(el.dataset.cmOpenWorkspace||'all');return;}
    if(el.dataset.cmAuditPlatform!=null){state.accountView='workspace';state.accountPlatform=el.dataset.cmAuditPlatform||'all';state.accountStatus='all';state.accountQuery='';state.accountLimit=DEFAULT_ACCOUNT_LIMIT;state.expandedAccountKey='';state.filteredAccountsCache=null;render();return;}
    if(el.dataset.cmAuditStatus!=null){state.accountView='workspace';state.accountStatus=el.dataset.cmAuditStatus||'all';state.accountLimit=DEFAULT_ACCOUNT_LIMIT;state.expandedAccountKey='';state.filteredAccountsCache=null;render();return;}
    if(el.dataset.cmSelectAccount!=null){selectAccount(el.dataset.cmSelectAccount);return;}
  }

  function bind(){
    const host=root();if(!host)return;
    host.querySelectorAll('[data-cm-action]').forEach(b=>b.onclick=()=>handleAction(b.dataset.cmAction));
    host.querySelectorAll('[data-cm-size]').forEach(b=>b.onclick=(ev)=>{ev.preventDefault();ev.stopPropagation();setUiSize(b.dataset.cmSize);});
    host.querySelectorAll('[data-cm-go-home]').forEach(b=>b.onclick=(ev)=>{ev.preventDefault();ev.stopPropagation();state.accountView='home';state.accountQuery='';state.expandedAccountKey='';state.filteredAccountsCache=null;render();});
    host.querySelectorAll('[data-cm-open-workspace]').forEach(b=>b.onclick=(ev)=>{ev.preventDefault();ev.stopPropagation();openWorkspace(b.dataset.cmOpenWorkspace||'all');});
    host.querySelectorAll('[data-cm-audit-platform]').forEach(b=>b.onclick=(ev)=>{ev.preventDefault();ev.stopPropagation();state.accountView='workspace';state.accountPlatform=b.dataset.cmAuditPlatform||'all';state.accountStatus='all';state.accountQuery='';state.accountLimit=DEFAULT_ACCOUNT_LIMIT;state.expandedAccountKey='';state.filteredAccountsCache=null;render();});
    host.querySelectorAll('[data-cm-audit-status]').forEach(b=>b.onclick=(ev)=>{ev.preventDefault();ev.stopPropagation();state.accountView='workspace';state.accountStatus=b.dataset.cmAuditStatus||'all';state.accountLimit=DEFAULT_ACCOUNT_LIMIT;state.expandedAccountKey='';state.filteredAccountsCache=null;render();});
    const file=host.querySelector('#cmTemplateFile');if(file)file.onchange=()=>uploadTemplate(file.files?.[0]);
    const aq=host.querySelector('#cmAccountSearch');
    if(aq)aq.oninput=()=>{
      state.accountQuery=aq.value;state.filteredAccountsCache=null;
      clearTimeout(accountSearchTimer);
      accountSearchTimer=setTimeout(()=>{state.accountLimit=DEFAULT_ACCOUNT_LIMIT;updateAccountResults();},180);
    };
    bindAccountResults(host);
    host.querySelectorAll('[data-cm-filter]').forEach(b=>b.onclick=()=>{state.filter=b.dataset.cmFilter;render();});
    const q=host.querySelector('#cmSearch');
    if(q)q.oninput=()=>{
      state.query=q.value;
      clearTimeout(clientSearchTimer);
      clientSearchTimer=setTimeout(()=>{render();setTimeout(()=>{const el=document.getElementById('cmSearch');if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length);}},0);},180);
    };
    host.querySelectorAll('[data-cm-client]').forEach(b=>b.onclick=()=>openClient(state.visible[Number(b.dataset.cmClient)]));
    host.querySelectorAll('[data-cm-account]').forEach(b=>b.onclick=()=>openAccount(state.visible[Number(b.dataset.cmAccount)]));
    host.querySelectorAll('[data-cm-delete-historical-excel]').forEach(b=>b.onclick=()=>askDeleteExcelBackupRow(b,'',state.visible[Number(b.dataset.cmDeleteHistoricalExcel)]));
    host.querySelectorAll('[data-cm-download]').forEach(b=>b.onclick=()=>downloadStored(b.dataset.cmDownload));
    host.querySelectorAll('[data-cm-restore]').forEach(b=>b.onclick=()=>restoreStored(b.dataset.cmRestore));
  }

  function selectAccount(key){
    if(!key)return;
    state.expandedAccountKey=String(key);
    updateAccountResults();
  }

  function toggleAccountDetails(key){
    state.expandedAccountKey=state.expandedAccountKey===key?'':key;
    render();
    setTimeout(()=>{
      const button=[...document.querySelectorAll('[data-cm-select-account]')].find((x)=>x.dataset.cmSelectAccount===key);
      if(button&&state.expandedAccountKey===key)button.closest('.cm-ledger-account')?.scrollIntoView({block:'nearest',behavior:'smooth'});
    },0);
  }

  function toggleAccountSecret(index){
    const a=state.accountVisible[index];if(!a?.clave)return;
    if(state.revealedAccounts.has(a.key))state.revealedAccounts.delete(a.key);else state.revealedAccounts.add(a.key);
    render();
  }

  async function copyText(value,label){
    if(!value)return setStatus(`No hay ${label} para copiar.`,'error');
    try{
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(String(value));
      else{
        const area=document.createElement('textarea');area.value=String(value);area.style.position='fixed';area.style.opacity='0';document.body.appendChild(area);area.select();document.execCommand('copy');area.remove();
      }
      setStatus(`✅ ${label} copiado.`,'good');
    }catch(_){setStatus(`No se pudo copiar ${label}. Mantenga presionado sobre el dato para copiarlo.`,'error');}
  }

  function copyAccountValue(index,type){
    const a=state.accountVisible[index];if(!a)return;
    return copyText(type==='password'?a.clave:a.email,type==='password'?'Clave':'Correo');
  }

  function openAuditAccount(index){
    const a=state.accountVisible[index];if(!a)return;
    openAccount({inventoryAccount:a.email,liveAccount:a.email,platform:a.platform});
  }

  function openAuditClient(pointer){
    const [ai,ri]=String(pointer||'').split(':').map(Number);
    const r=state.accountVisible[ai]?.roster?.[ri];if(!r)return;
    openClient(r.service||{name:r.name,phone:r.phone});
  }

  function auditRoster(pointer){
    const [ai,ri]=String(pointer||'').split(':').map(Number);
    const account=state.accountVisible[ai]||null;
    return {account,row:account?.roster?.[ri]||null,accountIndex:ai,rowIndex:ri};
  }

  function mutationMessage(text,type='good'){
    state.status=text;state.statusType=type;
    try{if(typeof window.mostrarToast==='function')window.mostrarToast(text);}catch(_){}
  }

  function restoreExcelDeleteButton(holder){
    const original=holder?._cmOriginalButton;
    if(holder?.isConnected&&original)holder.replaceWith(original);
  }

  function setExcelDeleteInline(holder,text,tone='working'){
    if(!holder?.isConnected)return;
    holder.className=`cm-excel-delete-confirm ${tone}`;
    holder.innerHTML=`<b>${esc(text)}</b>`;
  }

  function askDeleteExcelBackupRow(button,pointer,historicalItem=null){
    if(!button?.isConnected||state.busy)return;
    const holder=document.createElement('span');
    holder.className='cm-excel-delete-confirm';
    holder._cmOriginalButton=button;
    holder._cmView=captureControlView();
    holder.innerHTML='<b>¿Borrar del Excel?</b><button type="button" class="cm-excel-delete-cancel">Cancelar</button><button type="button" class="cm-excel-delete-ok">Sí, borrar</button>';
    button.replaceWith(holder);
    holder.querySelector('.cm-excel-delete-cancel').onclick=(event)=>{event.stopPropagation();restoreExcelDeleteButton(holder);};
    holder.querySelector('.cm-excel-delete-ok').onclick=async(event)=>{
      event.stopPropagation();
      setExcelDeleteInline(holder,'⏳ Borrando del Excel…');
      const result=await deleteExcelBackupRow(pointer,historicalItem,holder);
      if(result.ok||!holder.isConnected)return;
      holder.className='cm-excel-delete-confirm error';
      holder.innerHTML=`<b>⚠️ ${esc(result.message||'No se pudo borrar.')}</b><button type="button" class="cm-excel-delete-back">Volver</button>`;
      holder.querySelector('.cm-excel-delete-back').onclick=(e)=>{e.stopPropagation();restoreExcelDeleteButton(holder);};
    };
  }

  function restoreRemoveAssignmentButton(holder){
    const original=holder?._cmOriginalButton;
    if(holder?.isConnected&&original)holder.replaceWith(original);
  }

  function setRemoveAssignmentInline(holder,text,tone='working'){
    if(!holder?.isConnected)return;
    holder.className=`cm-excel-delete-confirm ${tone}`;
    holder.innerHTML=`<b>${esc(text)}</b>`;
  }

  // La confirmación nativa del navegador (confirm/alert) cierra el modo de
  // pantalla completa en Chrome. Se confirma dentro de la misma fila y se
  // captura la asignación antes de cualquier recarga para no depender de un
  // índice visual que pueda cambiar mientras se guarda en Firebase.
  function askRemoveAuditAssignment(button,pointer){
    if(!button?.isConnected||state.busy)return;
    const {account,row}=auditRoster(pointer);
    if(!account||!row?.inv){
      mutationMessage('⚠️ La asignación cambió. Presione “Actualizar datos” e intente nuevamente.','error');
      return;
    }
    const rawIndex=Number(row.invIndex);
    const payload={
      docId:String(row.inv._accountId||''),
      clienteIndex:Number.isInteger(rawIndex)?rawIndex:-1,
      nombreCliente:row.inv.nombre||row.name||'',
      slot:fieldText(row.inv.slot)||row.profile||'',
      rowName:row.name||row.inv.nombre||'este cliente',
      accountEmail:account.email||'Sin correo',
      platform:account.platform||'Sin plataforma',
      accountKey:account.key||''
    };
    const holder=document.createElement('span');
    holder.className='cm-excel-delete-confirm';
    holder._cmOriginalButton=button;
    holder._cmView=captureControlView();
    holder._cmPayload=payload;
    button.replaceWith(holder);
    if(!payload.docId){
      holder.classList.add('error');
      holder.innerHTML='<b>⚠️ Esta asignación no tiene ID de Bodega.</b><button type="button" class="cm-excel-delete-back">Volver</button>';
      holder.querySelector('.cm-excel-delete-back').onclick=(event)=>{event.stopPropagation();restoreRemoveAssignmentButton(holder);};
      return;
    }
    holder.innerHTML=`<b>¿Sacar a ${esc(payload.rowName)} solo de Bodega?</b><button type="button" class="cm-excel-delete-cancel">Cancelar</button><button type="button" class="cm-excel-delete-ok">Sí, sacar</button>`;
    holder.querySelector('.cm-excel-delete-cancel').onclick=(event)=>{event.stopPropagation();restoreRemoveAssignmentButton(holder);};
    holder.querySelector('.cm-excel-delete-ok').onclick=async(event)=>{
      event.stopPropagation();
      setRemoveAssignmentInline(holder,'⏳ Sacando de Bodega…');
      const result=await removeAuditAssignment(payload,holder);
      if(result.ok||!holder.isConnected)return;
      holder.className='cm-excel-delete-confirm error';
      holder.innerHTML=`<b>⚠️ ${esc(result.message||'No se pudo sacar de Bodega.')}</b><button type="button" class="cm-excel-delete-back">Volver</button>`;
      holder.querySelector('.cm-excel-delete-back').onclick=(e)=>{e.stopPropagation();restoreRemoveAssignmentButton(holder);};
    };
  }

  // REGLA FIJA DE CONTROL MAESTRO:
  // una mutación jamás cambia por su cuenta la búsqueda, plataforma, filtro,
  // vista, cantidad cargada ni posición de trabajo del usuario. Si el elemento
  // deja de coincidir con el filtro, se conserva el filtro y se muestran 0
  // resultados hasta que el usuario decida cambiarlo.
  function keepMutatedAccountInView(account){
    if(!account)return;
    state.expandedAccountKey=account.key||state.expandedAccountKey;
    state.filteredAccountsCache=null;
  }

  function sameServiceRecord(a,b){
    if(a===b)return true;
    if(!a||!b)return false;
    const aid=String(a.perfilId||''),bid=String(b.perfilId||'');
    if(aid&&bid)return aid===bid;
    const ac=String(a.compraId||''),bc=String(b.compraId||'');
    const ai=Number(a.perfilIndex),bi=Number(b.perfilIndex);
    if(ac&&bc&&ac===bc&&Number.isFinite(ai)&&Number.isFinite(bi))return ai===bi;
    return String(a.clienteId||'')===String(b.clienteId||'')&&Number(a.servicioIndex)===Number(b.servicioIndex)&&email(a.correo)===email(b.correo);
  }

  function optimisticDeleteService(account,row,inventoryTouched=false){
    if(!account||!row)return;
    const service=row.service;
    if(service)account.services=(account.services||[]).filter((x)=>!sameServiceRecord(x,service));
    row.service=null;
    if(inventoryTouched&&row.inv){
      const inv=row.inv;
      account.invClients=(account.invClients||[]).filter((x)=>x!==inv&&!(
        String(x?.perfilId||'')&&String(x?.perfilId||'')===String(inv?.perfilId||'')
      ));
      row.inv=null;
    }
    if(!row.service&&!row.inv&&!row.excel){
      const i=(account.roster||[]).indexOf(row);
      if(i>=0)account.roster.splice(i,1);
    }else{
      row.name=row.excel?.name||row.inv?.nombre||row.name;
      row.payer='';
      row.phone=row.excel?.phone||fieldText(row.inv?.telefono)||row.phone;
      row.pin=row.excel?.pin||fieldText(row.inv?.pin)||row.pin;
      row.date=row.excel?.date||'';
    }
    keepMutatedAccountInView(account);
  }

  function optimisticRemoveAssignment(account,row){
    if(!account||!row?.inv)return;
    const inv=row.inv;
    account.invClients=(account.invClients||[]).filter((x)=>x!==inv&&!(
      String(x?.perfilId||'')&&String(x?.perfilId||'')===String(inv?.perfilId||'')
    ));
    row.inv=null;
    if(!row.service&&!row.excel){
      const i=(account.roster||[]).indexOf(row);
      if(i>=0)account.roster.splice(i,1);
    }
    keepMutatedAccountInView(account);
  }

  function queueSilentControlReload(){
    clearTimeout(mutationReloadTimer);
    mutationReloadTimer=setTimeout(async()=>{
      if(typeof window.sublichatControlReload!=='function')return;
      try{
        await window.sublichatControlReload();
        state.accountAudit=null;
        state.filteredAccountsCache=null;
        if(!screenActive())return;
        const liveView=captureControlView();
        render();
        restoreControlView(liveView,{keepExpanded:true});
      }catch(_){
        // La mutación ya fue confirmada por su API. Un refresco silencioso
        // fallido no debe sacar al usuario de la cuenta en la que está trabajando.
      }
    },220);
  }

  async function reloadControlAfterMutation(message,preferredKey='',options={}){
    if(options.fast){
      state.expandedAccountKey=preferredKey||state.expandedAccountKey;
      mutationMessage(message,'good');
      queueSilentControlReload();
      return;
    }
    let reloadWarning='';
    try{if(typeof window.sublichatControlReload==='function')await window.sublichatControlReload();}
    catch(_){reloadWarning=' La operación sí se guardó; presione “Actualizar base” para verla.';}
    state.accountAudit=null;
    state.filteredAccountsCache=null;
    state.expandedAccountKey=preferredKey;
    mutationMessage(message+reloadWarning,'good');
  }

  function editAuditService(pointer){
    const {account,row}=auditRoster(pointer);if(!account||!row?.service)return;
    const raw=row.service;
    const serviceIndex=Number.isInteger(Number(raw.servicioIndex))?Number(raw.servicioIndex):null;
    const service={...raw,srvIndex:serviceIndex,plataformaRaw:raw.plataforma||account.family,plataforma:raw.plataformaLabel||account.platform,fechaRaw:raw.fecha||'',fecha:dateValue(raw.fecha),pin:raw.clave||'',clave:raw.clave||'',pinPerfil:raw.pinPerfil||'',perfil:raw.perfil||row.profile||''};
    const titular=raw.titular||raw._titular||raw.nombre||row.name||'';
    const group={clienteId:raw.clienteId||'',nombre:titular,telefono:raw.telefono||row.phone||'',vendedor:raw.vendedor||'',nombreNorm:norm(titular),servicios:[service]};
    if(typeof window.abrirEntregaFicha==='function')window.abrirEntregaFicha(group,{servicioIndex:serviceIndex});
    else openAuditClient(pointer);
  }

  async function deleteAuditService(pointer){
    const {account,row}=auditRoster(pointer);if(!account||!row?.service||state.busy)return;
    const service=row.service;
    const platform=service.plataformaLabel||account.platform;
    const multiperfil=Number(service.cantidadPerfiles||0)>1;
    if(!confirm(multiperfil
      ?`¿Quitar solamente este perfil de la compra?\n\nPerfil: ${row.name||'Sin nombre'}\nServicio: ${platform}\nCuenta: ${account.email||'Sin correo'}\n\nLa compra, su precio y los demás perfiles se conservarán. También se liberará este cupo en Bodega.`
      :`¿Eliminar este servicio de Firebase?\n\nCliente: ${row.name||'Sin nombre'}\nServicio: ${platform}\nCuenta: ${account.email||'Sin correo'}\n\nSe eliminará solo este servicio y se liberará su cupo en Bodega. Los demás servicios del cliente se conservan.`))return;
    const view=captureControlView();
    state.busy=true;mutationMessage('Eliminando servicio…','');render();restoreControlView(view);
    try{
      const out=await api({accion:multiperfil?'eliminar_perfil':'eliminar',clienteId:service.clienteId||'',clienteNorm:norm(service.titular||service.nombre||row.name),telefono:service.telefono||row.phone||'',plataforma:service.plataforma||account.family,correo:multiperfil?'':(service.correo||account.email||''),servicioIndex:Number.isInteger(Number(service.servicioIndex))?Number(service.servicioIndex):null,perfilIndex:Number.isInteger(Number(service.perfilIndex))?Number(service.perfilIndex):null,perfilId:service.perfilId||'',compraId:service.compraId||''},RENEW_API);
      const extra=out.inventario?.tocado?` Cupo liberado: ${out.inventario.disponibles} disponible${out.inventario.disponibles===1?'':'s'}.`:'';
      optimisticDeleteService(account,row,!!out.inventario?.tocado);
      await reloadControlAfterMutation(multiperfil?`✅ Perfil ${row.name} retirado de la compra ${platform}.${extra}`:`✅ ${row.name}: servicio ${platform} eliminado.${extra}`,account.key,{fast:true});
    }catch(e){const text='⚠️ '+(e.message||'No se pudo eliminar el servicio.');mutationMessage(text,'error');alert(text);}
    finally{state.busy=false;render();restoreControlView(view,{keepExpanded:true});}
  }

  async function deleteExcelBackupRow(pointer,historicalItem=null,feedbackHost=null){
    let account,row;
    if(historicalItem){
      account={key:`${auditFamily(historicalItem.platform)}|${email(historicalItem.excelAccount)}`,email:historicalItem.excelAccount||''};
      row={name:historicalItem.name||'Sin nombre',excel:historicalItem.row||null,service:null,inv:null};
    }else{
      ({account,row}=auditRoster(pointer));
    }
    if(!account||!row?.excel||row.service||row.inv||state.busy)return {ok:false,message:'Este registro ya no está disponible.'};
    const excel=row.excel;
    const sheetName=String(excel.sheet||'').trim();
    const rowNumber=Number(excel.row);
    if(!sheetName||!Number.isInteger(rowNumber)||rowNumber<1){
      return {ok:false,message:'No pude identificar la fila. Actualice los datos.'};
    }
    const view=feedbackHost?._cmView||captureControlView();
    state.busy=true;mutationMessage('Borrando la fila histórica del respaldo Excel…','');
    try{
      if(!window.ExcelJS)throw new Error('No cargó el lector de Excel. Recargue la página.');
      const originalBase64=await loadTemplateBase64(false);
      const workbook=new ExcelJS.Workbook();
      await workbook.xlsx.load(base64ToBuffer(originalBase64));
      normalizeSharedFormulas(workbook);
      const ws=workbook.getWorksheet(sheetName);
      if(!ws)throw new Error(`No encontré la hoja ${sheetName}.`);
      const header=findHeader(ws);
      if(!header||rowNumber<=header.row)throw new Error('La fila ya no coincide con el listado revisado. Presione “Actualizar base”.');
      const excelRow=ws.getRow(rowNumber);
      const clientColumns=[header.name,header.seller,header.phone,header.profile,header.pin,header.price,header.expiry,header.alert,header.days].filter((v,i,a)=>v&&a.indexOf(v)===i);
      if(!clientColumns.length)throw new Error('No encontré las columnas del cliente en esa hoja.');
      clientColumns.forEach((column)=>{
        const cell=excelRow.getCell(column);cell.value=null;
        try{cell.note=undefined;}catch(_){}
      });

      // El archivo histórico trae miles de reglas de color dañadas. Se sustituyen
      // por las alertas válidas de vencimiento antes de escribir la plantilla.
      const repairedAnalysis=parseWorkbook(workbook,{servicios:[],cuentas:[]});
      rebuildConditionalFormatting(repairedAnalysis);

      let backupCreated=false;
      try{
        const before=await api({accion:'control_guardar_respaldo',filename:`ANTES-DE-BORRAR-${state.meta?.plantilla?.filename||'Sublicuentas.xlsx'}`,size:base64ToBuffer(originalBase64).byteLength,mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:originalBase64,motivo:'antes_eliminar_fila_excel',metricas:state.analysis?.metrics||{}});
        backupCreated=!before.skipped;
      }catch(_){}

      const buffer=await workbook.xlsx.writeBuffer();
      const base64=bufferToBase64(buffer);
      const filename=state.meta?.plantilla?.filename||'Sublicuentas.xlsx';
      await api({accion:'control_guardar_plantilla',filename,size:buffer.byteLength,mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64,motivo:'eliminar_fila_solo_excel',metricas:state.analysis?.metrics||{}});
      state.templateBase64=base64;state.localTemplateFresh=true;state.analysis=null;state.accountAudit=null;
      let reloadWarning='';
      try{await refreshMeta();await analyze(false);}
      catch(_){reloadWarning=' La eliminación sí se guardó; presione “Actualizar base” para refrescar la vista.';}
      state.expandedAccountKey=account.key;
      mutationMessage(`✅ ${row.name||'El registro'} fue borrado únicamente del respaldo Excel.${backupCreated?' Se guardó una copia anterior para recuperación.':''}${reloadWarning}`,'good');
      state.busy=false;
      render();restoreControlView(view);
      return {ok:true};
    }catch(e){
      const detail=String(e?.message||'No se pudo guardar el archivo.');
      console.error('[Control Maestro] No se pudo borrar del Excel:',e);
      mutationMessage(`⚠️ No se pudo borrar del Excel: ${detail}`,'error');
      try{alert(`⚠️ No se pudo borrar del Excel: ${detail}`);}catch(_){}
      state.busy=false;
      return {ok:false,message:detail};
    }
  }

  async function deleteExcelOnlyAccount(index){
    const account=state.accountVisible[index];if(!account||state.busy)return;
    const headers=Array.isArray(account.excelAccountHeaders)?account.excelAccountHeaders:[];
    if(account.inventoryAccounts.length||account.services.length||account.excelRows.length||!headers.length){
      return alert('Esta cuenta ya tiene clientes o registros activos. Abra sus filas para corregirlas individualmente.');
    }
    if(!confirm(`¿Borrar esta cuenta vacía únicamente del respaldo Excel?\n\n${account.platform}\n${account.email||'Sin correo'}\n\nNo se eliminará nada de Clientes ni de Bodega.`))return;
    const view=captureControlView();
    state.busy=true;mutationMessage('Borrando cuenta vacía del respaldo Excel…','');render();restoreControlView(view);
    try{
      if(!window.ExcelJS)throw new Error('No cargó el lector de Excel. Recargue la página.');
      const originalBase64=await loadTemplateBase64(false);
      const workbook=new ExcelJS.Workbook();
      await workbook.xlsx.load(base64ToBuffer(originalBase64));
      normalizeSharedFormulas(workbook);
      let cleared=0;
      for(const item of headers){
        const ws=workbook.getWorksheet(String(item.sheet||''));
        const rowNumber=Number(item.row);
        if(!ws||!Number.isInteger(rowNumber)||rowNumber<1)continue;
        const header=findHeader(ws);if(!header?.email)continue;
        const row=ws.getRow(rowNumber);
        const current=excelEmail(valueText(row.getCell(header.email).value));
        if(current!==email(account.email))continue;
        row.getCell(header.email).value=null;
        if(header.password)row.getCell(header.password).value=null;
        cleared++;
      }
      if(!cleared)throw new Error('La cuenta cambió de fila. Presione “Actualizar base” e intente nuevamente.');
      const repairedAnalysis=parseWorkbook(workbook,{servicios:[],cuentas:[]});
      rebuildConditionalFormatting(repairedAnalysis);
      let backupCreated=false;
      try{
        const before=await api({accion:'control_guardar_respaldo',filename:`ANTES-DE-BORRAR-CUENTA-${state.meta?.plantilla?.filename||'Sublicuentas.xlsx'}`,size:base64ToBuffer(originalBase64).byteLength,mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:originalBase64,motivo:'antes_eliminar_cuenta_excel',metricas:state.analysis?.metrics||{}});
        backupCreated=!before.skipped;
      }catch(_){}
      const buffer=await workbook.xlsx.writeBuffer();
      const base64=bufferToBase64(buffer);
      const filename=state.meta?.plantilla?.filename||'Sublicuentas.xlsx';
      await api({accion:'control_guardar_plantilla',filename,size:buffer.byteLength,mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64,motivo:'eliminar_cuenta_solo_excel',metricas:state.analysis?.metrics||{}});
      state.templateBase64=base64;state.localTemplateFresh=true;state.analysis=null;state.accountAudit=null;
      let reloadWarning='';
      try{await refreshMeta();await analyze(false);}catch(_){reloadWarning=' La eliminación sí se guardó; presione “Actualizar base” para refrescar.';}
      mutationMessage(`✅ ${account.email||'La cuenta'} fue borrada únicamente del respaldo Excel.${backupCreated?' Se guardó una copia anterior para recuperación.':''}${reloadWarning}`,'good');
    }catch(e){
      const text='⚠️ '+(e.message||'No se pudo borrar la cuenta del Excel.');mutationMessage(text,'error');alert(text);
    }finally{state.busy=false;render();restoreControlView(view);}
  }

  async function removeAuditAssignment(payload,feedbackHost=null){
    if(!payload?.docId||state.busy)return {ok:false,message:'Esta asignación ya no está disponible.'};
    const view=feedbackHost?._cmView||captureControlView();
    state.busy=true;mutationMessage('Quitando asignación de Bodega…','');
    try{
      const result=await api({
        accion:'quitarCliente',docId:payload.docId,clienteIndex:payload.clienteIndex,
        nombreCliente:payload.nombreCliente,slot:payload.slot
      },INVENTORY_API);
      const currentAccount=accountByKey(payload.accountKey);
      const currentRow=(currentAccount?.roster||[]).find((r)=>r.inv&&(
        (payload.clienteIndex>=0&&Number(r.invIndex)===Number(payload.clienteIndex))||
        (payload.nombreCliente&&auditPersonKey(r.inv?.nombre)===auditPersonKey(payload.nombreCliente))
      ));
      if(currentAccount&&currentRow)optimisticRemoveAssignment(currentAccount,currentRow);
      await reloadControlAfterMutation(`✅ ${payload.rowName} fue retirado de la cuenta ${payload.accountEmail}.`,payload.accountKey,{fast:true});
      state.busy=false;
      render();restoreControlView(view);
      return {ok:true,result};
    }catch(e){
      const detail=String(e?.message||'No se pudo quitar la asignación.');
      console.error('[Control Maestro] No se pudo sacar de Bodega:',e);
      mutationMessage(`⚠️ ${detail}`,'error');
      state.busy=false;
      return {ok:false,message:detail};
    }
  }

  // ⚠️ FIX: cuando un cliente está asignado en Bodega pero no tiene un servicio
  // vivo en Clientes (caso "Solo en Bodega" / "Duplicado"), antes no había forma
  // de corregir su nombre, PIN o teléfono ahí mismo — solo se podía "Sacar". Esto
  // edita directamente el registro dentro de Bodega (no depende de que exista un
  // servicio en Clientes), y sí queda guardado en Firebase de inmediato.
  async function editAuditInventoryClient(pointer){
    const {account,row}=auditRoster(pointer);if(!account||!row?.inv||state.busy)return;
    const docId=String(row.inv._accountId||'');if(!docId)return alert('Esta asignación no tiene ID de Bodega. Abra la cuenta para corregirla.');
    const newName=prompt('Nombre del cliente en esta cuenta:',row.name||row.inv.nombre||'');if(newName===null)return;
    if(!String(newName).trim())return alert('El nombre no puede quedar vacío.');
    const newPin=prompt('PIN de este perfil:',row.pin||fieldText(row.inv.pin)||'');if(newPin===null)return;
    const newPhone=prompt('Teléfono del cliente:',row.phone||fieldText(row.inv.telefono)||'');if(newPhone===null)return;
    const view=captureControlView();
    state.busy=true;mutationMessage('Actualizando cliente en Bodega…','');render();restoreControlView(view);
    try{
      await api({accion:'editarCliente',docId,clienteIndex:row.invIndex,nombreCliente:row.inv.nombre||row.name||'',slot:fieldText(row.inv.slot)||row.profile||'',nuevoNombre:String(newName).trim(),nuevoPin:String(newPin).trim(),nuevoTelefono:String(newPhone).trim()},INVENTORY_API);
      await reloadControlAfterMutation(`✅ ${String(newName).trim()} actualizado en Bodega.`,account.key);
    }catch(e){const text='⚠️ '+(e.message||'No se pudo editar el cliente en Bodega.');mutationMessage(text,'error');alert(text);}
    finally{state.busy=false;render();restoreControlView(view,{keepExpanded:true});}
  }

  async function editAuditAccount(index){
    const account=state.accountVisible[index];if(!account||state.busy)return;
    const ids=account.accountIds.filter(Boolean);
    if(ids.length!==1)return alert('Esta cuenta está duplicada en Bodega. Ábrala en Bodega y corrija primero el duplicado.');
    let newEmail=account.email||'';
    if(account.requiresEmail){
      newEmail=prompt('Correo o usuario de la cuenta:',account.email||'');if(newEmail===null)return;
      if(!String(newEmail).trim())return alert('El correo no puede quedar vacío.');
    }
    let newPassword=account.clave||'';
    if(account.requiresPassword){
      newPassword=prompt(account.requiresEmail?'Clave de la cuenta:':'Serial / licencia:',account.clave||'');if(newPassword===null)return;
      if(!String(newPassword).trim())return alert(account.requiresEmail?'La clave no puede quedar vacía.':'El serial no puede quedar vacío.');
    }
    const capacityRaw=prompt('Capacidad total de clientes/perfiles:',String(account.capacity||1));if(capacityRaw===null)return;
    const capacity=Math.max(1,Math.round(Number(capacityRaw)||0));
    if(capacity<account.invClients.length)return alert(`La capacidad no puede ser menor que los ${account.invClients.length} clientes asignados.`);
    const identidad=account.requiresEmail?`Correo: ${String(newEmail).trim()}`:'Cuenta por licencia / serial';
    const secreto=account.requiresPassword?`\n${account.requiresEmail?'Clave':'Serial'}: ${newPassword}`:'';
    if(!confirm(`¿Guardar estos cambios?\n\nPlataforma: ${account.platform}\n${identidad}${secreto}\nCapacidad: ${capacity}\n\nLos datos modificados también se actualizarán en los servicios ligados.`))return;
    const view=captureControlView();
    state.busy=true;mutationMessage('Actualizando cuenta y servicios ligados…','');render();restoreControlView(view);
    try{
      const payload={accion:'editarCuenta',docId:ids[0],capacidad:capacity};
      if(account.requiresEmail)payload.correo=String(newEmail).trim();
      if(account.requiresPassword)payload.clave=String(newPassword);
      const out=await api(payload,INVENTORY_API);
      const newKey=account.requiresEmail?`${account.family}|${email(newEmail)}`:account.key;
      await reloadControlAfterMutation(`✅ Cuenta actualizada.${out.serviciosActualizados?` ${out.serviciosActualizados} servicio${out.serviciosActualizados===1?'':'s'} sincronizado${out.serviciosActualizados===1?'':'s'}.`:''}`,newKey);
    }catch(e){const text='⚠️ '+(e.message||'No se pudo editar la cuenta.');mutationMessage(text,'error');alert(text);}
    finally{state.busy=false;render();restoreControlView(view,{keepExpanded:true});}
  }

  async function deleteAuditAccount(index){
    const account=state.accountVisible[index];if(!account||state.busy)return;
    const ids=[...new Set(account.accountIds.filter(Boolean))];
    if(account.invClients.length)return alert(`Esta cuenta todavía tiene ${account.invClients.length} cliente${account.invClients.length===1?'':'s'} asignado${account.invClients.length===1?'':'s'}. Use “Sacar” o “Eliminar” en cada fila primero.`);
    if(account.services.length)return alert(`Esta cuenta todavía tiene ${account.services.length} servicio${account.services.length===1?'':'s'} activo${account.services.length===1?'':'s'} en Clientes. Elimínelos o edítelos primero.`);
    if(ids.length>1)return alert('Hay más de un documento de Bodega para esta misma cuenta. Por seguridad no se borrará en bloque; corrija primero el duplicado de Bodega.');
    const excelPointers=[...(account.excelAccountHeaders||[]),...(account.excelRows||[])];
    if(!ids.length&&!excelPointers.length)return alert('Esta cuenta ya no existe en Bodega ni en el respaldo Excel. Presione “Actualizar datos”.');
    const where=[ids.length?'Bodega':'',excelPointers.length?'Excel':''].filter(Boolean).join(' y ');
    if(!confirm(`¿Eliminar definitivamente esta cuenta de ${where}?\n\n${account.platform}\n${account.email||'Sin correo'}\n\nSolo se permite cuando ya no tiene clientes ni servicios activos. Se guardará un respaldo del Excel antes de modificarlo.`))return;
    const view=captureControlView();
    let repairedAnalysisAfterDelete=null;
    state.busy=true;mutationMessage('Eliminando cuenta…','');render();restoreControlView(view);
    try{
      // Primero Bodega: la API vuelve a comprobar que no existan clientes ni
      // servicios ligados. No se toca esa lógica de seguridad.
      if(ids.length)await api({accion:'eliminarCuenta',docId:ids[0],confirmarCorreo:account.email},INVENTORY_API);

      if(excelPointers.length){
        if(!window.ExcelJS)throw new Error('La cuenta salió de Bodega, pero no cargó el lector de Excel. Recargue y elimine el registro histórico restante.');
        const originalBase64=await loadTemplateBase64(false);
        const workbook=new ExcelJS.Workbook();
        await workbook.xlsx.load(base64ToBuffer(originalBase64));
        normalizeSharedFormulas(workbook);
        let cleared=0;
        const seen=new Set();
        for(const item of excelPointers){
          const sheetName=String(item.sheet||'').trim(),rowNumber=Number(item.row);
          const pointer=`${sheetName}|${rowNumber}`;if(seen.has(pointer))continue;seen.add(pointer);
          const ws=workbook.getWorksheet(sheetName);if(!ws||!Number.isInteger(rowNumber)||rowNumber<1)continue;
          const header=findHeader(ws);if(!header)continue;
          const row=ws.getRow(rowNumber);
          // Borra solamente las columnas pertenecientes al registro de cuenta/
          // cliente; conserva fórmulas, formato y cualquier otra sección.
          const columns=[header.email,header.password,header.name,header.tel,header.profile,header.pin,header.expiry].filter(Boolean);
          columns.forEach((column)=>{row.getCell(column).value=null;});
          cleared++;
        }
        if(cleared){
          try{await api({accion:'control_guardar_respaldo',filename:`ANTES-DE-ELIMINAR-CUENTA-${state.meta?.plantilla?.filename||'Sublicuentas.xlsx'}`,size:base64ToBuffer(originalBase64).byteLength,mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:originalBase64,motivo:'antes_eliminar_cuenta_completa',metricas:state.analysis?.metrics||{}});}catch(_){}
          repairedAnalysisAfterDelete=parseWorkbook(workbook,{servicios:[],cuentas:[]});rebuildConditionalFormatting(repairedAnalysisAfterDelete);
          const buffer=await workbook.xlsx.writeBuffer(),base64=bufferToBase64(buffer),filename=state.meta?.plantilla?.filename||'Sublicuentas.xlsx';
          await api({accion:'control_guardar_plantilla',filename,size:buffer.byteLength,mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64,motivo:'eliminar_cuenta_completa',metricas:state.analysis?.metrics||{}});
          state.templateBase64=base64;state.localTemplateFresh=true;
        }
      }
      if(repairedAnalysisAfterDelete)state.analysis=repairedAnalysisAfterDelete;
      if(state.accountAudit?.accounts){
        state.accountAudit.accounts=state.accountAudit.accounts.filter((x)=>x!==account&&String(x.key||'')!==String(account.key||''));
      }
      state.filteredAccountsCache=null;
      // Nunca limpiar búsqueda/filtros después de eliminar. El usuario conserva
      // exactamente el contexto con el que llegó a esta cuenta.
      // La cuenta borrada ya no puede permanecer expandida, pero tampoco se
      // selecciona otra automáticamente: el usuario conserva búsqueda, filtros,
      // scroll y la misma lista exactamente donde estaba trabajando.
      state.expandedAccountKey='';
      view.expandedAccountKey='';
      mutationMessage(`✅ Cuenta ${account.email||''} eliminada de ${where}.`,'good');
      queueSilentControlReload();
      Promise.resolve(refreshMeta()).catch(()=>{});
    }catch(e){const text='⚠️ '+(e.message||'No se pudo eliminar la cuenta.');mutationMessage(text,'error');alert(text);}
    finally{state.busy=false;render();restoreControlView(view,{keepExpanded:false});}
  }

  function accountByKey(key){
    const wanted=String(key||'');
    return state.accountVisible.find((a)=>String(a.key||'')===wanted)||(state.accountAudit?.accounts||[]).find((a)=>String(a.key||'')===wanted)||null;
  }

  function mergeAccountRevision(revision){
    if(!revision)return;
    const revisionKey=String(revision.accountKey||`${auditFamily(revision.plataforma)}|${email(revision.correo)}`);
    const anteriores=Array.isArray(state.meta?.revisiones)?state.meta.revisiones:[];
    state.meta={...(state.meta||{}),revisiones:[revision,...anteriores.filter((r)=>String(r.accountKey||`${auditFamily(r.plataforma)}|${email(r.correo)}`)!==revisionKey)]};
    state.accountAudit=null;
  }

  async function saveAccountReview(accountKey,result){
    const a=accountByKey(accountKey);if(!a||state.busy)return;
    if(!a.revisionKey)return setStatus('Esta cuenta todavía no tiene una identificación válida para guardar su revisión.','error');
    let nota='';
    if(result==='incidencia'){
      nota=prompt('Escriba qué encontró en la cuenta (por ejemplo: “hay un perfil extra llamado Juan”):','')??'';
      if(!String(nota).trim())return;
    }
    const view=captureControlView();
    state.busy=true;state.reviewSavingKey=a.key;
    state.accountFeedback={key:a.key,type:'saving',text:result==='incidencia'?'Guardando incidencia en Firebase…':'Guardando revisión en Firebase…'};
    state.status=state.accountFeedback.text;state.statusType='';render();restoreControlView(view);
    try{
      const saved=await api({accion:'control_guardar_revision_cuenta',accountKey:a.revisionKey,accountId:a.accountIds.filter(Boolean).join(','),plataforma:a.family,correo:a.email,resultado:result,nota,clientesEsperados:a.roster.length,diferencias:a.internalIssueCount});
      if(!saved.revision)throw new Error('Firebase respondió sin confirmar la revisión.');
      mergeAccountRevision(saved.revision);
      const text=result==='incidencia'?'⚠️ Incidencia guardada en Firebase.':'✅ Revisión del proveedor guardada en Firebase. Las diferencias de Excel o Bodega seguirán visibles hasta corregirlas; esta revisión volverá a solicitarse dentro de 1 mes.';
      state.accountFeedback={key:a.key,type:result==='incidencia'?'err':'good',text};state.status=text;state.statusType='good';
    }catch(e){
      const text='⚠️ '+(e.message||'No se pudo guardar la revisión.');
      state.accountFeedback={key:a.key,type:'err',text};state.status=text;state.statusType='error';
    }finally{state.busy=false;state.reviewSavingKey='';render();restoreControlView(view,{keepExpanded:true});}
  }

  async function deleteAccountIncident(accountKey){
    const a=accountByKey(accountKey);if(!a||state.busy)return;
    if(a.revision?.resultado!=='incidencia')return setStatus('Esta cuenta ya no tiene una incidencia registrada.','error');
    if(!a.revisionKey)return setStatus('Esta cuenta todavía no tiene una identificación válida.','error');
    if(!confirm(`¿Eliminar únicamente la incidencia registrada?\n\n${a.platform}\n${a.email||'Sin correo'}\n\nLa cuenta, sus clientes y sus accesos NO se eliminarán.`))return;
    const view=captureControlView();
    state.busy=true;state.reviewSavingKey=a.key;
    state.accountFeedback={key:a.key,type:'saving',text:'Eliminando únicamente la incidencia…'};
    state.status=state.accountFeedback.text;state.statusType='';render();restoreControlView(view);
    try{
      const result=await api({accion:'control_eliminar_incidencia_cuenta',accountKey:a.revisionKey,plataforma:a.family,correo:a.email});
      if(!result.ok)throw new Error(result.error||'Firebase no confirmó la eliminación.');
      const revisionKey=String(a.revisionKey||'');
      const anteriores=Array.isArray(state.meta?.revisiones)?state.meta.revisiones:[];
      state.meta={...(state.meta||{}),revisiones:anteriores.filter((r)=>String(r.accountKey||`${auditFamily(r.plataforma)}|${email(r.correo)}`)!==revisionKey)};
      state.accountAudit=null;
      state.accountFeedback={key:a.key,type:'good',text:'✅ Incidencia eliminada. La cuenta y sus clientes permanecen intactos.'};
      state.status=state.accountFeedback.text;state.statusType='good';
    }catch(e){
      const text='⚠️ '+(e.message||'No se pudo eliminar la incidencia.');
      state.accountFeedback={key:a.key,type:'err',text};state.status=text;state.statusType='error';
    }finally{state.busy=false;state.reviewSavingKey='';render();restoreControlView(view);}
  }

  async function refreshMeta(){
    state.loading=true;
    if(!state.meta){state.status='';state.statusType='';}
    render();
    try{
      const previousTemplateId=String(state.meta?.plantilla?.id||'');
      const nextMeta=await api({accion:'control_estado'});
      const nextTemplateId=String(nextMeta?.plantilla?.id||'');
      state.meta=nextMeta;
      // Si el cambio de plantilla lo hizo esta misma pestaña (borrar fila/cuenta),
      // el Excel nuevo ya está en memoria: no se borra ni se vuelve a descargar.
      if(previousTemplateId&&nextTemplateId&&previousTemplateId!==nextTemplateId&&!state.localTemplateFresh){state.templateBase64='';state.analysis=null;}
      state.localTemplateFresh=false;
      state.accountAudit=null;state.status='';state.statusType='';state.metaRetryCount=0;
      if(state.metaRetryTimer){clearTimeout(state.metaRetryTimer);state.metaRetryTimer=0;}
    }
    catch(e){state.status=e.message||'No se pudo cargar Control Maestro.';state.statusType='error';}
    finally{
      state.loading=false;render();
      // Nunca dejar la pantalla en "Cargando datos reales…" sin un análisis en curso.
      if(state.meta?.plantilla&&!state.analysis&&!state.busy&&screenActive())setTimeout(()=>autoAnalyzeWithRetry(0),400);
    }
  }

  async function uploadTemplate(file){
    if(!file)return;
    if(!/\.xlsx$/i.test(file.name)){setStatus('Use su archivo Excel en formato .xlsx.','error');return;}
    state.busy=true;setStatus('Validando y guardando la plantilla privada…','');
    try{
      const buffer=await file.arrayBuffer();
      if(!window.ExcelJS)throw new Error('No cargó el lector de Excel.');
      const test=new ExcelJS.Workbook();await test.xlsx.load(buffer);
      if(!test.worksheets.length)throw new Error('El Excel no contiene hojas.');
      const j=await api({accion:'control_guardar_plantilla',filename:file.name,size:file.size,mime:file.type,base64:bufferToBase64(buffer),motivo:state.meta?.plantilla?'reemplazo_plantilla':'carga_inicial'});
      state.templateBase64=bufferToBase64(buffer);state.analysis=null;state.accountAudit=null;
      await refreshMeta();
      setStatus(`✅ Plantilla guardada: ${j.archivo?.filename||file.name}. Ahora revisando clientes…`,'good');
      setTimeout(()=>runReview(false),80);
    }catch(e){setStatus('⚠️ '+(e.message||'No se pudo guardar la plantilla.'),'error');}
    finally{state.busy=false;render();}
  }

  async function runReview(force){
    if(state.busy)return;
    state.busy=true;setStatus('Comparando clientes, cuentas, inventario y fechas…','');
    try{
      await analyze(!!force);
      const m=state.analysis.metrics;
      setStatus(`✅ Revisión terminada: ${m.correctos} correctos · ${m.revision} para revisar.`,'good');
      render();
      setTimeout(()=>maybeAutoBackup(),80);
    }catch(e){setStatus('⚠️ '+(e.message||'No se pudo revisar.'),'error');}
    finally{state.busy=false;render();}
  }

  function writeService(row,item){
    const h=row.header,ws=row.ws,s=item.service;if(!s)return;
    const excelRow=ws.getRow(row.row);
    if(h.name&&s.nombre)excelRow.getCell(h.name).value=s.nombre;
    if(h.phone&&s.telefono){excelRow.getCell(h.phone).value=String(s.telefono);excelRow.getCell(h.phone).numFmt='@';}
    if(h.pin&&s.pinPerfil)excelRow.getCell(h.pin).value=String(s.pinPerfil);
    if(h.price&&Number.isFinite(Number(s.precio)))excelRow.getCell(h.price).value=Number(s.precio)||0;
    if(h.expiry&&s.fecha){const d=dateValue(s.fecha);if(d){excelRow.getCell(h.expiry).value=d;excelRow.getCell(h.expiry).numFmt='dd/mm/yyyy';}}
    if(h.profile&&s.perfil&&String(s.perfil).trim())excelRow.getCell(h.profile).value=s.perfil;
  }

  function updateAccountCredentials(analysis,src){
    const accounts=(src.cuentas||[]).map(a=>({...a,_plat:canonPlatform(a.plataforma),_email:email(a.correo)}));
    analysis.sheets.forEach((sheet)=>{
      if(!sheet.header.password)return;
      sheet.rows.filter(r=>r.directEmail).forEach((row)=>{
        const account=accounts.find(a=>a._email===row.directEmail&&sheet.platforms.includes(a._plat));
        if(account&&account.clave!=null&&String(account.clave)!=='')row.ws.getRow(row.row).getCell(sheet.header.password).value=String(account.clave);
      });
    });
  }

  function fillMissingServices(analysis){
    const used=new Set();let added=0;
    analysis.items.filter(x=>x.kind==='solo_sublichat'&&x.service&&x.service._email).forEach((item)=>{
      const s=item.service;
      const candidates=[];
      analysis.sheets.filter(sh=>sh.platforms.includes(s._plat)).forEach(sh=>sh.rows.forEach(r=>{
        if(r.blank&&r.accountEmail&&r.accountEmail===s._email&&!used.has(`${r.sheet}|${r.row}`))candidates.push(r);
      }));
      if(!candidates.length)return;
      let target=candidates[0];
      if(s.perfil){const exact=candidates.find(r=>norm(r.profile)===norm(s.perfil));if(exact)target=exact;}
      used.add(`${target.sheet}|${target.row}`);writeService(target,{service:s});
      item.detail='Se agregó automáticamente al Excel de respaldo. No se creó ni duplicó ningún dato en Firebase.';item.status='Agregado al respaldo';item.level='ok';item.currentOk=true;
      item.generatedRow=target;added++;
    });
    return added;
  }

  function removeSheet(workbook,name){const ws=workbook.getWorksheet(name);if(ws)workbook.removeWorksheet(ws.id);}

  function addReviewSheet(analysis){
    const wb=analysis.workbook;removeSheet(wb,'REVISIÓN');
    const ws=wb.addWorksheet('REVISIÓN',{views:[{state:'frozen',ySplit:3}]});
    ws.properties.defaultRowHeight=20;
    ws.mergeCells('A1:J1');ws.getCell('A1').value='CONTROL MAESTRO · REVISIÓN DE CLIENTES Y CUENTAS';
    ws.getCell('A1').font={name:'Arial',size:15,bold:true,color:{argb:'FFFFFFFF'}};ws.getCell('A1').fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF123052'}};ws.getCell('A1').alignment={vertical:'middle',horizontal:'left'};ws.getRow(1).height=30;
    ws.mergeCells('A2:J2');ws.getCell('A2').value=`Generado ${new Date().toLocaleString('es-HN')} · Corrija los casos marcados desde Sublichat y vuelva a generar.`;ws.getCell('A2').font={italic:true,color:{argb:'FF5F7082'}};
    const headers=['Estado','Cliente','Teléfono','Plataforma','Cuenta Excel','Cuenta Sublichat','Cuenta Inventario','Fecha Excel','Fecha Sublichat','Detalle'];
    ws.getRow(3).values=headers;ws.getRow(3).font={bold:true,color:{argb:'FFFFFFFF'}};ws.getRow(3).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE2231A'}};
    const review=analysis.items.filter(x=>x.kind!=='ok'||x.generatedRow);
    review.forEach((x)=>ws.addRow([x.status,x.name,x.phone,x.platform,x.excelAccount,x.liveAccount,x.inventoryAccount,dateLabel(x.excelDate),dateLabel(x.liveDate),x.detail]));
    [16,28,15,18,34,34,34,15,15,62].forEach((width,i)=>{ws.getColumn(i+1).width=width;});
    ws.autoFilter={from:'A3',to:'J3'};
    for(let r=4;r<=ws.rowCount;r++){
      const row=ws.getRow(r);row.alignment={vertical:'top',wrapText:false};
      const status=String(row.getCell(1).value||'');
      const color=/Correcto/i.test(status)?'FFE4F6EC':(/Actualizar|Agregado/i.test(status)?'FFFFF4D6':'FFFFE5E7');
      row.getCell(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:color}};row.getCell(1).font={bold:true};
    }
    if(!review.length){ws.addRow(['Correcto','','','','','','','','','No se detectaron diferencias.']);}
  }

  function addIdSheet(analysis){
    const wb=analysis.workbook;removeSheet(wb,'__SUBLICHAT_IDS');
    const ws=wb.addWorksheet('__SUBLICHAT_IDS');ws.state='veryHidden';
    ws.addRow(['clienteId','servicioIndex','perfilIndex','perfilId','compraId','hoja','fila','plataforma','cuenta','generadoAt']);
    analysis.matched.forEach((x)=>{if(x.service&&x.row)ws.addRow([x.service.clienteId||'',x.service.servicioIndex??'',x.service.perfilIndex??'',x.service.perfilId||'',x.service.compraId||'',x.row.sheet,x.row.row,x.service._plat,x.service._email,new Date().toISOString()]);});
    analysis.items.filter(x=>x.generatedRow&&x.service).forEach((x)=>ws.addRow([x.service.clienteId||'',x.service.servicioIndex??'',x.service.perfilIndex??'',x.service.perfilId||'',x.service.compraId||'',x.generatedRow.sheet,x.generatedRow.row,x.service._plat,x.service._email,new Date().toISOString()]));
  }

  function columnLetter(number){
    let n=Number(number)||0,out='';
    while(n>0){n--;out=String.fromCharCode(65+(n%26))+out;n=Math.floor(n/26);}
    return out;
  }

  function renewalRules(daysLetter,startRow){
    const days=`$${daysLetter}${startRow}`;
    const rule=(formula,fill,font)=>({
      type:'expression',formulae:[formula],
      style:{
        fill:{type:'pattern',pattern:'solid',fgColor:{argb:fill},bgColor:{argb:fill}},
        font:{bold:true,color:{argb:font}}
      }
    });
    return [
      rule(`AND(ISNUMBER(${days}),${days}<0)`,'FFFFE5E7','FFB4232E'),
      rule(`AND(ISNUMBER(${days}),${days}=0)`,'FFFFE8CC','FF9A4B00'),
      rule(`AND(ISNUMBER(${days}),${days}>0,${days}<4)`,'FFFFF4D6','FF8A6700'),
      rule(`AND(ISNUMBER(${days}),${days}>=4)`,'FFE4F6EC','FF176B45')
    ];
  }

  function rebuildConditionalFormatting(analysis){
    const workbook=analysis.workbook;
    // La plantilla histórica contiene miles de reglas duplicadas y varias con #REF!.
    // ExcelJS no puede volver a escribirlas; se sustituyen por un conjunto pequeño y válido.
    workbook.worksheets.forEach((ws)=>{ws.conditionalFormattings=[];});
    analysis.sheets.forEach((sheet)=>{
      const h=sheet.header;if(!h.days)return;
      const start=h.row+1,end=Math.max(start,...(sheet.rows||[]).map((row)=>Number(row.row)||start));
      const daysLetter=columnLetter(h.days);if(!daysLetter)return;
      const targetColumns=[h.alert,h.days].filter(Boolean);
      targetColumns.forEach((col)=>{
        const letter=columnLetter(col);if(!letter)return;
        sheet.ws.addConditionalFormatting({ref:`${letter}${start}:${letter}${end}`,rules:renewalRules(daysLetter,start)});
      });
    });
  }

  async function buildUpdatedWorkbook(){
    const raw=await loadTemplateBase64(false);
    const wb=new ExcelJS.Workbook();await wb.xlsx.load(base64ToBuffer(raw));
    normalizeSharedFormulas(wb);
    wb.calcProperties.fullCalcOnLoad=true;
    const src=source();
    const analysis=parseWorkbook(wb,src);
    analysis.matched.forEach((item)=>writeService(item.row,item));
    fillMissingServices(analysis);updateAccountCredentials(analysis,src);addReviewSheet(analysis);addIdSheet(analysis);rebuildConditionalFormatting(analysis);
    const buffer=await wb.xlsx.writeBuffer();
    return {buffer,analysis,filename:`Sublicuentas_actual_${fileDate()}.xlsx`};
  }

  async function generate(options){
    if(state.busy)return;
    if(!state.analysis){await runReview(false);if(!state.analysis)return;}
    state.busy=true;setStatus('Generando el Excel con el mismo formato y la hoja de revisión…','');
    try{
      const out=await buildUpdatedWorkbook();
      if(options.save){
        const j=await api({accion:'control_guardar_respaldo',filename:out.filename,size:out.buffer.byteLength,mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:bufferToBase64(out.buffer),motivo:options.auto?'automatico':'manual',metricas:out.analysis.metrics});
        const finalMessage=j.skipped?'✅ Excel generado. Ya existen los 2 respaldos permitidos de hoy.':'✅ Excel generado y respaldo privado guardado.';
        await refreshMeta();
        setStatus(finalMessage,'good');
      }else setStatus('✅ Excel generado correctamente.','good');
      if(options.download)saveBuffer(out.buffer,out.filename);
      state.analysis=out.analysis;state.accountAudit=null;render();
      return true;
    }catch(e){setStatus('⚠️ '+(e.message||'No se pudo generar el Excel.'),'error');return false;}
    finally{state.busy=false;render();}
  }

  async function downloadStored(id){
    if(!id)return;state.busy=true;setStatus('Preparando descarga…','');
    try{const file=await readStoredFile(id,{showProgress:true});const buffer=base64ToBuffer(file.base64);saveBuffer(buffer,file.archivo?.filename||'Sublicuentas.xlsx');setStatus('✅ Descarga preparada.','good');}
    catch(e){setStatus('⚠️ '+(e.message||'No se pudo descargar.'),'error');}
    finally{state.busy=false;render();}
  }

  async function restoreStored(id){
    if(!id||!confirm('¿Usar este respaldo como nueva plantilla base? La plantilla actual no se elimina y seguirá en el historial.'))return;
    state.busy=true;setStatus('Restaurando plantilla…','');
    try{await api({accion:'control_restaurar_plantilla',id});state.templateBase64='';state.analysis=null;state.accountAudit=null;await refreshMeta();setStatus('✅ Respaldo restaurado como plantilla.','good');setTimeout(()=>runReview(true),80);}
    catch(e){setStatus('⚠️ '+(e.message||'No se pudo restaurar.'),'error');}
    finally{state.busy=false;render();}
  }

  function openClient(item){
    if(!item)return;window.subliRBAC?.go?.('clientes');
    setTimeout(()=>{const q=document.getElementById('q');if(q){q.value=item.name||item.phone||'';q.dispatchEvent(new Event('input',{bubbles:true}));q.focus();}},180);
  }

  function openAccount(item){
    if(!item)return;window.subliRBAC?.go?.('inventario');
    setTimeout(()=>{const q=document.getElementById('invQ');if(q){q.value=item.inventoryAccount||item.liveAccount||item.excelAccount||item.platform||'';q.dispatchEvent(new Event('input',{bubbles:true}));q.focus();}},180);
  }

  function syncFullscreenButton(){
    const screen=document.getElementById('screen-control-cuentas');
    const button=root()?.querySelector?.('[data-cm-action="toggle-fullscreen"]');
    if(!button)return;
    // La pantalla completa del Control Maestro es un modo propio de Sublichat.
    // No depende del Fullscreen API del navegador porque Opera/Chrome pueden
    // cancelarlo al abrir selectores, confirmaciones, modales o file-pickers.
    const active=!!state.controlExpanded&&!!screen?.classList.contains('active');
    button.textContent=active?'↙️ Salir de pantalla completa':'⛶ Pantalla completa';
    button.setAttribute?.('aria-pressed',String(active));
  }

  function controlWrap(){
    return document.querySelector('.wrap');
  }

  function clearControlViewportLocks(){
    const screen=document.getElementById('screen-control-cuentas');
    document.body.classList.remove('cm-control-no-scroll');
    document.documentElement.classList.remove('cm-control-no-scroll');
    if(!screen)return;
    if(screen.classList.contains('cm-control-expanded'))screen.classList.remove('cm-control-expanded');
    screen.style.removeProperty('overflow');
    screen.style.removeProperty('overflow-y');
    screen.style.removeProperty('overflow-x');
    screen.style.removeProperty('height');
    screen.style.removeProperty('max-height');
    screen.style.removeProperty('width');
    screen.style.removeProperty('max-width');
    screen.style.removeProperty('inset');
    screen.style.removeProperty('position');
  }

  function restoreControlHome(force=false){
    const screen=document.getElementById('screen-control-cuentas');
    const wrap=controlWrap();
    if(!screen||!wrap)return;
    // Versiones anteriores movían la pantalla al <body>. Si una salida de
    // fullscreen se interrumpía, el módulo podía quedar huérfano y toda la app
    // aparecía blanca. Siempre devolvemos el Control Maestro a .wrap cuando no
    // está realmente expandido (o cuando se fuerza una reparación de navegación).
    if((force||!state.controlExpanded)&&screen.parentNode!==wrap){
      try{wrap.appendChild(screen);}catch(_){}
    }
  }

  function ensureControlExpanded(){
    const screen=document.getElementById('screen-control-cuentas');
    if(!screen||!state.controlExpanded||!screen.classList.contains('active'))return;
    // No volver a sacar la pantalla de .wrap. El modo completo es 100% CSS y
    // queda independiente de cualquier acción interna (filtros, editar, borrar,
    // revisar, abrir clientes, modales, confirmaciones, etc.).
    restoreControlHome(false);
    if(!screen.classList.contains('cm-control-expanded'))screen.classList.add('cm-control-expanded');
    if(!document.body.classList.contains('cm-control-no-scroll'))document.body.classList.add('cm-control-no-scroll');
    if(!document.documentElement.classList.contains('cm-control-no-scroll'))document.documentElement.classList.add('cm-control-no-scroll');
    syncFullscreenButton();
  }

  function persistControlExpanded(){
    if(!state.controlExpanded)return;
    const screen=document.getElementById('screen-control-cuentas');
    if(!screen?.classList.contains('active'))return;
    ensureControlExpanded();
    // Algunos componentes vuelven a pintar DOM en el mismo clic. Reafirmamos el
    // modo después de ese repaint sin reconstruir ni mover el módulo.
    requestAnimationFrame(ensureControlExpanded);
    setTimeout(ensureControlExpanded,40);
  }

  function closeControlExpanded(options={}){
    const screen=document.getElementById('screen-control-cuentas');
    const y=state.fullscreenReturnY||0;
    state.controlExpanded=false;
    clearControlViewportLocks();
    // La limpieza visual es síncrona: jamás esperamos a la promesa de
    // exitFullscreen para devolver scroll y navegación. Así no queda una página
    // blanca aunque Chrome tarde o rechace la salida nativa.
    if(document.fullscreenElement===screen&&document.exitFullscreen){
      try{const request=document.exitFullscreen();if(request?.catch)request.catch(()=>{});}catch(_){}
    }
    restoreControlHome(true);
    state.fullscreenParent=null;state.fullscreenNextSibling=null;
    syncFullscreenButton();
    if(options.restoreScroll===false)return;
    requestAnimationFrame(()=>{
      try{window.scrollTo({left:0,top:y,behavior:'auto'});}catch(_){window.scrollTo(0,y);}
    });
  }

  function repairControlNavigation(options={}){
    const screen=document.getElementById('screen-control-cuentas');
    const keepExpanded=options.keepExpanded===true&&state.controlExpanded&&screen?.classList.contains('active');
    if(keepExpanded){ensureControlExpanded();return;}
    state.controlExpanded=false;
    clearControlViewportLocks();
    restoreControlHome(true);
    if(document.fullscreenElement===screen&&document.exitFullscreen){
      try{const request=document.exitFullscreen();if(request?.catch)request.catch(()=>{});}catch(_){}
    }
    syncFullscreenButton();
  }

  function toggleFullscreen(){
    const screen=document.getElementById('screen-control-cuentas');if(!screen)return;
    if(state.controlExpanded||screen.classList.contains('cm-control-expanded'))return closeControlExpanded();
    state.fullscreenReturnY=window.scrollY||0;
    state.controlExpanded=true;
    ensureControlExpanded();
    screen.scrollTop=0;syncFullscreenButton();
    // IMPORTANTE: NO usamos requestFullscreen(). El navegador puede salir del
    // fullscreen nativo por razones ajenas a Sublichat. El modo CSS ocupa el
    // viewport completo y sólo se cierra con el botón o con Esc.
    persistControlExpanded();
  }

  async function refreshControlData(){
    if(state.busy||state.refreshing)return;
    if(typeof window.sublichatControlReload!=='function')return setStatus('No encontré la conexión para actualizar Firebase.','error');
    const view=captureControlView();
    state.busy=true;state.refreshing=true;state.status='Leyendo cambios nuevos de Clientes y Bodega…';state.statusType='';
    render();restoreControlView(view);
    try{
      const summary=await window.sublichatControlReload();
      let metaWarning='';
      const previousTemplateId=String(state.meta?.plantilla?.id||'');
      try{
        const nextMeta=await api({accion:'control_estado'});
        const nextTemplateId=String(nextMeta?.plantilla?.id||'');
        state.meta=nextMeta;
        // Telegram puede actualizar el Excel mientras Control Maestro está abierto.
        // Si cambió la plantilla en Firebase, se invalida la copia del navegador
        // para que "Actualizar datos" lea la versión nueva y no el Excel viejo.
        if(nextTemplateId&&nextTemplateId!==previousTemplateId){state.templateBase64='';state.analysis=null;state.accountAudit=null;}
      }
      catch(_){metaWarning=' No se pudo renovar el historial de revisiones, pero Clientes y Bodega sí se actualizaron.';}
      let excelWarning='';
      if(state.meta?.plantilla&&window.ExcelJS){
        // ⚠️ BUG REAL encontrado: si la relectura del Excel fallaba (por ejemplo
        // por una conexión lenta en el celular), esto BORRABA el análisis
        // anterior que sí había funcionado. Como las cuentas "Solo Excel"
        // dependen de tener ese análisis cargado, cada vez que fallaba la
        // relectura, esas cuentas desaparecían de golpe — y volvían a aparecer
        // en el siguiente refresco exitoso. Eso era el "parpadeo" entre 100% y
        // 38% en Canva: no eran dos Control Maestro distintos, era el mismo,
        // perdiendo y recuperando el cruce con el Excel en cada intento.
        try{await analyze(false);}
        catch(_){excelWarning=' El cruce histórico con Excel no se pudo releer esta vez (conexión lenta); se mantiene el último cruce cargado.';}
      }else if(!state.analysis){state.accountAudit=null;}
      state.accountAudit=null;
      const fresh=source();
      state.lastRefreshAt=new Date().toISOString();
      const serviceCount=Number(summary?.servicios??fresh.servicios.length)||0;
      const accountCount=Number(summary?.cuentas??fresh.cuentas.length)||0;
      state.status=`✅ Datos actualizados desde Firebase: ${serviceCount} servicios · ${accountCount} cuentas.${metaWarning}${excelWarning}`;
      state.statusType='good';
      try{if(typeof window.mostrarToast==='function')window.mostrarToast('✅ Control Maestro actualizado sin perder su lugar.');}catch(_){}
    }catch(e){
      state.status='⚠️ '+(e.message||'No se pudo actualizar Firebase. Su vista se conservó para volver a intentarlo.');
      state.statusType='error';
      try{if(typeof window.mostrarToast==='function')window.mostrarToast(state.status);}catch(_){}
    }finally{
      state.busy=false;state.refreshing=false;render();restoreControlView(view);
    }
  }

  async function handleAction(action){
    if(action==='toggle-fullscreen')return toggleFullscreen();
    if(action==='show-more-accounts'||action==='show-all-accounts'){
      state.accountLimit=Math.min(filteredAccounts().length,Math.max(DEFAULT_ACCOUNT_LIMIT,Number(state.accountLimit)||DEFAULT_ACCOUNT_LIMIT)+ACCOUNT_PAGE_SIZE);
      updateAccountResults();return;
    }
    if(action==='review')return runReview(true);
    if(action==='refresh-data')return refreshControlData();
    if(action==='download-template')return downloadStored(state.meta?.plantilla?.id);
    if(action==='generate-download')return generate({save:true,download:true});
    if(action==='save-backup')return generate({save:true,download:false});
  }

  async function maybeAutoBackup(){
    if(state.autoTried||!state.analysis||!state.meta?.plantilla)return;
    state.autoTried=true;
    const key=`sublichat_control_auto_${serverDateKey()}`;
    if(localStorage.getItem(key))return;
    const today=(state.meta.respaldos||[]).filter(x=>x.dateKey===serverDateKey()).length;
    if(today>=(state.meta.dailyLimit||2)){localStorage.setItem(key,'limite');return;}
    localStorage.setItem(key,'intentando');
    const ok=await generate({save:true,download:false,auto:true});
    if(ok)localStorage.setItem(key,'guardado');else localStorage.removeItem(key);
  }

  // ⚠️ BUG REAL (el de verdad esta vez): analyze() exige que los Clientes de
  // Sublichat ya hayan terminado de cargar (src.servicios.length>0). Pero
  // Control Maestro arranca su propia carga por separado, y normalmente
  // termina ANTES que la carga completa de Clientes del resto de la app —
  // así que el primer intento de leer el Excel fallaba en silencio, sin
  // ningún reintento automático, y esa sesión se quedaba SIN cruce de Excel
  // (por eso Canva mostraba 100% en vez de 38% — ni siquiera es un problema
  // de caché, es que nunca llegó a leer el Excel esa vez). Ahora reintenta
  // solo, en silencio, unas cuantas veces, dándole tiempo a que Clientes
  // termine de cargar — sin mostrar mensajes de error de los intentos que sí
  // se van a corregir solos.
  async function autoAnalyzeWithRetry(attempt){
    if(state.analysis||state.busy)return;
    // Un solo ciclo de lectura a la vez (boot y refreshMeta podían lanzar dos).
    if(!attempt&&state.autoAnalyzing)return;
    state.autoAnalyzing=true;
    try{
      await analyze(false);
      state.autoAnalyzing=false;
      if(screenActive()){const v=captureControlView();render();restoreControlView(v,{keepExpanded:true});}
      setTimeout(()=>maybeAutoBackup(),80);
      return;
    }catch(e){
      if(attempt<10){setTimeout(()=>{state.autoAnalyzing=false;autoAnalyzeWithRetry(attempt+1);},Math.min(5000,900*(attempt+1)));}
      else{state.autoAnalyzing=false;setStatus('⚠️ '+(e.message||'No se pudo leer el Excel para el cruce histórico.'),'error');render();}
    }
  }

  async function boot(){
    if(!isAdmin()||!root())return;
    if(state.loading)return;
    if(!state.booted||!state.meta){state.booted=true;await refreshMeta();}
    else{state.accountAudit=null;render();}
    if(!state.meta&&screenActive()&&state.metaRetryCount<6&&!state.metaRetryTimer){
      state.metaRetryCount++;
      const delay=Math.min(6000,700*state.metaRetryCount);
      state.metaRetryTimer=setTimeout(()=>{state.metaRetryTimer=0;if(screenActive())boot();},delay);
      return;
    }
    if(state.meta?.plantilla&&!state.analysis&&!state.busy)autoAnalyzeWithRetry(0);
  }

  window.sublichatControlSyncLoadedData=(message)=>{
    if(state.busy){
      state.pendingSyncMessage=message||'✅ Cambio recibido desde Firebase/Telegram.';
      return;
    }
    const view=captureControlView();
    state.accountAudit=null;state.accountFeedback=null;
    state.status=message||'✅ Cambio guardado. Control Maestro ya muestra los datos nuevos.';state.statusType='good';
    if(screenActive()&&root()){render();restoreControlView(view);}
  };

  function install(){
    if(state.installed)return;state.installed=true;
    const screen=document.getElementById('screen-control-cuentas');

    // Reparación inicial ANTES de observar cambios de clase. DOMTokenList.remove()
    // puede disparar MutationObserver incluso cuando la clase no existía; observar
    // mientras limpiábamos el mismo atributo podía formar un bucle de microtareas
    // que bloqueaba TODO Sublichat (menú sin responder y métricas en "—").
    if(screenActive()){
      repairControlNavigation();
      boot();
    }else repairControlNavigation();

    let wasActive=screenActive();
    const observer=new MutationObserver(()=>{
      const active=screenActive();
      // El observador sólo debe reaccionar a una transición real de pantalla.
      // Cambios internos como cm-control-expanded NO vuelven a invocar repair(),
      // evitando recursión y congelamiento del hilo principal.
      if(active===wasActive)return;
      wasActive=active;
      if(active){
        if(!state.meta&&state.metaRetryCount>=6)state.metaRetryCount=0;
        setTimeout(boot,40);
      }else{
        repairControlNavigation();
      }
    });
    if(screen)observer.observe(screen,{attributes:true,attributeFilter:['class']});

    document.addEventListener('fullscreenchange',()=>{
      if(!screen)return;
      // Compatibilidad con sesiones antiguas que pudieron quedar en fullscreen
      // nativo. Nuestro estado manda: si Control Maestro debía seguir completo,
      // se mantiene el modo CSS aunque el navegador salga del nativo.
      if(state.controlExpanded){persistControlExpanded();}
      else syncFullscreenButton();
    });

    // Persistencia extra: cualquier acción dentro del Control Maestro puede
    // cambiar filtros, abrir/cerrar filas o volver a renderizar. Ninguna debe
    // cambiar el modo completo. Se reafirma después del evento sin interferir
    // con el onclick original.
    // R199d · En celular Control Maestro queda en consulta / resumen de avance (decisión del dueño, ambos temas).
    // Se bloquean solo las acciones que escriben; la PC conserva todas las funciones según permisos.
    screen.addEventListener('click',(event)=>{
      if(!cmSoloLecturaMovil())return;
      const w=event.target.closest(CM_ACCIONES_ESCRITURA);
      if(!w||!screen.contains(w))return;
      event.preventDefault();event.stopImmediatePropagation();
      try{if(typeof window.mostrarToast==='function')window.mostrarToast('Control Maestro en celular es solo consulta. Revise o edite desde la PC.');}catch(_){}
    },true);
    screen.addEventListener('click',controlDelegatedClick,false);
    screen.addEventListener('click',()=>{if(state.controlExpanded)setTimeout(persistControlExpanded,0);},true);
    screen.addEventListener('change',()=>{if(state.controlExpanded)setTimeout(persistControlExpanded,0);},true);
    document.addEventListener('keydown',(event)=>{if(event.key==='Escape'&&screen?.classList.contains('cm-control-expanded')){event.preventDefault();closeControlExpanded();}},true);
    window.addEventListener('pageshow',()=>{if(!state.controlExpanded)repairControlNavigation();});
    window.addEventListener('pagehide',()=>{if(!state.controlExpanded)repairControlNavigation();});
  }

  window.SublichatControlMaestro={
    isBusy:()=>state.busy||state.loading||state.refreshing,
    repair:()=>repairControlNavigation(),
    close:()=>closeControlExpanded({restoreScroll:false}),
    isExpanded:()=>!!state.controlExpanded
  };

  let tries=0;
  const timer=setInterval(()=>{
    tries++;
    if(document.getElementById('screen-control-cuentas')&&window.subliRBAC){clearInterval(timer);install();}
    else if(tries>120)clearInterval(timer);
  },100);
  if(document.readyState==='complete'||document.readyState==='interactive')setTimeout(()=>{if(document.getElementById('screen-control-cuentas'))install();},200);
})();
