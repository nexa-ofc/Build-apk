const $ = id => document.getElementById(id);
const iconPaths = {
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  fileZip:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6"/><path d="M10 9h2v2h-2zM10 12h2v2h-2zM10 15h2v2h-2zM9 19h4"/>',
  phone:'<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 18h4"/>',
  package:'<path d="m12 3 9 5-9 5-9-5 9-5zM3 8v9l9 5 9-5V8M12 13v9"/>',
  image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  shield:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/><path d="m9 12 2 2 4-4"/>',
  pin:'<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2.5"/>',
  camera:'<path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z"/><circle cx="12" cy="13" r="3.5"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  bluetooth:'<path d="m7 7 10 10-5 5V2l5 5L7 17"/>',
  mic:'<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5m-4 0h8"/>',
  vibrate:'<path d="M8 5h8v14H8zM3 8v8m18-8v8M1 10v4m22-4v4"/>',
  hammer:'<path d="m14.5 6.5 3-3 4 4-3 3M13 8l3 3-8 8a2.1 2.1 0 0 1-3-3l8-8zM12 9l3 3"/>',
  arrows:'<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4 4-4-4 4-4"/>',
  refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.5-3"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  chevronDown:'<path d="m6 9 6 6 6-6"/>',
  chevronUp:'<path d="m6 15 6-6 6 6"/>',
  globeLink:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'
};
function iconSvg(name){return `<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${iconPaths[name]||iconPaths.package}</svg>`;}
let source = 0;
let buildTimer = null;
let selected = new Set(['INTERNET']);
let setupReady = false;
const sources = [
  {title:'Website URL',desc:'Build dari website',icon:'globe',placeholder:'https://example.com'},
  {title:'Upload ZIP',desc:'Build dari proyek Android',icon:'fileZip',placeholder:'Pilih file ZIP proyek',upload:true}
];
const permissions = [
  [['INTERNET'],'Internet','globe'],
  [['ACCESS_COARSE_LOCATION','ACCESS_FINE_LOCATION'],'Lokasi','pin'],
  [['CAMERA'],'Kamera','camera'],
  [['READ_MEDIA_IMAGES','READ_MEDIA_VIDEO'],'Foto & Video','image'],
  [['POST_NOTIFICATIONS'],'Notifikasi','bell'],
  [['BLUETOOTH_CONNECT','BLUETOOTH_SCAN'],'Bluetooth','bluetooth'],
  [['RECORD_AUDIO'],'Mikrofon','mic'],
  [['VIBRATE'],'Getaran','vibrate']
];

async function api(url, options={}) {
  const headers={...(options.headers||{})};
  if(options.body && !(options.body instanceof FormData) && !headers['Content-Type']) headers['Content-Type']='application/json';
  const response=await fetch(url,{...options,headers,credentials:'same-origin'});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error||`Permintaan gagal (${response.status})`);
  return data;
}
function notice(text,type=''){ $('notice').textContent=text; $('notice').className=`notice ${type}`; }
function gateMessage(text){$('gateMessage').textContent=text;}
function openSetup(){
  const overlay=$('setupOverlay');
  const wasHidden=overlay.hidden;
  overlay.hidden=false;
  document.body.classList.add('setup-open');
  if(location.hash!=='#setupOverlay') history.pushState({setup:true},'', '#setupOverlay');
  if(wasHidden){
    setupResult('Membuka konfigurasi…');
    loadSetupForm().catch(e=>setupResult(e.message,'error'));
    requestAnimationFrame(()=>$('setupOverlay').querySelector('[role=dialog]').focus({preventScroll:true}));
  }
}
function closeSetup(){
  if(!setupReady) return;
  $('setupOverlay').hidden=true;
  document.body.classList.remove('setup-open');
  if(location.hash==='#setupOverlay') history.replaceState({},'', location.pathname+location.search);
}

function setupResult(text,type=''){ $('setupResult').textContent=text; $('setupResult').className=`setup-result ${type}`; }

