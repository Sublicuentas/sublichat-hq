/* R294 · Portal de clientes 2027 (/c/{token}) — «La cuenta va primero».
   · La ficha llega SIN datos de acceso. Cada servicio y cada perfil se abre por su código (api/acceso?servicio=…&perfil=…):
     con muchas cuentas la ficha no se satura y el servidor revalida el enlace antes de entregar algo.
   · 1 cuenta = tarjeta directa · 2 o 3 = pestañas · 4 o más = selector «Mis cuentas» con buscador.
   · Al cambiar de servicio o de perfil se ocultan PIN y clave, se borran los datos anteriores y se descartan respuestas tardías.
   · Renovar y cambiar de equipo SOLO preparan un borrador para el asesor de esa venta: el portal no cambia la fecha ni los equipos.
   · Sin datos privados en la URL externa, registros, calendario ni almacenamiento local. */
(function portal2027() {
  'use strict';

  /* ---------- Plataformas (mismas claves y logos que el portal anterior) ---------- */
  const PLAT_VISUALS = {
    netflix:{logo:"/assets/platformas/netflix.jpg",bg:"#090909",fallback:"N"},
    vipnetflix:{logo:"/assets/platformas/netflix.jpg",bg:"#090909",fallback:"N"},
    disneyp:{logo:"/assets/platformas/disney.jpg",bg:"#eef3ff",fallback:"D+",color:"#01147b"},
    disneys:{logo:"/assets/platformas/disney.jpg",bg:"#eef3ff",fallback:"D+",color:"#01147b"},
    hbomax:{logo:"/assets/platformas/hbo.jpg",bg:"#f4efff",fallback:"MAX",color:"#5b2be0"},
    primevideo:{logo:"/assets/platformas/prime.jpg",bg:"#edf8ff",fallback:"prime",color:"#00a8e1"},
    crunchyroll:{logo:"/assets/platformas/crunchyroll.jpg",bg:"#fff3eb",fallback:"CR",color:"#ff5e00"},
    universal:{logo:"/assets/platformas/universal.jpg",bg:"#080808",fallback:"U+",color:"#fccc12"},
    vix:{logo:"/assets/platformas/vix.jpg",bg:"#fff2e8",fallback:"ViX",color:"#ff5a00"},
    paramount:{logo:"/assets/platformas/paramount.jpg",bg:"#edf4ff",fallback:"P+",color:"#0064ff"},
    spotify:{logo:"/assets/platformas/spotify.jpg",bg:"#07150d",fallback:"S",color:"#1ed760"},
    deezer:{logo:"/assets/platformas/deezer.jpg",bg:"#f4efff",fallback:"D",color:"#a238ff"},
    youtube:{logo:"/assets/platformas/youtube.jpg",bg:"#fff0f0",fallback:"YT",color:"#ff0000"},
    canva:{logo:"/assets/platformas/canva.jpg",bg:"#f1f6ff",fallback:"C",color:"#7d2ae7"},
    gemini:{logo:"/assets/platformas/gemini.jpg",bg:"#eef4ff",fallback:"G",color:"#4285f4"},
    chatgpt:{logo:"/assets/platformas/chatgpt.jpg",bg:"#edf7f3",fallback:"AI",color:"#10a37f"},
    duolingo:{logo:"/assets/platformas/duolingo.jpg",bg:"#effbe8",fallback:"D",color:"#58cc02"},
    office:{logo:"/assets/platformas/office365.jpg",bg:"#fff0eb",fallback:"O",color:"#d83b01"},
    office2021:{logo:"/assets/platformas/office365.jpg",bg:"#fff0eb",fallback:"O21",color:"#d83b01"},
    stellatv:{logo:"/assets/platformas/stella-tv.jpg",bg:"#fff2e8",fallback:"🔥",color:"#e34a21"},
    oleada:{logo:"/assets/platformas/oleada.jpg",bg:"#e9faff",fallback:"TV",color:"#007f99"},
    latintv:{logo:"/assets/platformas/iptv.jpg",bg:"#111827",fallback:"LatinTV"},
    liontv:{logo:"/assets/platformas/iptv.jpg",bg:"#111827",fallback:"LionTV"},
    evoutouch:{logo:"/assets/platformas/iptv.jpg",bg:"#111827",fallback:"Nanotech"},
    icomplay:{logo:"/assets/platformas/icomplay.jpg",bg:"#E2231A",fallback:"ICOMPLAY"},
    iptv:{logo:"/assets/platformas/iptv.jpg",bg:"#111827",fallback:"TV"},
    viki:{logo:"/assets/platformas/viki.jpg",bg:"#eefcff",fallback:"Viki",color:"#00b8d9"},
    appletv:{logo:"/assets/platformas/appletv.jpg",bg:"#111111",fallback:"🍎"},
    windows10:{logo:"/assets/platformas/windows10.jpg",bg:"#1674c8",fallback:"W10"},
    windows11:{logo:"/assets/platformas/windows11.jpg",bg:"#eaf5ff",fallback:"W11",color:"#1674c8"},
    adobeexpress:{logo:"/assets/platformas/adobeexpress.jpg",bg:"#ffffff",fallback:"Ae",color:"#e536d2"},
    eset:{logo:"/assets/platformas/eset.jpg",bg:"#0a909c",fallback:"ESET"},
    autocad:{logo:"/assets/platformas/autocad.jpg",bg:"#ffffff",fallback:"CAD",color:"#0f2d52"},
    elevenreader:{logo:"/assets/platformas/elevenreader.jpg",bg:"#ffffff",fallback:"ER",color:"#0f2d52"}
  };
  const PLAT_ALIASES={autodesk:"autocad",autodeskautocad:"autocad",eleven:"elevenreader",netflixpremium:"netflix",vip:"vipnetflix",netflixpremiumvip:"vipnetflix",disneypremium:"disneyp",disneystandard:"disneys",disneystandardsinespn:"disneys",disney:"disneyp",hbo:"hbomax",max:"hbomax",prime:"primevideo",paramountplus:"paramount",universalp:"universal",apple:"appletv",win10:"windows10",win11:"windows11",adobe:"adobeexpress",esetnod32:"eset",stella:"stellatv",evoutouch4:"evoutouch",evoutouch:"evoutouch"};
  const PLAYER_PREFIX=["oleada","latintv","liontv","evoutouch","icomplay","iptv","stella"];
  const VIDEO_TV=new Set(["netflix","vipnetflix","disneyp","disneys","hbomax","vix","universal","primevideo","paramount","crunchyroll","appletv","viki"]);
  const MUSICA=new Set(["spotify","deezer","youtube","elevenreader"]);
  const APP_NOMBRE={netflix:"Netflix",vipnetflix:"Netflix",disneyp:"Disney+",disneys:"Disney+",hbomax:"HBO Max",primevideo:"Prime Video",crunchyroll:"Crunchyroll",universal:"Universal+",vix:"ViX",paramount:"Paramount+",spotify:"Spotify",deezer:"Deezer",youtube:"YouTube",appletv:"Apple TV",viki:"Viki"};

  /* ---------- Íconos (mismo trazo que el diseño aprobado) ---------- */
  const paths = {
    mail:'<rect x="2" y="4.5" width="20" height="15" rx="3"/><path d="m3 6 9 7 9-7"/>',
    cards:'<rect x="3" y="7.6" width="18" height="13" rx="3"/><path d="M6.4 3.6h11.2M7 12h2.5M7 16.1h5"/>',
    discount:'<path d="M9.2 3.5 11 2.4a2 2 0 0 1 2 0l1.8 1.1 2.3.1a2.6 2.6 0 0 1 2.5 2.5l.1 2.3 1.5 2.3a2.4 2.4 0 0 1 0 2.6l-1.5 2.3-.1 2.3a2.6 2.6 0 0 1-2.5 2.5l-2.3.1-1.8 1.1a2 2 0 0 1-2 0l-1.8-1.1-2.3-.1a2.6 2.6 0 0 1-2.5-2.5l-.1-2.3-1.5-2.3a2.4 2.4 0 0 1 0-2.6l1.5-2.3.1-2.3a2.6 2.6 0 0 1 2.5-2.5z"/><path d="m9 15 6-6M9 9h.1M15 15h.1" stroke-width="2.1"/>',
    gift:'<rect x="2.8" y="8" width="18.4" height="4.2" rx="1.1"/><path d="M4.4 12.2V20c0 .8.7 1.4 1.5 1.4h12.2c.8 0 1.5-.6 1.5-1.4v-7.8M12 8v13M12 8H8C4 8 4 2.5 7.5 2.5 10 2.5 12 6 12 8Zm0 0h4c4 0 4-5.5.5-5.5C14 2.5 12 6 12 8Z"/>',
    wallet:'<path d="M18.6 7.6V5c0-1.3-1.1-2.2-2.3-2L5.1 5a2.8 2.8 0 0 0-2.3 2.8v10.6A2.6 2.6 0 0 0 5.4 21h13.2a2.7 2.7 0 0 0 2.6-2.6v-8.2a2.6 2.6 0 0 0-2.6-2.6H3.2"/><path d="M21 12h-4.2a2.4 2.4 0 1 0 0 4.8H21"/>',
    bell:'<path d="M18.3 9c0-3.7-2.4-6.5-6.3-6.5S5.7 5.3 5.7 9c0 5-2.5 5.5-2.5 7.3 0 .8.7 1.4 1.7 1.4h14.2c1 0 1.7-.6 1.7-1.4C20.8 14.5 18.3 14 18.3 9M9.8 20.4a2.7 2.7 0 0 0 4.4 0"/>',
    calendar:'<rect x="3" y="4.6" width="18" height="16.3" rx="3.2"/><path d="M7.8 2.5v4M16.2 2.5v4M3 9.6h18m-13 4h.1m3.9 0h.1m3.9 0h.1M8 17h.1m3.9 0h.1"/>',
    tv:'<rect x="2" y="3.9" width="20" height="13.8" rx="2.6"/><path d="M8 21h8m-4-3.1V21"/>',
    devices:'<path d="M11 17H4.5A2.5 2.5 0 0 1 2 14.5V6.4A2.4 2.4 0 0 1 4.5 4h13A2.4 2.4 0 0 1 20 6.4v.1M9.8 17v3.5M6 20.5h5"/><rect x="14.5" y="9" width="7.5" height="12.3" rx="1.6"/><path d="M18.1 18.8h.2"/>',
    key:'<path d="M14 15a6.4 6.4 0 1 0-5-5l-6.8 6.8V21H7v-2.8h3v-2.1l1.6-1.6Z"/><circle cx="16.9" cy="7.3" r=".9"/>',
    renew:'<path d="M20.7 10a8.8 8.8 0 0 0-15.2-4L3 8.6m0-5.2v5.2h5.4M3.3 14a8.8 8.8 0 0 0 15.2 4l2.5-2.6m0 5.2v-5.2h-5.4"/>',
    play:'<circle cx="12" cy="12" r="9.4"/><path d="m10.3 8.7 5 3.3-5 3.3z"/>',
    shield:'<path d="m12 2.1 8.2 3.3v5.4c0 5.5-3.6 9.3-8.2 11.1-4.6-1.8-8.2-5.6-8.2-11V5.4Z"/><path d="m8.5 11.9 2.3 2.3 4.8-5"/>',
    down:'<path d="m6 9 6 6 6-6"/>',
    ticket:'<path d="M3.6 5.3h16.8c.7 0 1.3.6 1.3 1.3v3a2.5 2.5 0 0 0 0 5v2.8c0 .8-.6 1.4-1.3 1.4H3.6c-.7 0-1.3-.6-1.3-1.4v-2.8a2.5 2.5 0 0 0 0-5v-3c0-.7.6-1.3 1.3-1.3ZM15.5 5.5v2.3m0 3v2.4m0 3v2.3"/>',
    lock:'<rect x="4.6" y="10.2" width="14.8" height="11" rx="2.2"/><path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3m-4.5 4.5v2.2"/>',
    check:'<path d="m4.7 12.6 4.5 4.6L19.6 6.8" stroke-width="2.4"/>',
    close:'<path d="m6 6 12 12M6 18 18 6"/>',
    copy:'<rect x="8.3" y="8.3" width="12.6" height="12.6" rx="2.4"/><path d="M15.6 5v-.2c0-1-.9-1.9-2-1.9H5.3a2.4 2.4 0 0 0-2.4 2.4v8.4c0 1 .9 1.9 2 1.9h.2"/>',
    eye:'<path d="M1.8 12S5 4.8 12 4.8 22.2 12 22.2 12 19 19.2 12 19.2 1.8 12 1.8 12Z"/><circle cx="12" cy="12" r="3.1"/>',
    hide:'<path d="M2.5 2.5 21 21M5.8 6.9c-1.9 1.5-3 3.3-4 5.1C4 16.4 7.4 19 12 19c1.8 0 3.2-.4 4.5-1M9.2 5.3c.9-.3 1.8-.4 2.8-.4 4.8 0 8.1 3.2 10 7.1-.6 1.2-1.4 2.6-2.6 3.7m-9.6-5.9a3.1 3.1 0 0 0 4.4 4.4"/>',
    phone:'<rect x="6.4" y="2.1" width="11.2" height="19.8" rx="2.5"/><path d="M11 18.5h2"/>',
    laptop:'<rect x="4" y="4" width="16" height="12" rx="1.8"/><path d="M4 16 1.8 19c-.3.6.1 1 .8 1h18.8c.7 0 1.1-.4.8-1L20 16"/>',
    warn:'<path d="M10.2 4c.9-1.7 2.7-1.7 3.6 0l8.1 13.8a2.1 2.1 0 0 1-1.8 3.1H3.9a2.1 2.1 0 0 1-1.8-3.1Z"/><path d="M12 9v4.2m0 3.6v-.2"/>',
    info:'<circle cx="12" cy="12" r="9.5"/><path d="M12 11.2v5m-.1-8.6h.2"/>',
    whatsapp:'<path d="M3.9 17.3a9.6 9.6 0 1 1 3.5 3L2 21.9Z"/><path stroke="none" fill="currentColor" d="M8.35 6.9c.28-.1.53-.04.81-.04.33 0 .53.11.71.57L11 10c.12.29.05.52-.12.76l-.86 1c-.16.22-.18.36-.03.62a8.2 8.2 0 0 0 3.72 3.15c.27.12.45.08.63-.13l1.16-1.37c.21-.27.46-.32.78-.19l2.15 1.02c.31.15.44.27.43.63-.04 1.22-.61 2.05-1.61 2.55-1.04.5-2.09.38-3.38-.05-3.12-1.13-5.24-3.28-6.65-5.62-.55-.94-.87-1.9-.84-2.76.03-1.18.6-2.27 1.52-2.71.15-.06.29-.02.45 0Z" transform="translate(.45 -.15) scale(.94)"/>',
    star:'<path d="m12 2 3.1 6.4 7 1-5.1 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-5 7-1Z"/>',
    search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    list:'<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.1M3.5 12h.1M3.5 18h.1" stroke-width="2"/>',
    next:'<path d="m9 18 6-6-6-6"/>',
    more:'<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    user:'<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'
  };
  function icon(name){ return '<svg class="icon i-'+name+'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(paths[name]||'')+'</svg>'; }
  const rays='<svg class="rays" viewBox="0 0 36 36" aria-hidden="true"><path d="M6 14 9 3M15 19 26 8M20 27 32 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="4"/></svg>';

  /* ---------- Utilidades ---------- */
  const $=(k,r=document)=>r.querySelector(k);
  const esc=(s)=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  const publico=(s)=>typeof window.nombrePublico==='function'?window.nombrePublico(String(s||'')):String(s||'');
  function platKey(v){ const k=String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,''); return PLAT_ALIASES[k]||k; }
  function platVisual(v){ const k=platKey(v); for(const p of ['stellatv','oleada','latintv','liontv','evoutouch','icomplay','iptv']) if(k.startsWith(p)) return PLAT_VISUALS[p]; return PLAT_VISUALS[k]||{logo:'',bg:'#111827',fallback:'TV'}; }
  const esPlayer=(s)=>s.esTvDigital===true||s.esIptv===true||PLAYER_PREFIX.some(p=>platKey(s.plataforma).startsWith(p));
  const nombrePlat=(s)=>String(s.plataformaLabel||'Servicio').replace(/^\s*⭐\s*/,'').trim()||'Servicio';
  const nombreCorto=(s)=>nombrePlat(s).replace(/\s*\([^)]*\)\s*/g,' ').trim()||nombrePlat(s); // pestañas: sin «(3 dispositivos)»
  function fechaPartes(v){ const s=String(v||'').trim(); let m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if(m) return {y:+m[3],m:+m[2],d:+m[1]}; m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if(m) return {y:+m[1],m:+m[2],d:+m[3]}; return null; }
  function hoyUTC(){ const p=new Intl.DateTimeFormat('en-US',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()); const n=t=>+((p.find(x=>x.type===t)||{}).value||0); return Date.UTC(n('year'),n('month')-1,n('day')); }
  const MESES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  const MESES_L=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  function fechaCorta(f){ return f?`${f.d} ${MESES[f.m-1]} ${f.y}`:'Por confirmar'; }
  function fechaLarga(f){ return f?`${f.d} de ${MESES_L[f.m-1]} de ${f.y}`:'fecha por confirmar'; }
  function sumarMeses(f,n){ if(!f) return null; const tot=f.m-1+n, y=f.y+Math.floor(tot/12), m=tot%12+1, fin=new Date(Date.UTC(y,m,0)).getUTCDate(); return {y,m,d:Math.min(f.d,fin)}; }
  function estado(s){
    const f=fechaPartes(s.fechaRenovacion), dias=f?Math.round((Date.UTC(f.y,f.m-1,f.d)-hoyUTC())/86400000):9999;
    if(s.vencido||dias<0) return {kind:'off',label:'Vencida',dias};
    if(dias<=3) return {kind:'soon',label:dias===0?'Vence hoy':dias===1?'Vence mañana':`Vence en ${dias} días`,dias};
    return {kind:'on',label:'Activa',dias};
  }
  function telefonoIntl(t){ const d=String(t||'').replace(/\D/g,''); return d?(d.length===8?'504'+d:d):''; }
  function lempiras(v){ const t=String(v||'').trim(); if(!t) return ''; const n=t.replace(/^\s*(?:L\.?|Lps\.?|HNL)\s*/i,''); return /^\d/.test(n)?'L'+n.replace(/\s+/g,''):t; }

  /* ---------- Estado ---------- */
  const S={ token:'', data:null, servicios:[], sel:0, perfil:0, guia:'', meses:1, portal:null, portalError:false, sorteos:null, sorteosError:false,
            req:0, acceso:null, origen:null, busqueda:'', reqF:0, ficha:null, abierta:false, paso:0, pasoListo:false };
  const main=$('#contenido'), sheet=$('#sheet'), body=$('#sheet-body');
  const actual=()=>S.servicios[S.sel]||{};
  const perfilesDe=(s)=>Array.isArray(s.perfiles)&&s.perfiles.length?s.perfiles:[{indice:0,nombre:s.titular||'',perfil:s.perfil||'',usaPin:s.usaPin===true,modo:s.modo||'',dispositivo:s.dispositivo||''}];
  const marca=()=>S.data&&S.data.marca||null;
  const asesorDe=(s)=>{ const m=marca(); const nombre=m?m.nombre:(s.vendedor||S.data.vendedor||'Sublicuentas'); return {nombre:publico(nombre), tel:telefonoIntl(s.vendedorTelefono||S.data.vendedorTelefono||'')}; };
  const secciones=()=>{ const sc=(S.portal&&S.portal.secciones)||{}; const m=marca(); return {promos:!m&&sc.promociones!==false&&!!S.portal, premios:!!sc.sorteos, pagos:!!sc.pagos}; };

  function token(){ const p=new URLSearchParams(location.search); let t=p.get('token')||''; if(!t){ const m=location.pathname.match(/\/c\/([^/?#]+)/); if(m) t=decodeURIComponent(m[1]); } return t; }

  /* ---------- Cuenta: etiquetas y reglas ---------- */
  function alias(s,i){
    const mismos=S.servicios.filter(x=>platKey(x.plataforma)===platKey(s.plataforma)).length;
    const p=perfilesDe(s)[0]||{}; const titular=String(S.data&&S.data.titular||'').trim().toLowerCase(); let nom=String(p.perfil||'').trim(); if(nom.toLowerCase()===titular) nom=''; // el nombre del titular no es un alias
    if(mismos<2) return nom;
    return nom?`${nom} · vence ${fechaCorta(fechaPartes(s.fechaRenovacion))}`:`Cuenta ${i+1} · vence ${fechaCorta(fechaPartes(s.fechaRenovacion))}`;
  }
  function tipoAcceso(s){
    const modo=(perfilesDe(s)[0]||{}).modo||s.modo;
    if(esPlayer(s)) return 'player';
    if(modo==='invite'||s.modalidadAcceso==='correo_cliente') return 'invitation';
    if(modo==='serial') return 'serial';
    if(modo==='pendiente') return 'pendiente';
    return 'profile';
  }
  function limite(s){
    const d=Number(s.dispositivosContratados||0)||Number(s.stellaDispositivos||0)||0;
    if(d>0) return d;
    for(const t of (s.terminos||[])){ const m=String(t).match(/(\d+)\s+(?:dispositivo|pantalla)/i); if(m) return +m[1]; if(/un(?:\s+solo|\s+único)?\s+dispositivo/i.test(t)) return 1; }
    return null;
  }
  function usoPermitido(s){
    const t=tipoAcceso(s), n=limite(s), p=perfilesDe(s).length;
    if(t==='invitation') return {label:'Acceso',val:'Por invitación',icon:'mail'};
    if(t==='serial') return {label:'Tipo',val:'Licencia',icon:'key'};
    if(n) return {label:'Uso permitido',val:`${n} dispositivo${n===1?'':'s'}`,icon:'devices'};
    return {label:p>1?'Perfiles asignados':'Perfil asignado',val:p>1?`${p} perfiles`:(String((perfilesDe(s)[0]||{}).perfil||'').trim()||'1 perfil'),icon:'devices'};
  }
  function vistasGuia(s){
    const k=platKey(s.plataforma), t=tipoAcceso(s);
    if(t==='player') return ['tv','phone'];
    if(t==='invitation') return ['phone','laptop'];
    if(t==='serial') return ['laptop'];
    if(k==='vipnetflix') return ['phone','tv','laptop'];
    if(VIDEO_TV.has(k)) return ['tv','phone','laptop'];
    if(MUSICA.has(k)) return ['phone','laptop'];
    return ['phone','laptop'];
  }
  function guiaInicial(s){
    const v=vistasGuia(s), d=String((perfilesDe(s)[S.perfil]||perfilesDe(s)[0]||{}).dispositivo||s.dispositivo||'');
    if(d==='tv'&&v.includes('tv')) return 'tv';
    if(d==='cel'&&v.includes('phone')) return 'phone';
    return v[0];
  }
  const NOMBRE_VISTA={tv:'TV',phone:'Celular',laptop:'PC'};
  // Pasos oficiales por modo (mismos textos que el portal anterior) y guía breve por equipo.
  function pasos(s){
    const k=platKey(s.plataforma), p=perfilesDe(s)[S.perfil]||perfilesDe(s)[0]||{}, modo=p.modo||s.modo, v=S.guia, app=APP_NOMBRE[k]||nombrePlat(s), t=tipoAcceso(s);
    const pin=p.usaPin===true?' e ingrese su PIN':'';
    if(modo==='pendiente') return {pasos:['Su vendedor debe confirmar si esta cuenta será utilizada en TV o celular antes de mostrar los datos correctos.'],titulo:'Acceso pendiente de configurar'};
    if(t==='serial') return {pasos:['Copie el serial exactamente como aparece.','Péguelo en la pantalla de activación del producto.','Si el producto lo rechaza, consulte a su asesor sin enviar fotos del serial.']};
    if(t==='invitation') return {pasos:[`Abra en su ${NOMBRE_VISTA[v].toLowerCase()} el correo al que se envió la invitación.`,'Siga el enlace de la invitación e ingrese con su cuenta personal.','Confirme la invitación. Si no llegó, revise spam o promociones, o pida un reenvío a su asesor.']};
    if(t==='player'){
      const l=[v==='tv'?'Abra el reproductor indicado para su TV.':'Abra el reproductor indicado para su celular.','Elija el ingreso con usuario y contraseña. Use los datos de este servicio.'];
      if(s.maxPlayer===true) l.push('En Max Player use el usuario y la contraseña propios de la app (aparecen en «Ver acceso»).');
      const n=limite(s); l.push(n?`Si ya usa los ${n} dispositivo${n===1?'':'s'} de su plan, consulte a su asesor antes de cambiar uno.`:'Consulte a su asesor antes de cambiar de equipo.');
      return {pasos:l};
    }
    if(k==='vipnetflix'&&v==='phone') return {pasos:['Copie e ingrese el correo asignado.','Presione «Siguiente».','Presione «Obtener ayuda».','Copie y coloque la clave.','Presione «Iniciar sesión».']};
    // R297 · El cliente NO entra con contraseña, salvo excepciones (VIP Netflix, Prime Video o cuando la ficha le muestra la clave).
    // Sin clave visible, en celular y PC se entra con código, igual que el portal anterior.
    const conClave=k==='vipnetflix'||k==='primevideo'||perfilesDe(s).some(x=>x.tieneClave===true)||modo==='clave';
    const porCodigo=modo==='codigo'||(!conClave&&v!=='tv');
    if(porCodigo&&(k==='disneyp'||k==='disneys')&&v!=='tv') return {pasos:['Copie e ingrese el correo asignado en Disney+.','Cuando aparezca «Escribir contraseña», toque «¿Problemas para iniciar sesión? Enviar un código de acceso único».','Solicite el código a su vendedor y escríbalo en Disney+.']};
    if(porCodigo&&v!=='tv') return {pasos:['Copie e ingrese el correo asignado.','Presione «Siguiente».','Presione «Iniciar sesión con código».',`Solicite el código a su vendedor cuando aparezca y entre solo al perfil asignado${pin}.`]};
    if((modo==='perfil'||!conClave)&&v==='tv') return {pasos:['La cuenta ya está vinculada a su TV.',`Abra ${app} y elija el perfil indicado${pin}.`]};
    if(v==='tv') return {pasos:[`Abra ${app} en su TV y elija «Iniciar sesión».`,'Si aparece un código, elija ingresar con el control remoto, si está disponible.',`Escriba el correo y la contraseña. Entre solo al perfil asignado${pin}.`]};
    if(v==='phone') return {pasos:[`Abra la aplicación de ${app} en su celular.`,'Toque «Iniciar sesión» y pegue el correo y la contraseña de su acceso.',`Entre únicamente al perfil asignado${pin}.`].concat(k==='primevideo'?['Si Prime Video solicita un código de acceso, pídalo a su vendedor.']:[])};
    return {pasos:[`Abra ${app} en su navegador.`,'Elija «Iniciar sesión» e introduzca los datos de su acceso.','Entre en su perfil. Evite guardar la clave en un equipo compartido.']};
  }
  function guiaHtml(s){
    const v=vistasGuia(s); if(!v.includes(S.guia)) S.guia=v[0];
    const g=pasos(s);
    return `<div class="guide">
      ${v.length>1?`<div class="choices" role="group" aria-label="Equipo">${v.map(id=>`<button data-do="device" data-device="${id}" aria-pressed="${S.guia===id}">${icon(id)}${NOMBRE_VISTA[id]}</button>`).join('')}</div>`:''}
      <div class="instructions" aria-live="polite">${g.titulo?`<p><strong>${esc(g.titulo)}</strong></p>`:''}<ol class="steps">${g.pasos.map(x=>`<li>${esc(x)}</li>`).join('')}</ol>
      ${S.guia==='tv'&&tipoAcceso(s)==='profile'?`<p class="code-note"><strong>¿Aparece un código?</strong> Siga el proceso oficial de la aplicación. Si necesita ayuda, dígale a su asesor qué mensaje aparece. No envíe fotos del código ni su contraseña.</p>`:''}</div>
      <button data-do="support" class="link">Consultar a mi asesor</button>
    </div>`;
  }
  function reglasHtml(s){
    const lista=(s.terminos||[]).map(t=>{ const dest=String(t).startsWith('!'); return {txt:dest?String(t).slice(1):String(t),dest}; });
    const avisos=Array.isArray(s.avisos)?s.avisos:[];
    const extra=[];
    if(!lista.some(x=>/viaje/i.test(x.txt))) extra.push('Los viajes y los días sin uso no extienden la vigencia.');
    if(!lista.some(x=>/garant/i.test(x.txt))) extra.push('La garantía depende del cumplimiento de estas reglas. Incumplirlas puede suspender el servicio.');
    return `${avisos.map(a=>hint('warn',`<strong>${esc(a.titulo||'Aviso')}.</strong> ${esc(a.texto||'')}`,a.destacado?'alert':'')).join('')}
      <ul class="rules">${lista.map(x=>`<li${x.dest?' class="dest"':''}>${esc(x.txt)}</li>`).join('')}${extra.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`;
  }

  /* ---------- Piezas ---------- */
  const button=(act,label,sym='',style='primary',data='')=>`<button data-do="${act}" class="btn ${style}" ${data}>${sym?icon(sym):''}${label}</button>`;
  const hint=(name,txt,kind='')=>`<div class="hint ${kind}">${icon(name)}<span>${txt}</span></div>`;
  function fold(i,title,txt){ return `<details><summary><span class="fold-icon">${icon(i)}</span>${esc(title)}${icon('down')}</summary><div class="fold-body">${txt}</div></details>`; }
  function platTile(s,cls='plat-tile'){ const v=platVisual(s.plataforma); return `<span class="${cls}" style="--plat-bg:${esc(v.bg||'#111827')};--plat-color:${esc(v.color||'#fff')}">${v.logo?`<img src="${esc(v.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`:''}<b>${esc(v.fallback||'TV')}</b></span>`; }

  function selectorCuentas(){
    const n=S.servicios.length; if(n<2) return '';
    if(n<=3) return `<div class="choices services" role="group" aria-label="Elegir servicio">${S.servicios.map((s,i)=>`<button data-do="plan" data-plan="${i}" aria-pressed="${i===S.sel}">${esc(nombreCorto(s))}${S.servicios.filter(x=>platKey(x.plataforma)===platKey(s.plataforma)).length>1?` <small>${esc(alias(s,i).split(' · ')[0])}</small>`:''}</button>`).join('')}</div>`;
    const s=actual(), e=estado(s);
    return `<button class="acct-picker" data-do="cuentas" aria-haspopup="dialog">${platTile(s,'plat-tile sm')}<span><small>Cuenta ${S.sel+1} de ${n}</small><b>${esc(nombrePlat(s))}</b>${alias(s,S.sel)?`<em>${esc(alias(s,S.sel))}</em>`:''}</span><i class="st ${e.kind}">${esc(e.label)}</i>${icon('list')}</button>`;
  }
  function deviceLine(s){
    const n=limite(s); if(tipoAcceso(s)!=='player'||!n||n<2) return '';
    return `<button data-do="devices" class="capacity">${icon('devices')}<span>Su plan permite <b>${n} dispositivos</b></span><strong>Detalles</strong></button>`;
  }
  function pass(s){
    const e=estado(s), t=tipoAcceso(s), k=platKey(s.plataforma), f=fechaPartes(s.fechaRenovacion), u=usoPermitido(s);
    const netflix=k==='netflix'||k==='vipnetflix';
    const sub=[s.planDuracion&&t==='player'?`Plan de ${s.planDuracion}`:'', alias(s,S.sel)].filter(Boolean).join(' · ')||(t==='invitation'?'Invitación familiar':'Su servicio');
    return `<article class="pass card" aria-label="${esc(nombrePlat(s))}">
      <div class="cover ${netflix?'':'type-plat'}">${netflix?'':`<div class="plan-graphic">${platTile(s)}</div>`}
        <div class="live ${e.kind}"><span></span>${esc(e.label)}</div>
        <h2>${esc(nombrePlat(s))}</h2><p>${esc(sub)}</p>
      </div>
      <div class="pass-bottom">
        <dl class="facts">
          <div><dt>${icon('calendar')}${e.kind==='off'?'Venció':'Vencimiento'}</dt><dd><time datetime="${f?`${f.y}-${String(f.m).padStart(2,'0')}-${String(f.d).padStart(2,'0')}`:''}">${esc(fechaCorta(f))}</time>${s.iptvHora?` <small>${esc(s.iptvHora)}</small>`:''}</dd></div>
          <div><dt>${icon(u.icon)}${esc(u.label)}</dt><dd>${esc(u.val)}</dd></div>
        </dl>
        ${deviceLine(s)}
        ${e.kind==='off'?hint('lock','<strong>Acceso desactivado.</strong> Sus datos están protegidos y volverán a mostrarse aquí al renovar.','alert'):''}
        <div class="main-buttons">${e.kind==='off'?button('renew','Renovar','renew','primary'):button('access','Ver acceso','key')}${e.kind==='off'?button('support','Hablar con mi asesor','whatsapp','outline'):button('renew','Renovar','renew','outline')}</div>
      </div></article>`;
  }
  function helpBlock(s){ return `<section class="faq card" aria-label="Guía y condiciones">${fold('play','Cómo iniciar sesión',guiaHtml(s))}${fold('shield','Reglas y garantía',reglasHtml(s))}</section>`; }
  function support(s){
    const a=asesorDe(s), m=marca();
    return `<aside class="assistance card"><div class="helper-text"><h2>¿Necesita ayuda?</h2><p>Le atiende <strong>${esc(a.nombre)}</strong></p>${button('support','WhatsApp','whatsapp','dark')}</div>
      <div class="mascot${m?' marca':''}"><img src="${esc(m&&m.personaje||'/assets/portal-2027/chester.webp')}" alt="${m?esc(m.nombre):'Chester, la mascota de Sublicuentas'}" width="550" height="550">${rays}</div></aside>`;
  }
  function boletosActivos(){ const l=(S.sorteos&&Array.isArray(S.sorteos.sorteos))?S.sorteos.sorteos:[]; return l.filter(d=>d.estado==='activo').reduce((a,d)=>a+(Number(d.totalBoletos)||0),0); }
  function progreso(){
    const f=S.data.fidelidad; if(!f) return '';
    const ciclos=Number(f.ciclos)||0, falta=f.siguiente?Number(f.siguiente.faltan)||0:0, total=ciclos+falta||1;
    return `<div class="loyal-top"><img alt="" src="/assets/portal-2027/medalla.webp" width="360" height="360"><div><h2>Nivel ${esc(f.nivelNombre||'Inicial')}</h2><p>${ciclos} ciclo${ciclos===1?'':'s'} completado${ciclos===1?'':'s'}</p></div></div>
      ${f.siguiente?`<div class="progress" role="progressbar" aria-label="Ciclos para el nivel ${esc(f.siguiente.nombre)}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${ciclos}">${Array.from({length:Math.min(total,8)},(_,i)=>i<Math.round(ciclos*Math.min(total,8)/total)?'<b></b>':'<i></i>').join('')}</div>
      <p class="next">Le ${falta===1?'falta':'faltan'} <strong>${falta} ciclo${falta===1?'':'s'}</strong> para llegar a <strong>${esc(f.siguiente.nombre)}</strong>.</p>`:`<p class="next">Está en el nivel más alto. ¡Gracias por su preferencia!</p>`}`;
  }
  function rewardCard(){
    if(!S.data.fidelidad) return '';
    const sc=secciones(), n=boletosActivos();
    return `<aside class="perks card"><div class="perks-main">${progreso()}</div><div class="tear"></div>
      <div class="perks-foot"><span>${icon('ticket')}${S.sorteos?(n?`${n} boleto${n===1?'':'s'} activo${n===1?'':'s'}`:'Aún no tiene boletos'):(sc.premios?'Cargando boletos…':'Programa de fidelidad')}</span>${sc.premios?'<a href="#premios" class="link">Ver premios</a>':''}</div></aside>`;
  }

  /* ---------- R301 · Acceso directo: una cuenta a la vez (guía «Portal de clientes / Acceso directo») ----------
     · 1 cuenta: la ficha directa, con el logo junto al nombre. 2 a 4: fila de logos. 5 o más: 4 logos + «Ver todas (N)».
       Si la elegida viene de la lista completa, ocupa el 4.º lugar. N = suscripciones visibles (no perfiles ni marcas).
     · La ficha pide SOLO los datos de esa venta y perfil (POST, nada en la URL) y los pinta como texto.
       Al cambiar de cuenta o perfil se borra lo anterior y se descarta cualquier respuesta tardía.
     · A la vista: Renovar y Ayuda. En «Más»: Cómo entrar, Mis equipos, Pagos, Promociones, Premios, Avisos, Reglas, Mi perfil. */
  function cortoLogo(s,i){ const mismos=S.servicios.filter(x=>platKey(x.plataforma)===platKey(s.plataforma)).length; const a=mismos>1?String(alias(s,i)).split(' · ')[0]:''; return a?`${nombreCorto(s).split(' ')[0]} · ${a}`:nombreCorto(s); }
  function visibles(){
    const n=S.servicios.length, idx=[...Array(n).keys()];
    if(n<=4) return idx;
    const top=idx.slice(0,4);
    if(!top.includes(S.sel)) top[3]=S.sel; // la elegida desde «Ver todas» ocupa el cuarto lugar
    return top;
  }
  function picker(){
    const n=S.servicios.length; if(n<2) return '';
    const v=visibles();
    return `<section class="picker" aria-label="Mis cuentas"><div class="pick-title"><h2>Mis cuentas</h2>${n>4?`<button data-do="cuentas" class="link-more" aria-haspopup="dialog">Ver todas (${n})${icon('next')}</button>`:''}</div>
      <div class="quick" role="group" aria-label="Elegir cuenta" style="--n:${v.length}">${v.map(i=>{ const s=S.servicios[i], on=i===S.sel;
        return `<button data-do="plan" data-plan="${i}" aria-pressed="${on}" class="${on?'sel':''}" aria-label="${esc(nombrePlat(s)+(alias(s,i)?' · '+alias(s,i):''))}${on?', elegida':''}">${platTile(s,'plat-tile qk')}${on?`<span class="tick" aria-hidden="true">${icon('check')}</span>`:''}<span class="qk-name">${esc(cortoLogo(s,i))}</span></button>`; }).join('')}</div></section>`;
  }
  // Fila de un dato permitido: el valor llega después, por código, y se pinta como texto.
  function dato(key,label,extra=''){ if(S.enTV) return `<div class="data" data-row="${key}"><div class="grp"><span class="minor">${esc(label)}</span><span class="val${key==='correo'?' email':''}" data-val="${key}" aria-live="polite">…</span></div>${extra}</div>`; return `<div class="data" data-row="${key}"><div class="grp"><span class="minor">${esc(label)}</span><span class="val${key==='correo'?' email':''}" data-val="${key}" aria-live="polite">…</span></div>${extra}<button data-do="copy" data-key="${key}" class="mini" aria-label="Copiar ${esc(label.toLowerCase())}" disabled>${icon('copy')}<span>Copiar</span></button></div>`; }
  function fichaHtml(s,enLista=false){
    S.enTV=equipoDe(s)==='TV'; // R304 · en TV y Roku los datos se escriben con el control: sin botón Copiar. En celular y PC sí.
    const e=estado(s), t=tipoAcceso(s), pf=perfilesDe(s), p=pf[S.perfil]||pf[0]||{}, n=S.servicios.length, f=fechaPartes(s.fechaRenovacion);
    const sub=t==='player'&&s.planDuracion?`Plan de ${s.planDuracion}`:'';
    const titulo=(t==='player'?nombreCorto(s):nombrePlat(s))+(S.servicios.filter(x=>platKey(x.plataforma)===platKey(s.plataforma)).length>1&&alias(s,S.sel)?' · '+String(alias(s,S.sel)).split(' · ')[0]:'');
    const st=t==='invitation'?{kind:'wait',label:'Invitación'}:e;
    let cuerpo='';
    if(e.kind==='off') cuerpo=hint('lock','<strong>Acceso desactivado.</strong> Sus datos volverán a mostrarse aquí al renovar.','alert');
    else if(t==='pendiente') cuerpo=hint('info','<strong>Acceso pendiente de configurar.</strong> Su asesor le confirmará si será para TV o celular.');
    else if(s.tieneDatos===false) cuerpo=hint('info','Los datos de este plan se los entrega su asesor directamente en su equipo.');
    else {
      const r=[];
      if(t==='player'&&s.tieneMaxPlayer) r.push(`<div class="tight">${icon('tv')}<strong>Max Player</strong></div>`);
      if(t==='serial') r.push(dato('clave','Serial / licencia'));
      else {
        if(p.tieneCorreo!==false) r.push(dato('correo',t==='player'?'Usuario':t==='invitation'?'Correo invitado':'Correo'));
        if(p.tieneClave!==false&&t!=='invitation') r.push(dato('clave','Clave'));
      }
      if(t==='profile'||t==='player'){
        const titular=String(S.data&&S.data.titular||'').trim().toLowerCase(); let nom=String(p.perfil||p.nombre||'').trim(); if(pf.length<2&&nom.toLowerCase()===titular) nom=''; // el nombre del titular no es un perfil
        const pfBtn=pf.length>1?`<button data-do="perfiles" class="pf" aria-haspopup="dialog" aria-label="Cambiar perfil. Ahora ${esc(nom||'Perfil '+(S.perfil+1))}"><span class="minor">Su perfil</span><strong>${esc(nom||'Perfil '+(S.perfil+1))}${icon('down')}</strong></button>`:(nom?`<div class="pf"><span class="minor">Su perfil</span><strong>${esc(nom)}</strong></div>`:'');
        const pin=p.usaPin===true||p.tienePin;
        // R305 · Sin nombre de perfil, el PIN va en su propia fila, alineado a la izquierda como el correo (no centrado).
        if(pfBtn&&pin) r.push(`<div class="pair">${pfBtn}${dato('pin','PIN')}</div>`); else if(pin) r.push(dato('pin','PIN')); else if(pfBtn) r.push(`<div class="pair nocode">${pfBtn}</div>`);
      }
      if(s.tieneServidor) r.push(dato('urlServidor','URL / servidor'));
      if(s.tieneLista) r.push(dato('iptvLista','Lista'));
      if(s.tieneMaxPlayer){ r.push(dato('maxPlayerUsuario','Usuario de Max Player')); r.push(dato('maxPlayerClave','Clave de Max Player')); }
      if(t==='invitation') r.push(`<p class="instruction"><strong>Revise su correo.</strong> Abra la invitación y toque «Aceptar».</p>`);
      cuerpo=`<div class="fields" data-ficha="${esc(s.id)}" data-perfil="${S.perfil}" aria-busy="true">${r.join('')}</div>`;
    }
    const lim=limite(s);
    const equipos=t==='player'?`<button data-do="devices" class="tight row">${icon('devices')}<span>${lim?`Su plan permite ${lim} equipo${lim===1?'':'s'}`:'Mis equipos'}</span>${icon('next')}</button>`:'';
    const equipoFicha=s.dispositivoRegistrado&&pf.length<=1?`<div class="tight">${icon('devices')}<span>${/pendiente/i.test(s.dispositivoRegistrado)?'Equipo por registrar':`Configurado para: <strong>${esc(s.dispositivoRegistrado)}</strong>`}</span></div>`:'';
    const ayuda=e.kind==='off'||t==='pendiente'?'':t==='invitation'?`<button data-do="invite" class="quickhelp">${icon('mail')}<span>No me llegó la invitación</span>${icon('next')}</button>`:codigoViaje(s)?`<button data-do="codigo" class="quickhelp">${icon('key')}<span>Me pide un código</span>${icon('next')}</button>`:'';
    if(enLista) return `<div class="ficha lista-ficha">${cuerpo}${equipoFicha}${equipos}</div>${notaHtml(s)}${ayuda}<div class="acc-actions"><button data-do="renew" class="renew-b">${icon('renew')}Renovar</button><button data-do="ayuda" class="help-b">${icon('whatsapp')}Ayuda</button></div>`;
    return `<article class="box ficha" aria-label="${esc(titulo)}">
      <div class="identity">${n===1?platTile(s,'plat-tile qk'):''}<div class="grp"><h1 class="ttl">${esc(titulo)}</h1><span class="minor">${e.kind==='off'?'Venció':'Vence'} el <time datetime="${f?`${f.y}-${String(f.m).padStart(2,'0')}-${String(f.d).padStart(2,'0')}`:''}">${esc(fechaLarga(f).replace(/ de \d{4}$/,''))}</time>${s.iptvHora?' · '+esc(s.iptvHora):''}${sub?' · '+esc(sub):''}</span></div><span class="status ${st.kind}">${esc(st.kind==='on'?'Activa':st.label)}</span></div>
      ${cuerpo}${equipoFicha}${equipos}</article>${ayuda}`;
  }
  function barraInferior(){ const e=estado(actual()); return `<div class="bottom-bar"><button data-do="renew" class="renew-b">${icon('renew')}Renovar</button><button data-do="ayuda" class="help-b">${icon('whatsapp')}Ayuda</button></div>`; }
  /* R302 · Lista hacia abajo, como la URL de 2026: cada cuenta en su fila; al tocarla se abre ahí mismo con sus datos
     y «Cómo entrar» paso a paso para el equipo que asignó el vendedor. Una sola abierta a la vez (datos bajo demanda). */
  const EQUIPO={tv:'TV',cel:'Celular',pc:'PC'};
  function equipoDe(s){ const p=perfilesDe(s)[S.perfil]||perfilesDe(s)[0]||{}; const d=String(p.dispositivo||s.dispositivo||''); return EQUIPO[d]||(tipoAcceso(s)==='player'?'TV':''); }
  function filaCuenta(s,i){
    const e=estado(s), t=tipoAcceso(s), abierta=S.abierta&&i===S.sel, f=fechaPartes(s.fechaRenovacion);
    const mismos=S.servicios.filter(x=>platKey(x.plataforma)===platKey(s.plataforma)).length;
    const al=String(alias(s,i)||'').split(' · ')[0], eq=equipoDe(s);
    const st=t==='invitation'&&e.kind==='on'?{kind:'wait',label:'Invitación'}:e;
    return `<article class="acc${abierta?' open':''}" data-i="${i}">
      <button class="acc-head" data-do="abrir" data-plan="${i}" aria-expanded="${abierta}">${platTile(s,'plat-tile sm')}
        <span class="acc-txt"><b>${esc(t==='player'?nombreCorto(s):nombrePlat(s))}${al?` <small>· ${esc(al)}</small>`:''}</b>
        <span class="acc-meta"><i class="pill ${st.kind}">${esc(st.kind==='on'?'Activo':st.label)}</i>${eq?`<i class="pill eq">${esc(eq)}</i>`:''}<span>${e.kind==='off'?'Venció':'Vence'}: <strong>${esc(f?`${String(f.d).padStart(2,'0')}/${String(f.m).padStart(2,'0')}/${f.y}`:'Por confirmar')}</strong></span></span></span>
        <span class="acc-ver">${abierta?'Cerrar':'Ver acceso'}${icon('down')}</span></button>
      ${abierta?`<div class="acc-body">${fichaHtml(s,true)}</div>`:''}</article>`;
  }
  // R303 · Pasos: SOLO los de la URL de 2026 (notaModo), según el modo/equipo que dejó el vendedor en la ficha.
  // Si ese modo no tiene pasos, no se muestra nada (nada inventado, sin elegir TV/Celular/PC).
  function notaHtml(s){
    if(estado(s).kind==='off') return '';
    const k=platKey(s.plataforma), p=perfilesDe(s)[S.perfil]||perfilesDe(s)[0]||{}, modo=p.modo||s.modo||'';
    const lista=(titulo,pasos)=>`<div class="nota-pasos"><strong>${titulo}</strong><ol>${pasos.map(x=>`<li>${x}</li>`).join('')}</ol></div>`;
    const una=(txt)=>`<div class="nota-pasos"><p>${txt}</p></div>`;
    if(k==='vipnetflix') return lista('📱 Pasos para ingresar en celular',['Copie e ingrese el correo asignado.','Presione <b>Siguiente</b>.','Presione <b>Obtener ayuda</b>.','Copie y coloque la clave.','Presione <b>Iniciar sesión</b>.']);
    if(modo==='serial') return una('🔐 <b>Activación por licencia.</b> Copie el serial exactamente como aparece y utilícelo en la pantalla de activación del producto.');
    if(modo==='pendiente') return una('⚙️ <b>Acceso pendiente de configurar.</b> Su vendedor debe confirmar si esta cuenta será utilizada en TV o celular antes de mostrar los datos correctos.');
    if(modo==='codigo'&&(k==='disneyp'||k==='disneys')) return lista('📲 Pasos para ingresar en celular',['Copie e ingrese el correo asignado en Disney+.','Cuando aparezca <b>Escribir contraseña</b>, toque: <b>¿Problemas para iniciar sesión? Enviar un código de acceso único</b>','Solicite el código a su vendedor y escríbalo en Disney+.']);
    if(modo==='codigo') return lista('📲 Pasos para ingresar en celular',['Copie e ingrese el correo asignado.','Presione <b>Siguiente</b>.','Presione <b>Iniciar sesión con código</b>.','Solicite el código a su vendedor cuando aparezca.']);
    if(modo==='perfil') return una('📺 La cuenta ya está vinculada al TV. Abra el perfil indicado e ingrese su PIN.');
    if(modo==='invite') return una('📩 La invitación fue enviada a <b>su correo personal</b>. Revise también spam o promociones.');
    if(k==='primevideo') return una('📱 En celular ingrese con el correo y la clave mostrados. Si Prime Video solicita un <b>código de acceso</b>, pídalo a su vendedor.');
    return '';
  }
  function supportCard(){
    if(!S.servicios.length) return '';
    const s=S.abierta?actual():S.servicios[0], a=asesorDe(s), m=marca();
    return `<aside class="ayuda-card"><img src="${esc(m&&m.personaje||'/assets/portal-2027/chester.webp')}" alt="" width="550" height="550"><div><strong>¿Necesita ayuda?</strong><span>Le atiende ${esc(a.nombre)}</span></div><button data-do="support" class="help-b">${icon('whatsapp')}WhatsApp</button></aside>`;
  }
  function home(){
    const n=S.servicios.length;
    const nombre=String(S.data.titular||'Cliente').trim().split(/\s+/)[0];
    if(!n) return `<div class="solo"><section class="box center">${icon('info')}<strong>No hay cuentas disponibles</strong><span class="soft">Su asesor puede confirmarle su servicio.</span></section><div class="bottom-bar one"><button data-do="support" class="help-b">${icon('whatsapp')}Ayuda</button></div></div>`;
    const q=S.busqueda.trim().toLowerCase();
    const filas=S.servicios.map((s,i)=>({s,i})).filter(({s,i})=>!q||i===S.sel&&S.abierta||`${nombrePlat(s)} ${alias(s,i)}`.toLowerCase().includes(q));
    return `<div class="solo lista"><div class="saludo"><h1>Hola, ${esc(nombre)}</h1><p>Mis cuentas activas <strong>(${n} ${n===1?'acceso':'accesos'})</strong></p></div>
      ${n>8?`<label class="search">${icon('search')}<input id="buscar-lista" type="search" placeholder="Buscar cuenta" value="${esc(S.busqueda)}" autocomplete="off"></label>`:''}
      <div class="acc-list">${filas.map(({s,i})=>filaCuenta(s,i)).join('')||hint('info','No hay cuentas con ese nombre.')}</div>${supportCard()}</div>`;
  }
  function heading(t,sub=''){ return `<div class="welcome section-title"><h1>${esc(t)}</h1>${sub?`<p>${sub}</p>`:''}</div>`; }
  function estadoVacio(txt,retry=''){ return `<section class="card compact empty">${hint('info',txt)}${retry?button(retry,'Reintentar','renew','outline'):''}</section>`; }

  function offers(){
    if(!S.portal) return heading('Promociones')+(S.portalError?estadoVacio('No pudimos cargar las promociones.','retry-portal'):estadoVacio('Cargando promociones…'));
    const l=Array.isArray(S.portal.promociones)?S.portal.promociones:[];
    if(!l.length) return heading('Promociones')+estadoVacio('Por ahora no hay promociones disponibles para usted.');
    return `${heading('Promociones','Confirme la disponibilidad con su asesor antes de pagar.')}
      <div class="offers">${l.map((p,i)=>{ const img=/^(https:\/\/|\/|data:image\/)/.test(String(p.imagen||''))?String(p.imagen):''; const pos=`${Number(p.imagenX)||50}% ${Number(p.imagenY)||50}%`;
        return `<article class="offer card"><div class="offer-art" style="${img?`background-image:url('${esc(img).replace(/'/g,'%27')}');background-position:${pos};background-size:${p.imagenModo==='contain'?'contain':'cover'};`:`background-color:${esc(p.color||'#DE201A')};background-image:none;`}">${p.etiqueta?`<span class="offer-tag">${esc(p.etiqueta)}</span>`:''}</div>
          <div class="offer-body"><h2>${esc(p.titulo||'Promoción')}</h2>${p.descripcion?`<p>${esc(p.descripcion)}</p>`:''}${p.fechaFin?`<p class="offer-until">Válida hasta ${esc(fechaLarga(fechaPartes(p.fechaFin)))}</p>`:''}
          <div class="price-row">${p.precio?`<strong>${esc(lempiras(p.precio))}${p.precioAnterior?` <s>${esc(lempiras(p.precioAnterior))}</s>`:''}</strong>`:'<span></span>'}${button('interested',esc(p.ctaTexto||'Me interesa'),'','outline',`data-offer="${i}"`)}</div></div></article>`; }).join('')}</div>`;
  }
  function sorteoCard(d){
    const gano=d.ganadorActual===true, fin=d.estado==='finalizado';
    const premios=(d.premios||[]).map(p=>esc(p.nombre||p.titulo||'Premio')).join(' · ');
    const elegir=gano&&!d.eleccion&&(d.premios||[]).length>1?`<div class="prize-pick"><p><strong>¡Ganó!</strong> Elija su premio:</p>${(d.premios||[]).map(p=>button('elegir',esc(p.nombre||'Premio'),'gift','outline',`data-sorteo="${esc(d.id)}" data-premio="${esc(p.id)}"`)).join('')}</div>`:'';
    const eleccion=gano&&d.eleccion?hint('gift',`<strong>Su premio:</strong> ${esc(d.eleccion.premioNombre||'')}. ${esc(d.eleccion.instrucciones||'Su asesor le confirmará la entrega.')}`):'';
    return `<section class="card compact sorteo"><h2>${esc(d.titulo||'Sorteo')}</h2>${d.descripcion?`<p>${esc(d.descripcion)}</p>`:''}
      <p class="sorteo-meta">${fin?'Resultado publicado':d.fechaFin?`Cierra el ${esc(fechaLarga(fechaPartes(String(d.fechaFin).slice(0,10))))}`:'En curso'}${premios?` · ${premios}`:''}</p>
      <div class="balance">${icon('ticket')}<div><h3>${Number(d.totalBoletos)||0} boleto${Number(d.totalBoletos)===1?'':'s'}</h3><p>${(d.boletos||[]).slice(0,12).map(b=>esc(b.codigo)).join(' · ')||'Aún no tiene boletos en este sorteo.'}</p></div></div>
      ${fin&&d.ganador?`<p class="sorteo-meta">Ganador: ${esc(d.ganador.nombre||d.ganador||'')}</p>`:''}${elegir}${eleccion}</section>`;
  }
  function rewards(){
    const sc=secciones();
    const lista=S.sorteos&&Array.isArray(S.sorteos.sorteos)?S.sorteos.sorteos:[];
    const activos=lista.filter(d=>d.estado!=='finalizado'), fin=lista.filter(d=>d.estado==='finalizado');
    const n=boletosActivos();
    const cuerpo=!sc.premios?hint('info','Los sorteos de este enlace los gestiona su asesor.'):(S.sorteosError?estadoVacio('No pudimos cargar sus boletos.','retry-sorteos'):(!S.sorteos?estadoVacio('Cargando sorteos…'):(lista.length?[...activos,...fin].map(sorteoCard).join(''):`<section class="card compact"><h2>Próximo sorteo</h2><p>Aún no hay sorteos activos. Revise las promociones disponibles.</p>${sc.promos?'<a class="link" href="#promos">Ver promociones</a>':''}</section>`)));
    return `${heading('Sorteos y premios')}
      <div class="dashboard prizes"><div class="primary-stack">
        ${S.data.fidelidad?`<section class="card reward-big">${progreso()}<div class="seam"></div><div class="balance">${icon('ticket')}<div><h3>${S.sorteos?`${n} boleto${n===1?'':'s'} activo${n===1?'':'s'}`:'Boletos'}</h3><p>${S.sorteos?(n?'Siguen participando en los sorteos en curso.':'Aún no tiene boletos para el siguiente sorteo.'):(S.sorteosError?'No se pudo consultar. Intente de nuevo.':'Consultando…')}</p></div></div></section>`:''}
        ${cuerpo}
        <div id="portal-juego-slot"></div>
        <section class="card faq">${fold('ticket','Cómo conseguir boletos','<p>Las compras y renovaciones que participen en un sorteo generan boletos. Los verá aquí cuando su asesor confirme la operación.</p>')}${fold('star','Cómo subir de nivel','<p>Cada ciclo de servicio completado suma a su progreso de fidelidad.</p>')}</section>
      </div><div class="secondary-stack">${support(actual())}</div></div>`;
  }
  const LOGO_COLORES={tigo:'#00377e',atlantida:'#aa1428',bac:'#c91326',ficohsa:'#0b3d91',davivienda:'#e1251b',banpais:'#00529b',tengo:'#5b2d8e',occidente:'#0b6b3a'};
  function payments(){
    if(!S.portal) return heading('Métodos de pago')+(S.portalError?estadoVacio('No pudimos cargar los métodos de pago.','retry-portal'):estadoVacio('Cargando métodos…'));
    const l=Array.isArray(S.portal.metodosPago)?S.portal.metodosPago:[];
    const aviso=S.portal.avisoPago||'Deje en blanco los campos «Detalle» y «Asunto».';
    return `${heading('Métodos de pago','Pague solo a estos números y envíe su comprobante a su asesor.')}
      <div class="dashboard payments"><div class="primary-stack">
        ${hint('warn',esc(aviso).replace(/«Detalle»/,'<strong>«Detalle»</strong>').replace(/«Asunto»/,'<strong>«Asunto»</strong>'),'alert')}
        ${l.length?`<section class="banklist card" aria-label="Métodos de pago">${l.map((m,i)=>{ const logo=/^(https:\/\/|\/|data:image\/)/.test(String(m.logoUrl||''))?m.logoUrl:''; const ini=String(m.nombre||'Pago').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase();
          return `<article>${logo?`<b class="bank-icon img"><img src="${esc(logo)}" alt="" loading="lazy"></b>`:`<b class="bank-icon" style="background:${LOGO_COLORES[m.logoKey]||'#16171b'}">${esc(ini)}</b>`}<div class="bank-info"><h2>${esc(m.nombre||'Método de pago')}</h2><p>${esc(m.titular||'')}${m.nota?` · ${esc(m.nota)}`:''}</p><strong>${esc(m.cuenta||'')}</strong></div><button class="copy-bank" data-do="bank" data-bank="${i}" aria-label="Copiar número de ${esc(m.nombre||'')}">${icon('copy')}<small>Copiar</small></button></article>`; }).join('')}</section><div id="bank-note" class="bank-note" role="status"></div>`:estadoVacio('Su asesor le indicará la forma de pago disponible.')}
      </div><div class="secondary-stack"><section class="card compact"><h2>¿Ya realizó su pago?</h2><p>Abra el chat de su asesor y adjunte allí el comprobante. Su pago queda pendiente hasta que se verifique.</p>${button('proof','Enviar comprobante','whatsapp','outline')}</section>${support(actual())}</div></div>`;
  }

  /* ---------- Hojas (detalle) ---------- */
  function modal(name,title,html,trigger){
    if(trigger&&!sheet.open) S.origen=trigger;
    sheet.dataset.view=name;
    body.innerHTML=`<h2 id="sheet-title" tabindex="-1">${esc(title)}</h2>${html}`;
    $('#feedback').hidden=true;
    if(!sheet.open) sheet.showModal();
    $('#sheet-title').focus({preventScroll:true}); sheet.scrollTop=0;
  }
  function cuentasSheet(trigger){
    const q=S.busqueda.trim().toLowerCase();
    const filas=S.servicios.map((s,i)=>({s,i})).filter(({s,i})=>!q||`${nombrePlat(s)} ${alias(s,i)}`.toLowerCase().includes(q));
    modal('cuentas','Mis cuentas',`<p class="sheet-lead">${S.servicios.length} cuentas. Elija una para ver sus datos.</p>
      ${S.servicios.length>8?`<label class="search">${icon('search')}<input id="buscar-cuenta" type="search" placeholder="Buscar cuenta" value="${esc(S.busqueda)}" autocomplete="off"></label>`:''}
      <div class="biglist" role="list">${filas.map(({s,i})=>{ const e=estado(s), al=String(alias(s,i)||'').split(' · ')[0]; return `<button role="listitem" data-do="plan" data-plan="${i}" aria-current="${i===S.sel}" class="${i===S.sel?'sel':''}">${platTile(s,'plat-tile qk')}${i===S.sel?`<span class="tick" aria-hidden="true">${icon('check')}</span>`:''}<b>${esc(nombreCorto(s))}</b>${al?`<em>${esc(al)}</em>`:''}<small class="${e.kind==='on'?'':'st-'+e.kind}">${e.kind==='off'?'Venció':'Vence'} ${esc(fechaCorta(fechaPartes(s.fechaRenovacion)))}</small></button>`; }).join('')||hint('info','No hay cuentas con ese nombre.')}</div>`,trigger);
  }
  // R298 · PIN y clave a la vista (sin ocultar): que el cliente entre sin pasos de más. Solo se copian con el botón.
  function field(key,label,masked){
    return `<div class="field"><div class="data"><label for="val-${key}">${esc(label)}</label><input id="val-${key}" type="text" readonly autocomplete="off" spellcheck="false" value=""></div>
      <button data-do="copy" data-key="${key}" aria-label="Copiar ${esc(label.toLowerCase())}">${icon('copy')}</button></div>`;
  }
  function openAccess(trigger){
    const s=actual(), t=tipoAcceso(s), pf=perfilesDe(s), p=pf[S.perfil]||pf[0]||{};
    if(!S.guia) S.guia=guiaInicial(s);
    const n=limite(s);
    const desc=t==='invitation'?'Recibirá una invitación en el correo indicado.':t==='player'?`${n?`${n} dispositivo${n===1?'':'s'} · `:''}Sin VPN.`:t==='serial'?'Licencia de uso personal.':`Solo ${pf.length>1?'sus perfiles':'su perfil'}${n?` · <strong>${n} dispositivo${n===1?'':'s'}</strong>`:''} · Sin VPN.`;
    const tabs=pf.length>1?`<div class="choices" role="group" aria-label="Mis perfiles asignados">${pf.map((x,i)=>`<button data-do="pick" data-pick="${i}" aria-pressed="${S.perfil===i}">${esc(x.perfil||x.nombre||`Perfil ${i+1}`)}</button>`).join('')}</div>`:'';
    let campos='';
    if(estado(s).kind==='off') campos=hint('lock','<strong>Acceso desactivado.</strong> Al renovar, sus datos volverán a mostrarse en este mismo enlace.','alert');
    else if(t==='pendiente') campos=hint('info','<strong>Acceso pendiente de configurar.</strong> Su asesor le confirmará si será para TV o celular.');
    else if(s.tieneDatos===false) campos=hint('info','Los datos de este plan se los entrega su asesor directamente en su equipo. Si los necesita otra vez, consúltele.');
    else {
      const f=[];
      if(p.perfil&&t==='profile') f.push(`<div class="field info"><div class="data"><span class="label">Perfil</span><b>${esc(p.perfil)}</b></div></div>`);
      if(t==='serial') f.push(field('clave','Serial / licencia',false));
      else {
        if(p.tieneCorreo!==false) f.push(field('correo',t==='player'?'Usuario':t==='invitation'?'Correo invitado':'Correo',false));
        if(p.tieneClave!==false&&t!=='invitation') f.push(field('clave','Contraseña',true));
        if(p.usaPin===true||p.tienePin) f.push(field('pin','PIN',true));
      }
      if(s.tieneServidor) f.push(field('urlServidor','URL / servidor',false));
      if(s.tieneLista) f.push(field('iptvLista','Lista',false));
      if(s.tieneMaxPlayer){ f.push(`<h3 class="sub">📱 Max Player</h3>`); f.push(field('maxPlayerUsuario','Usuario de Max Player',false)); f.push(field('maxPlayerClave','Contraseña de Max Player',true)); }
      campos=`<section class="fields" aria-busy="true">${f.join('')}</section>`;
    }
    const dispositivos=limite(s); const avisoIptv=s.esIptv&&dispositivos?hint('warn',`<strong>Cuenta válida en ${dispositivos} dispositivo${dispositivos===1?'':'s'}.</strong> Vigente hasta el ${esc(s.fechaRenovacion||'—')}. Usarla en más dispositivos puede bloquear el acceso.`,'alert'):'';
    const equipo=s.dispositivoRegistrado&&pf.length<=1?(/pendiente/i.test(s.dispositivoRegistrado)?hint('devices','Su equipo aún no está registrado. Su asesor lo confirmará.'):hint('devices',`Configurado para: <strong>${esc(s.dispositivoRegistrado)}</strong>.`)):'';
    modal('access','Mi acceso',`<p class="sheet-lead">${esc(nombrePlat(s))}${alias(s,S.sel)?' · '+esc(alias(s,S.sel)):''}</p>${tabs}${hint('shield',desc)}${campos}${avisoIptv}${equipo}${deviceLine(s)}
      <section class="inner-faq">${fold('play','Cómo iniciar sesión',guiaHtml(s))}${fold('shield','Reglas y garantía',reglasHtml(s))}</section>`,trigger);
    if(estado(s).kind!=='off'&&t!=='pendiente'&&s.tieneDatos!==false) cargarAcceso(s,S.perfil);
  }
  // R298 · Ningún dato viaja en la dirección: el enlace, el servicio y el perfil van dentro de la petición (POST), no en la URL.
  function pedirAcceso(datos){ return fetch('/api/acceso',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(datos),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'}); }
  // Pide SOLO este servicio y perfil. Una respuesta que llega tarde (cambió de perfil o cerró) se descarta.
  async function cargarAcceso(s,perfil){
    const mio=++S.req; S.acceso=null;
    try{
      const r=await pedirAcceso({token:S.token,servicio:s.id,perfil});
      const j=await r.json().catch(()=>({}));
      if(mio!==S.req||!sheet.open||sheet.dataset.view!=='access') return;
      if(!r.ok||!j.ok||!j.acceso){ const box=$('.fields',body); if(box){ box.removeAttribute('aria-busy'); box.innerHTML=hint('warn',esc(j.error||'No pudimos cargar su acceso.'))+button('reload-access','Reintentar','renew','outline'); } return; }
      S.acceso=j.acceso;
      body.querySelectorAll('input[id^="val-"]').forEach(inp=>{ const k=inp.id.slice(4); const v=String(j.acceso[k]||''); inp.value=v||'—'; if(!v){ const row=inp.closest('.field'); row&&row.querySelectorAll('button').forEach(b=>b.disabled=true); } });
      $('.fields',body)?.removeAttribute('aria-busy');
    }catch(_){
      if(mio!==S.req) return; const box=$('.fields',body); if(box){ box.removeAttribute('aria-busy'); box.innerHTML=hint('warn','Sin conexión. Revise su internet e intente de nuevo.')+button('reload-access','Reintentar','renew','outline'); }
    }
  }
  // R301 · Datos de la ficha visible: SOLO la venta y el perfil elegidos, por POST. Respuesta tardía = descartada.
  async function cargarFicha(){
    const s=actual(), box=main.querySelector('.fields[data-ficha]'); S.ficha=null;
    if(!box) return;
    const mio=++S.reqF, perfil=S.perfil;
    try{
      const {r,j}=await leerAcceso(s.id,perfil);
      const vivo=main.querySelector('.fields[data-ficha]');
      if(mio!==S.reqF||!vivo||vivo.dataset.ficha!==String(s.id)||vivo.dataset.perfil!==String(perfil)) return;
      if(!r.ok||!j.ok||!j.acceso){ vivo.removeAttribute('aria-busy'); vivo.innerHTML=hint('warn',esc(j.error||'No pudimos cargar sus datos.'))+button('reload-ficha','Reintentar','renew','outline'); return; }
      S.ficha=j.acceso;
      vivo.querySelectorAll('[data-val]').forEach(el=>{ const k=el.dataset.val, v=String(j.acceso[k]||''); el.textContent=v||'—'; const b=vivo.querySelector(`[data-do="copy"][data-key="${k}"]`); if(b) b.disabled=!v; });
      vivo.removeAttribute('aria-busy');
    }catch(_){
      if(mio!==S.reqF) return; const vivo=main.querySelector('.fields[data-ficha]'); if(vivo){ vivo.removeAttribute('aria-busy'); vivo.innerHTML=hint('warn','Sin conexión. Revise su internet e intente de nuevo.')+button('reload-ficha','Reintentar','renew','outline'); }
    }
  }
  // R304 · Rapidez: cada acceso se pide una vez y queda en memoria de esta página (nunca en el teléfono ni en la URL).
  // Tras abrir el enlace se adelantan en segundo plano (3 a la vez); al tocar «Ver acceso» salen al instante.
  const CACHE_ACC=new Map();
  function leerAcceso(id,perfil){
    const k=id+'|'+perfil; if(CACHE_ACC.has(k)) return CACHE_ACC.get(k);
    const pr=pedirAcceso({token:S.token,servicio:id,perfil}).then(async r=>{ const j=await r.json().catch(()=>({})); if(!r.ok||!j.ok) CACHE_ACC.delete(k); return {r:{ok:r.ok},j}; }).catch(e=>{ CACHE_ACC.delete(k); throw e; });
    CACHE_ACC.set(k,pr); return pr;
  }
  async function adelantarAccesos(){
    const cola=S.servicios.filter(s=>estado(s).kind!=='off'&&s.tieneDatos!==false&&tipoAcceso(s)!=='pendiente').map(s=>s.id).slice(0,40);
    const trabajar=async()=>{ while(cola.length){ const id=cola.shift(); try{ await leerAcceso(id,0); }catch(_){ } } };
    await Promise.all([trabajar(),trabajar(),trabajar()]);
  }
  function olvidarFichaSolo(){ S.reqF++; S.ficha=null; }
  function olvidarFicha(){ S.reqF++; S.ficha=null; main.querySelectorAll('[data-val]').forEach(el=>el.textContent='…'); main.querySelectorAll('.fields [data-do="copy"]').forEach(b=>b.disabled=true); }
  const fila=(act,label,sym,extra='')=>`<button data-do="${act}" class="row-item" ${extra}>${icon(sym)}<span>${label}</span>${icon('next')}</button>`;
  const filaLink=(hash,label,sym)=>`<a href="#${hash}" class="row-item">${icon(sym)}<span>${label}</span>${icon('next')}</a>`;
  function contexto(s){ return `<div class="context">${platTile(s,'plat-tile sm')}<div><strong>${esc(nombrePlat(s))}${alias(s,S.sel)?' · '+esc(String(alias(s,S.sel)).split(' · ')[0]):''}</strong><span>Vence el ${esc(fechaLarga(fechaPartes(s.fechaRenovacion)))}</span></div></div>`; }
  function masSheet(trigger){
    const sc=secciones(), hay=S.servicios.length>0, a=asesorDe(S.servicios[0]||{});
    modal('mas','Más opciones',`<div class="rows" role="group" aria-label="Más opciones">
      ${sc.pagos?filaLink('pagos','Pagos','wallet'):''}${sc.promos?filaLink('promos','Promociones','discount'):''}${sc.premios?filaLink('premios','Premios','gift'):''}
      ${hay?fila('notices','Avisos','bell'):''}${hay?fila('reglas','Reglas y garantía','shield'):''}
      ${vencimientos().length?fila('calendar','Agregar vencimientos al calendario','calendar'):''}${fila('profile','Mi perfil','user')}${fila('support','Hablar con '+esc(a.nombre),'whatsapp')}</div>`,trigger);
  }
  function ayudaSheet(trigger){
    const s=actual(), t=tipoAcceso(s), a=asesorDe(s), m=marca();
    modal('ayuda','Ayuda',`<div class="banner"><img width="550" height="550" alt="" src="${esc(m&&m.personaje||'/assets/portal-2027/chester.webp')}"><strong>¿En qué le ayudo?</strong></div>${contexto(s)}
      <div class="rows" role="group" aria-label="Ayuda">${codigoViaje(s)?fila('codigo','Me pide un código','key'):''}${t==='invitation'?fila('invite','No me llegó la invitación','mail'):''}${t==='player'?fila('devices','Mis equipos','devices'):''}${fila('support','Hablar con '+esc(a.nombre),'whatsapp')}</div>`,trigger);
  }
  // R304 · «Me pide un código» = código de hogar / viaje. Solo pasa en Netflix Premium y HBO Max con perfil; en las demás no sale.
  const codigoViaje=(s)=>tipoAcceso(s)==='profile'&&['netflix','hbomax'].includes(platKey(s.plataforma))&&estado(s).kind!=='off';
  function codigoSheet(trigger){
    const s=actual(), hbo=platKey(s.plataforma)==='hbomax';
    const pasos=hbo?['Presione <b>«Estoy de viaje»</b>.','Presione <b>«Enviar código»</b>. El código llega al correo de la cuenta.','Escríbale a su asesor para que le dé el código y colóquelo en la TV.']
      :['Presione <b>«Esta es mi cuenta»</b>.','Luego presione <b>«Estoy de viaje»</b>.','Presione <b>«Enviar código»</b> una sola vez.','Escríbale a su asesor para que le dé el código y colóquelo en la TV.'];
    modal('codigo','Código de viaje',`${contexto(s)}<div class="nota-pasos"><strong>${hbo?'Si HBO Max le pide un código':'Si sale «Tu TV no forma parte del Hogar con Netflix»'}</strong><ol>${pasos.map(x=>`<li>${x}</li>`).join('')}</ol></div>
      <div class="modal-actions">${button('pedircodigo','Pedir el código a mi asesor','whatsapp','primary')}</div>`,trigger);
  }
  function guiaSheet(trigger){ const s=actual(); if(!S.guia) S.guia=guiaInicial(s); modal('guia','Cómo entrar',`${contexto(s)}${guiaHtml(s)}`,trigger); }
  // R303 · Reglas y garantía: una sola lista para todas las cuentas (sin repetir). Los avisos propios de una plataforma llevan su nombre.
  function reglasGenerales(){
    const norm=(t)=>String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
    const cuenta=new Map(), porPlat=new Map(), avisos=[], vistosAv=new Set();
    for(const s of S.servicios){
      const plat=nombreCorto(s), propios=new Set();
      for(const t of (s.terminos||[])){ const dest=String(t).startsWith('!'), txt=(dest?String(t).slice(1):String(t)).trim(), k=norm(txt); if(!txt||propios.has(k)) continue; propios.add(k);
        if(!cuenta.has(k)) cuenta.set(k,{txt,dest,n:0,plats:new Set()}); const c=cuenta.get(k); c.n++; c.plats.add(plat); c.dest=c.dest||dest; }
      for(const a of (Array.isArray(s.avisos)?s.avisos:[])){ const k=String(a.titulo||'')+'|'+String(a.texto||''); if(vistosAv.has(k)) continue; vistosAv.add(k); avisos.push(a); }
    }
    const platsDist=new Set(S.servicios.map(nombreCorto)).size;
    const generales=[], extras=new Map();
    for(const c of cuenta.values()){ if(platsDist<2||c.plats.size>1) generales.push(c); else { const p=[...c.plats][0]; if(!extras.has(p)) extras.set(p,[]); extras.get(p).push(c); } }
    if(!generales.some(x=>/viaje/i.test(x.txt))) generales.push({txt:'Los viajes y los días sin uso no extienden la vigencia.'});
    if(!generales.some(x=>/garant/i.test(x.txt))) generales.push({txt:'La garantía depende del cumplimiento de estas reglas. Incumplirlas puede suspender el servicio.'});
    const li=(x)=>`<li${x.dest?' class="dest"':''}>${esc(x.txt)}</li>`;
    return `${avisos.map(a=>hint('warn',`<strong>${esc(a.titulo||'Aviso')}.</strong> ${esc(a.texto||'')}`,a.destacado?'alert':'')).join('')}<ul class="rules">${generales.map(li).join('')}</ul>
      ${[...extras].map(([p,l])=>`<details class="reglas-extra"><summary>Solo para ${esc(p)}${icon('down')}</summary><ul class="rules">${l.map(li).join('')}</ul></details>`).join('')}`;
  }
  function reglasSheet(trigger){ modal('reglas','Reglas y garantía',`${reglasGenerales()}${button('garantia','Consultar garantía','whatsapp','outline')}`,trigger); }
  function perfilesSheet(trigger){
    const s=actual(), pf=perfilesDe(s);
    modal('perfiles','Elija su perfil',`${contexto(s)}<div class="rows" role="group" aria-label="Mis perfiles asignados">${pf.map((x,i)=>`<button data-do="pickf" data-pick="${i}" class="row-item${i===S.perfil?' on':''}" aria-pressed="${i===S.perfil}">${icon('user')}<span>${esc(x.perfil||x.nombre||`Perfil ${i+1}`)}</span>${icon(i===S.perfil?'check':'next')}</button>`).join('')}</div>`,trigger);
  }
  function pintarFicha(foco){
    olvidarFicha(); main.innerHTML=home(); pintarCampana(); cargarFicha();
    if(foco){ const b=main.querySelector(foco); b&&b.focus({preventScroll:true}); }
  }
  function olvidarAcceso(){ S.req++; S.acceso=null; body.querySelectorAll('input[id^="val-"]').forEach(i=>{ i.value=''; i.type=i.closest('.field')?.querySelector('[data-do="show"]')?'password':'text'; }); }
  function deviceSheet(trigger){
    const s=actual(), n=limite(s);
    modal('devices','Mis dispositivos',`<p class="sheet-lead">${esc(nombrePlat(s))}</p>
      ${n?hint('info',`Su plan permite <strong>${n} dispositivo${n===1?'':'s'}</strong>. El proveedor no informa qué equipos están registrados.`):hint('info','Consulte a su asesor cuántos dispositivos permite su plan.')}
      ${s.dispositivoRegistrado&&!/pendiente/i.test(s.dispositivoRegistrado)?`<div class="device-list"><div><span class="fold-icon">${icon('tv')}</span><div><h3>${esc(s.dispositivoRegistrado)}</h3><p>Equipo indicado en su ficha</p></div>${icon('check')}</div></div>`:''}
      <div class="modal-actions">${button('change','Consultar cambio de equipo','whatsapp','dark')}${button('close','Ver mis datos','key','outline')}</div>`,trigger);
  }
  function opcionesMeses(s){ const base=Math.max(1,Number(s.mesesContratados)||1); return [...new Set([base,3,6,12].filter(m=>m>=base))].sort((a,b)=>a-b).slice(0,4); }
  function renewal(trigger){
    const s=actual(), f=fechaPartes(s.fechaRenovacion), ops=opcionesMeses(s); if(!ops.includes(S.meses)) S.meses=ops[0];
    const sc=secciones();
    modal('renew','Renovar '+nombrePlat(s),`<p class="sheet-lead">${esc(alias(s,S.sel)||usoPermitido(s).val)}</p>
      <h3>Elija la duración</h3>
      <div class="choices" role="group" aria-label="Duración de la renovación">${ops.map(m=>`<button data-do="term" data-meses="${m}" aria-pressed="${m===S.meses}">${m} ${m===1?'mes':'meses'}</button>`).join('')}</div>
      <section class="renew-data"><p>Vencimiento actual <b>${esc(fechaLarga(f))}</b></p><p>Si renueva <b id="new-date" aria-live="polite">${esc(fechaLarga(sumarMeses(f,S.meses)))}</b></p></section>
      <p class="explain">El tiempo se suma desde su vencimiento, aunque pague después. La fecha cambia solo cuando su asesor confirme el pago. Su asesor le confirmará el precio.</p>
      <div class="modal-actions">${button('request','Solicitar por WhatsApp','whatsapp')}${sc.pagos?`<a class="btn outline" href="#pagos">${icon('wallet')}Ver métodos de pago</a>`:''}</div>
      ${f&&estado(s).kind!=='off'?`<button class="link reminder" data-do="calendar">${icon('calendar')}Agregar vencimiento al calendario</button>`:''}`,trigger);
  }
  function contactSheet(reason,idx,trigger){
    const s=actual(), a=asesorDe(s), m=marca(), serv=`${nombrePlat(s)}${alias(s,S.sel)?' ('+alias(s,S.sel)+')':''}`;
    const promo=S.portal&&S.portal.promociones&&S.portal.promociones[idx];
    const temas={
      support:['Soporte por WhatsApp',`Hola, necesito ayuda con mi servicio de ${serv}.`],
      change:['Cambio de equipo',`Hola, quiero consultar un cambio de dispositivo para ${serv}. ¿Me indica cómo proceder?`],
      request:['Solicitud de renovación',`Hola, deseo renovar ${serv} por ${S.meses} ${S.meses===1?'mes':'meses'}. ¿Me confirma el precio y los métodos de pago?`],
      proof:['Enviar comprobante',`Hola, quiero confirmar el pago de ${serv}. Le adjunto mi comprobante en este chat.`],
      codigo:['Pedir el código',`Hola, en ${serv} ya presioné «Estoy de viaje» y «Enviar código». ¿Me da el código, por favor?`],
      invite:['No me llegó la invitación',`Hola, no me llegó la invitación de ${serv}. ¿Me ayuda a reenviarla?`],
      garantia:['Consultar garantía','Hola, ¿qué cubre la garantía de mis cuentas?'],
      interested:['Consultar promoción',promo?(promo.ctaMensaje||`Hola, me interesa la promoción «${promo.titulo||''}». ¿Está disponible?`):'Hola, me interesa una promoción.']
    };
    const [titulo,texto]=temas[reason]||temas.support;
    modal(reason,titulo,`<div class="contact-details"><div class="avatar-robot"><img width="550" height="550" alt="" src="${esc(m&&m.personaje||'/assets/portal-2027/chester.webp')}"></div><div><h3>${esc(a.nombre)}</h3><p>${a.tel?'Su asesor de esta venta':'Sin número registrado'}</p></div></div>
      <label for="message" class="label">Su mensaje</label><textarea maxlength="600" rows="4" id="message"></textarea>
      <p class="explain">Usted decide si lo envía. No comparta su contraseña ni este enlace.${reason==='proof'?' Adjunte el comprobante en el chat.':''}</p>
      <div class="modal-actions">${a.tel?button('wa','Abrir WhatsApp','whatsapp','primary'):''}${button('draft','Copiar mensaje','copy',a.tel?'outline':'dark')}</div>`,trigger);
    $('#message',body).value=texto; // texto seguro (sin HTML)
  }
  function notices(trigger){
    S.avisosVistos=true; $('.new-indicator')?.remove(); $('.bell')?.setAttribute('aria-label','Notificaciones');
    const vistos=new Set(), av=[]; for(const s of S.servicios) for(const a of (Array.isArray(s.avisos)?s.avisos:[])){ const k=String(a.titulo||'')+'|'+String(a.texto||''); if(!vistos.has(k)){ vistos.add(k); av.push(a); } }
    const prox=S.servicios.map((s,i)=>({s,i,e:estado(s)})).filter(x=>x.e.kind!=='on');
    modal('notices','Avisos',`${av.map(a=>`<div class="notice">${icon('warn')}<div><h3>${esc(a.titulo||'Aviso')}</h3><p>${esc(a.texto||'')}</p></div></div>`).join('')}
      ${prox.map(({s,i,e})=>`<div class="notice">${icon('calendar')}<div><h3>${esc(nombrePlat(s))}${alias(s,i)?' · '+esc(String(alias(s,i)).split(' · ')[0]):''}</h3><p>${e.kind==='off'?'Venció':'Vence'} el ${esc(fechaLarga(fechaPartes(s.fechaRenovacion)))}.</p><button class="link" data-do="plan" data-plan="${i}">Ver cuenta</button></div></div>`).join('')}
      ${!av.length&&!prox.length?hint('info','No tiene avisos por ahora. Sus cuentas están al día.'):''}`,trigger);
  }
  // Vencimientos agrupados por fecha (todas las cuentas activas).
  function vencimientos(){
    const g=new Map();
    S.servicios.forEach((s,i)=>{ const f=fechaPartes(s.fechaRenovacion); if(!f||estado(s).kind==='off') return; const k=`${f.y}${String(f.m).padStart(2,'0')}${String(f.d).padStart(2,'0')}`; if(!g.has(k)) g.set(k,{k,f,nombres:[]}); const al=String(alias(s,i)||'').split(' · ')[0]; g.get(k).nombres.push(nombreCorto(s)+(al?' · '+al:'')); });
    return [...g.values()].sort((a,b)=>a.k.localeCompare(b.k));
  }
  function profileSheet(trigger){
    const a=asesorDe(S.servicios[0]||{}), f=S.data.fidelidad, ini=iniciales(), v=vencimientos();
    const filas=S.servicios.map((s,i)=>{ const e=estado(s), fp=fechaPartes(s.fechaRenovacion), al=String(alias(s,i)||'').split(' · ')[0];
      return `<div class="venc-row">${platTile(s,'plat-tile sm')}<div><b>${esc(nombreCorto(s))}${al?` <small>· ${esc(al)}</small>`:''}</b><span class="${e.kind==='on'?'':'st-'+e.kind}">${e.kind==='off'?'Venció':'Vence'}: <strong>${esc(fp?`${String(fp.d).padStart(2,'0')}/${String(fp.m).padStart(2,'0')}/${fp.y}`:'Por confirmar')}</strong></span></div>${fp&&e.kind!=='off'?`<button data-do="calfecha" data-k="${fp.y}${String(fp.m).padStart(2,'0')}${String(fp.d).padStart(2,'0')}" class="mini" aria-label="Agregar al calendario ${esc(nombreCorto(s))}">${icon('calendar')}</button>`:''}</div>`; }).join('');
    modal('profile','Mi perfil',`<div class="contact-details"><span class="initials">${esc(ini)}</span><div><h3>${esc(publico(S.data.titular||'Cliente'))}</h3><p>${S.servicios.length} cuenta${S.servicios.length===1?'':'s'}</p></div></div>
      ${f?`<div class="profile-row">Nivel ${secciones().premios?`<a href="#premios" class="link">${esc(f.nivelNombre)}</a>`:`<strong>${esc(f.nivelNombre)}</strong>`}</div>`:''}
      <div class="profile-row">Mi asesor <strong>${esc(a.nombre)}</strong></div>
      <h3 class="venc-title">Mis vencimientos</h3><div class="venc-list">${filas}</div>
      ${v.length>1?`<button class="link reminder" data-do="calendar">${icon('calendar')}Agregar todas las fechas al calendario</button>`:''}
      ${hint('lock','Guarde este enlace en favoritos y evite compartirlo.')}
      <div class="modal-actions">${button('support','Contactar a mi asesor','whatsapp','dark')}</div>`,trigger);
  }
  // R303 · Calendario de un toque: en Android y PC abre Google Calendar con el evento listo; en iPhone abre el .ics (con todas las fechas).
  // Ni el enlace privado ni datos de acceso van en el evento.
  const esIOS=()=>/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  function urlGoogleCal(g){
    const d=new Date(Date.UTC(g.f.y,g.f.m-1,g.f.d+1)), fin=`${d.getUTCFullYear()}${String(d.getUTCMonth()+1).padStart(2,'0')}${String(d.getUTCDate()).padStart(2,'0')}`;
    const q=new URLSearchParams({action:'TEMPLATE',text:`Vence: ${g.nombres.join(', ')}`,dates:`${g.k}/${fin}`,details:'Renueve con su asesor de '+(marca()?marca().nombre:'Sublicuentas')+'. El tiempo se suma desde su vencimiento.',ctz:'America/Tegucigalpa'});
    return 'https://calendar.google.com/calendar/render?'+q.toString();
  }
  function icsDe(grupos){
    const stamp=new Date().toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';
    const ev=grupos.flatMap(g=>['BEGIN:VEVENT','UID:venc-'+g.k+'-'+g.nombres.length+'@sublicuentas','DTSTAMP:'+stamp,'DTSTART;TZID=America/Tegucigalpa:'+g.k+'T100000','DTEND;TZID=America/Tegucigalpa:'+g.k+'T101500','SUMMARY:Vence: '+g.nombres.join(', ').replace(/[,;]/g,m=>'\\'+m),'DESCRIPTION:Consulte su renovación con su asesor.','BEGIN:VALARM','TRIGGER:-P2D','ACTION:DISPLAY','DESCRIPTION:Su cuenta vence en dos días.','END:VALARM','END:VEVENT']);
    return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Sublicuentas//Portal//ES','CALSCALE:GREGORIAN',...ev,'END:VCALENDAR',''].join('\r\n');
  }
  function bajarIcs(grupos){
    const url=URL.createObjectURL(new Blob([icsDe(grupos)],{type:'text/calendar;charset=utf-8'})), a=document.createElement('a');
    a.href=url; a.download='Sublicuentas-vencimientos.ics'; document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),15000);
  }
  function addCalendar(k){
    const v=vencimientos(); if(!v.length) return;
    const grupos=k?v.filter(g=>g.k===k):v;
    if(esIOS()){ bajarIcs(grupos); return; }
    if(grupos.length===1){ window.open(urlGoogleCal(grupos[0]),'_blank','noopener,noreferrer'); return; }
    if(sheet.dataset.view!=='profile'){ profileSheet(null); toast('Toque el calendario de cada fecha para agregarla.',3500); return; }
    bajarIcs(grupos); // «Agregar todas» desde Mi perfil
  }
  let toastTimer;
  function toast(t,ms=2200){ const m=$('#feedback'); if(!sheet.open){ const g=$('#toast-global'); if(g){ g.textContent=t; g.hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>g.hidden=true,ms); } return; } m.textContent=t; m.hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>m.hidden=true,ms); }
  async function copiar(text){
    try{ await navigator.clipboard.writeText(text); return true; }
    catch(_){ const ta=document.createElement('textarea'); ta.value=text; ta.className='temp'; (sheet.open?body:document.body).append(ta); const prev=document.activeElement; ta.focus(); ta.select(); let ok=false; try{ ok=document.execCommand('copy'); }catch(__){} ta.remove(); prev&&prev.focus({preventScroll:true}); return ok; }
  }
  async function copyFromButton(btn){
    const banco=btn.dataset.do==='bank';
    const enFicha=!!btn.closest('#contenido');
    const text=banco?String(((S.portal&&S.portal.metodosPago)||[])[btn.dataset.bank]?.cuenta||''):String(((enFicha?S.ficha:S.acceso)||{})[btn.dataset.key]||'');
    if(!text) return;
    const ok=await copiar(text); // texto tal cual: conserva los ceros iniciales
    const etq=enFicha?['<span>Copiado</span>','<span>Copiar</span>']:banco?['<small>Copiado</small>','<small>Copiar</small>']:['',''];
    if(ok){ btn.innerHTML=icon('check')+etq[0]; btn.classList.add('copied'); clearTimeout(btn._t); btn._t=setTimeout(()=>{ btn.innerHTML=icon('copy')+etq[1]; btn.classList.remove('copied'); },2200); } // «Copiado» solo si de verdad se copió
    if(banco){ const el=$('#bank-note'); if(el){ el.textContent=ok?'Número copiado.':'Mantenga pulsado el número para copiarlo.'; setTimeout(()=>el.textContent='',3200); } }
    else toast(ok?'Dato copiado':'Seleccione el dato y cópielo manualmente.');
  }
  function toggle(btn){ const inp=$('#val-'+btn.dataset.key,body); if(!inp) return; const ver=inp.type==='password'; inp.type=ver?'text':'password'; btn.innerHTML=icon(ver?'hide':'eye'); btn.setAttribute('aria-pressed',String(ver)); btn.setAttribute('aria-label',(ver?'Ocultar ':'Mostrar ')+(btn.dataset.key==='pin'?'PIN':'contraseña')); }
  function ocultarTodo(){ body.querySelectorAll('[data-do="show"][aria-pressed="true"]').forEach(toggle); }

  /* ---------- Navegación ---------- */
  const TITULOS={cuentas:'Mis cuentas',promos:'Promociones',premios:'Sorteos y premios',pagos:'Métodos de pago'};
  function pintarNav(){
    const sc=secciones();
    document.querySelectorAll('nav a').forEach(a=>{ const k=a.hash.slice(1); a.hidden=(k==='promos'&&!sc.promos)||(k==='premios'&&!sc.premios)||(k==='pagos'&&!sc.pagos); });
    const nav=$('nav'); if(nav) nav.dataset.items=String([...document.querySelectorAll('nav a')].filter(a=>!a.hidden).length);
  }
  function navigate(){
    if(!S.data) return;
    const sc=secciones(), k=location.hash.slice(1);
    let sec=Object.prototype.hasOwnProperty.call(TITULOS,k)?k:'cuentas';
    if((sec==='promos'&&!sc.promos&&S.portal)||(sec==='premios'&&!sc.premios&&S.portal)||(sec==='pagos'&&!sc.pagos&&S.portal)) sec='cuentas';
    if(sheet.open) sheet.close();
    document.querySelectorAll('nav a').forEach(a=>{ if(a.hash==='#'+sec) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current'); });
    document.title=`${TITULOS[sec]} · ${marca()?marca().nombre:'Sublicuentas'}`;
    main.innerHTML=(sec==='cuentas'?'':`<a href="#cuentas" class="volver">${icon('next')}Mis cuentas</a>`)+({cuentas:home,promos:offers,premios:rewards,pagos:payments})[sec]();
    main.dataset.page=sec;
    if(sec==='cuentas'){ olvidarFichaSolo(); cargarFicha(); }
    if(sec==='premios') window.dispatchEvent(new Event('portal:premios'));
  }
  function repintar(){ const y=window.scrollY; navigate(); window.scrollTo({top:y,behavior:'instant'}); }
  function iniciales(){ return String(publico(S.data.titular||'C')).trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'C'; }
  function elegirServicio(i){
    if(i===S.sel&&S.abierta&&!sheet.open) return;
    S.sel=Math.max(0,Math.min(S.servicios.length-1,i)); S.abierta=true; S.paso=0; S.pasoListo=false; S.perfil=0; S.guia=guiaInicial(actual()); S.meses=opcionesMeses(actual())[0]; olvidarAcceso();
    if(sheet.open){ S.origen=null; sheet.close(); }
    pintarFicha(`[data-plan="${S.sel}"]`); main.querySelector('.acc.open')?.scrollIntoView({block:'nearest',behavior:'instant'});
  }
  function pintarCampana(){
    const s=actual(), e=estado(s), hay=!S.avisosVistos&&((Array.isArray(s.avisos)&&s.avisos.length)||e.kind!=='on');
    const b=$('.bell'); if(!b) return;
    let dot=$('.new-indicator',b); if(hay&&!dot){ dot=document.createElement('b'); dot.className='new-indicator'; b.append(dot); } if(!hay&&dot) dot.remove();
    b.setAttribute('aria-label',hay?'Notificaciones, hay avisos sin leer':'Notificaciones');
  }

  /* ---------- Eventos ---------- */
  document.addEventListener('click',async(ev)=>{
    const a=ev.target.closest('a[href^="#"]');
    if(a&&a.hash==='#contenido'){ ev.preventDefault(); main.focus(); return; }
    if(a&&a.hash===location.hash){ ev.preventDefault(); if(sheet.open) sheet.close(); window.scrollTo({top:0,behavior:'smooth'}); return; }
    const el=ev.target.closest('[data-do]'); if(!el) return;
    const act=el.dataset.do, origen=sheet.open?null:el;
    switch(act){
      case 'access': openAccess(origen); break;
      case 'close': sheet.close(); break;
      case 'renew': renewal(origen); break;
      case 'term': S.meses=Number(el.dataset.meses)||1; body.querySelectorAll('[data-meses]').forEach(b=>b.setAttribute('aria-pressed',String(b===el))); $('#new-date').textContent=fechaLarga(sumarMeses(fechaPartes(actual().fechaRenovacion),S.meses)); break;
      case 'calendar': addCalendar(); break;
      case 'calfecha': addCalendar(el.dataset.k); break;
      case 'request': case 'interested': case 'support': case 'proof': case 'change': contactSheet(act,el.dataset.offer,origen); break;
      case 'bank': case 'copy': await copyFromButton(el); break;
      case 'show': toggle(el); break;
      case 'device': S.guia=el.dataset.device; document.querySelectorAll('.guide').forEach(g=>{ const nuevo=document.createElement('div'); nuevo.innerHTML=guiaHtml(actual()); g.replaceWith(nuevo.firstElementChild); }); break;
      case 'notices': notices(origen); break;
      case 'devices': deviceSheet(origen); break;
      case 'plan': elegirServicio(Number(el.dataset.plan)); break;
      case 'abrir': { const i=Number(el.dataset.plan); if(i===S.sel&&S.abierta){ S.abierta=false; pintarFicha(`[data-plan="${i}"]`); } else elegirServicio(i); break; }
      case 'cuentas': cuentasSheet(origen); break;
      case 'pick': { const i=Number(el.dataset.pick); if(i===S.perfil) break; S.perfil=i; olvidarAcceso(); openAccess(null); body.querySelector(`[data-pick="${i}"]`)?.focus({preventScroll:true}); break; }
      case 'reload-access': openAccess(null); break;
      case 'profile': profileSheet(origen); break;
      case 'mas': masSheet(origen); break;
      case 'ayuda': ayudaSheet(origen); break;
      case 'codigo': codigoSheet(origen); break;
      case 'guia': guiaSheet(origen); break;
      case 'reglas': reglasSheet(origen); break;
      case 'perfiles': perfilesSheet(origen); break;
      case 'pickf': { const i=Number(el.dataset.pick); S.origen=null; sheet.close(); if(i!==S.perfil){ S.perfil=i; S.guia=guiaInicial(actual()); S.paso=0; S.pasoListo=false; } pintarFicha('[data-do="perfiles"]'); break; }
      case 'reload-ficha': pintarFicha(); break;
      case 'invite': case 'pedircodigo': case 'garantia': contactSheet(act==='pedircodigo'?'codigo':act,null,origen); break;
      case 'draft': toast(await copiar($('#message').value)?'Mensaje copiado':'Seleccione el mensaje para copiarlo.'); break;
      case 'wa': { const tel=asesorDe(actual()).tel; if(!tel) break; const txt=String($('#message').value||'').slice(0,600); window.open(`https://wa.me/${tel}?text=${encodeURIComponent(txt)}`,'_blank','noopener,noreferrer'); break; }
      case 'retry-portal': cargarPortal(); break;
      case 'retry-sorteos': cargarSorteos(); break;
      case 'elegir': elegirPremio(el.dataset.sorteo,el.dataset.premio,el); break;
    }
  });
  document.addEventListener('input',(ev)=>{ if(ev.target.id==='buscar-lista'){ S.busqueda=ev.target.value; const pos=ev.target.selectionStart; const y=window.scrollY; main.innerHTML=home(); if(S.abierta) cargarFicha(); window.scrollTo(0,y); const i=$('#buscar-lista'); if(i){ i.focus(); try{ i.setSelectionRange(pos,pos); }catch(_){} } return; } if(ev.target.id==='buscar-cuenta'){ S.busqueda=ev.target.value; const pos=ev.target.selectionStart; cuentasSheet(null); const i=$('#buscar-cuenta',body); if(i){ i.focus(); try{ i.setSelectionRange(pos,pos); }catch(_){} } } });
  document.addEventListener('visibilitychange',()=>{ if(document.hidden) ocultarTodo(); });
  window.addEventListener('pagehide',()=>{ ocultarTodo(); olvidarAcceso(); olvidarFicha(); CACHE_ACC.clear(); });
  sheet.addEventListener('close',()=>{ olvidarAcceso(); body.replaceChildren(); delete sheet.dataset.view; $('#feedback').hidden=true; const o=S.origen; S.origen=null; if(o&&o.isConnected) o.focus({preventScroll:true}); });
  sheet.addEventListener('click',(e)=>{ if(e.target!==sheet) return; const r=sheet.getBoundingClientRect(); if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) sheet.close(); });
  window.addEventListener('hashchange',()=>{ navigate(); window.scrollTo({top:0,behavior:'instant'}); main.focus({preventScroll:true}); });
  document.addEventListener('toggle',(ev)=>{ const b=ev.target; if(b.tagName!=='DETAILS'||!b.open) return; const enHoja=!!b.closest('dialog'); const gap=matchMedia('(max-width:900px)').matches?86:20; const top=enHoja?sheet.getBoundingClientRect().top+54:12, bot=enHoja?sheet.getBoundingClientRect().bottom-12:window.innerHeight-gap; const r=b.getBoundingClientRect(); const by=Math.min(r.top-top,r.bottom-bot); if(by>1)(enHoja?sheet:window).scrollBy({top:by,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'}); },true);

  /* ---------- Datos ---------- */
  async function cargarPortal(){
    S.portalError=false;
    try{ const r=await fetch(`/api/portal-cliente?token=${encodeURIComponent(S.token)}&_=${Date.now()}`,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'}); const j=await r.json(); if(!r.ok||!j.ok) throw new Error(j.error||'portal'); S.portal=j; }
    catch(_){ S.portalError=true; if(!S.portal) S.portal=null; }
    pintarNav(); if(S.portal&&S.portal.secciones&&S.portal.secciones.sorteos&&!S.sorteos) cargarSorteos(); repintar();
  }
  async function cargarSorteos(){
    S.sorteosError=false;
    try{ const r=await fetch(`/api/sorteos?token=${encodeURIComponent(S.token)}&_=${Date.now()}`,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'}); const j=await r.json(); if(!r.ok||j.ok===false) throw new Error('sorteos'); S.sorteos=j; if(j.habilitado===false&&S.portal&&S.portal.secciones) S.portal.secciones.sorteos=false; }
    catch(_){ S.sorteosError=true; }
    pintarNav(); repintar();
  }
  async function elegirPremio(sorteoId,premioId,btn){
    if(!sorteoId||!premioId) return; btn.disabled=true;
    try{ const r=await fetch('/api/sorteos',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',referrerPolicy:'no-referrer',body:JSON.stringify({accion:'elegir_premio',token:S.token,sorteoId,premioId})}); const j=await r.json().catch(()=>({})); if(!r.ok||j.ok===false) throw new Error(j.error||'No se pudo guardar su elección.'); toast('¡Listo! Guardamos su premio.'); await cargarSorteos(); }
    catch(e){ btn.disabled=false; toast(String(e.message||e)); }
  }
  function error(msg){ main.innerHTML=`<div class="welcome"><h1>No pudimos abrir este enlace</h1><p>${esc(msg||'Pida a su asesor que le reenvíe su acceso.')}</p></div>${button('retry-all','Reintentar','renew','outline')}`; document.querySelectorAll('nav a').forEach(a=>a.hidden=true); }
  document.addEventListener('click',(e)=>{ if(e.target.closest('[data-do="retry-all"]')) iniciar(); });

  async function iniciar(){
    S.token=token();
    if(!/^[A-Za-z0-9_-]{8,80}$/.test(S.token)){ error('El enlace no es válido.'); return; }
    main.innerHTML='<div class="welcome"><h1 class="skel">Cargando su cuenta…</h1><p>Un momento por favor.</p></div><div class="card skel-card" aria-hidden="true"></div>';
    try{
      const r=await pedirAcceso({token:S.token});
      const j=await r.json().catch(()=>({}));
      const lista=Array.isArray(j.servicios)?j.servicios:(j.plataforma?[j]:[]);
      if(!lista.length&&(!r.ok||!j.ok)){ error(j.error); return; } // enlace inválido o revocado: aviso genérico, sin datos
      S.data=j; S.servicios=lista; S.sel=Math.max(0,lista.findIndex(s=>estado(s).kind!=='off')); S.abierta=lista.length===1; S.perfil=0; S.guia=guiaInicial(actual()); S.meses=opcionesMeses(actual())[0];
      const m=marca(); if(m){ document.body.dataset.marca=m.id||'alianza'; const lg=$('.brand img'); if(lg){ lg.src=m.logo; lg.alt=m.nombre; } $('.brand')?.setAttribute('aria-label',`${m.nombre}, mis cuentas`); const pie=$('footer > span'); if(pie) pie.textContent=`${m.nombre} · ${m.lema||'Tu pantalla, tu mundo'}`; }
      const u=$('.user span'); if(u) u.textContent=iniciales(); $('.user')?.setAttribute('aria-label',`Mi perfil, ${publico(j.titular||'Cliente')}`);
      pintarNav(); navigate(); pintarCampana(); setTimeout(adelantarAccesos,300);
      cargarPortal();
    }catch(_){ error('Hubo un problema de conexión. Intente de nuevo en un momento.'); }
  }
  iniciar();
  window.__portal2027={S,estado,pasos,tipoAcceso,limite,sumarMeses,fechaPartes,opcionesMeses}; // pruebas
})();