function renderSource(){
  const s=sources[source];
  $('step').textContent=`${source+1} / 2`;
  $('sourceTitle').textContent=s.title; $('sourceDesc').textContent=s.desc; $('sourceIcon').innerHTML=iconSvg(s.icon);
  $('websiteUrl').placeholder=s.placeholder; $('websiteUrl').type='url';
  $('websiteUrl').readOnly=false; $('websiteUrl').style.display=s.upload?'none':'block';
  $('sourceFile').hidden=!s.upload;
}
function renderPermissions(){
  $('permissionGrid').replaceChildren();
  for(const [ids,name,icon] of permissions){
    const active=ids.every(id=>selected.has(id));
    const button=document.createElement('button'); button.type='button'; button.className=`permission${active?' active':''}`;
    const iconNode=document.createElement('span'); iconNode.className='picon'; iconNode.setAttribute('aria-hidden','true'); iconNode.innerHTML=iconSvg(icon);
    const text=document.createElement('span'); text.textContent=name;
    const toggle=document.createElement('span'); toggle.className='switch'; toggle.setAttribute('aria-hidden','true');
    text.className='permission-label'; button.append(iconNode,text,toggle); button.setAttribute('aria-pressed',String(active));
    button.onclick=()=>{if(active)ids.forEach(id=>selected.delete(id));else ids.forEach(id=>selected.add(id));renderPermissions();};
    $('permissionGrid').append(button);
  }
}
function config(){return {
  sourceType:source===0?'website':'zip',websiteUrl:$('websiteUrl').value.trim(),appName:$('appName').value.trim(),
  packageName:$('packageName').value.trim(),versionName:$('versionName').value.trim(),versionCode:$('versionCode').value,
  minAndroid:$('minAndroid').value,orientation:$('orientation').value,permissions:[...selected]
};}

async function authStart(){
  try{
    const state=await api('/api/auth/state');
    if(!state.hasAdmin){$('authGate').hidden=false;$('bootstrapForm').hidden=false;$('loginForm').hidden=true;$('gateTitle').textContent='Buat admin dashboard';$('gateDescription').textContent='Buat kata sandi admin untuk melindungi token dan konfigurasi GitHub.';return;}
    if(!state.authenticated){$('authGate').hidden=false;$('bootstrapForm').hidden=true;$('loginForm').hidden=false;$('gateTitle').textContent='Masuk dashboard';$('gateDescription').textContent='Masukkan kata sandi admin untuk membuka NEXA APK BUILDER.';return;}
    $('authGate').hidden=true; await startDashboard(state.setupComplete);
  }catch(e){$('authGate').hidden=false;$('gateTitle').textContent='Server belum siap';$('gateDescription').textContent=e.message;}
}
$('bootstrapForm').addEventListener('submit',async e=>{
  e.preventDefault(); const password=$('bootstrapPassword').value;
  if(password!==$('bootstrapConfirm').value)return gateMessage('Konfirmasi kata sandi belum sama.');
  try{await api('/api/auth/bootstrap',{method:'POST',body:JSON.stringify({password})});$('authGate').hidden=true;await startDashboard(false);}catch(err){gateMessage(err.message);}
});
$('loginForm').addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/auth/login',{method:'POST',body:JSON.stringify({password:$('loginPassword').value})});$('loginPassword').value='';$('authGate').hidden=true;const state=await api('/api/auth/state');await startDashboard(state.setupComplete);}catch(err){gateMessage(err.message);}});
async function startDashboard(isReady){
  setupReady=!!isReady;
  setConnection(setupReady?'GitHub Actions terhubung':'Setup build belum dihubungkan',setupReady);
  $('closeSetup').disabled=!setupReady;
  if(setupReady && location.hash!=='#setupOverlay') await refresh(); else openSetup();
}
function setConnection(text,ready){$('connectionText').textContent=text;$('connectionStrip').classList.toggle('ready',ready);$('build').disabled=!ready;}

async function loadSetupForm(){
  const saved=await api('/api/setup');
  $('ghOwner').value=saved.owner||''; $('ghRepo').value=saved.repo||''; $('ghRef').value=saved.ref||'main';
  $('ghWorkflow').value=saved.workflowFile||'.github/workflows/build-apk.yml'; $('backendUrl').value=saved.backendUrl||((location.protocol==='https:')?location.origin:'');
  $('ghToken').value=''; $('tokenHelp').textContent=saved.hasToken?'Token sudah tersimpan. Kosongkan kolom token untuk memakai token yang sama.':'Token belum tersimpan. Isi token untuk menyambungkan GitHub.';
  setupResult(saved.configured?`Terakhir diperbarui: ${new Date(saved.updatedAt).toLocaleString('id-ID')}`:'Belum ada koneksi GitHub.','');
}
function setupPayload(){return {owner:$('ghOwner').value.trim(),repo:$('ghRepo').value.trim(),ref:$('ghRef').value.trim(),workflowFile:$('ghWorkflow').value.trim(),token:$('ghToken').value.trim(),backendUrl:$('backendUrl').value.trim()};}
$('testSetup').onclick=async()=>{
  $('testSetup').disabled=true;setupResult('Memeriksa akun, repository, dan file workflow…');
  try{const r=await api('/api/setup/test',{method:'POST',body:JSON.stringify(setupPayload())});setupResult(`✓ ${r.githubUser} terverifikasi · ${r.repository}\n✓ Repository dapat dibaca\n✓ Workflow mendukung workflow_dispatch`,'success');}
  catch(e){setupResult(e.message,'error');}
  finally{$('testSetup').disabled=false;}
};
$('setupForm').addEventListener('submit',async e=>{
  e.preventDefault();$('saveSetup').disabled=true;$('testSetup').disabled=true;setupResult('Menyimpan koneksi dan mengatur GitHub Actions…');
  try{
    const r=await api('/api/setup',{method:'POST',body:JSON.stringify(setupPayload())});
    setupReady=true;$('closeSetup').disabled=false;setupResult(`✓ ${r.message}\nRepository: ${r.repository}`,'success');
    setConnection('GitHub Actions terhubung',true);notice('Setup berhasil. Dashboard siap digunakan.','ok');
    $('ghToken').value='';$('tokenHelp').textContent='Token tersimpan terenkripsi. Kosongkan kolom ini pada perubahan Setup untuk mempertahankannya.';
    setTimeout(()=>{$('setupOverlay').hidden=true;document.body.classList.remove('setup-open');if(location.hash==='#setupOverlay')history.replaceState({},'',location.pathname+location.search);refresh();},1000);
  }catch(e){setupResult(e.message,'error');}
  finally{$('saveSetup').disabled=false;$('testSetup').disabled=false;}
});
document.addEventListener('click',event=>{
  const trigger=event.target.closest('[data-open-setup],#connectionSetup');
  if(!trigger) return;
  event.preventDefault();
  openSetup();
});
$('closeSetup').onclick=closeSetup;
window.addEventListener('popstate',()=>{
  if(location.hash==='#setupOverlay') openSetup();
  else if(setupReady){$('setupOverlay').hidden=true;document.body.classList.remove('setup-open');}
});
window.addEventListener('hashchange',()=>{
  if(location.hash==='#setupOverlay') openSetup();
  else if(setupReady){$('setupOverlay').hidden=true;document.body.classList.remove('setup-open');}
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && !$('setupOverlay').hidden) closeSetup();
});
$('setupOverlay').addEventListener('click',e=>{if(e.target===$('setupOverlay'))closeSetup();});
$('logoutButton').onclick=async()=>{try{await api('/api/auth/logout',{method:'POST'});setupReady=false;$('setupOverlay').hidden=true;document.body.classList.remove('setup-open');if(location.hash==='#setupOverlay')history.replaceState({},'',location.pathname+location.search);clearInterval(buildTimer);await authStart();}catch(e){setupResult(e.message,'error');}};

$('prev').onclick=()=>{source=(source+1)%2;renderSource();}; $('next').onclick=()=>{source=(source+1)%2;renderSource();};
let startX=0;$('sourceCard').addEventListener('touchstart',e=>startX=e.touches[0].clientX,{passive:true});
$('sourceCard').addEventListener('touchend',e=>{const dx=e.changedTouches[0].clientX-startX;if(Math.abs(dx)>65){source=dx<0?1:0;renderSource();}},{passive:true});
$('metaToggle').onclick=()=>{$('metadata').classList.toggle('hidden');$('metaToggle').innerHTML=$('metadata').classList.contains('hidden')?iconSvg('chevronDown'):iconSvg('chevronUp');};
document.querySelectorAll('[data-collapse]').forEach(b=>b.onclick=()=>{$('metadata').classList.add('hidden');$('metaToggle').innerHTML=iconSvg('chevronDown');});
$('resetPermissions').onclick=()=>{selected=new Set(['INTERNET']);renderPermissions();};
let iconPreviewUrl=null;
$('appIcon').onchange=e=>{
  const f=e.target.files[0]; if(!f) return;
  if(iconPreviewUrl) URL.revokeObjectURL(iconPreviewUrl);
  iconPreviewUrl=URL.createObjectURL(f);
  $('iconPreview').replaceChildren();
  const img=document.createElement('img'); img.src=iconPreviewUrl; img.alt='Pratinjau ikon aplikasi';
  $('iconPreview').append(img); $('iconName').textContent=f.name;
};
$('sourceFile').addEventListener('change',()=>{
  const f=$('sourceFile').files[0];
  if(f){$('sourceDesc').textContent=f.name;notice(`File proyek dipilih: ${f.name}`,'ok');}
});
async function refresh(){
  try{
    const rows=await api('/api/builds');$('historyList').replaceChildren();
    if(!rows.length){$('historyList').textContent='Belum ada build.';return;}
    for(const b of rows.slice(0,6)){
      const row=document.createElement('div');row.className='history-item';
      const name=document.createElement('span');name.textContent=`${b.config.appName} · ${b.id.slice(0,8)}`;
      const status=document.createElement('strong');status.textContent=b.status.toUpperCase();row.append(name,status);
      if(b.download){const a=document.createElement('a');a.href=b.download;a.textContent='Unduh APK';row.append(a);}
      $('historyList').append(row);
    }
  }catch(e){$('historyList').textContent=e.message;}
}
$('refresh').onclick=refresh;
$('build').onclick=async()=>{
  const c=config();
  if(!setupReady)return openSetup();
  if(!c.appName)return notice('Isi nama aplikasi terlebih dahulu.','error');
  if(!c.packageName||!c.versionName||!c.versionCode)return notice('Lengkapi Package dan Version melalui tombol panah di samping nama aplikasi.','error');
  if(c.sourceType==='website'&&!c.websiteUrl)return notice('Masukkan URL website HTTPS.','error');
  if(c.sourceType==='zip'&&!$('sourceFile')?.files[0])return notice('Pilih file ZIP proyek Android.','error');
  const fd=new FormData();fd.append('config',JSON.stringify(c));
  if(source===1 && $('sourceFile').files[0])fd.append('sourceZip',$('sourceFile').files[0]);
  if($('appIcon').files[0])fd.append('appIcon',$('appIcon').files[0]);
  $('build').disabled=true;notice('Mengirim permintaan build ke GitHub Actions…');
  try{const b=await api('/api/builds',{method:'POST',body:fd});notice(`Build ${b.id.slice(0,8)} masuk antrean.`,'ok');poll(b.id);}
  catch(e){notice(e.message,'error');$('build').disabled=false;}
};
async function poll(id){
  clearInterval(buildTimer);
  const check=async()=>{
    try{const b=await api(`/api/builds/${id}`);notice(`Build: ${b.status.toUpperCase()}${b.error?` — ${b.error}`:''}`,b.status==='failed'?'error':b.status==='success'?'ok':'');
      if(['success','failed'].includes(b.status)){$('build').disabled=false;clearInterval(buildTimer);refresh();if(b.status==='success')notice('Build berhasil. APK siap diunduh melalui Build Terakhir.','ok');}
    }catch(e){notice(e.message,'error');$('build').disabled=false;clearInterval(buildTimer);}
  };
  await check();buildTimer=setInterval(check,7000);
}

renderSource();renderPermissions();authStart();
