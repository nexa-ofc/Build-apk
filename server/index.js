import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {promisify} from 'node:util';
import sodium from 'libsodium-wrappers';
import {fileURLToPath} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const STORE = path.join(ROOT, 'storage');
await fs.mkdir(DATA, {recursive:true});
await fs.mkdir(STORE, {recursive:true});
await fs.chmod(DATA,0o700).catch(()=>{});
await fs.chmod(STORE,0o700).catch(()=>{});

// Persist a local encryption key on the persistent server volume. Never expose it to the browser.
const MASTER_KEY_FILE = path.join(DATA, '.master-key');
let MASTER_KEY;
try {
  const rawKey = await fs.readFile(MASTER_KEY_FILE, 'utf8');
  MASTER_KEY = Buffer.from(rawKey.trim(), 'hex');
  if (MASTER_KEY.length !== 32) throw new Error('Kunci enkripsi data/.master-key rusak. Pulihkan backup kunci sebelum menjalankan server.');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  MASTER_KEY = crypto.randomBytes(32);
  await fs.writeFile(MASTER_KEY_FILE, MASTER_KEY.toString('hex'), {mode:0o600, flag:'wx'});
}
await fs.chmod(MASTER_KEY_FILE, 0o600).catch(()=>{});

const app = express();
app.set('trust proxy', process.env.TRUST_PROXY === 'false' ? false : (process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY : 1));
app.disable('x-powered-by');
app.use(helmet({contentSecurityPolicy:{
  useDefaults:true,
  directives:{
    'default-src':["'self'"],
    'script-src':["'self'"],
    'style-src':["'self'","'unsafe-inline'",'https://fonts.googleapis.com'],
    'font-src':["'self'",'https://fonts.gstatic.com','data:'],
    'img-src':["'self'",'data:','blob:'],
    'connect-src':["'self'"],
    'object-src':["'none'"],
    'base-uri':["'self'"],
    'frame-ancestors':["'none'"],
    'form-action':["'self'"]
  }
}}));
app.use(express.json({limit:'1mb'}));
app.use(express.static(path.join(ROOT,'public'), { etag:true, maxAge:'1h' }));
// The Setup link is a first-class, bookmarkable route. Serve the same shell and
// let the authenticated client open the setup workspace after session check.
app.get('/setup', (req,res) => {
  res.setHeader('Cache-Control','no-store');
  res.sendFile(path.join(ROOT,'public','index.html'));
});
const limiter = rateLimit({windowMs:60_000,limit:45,standardHeaders:true,legacyHeaders:false});
const authLimiter = rateLimit({windowMs:15*60_000,limit:8,standardHeaders:true,legacyHeaders:false,message:{error:'Terlalu banyak percobaan. Coba lagi setelah 15 menit.'}});
app.use('/api/', limiter);
// Reject cross-origin browser mutations. Worker callbacks are server-to-server and have no Origin header.
app.use('/api/', (req, res, next) => {
  if (!['POST','PUT','PATCH','DELETE'].includes(req.method) || req.path.startsWith('/worker/')) return next();
  const origin = req.get('origin');
  if (!origin) return next();
  try {
    const parsed = new URL(origin);
    const expected = `${req.protocol}://${req.get('host')}`;
    if (parsed.origin !== expected) return res.status(403).json({error:'Permintaan lintas situs ditolak.'});
  } catch { return res.status(403).json({error:'Origin permintaan tidak valid.'}); }
  next();
});
const upload = multer({dest:STORE,limits:{fileSize:(Number(process.env.MAX_UPLOAD_MB)||100)*1024*1024,files:2}});
const resultUpload = multer({dest:STORE,limits:{fileSize:(Number(process.env.MAX_APK_UPLOAD_MB)||300)*1024*1024,files:1}});
const scrypt = promisify(crypto.scrypt);
const SESSION_COOKIE = 'nexa_session';
const sessions = new Map();
const file = id => path.join(DATA,`${id}.json`);
const settingsFile = path.join(DATA,'setup.json');
const securityFile = path.join(DATA,'security.json');
const JAVA_RESERVED_IDENTIFIERS = new Set([
  'abstract','assert','boolean','break','byte','case','catch','char','class','const','continue',
  'default','do','double','else','enum','extends','final','finally','float','for','goto','if',
  'implements','import','instanceof','int','interface','long','native','new','package','private',
  'protected','public','return','short','static','strictfp','super','switch','synchronized','this',
  'throw','throws','transient','try','void','volatile','while','true','false','null','_'
]);

function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const data = Buffer.concat([cipher.update(String(value),'utf8'),cipher.final()]);
  return {iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')};
}
function decrypt(box) {
  if (!box?.iv || !box?.tag || !box?.data) throw new Error('Secret tersimpan tidak valid. Masukkan token kembali di Setup.');
  const decipher = crypto.createDecipheriv('aes-256-gcm',MASTER_KEY,Buffer.from(box.iv,'base64'));
  decipher.setAuthTag(Buffer.from(box.tag,'base64'));
  return Buffer.concat([decipher.update(Buffer.from(box.data,'base64')),decipher.final()]).toString('utf8');
}
async function readJson(filePath, fallback=null) {
  try { return JSON.parse(await fs.readFile(filePath,'utf8')); } catch { return fallback; }
}
async function readSetup() { return readJson(settingsFile,{}); }
async function atomicJsonWrite(filePath, value) {
  const temporary = `${filePath}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(value, null, 2), {mode:0o600, flag:'wx'});
  await fs.rename(temporary, filePath);
  await fs.chmod(filePath, 0o600).catch(()=>{});
}
async function saveSetup(value) { await atomicJsonWrite(settingsFile, value); }
async function readSecurity() { return readJson(securityFile,null); }
async function readBuild(id) { if (!/^[0-9a-f-]{36}$/i.test(id)) return null; return readJson(file(id),null); }
async function saveBuild(build) { await atomicJsonWrite(file(build.id), build); }
async function listBuilds() {
  const names=(await fs.readdir(DATA)).filter(n=>/^[0-9a-f-]{36}\.json$/i.test(n));
  const rows=await Promise.all(names.map(n=>readBuild(n.slice(0,-5))));
  return rows.filter(Boolean).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}
function publicBuild(build) {
  const {sourcePath,iconPath,resultPath,...safe}=build;
  return {...safe,download:build.status==='success'&&resultPath?`/api/builds/${build.id}/download`:null};
}
function parseCookies(header='') {
  const result={};
  for (const part of header.split(';')) {
    const i=part.indexOf('='); if(i<0) continue;
    const k=part.slice(0,i).trim();
    try { result[k]=decodeURIComponent(part.slice(i+1).trim()); } catch {}
  }
  return result;
}
function setSessionCookie(res,req,id) {
  const secure=req.secure || req.get('x-forwarded-proto')==='https';
  res.cookie(SESSION_COOKIE,id,{httpOnly:true,sameSite:'strict',secure,path:'/',maxAge:12*60*60*1000});
}
function requireAuth(req,res,next) {
  const id=parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const session=sessions.get(id);
  if(!session || session.expires<Date.now()) {
    if(id) sessions.delete(id);
    return res.status(401).json({error:'Sesi habis. Masuk kembali untuk melanjutkan.'});
  }
  session.expires=Date.now()+12*60*60*1000;
  req.admin=true;
  next();
}
async function requireWorker(req,res,next) {
  try {
    const settings=await readSetup();
    const expected=settings.webhookSecret?decrypt(settings.webhookSecret):'';
    const supplied=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
    const a=Buffer.from(expected), b=Buffer.from(supplied);
    if(!expected || a.length!==b.length || !crypto.timingSafeEqual(a,b)) return res.status(401).json({error:'Worker tidak terautentikasi.'});
    next();
  } catch { res.status(401).json({error:'Worker tidak terautentikasi.'}); }
}

const GH_API='https://api.github.com';
async function ghRequest(token, endpoint, options={}) {
  const response=await fetch(`${GH_API}${endpoint}`,{
    ...options,
    headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${token}`,'X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json',...(options.headers||{})},
    signal: options.signal || AbortSignal.timeout(20000)
  });
  const raw=await response.text();
  let data={}; try { data=raw?JSON.parse(raw):{}; } catch { data={message:raw.slice(0,400)}; }
  if(!response.ok) {
    const message=data.message || `GitHub API mengembalikan HTTP ${response.status}`;
    const err=new Error(message); err.status=response.status; err.github=true; throw err;
  }
  return {status:response.status,data};
}
async function inspectGitHub({owner,repo,ref,workflowFile,token}) {
  if(!/^[A-Za-z0-9-]{1,39}$/.test(owner)) throw new Error('Username atau organisasi GitHub tidak valid.');
  if(!/^[A-Za-z0-9_.-]{1,100}$/.test(repo)) throw new Error('Nama repository tidak valid.');
  if(!/^[A-Za-z0-9._/-]{1,120}$/.test(workflowFile) || workflowFile.includes('..')) throw new Error('Lokasi workflow tidak valid.');
  if(!token || token.length<20) throw new Error('Token GitHub belum diisi atau tidak valid.');
  const repository=await ghRequest(token,`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
  const workflowPath=workflowFile.split('/').map(encodeURIComponent).join('/');
  const contents=await ghRequest(token,`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${workflowPath}?ref=${encodeURIComponent(ref)}`);
  if(contents.data.type!=='file' || !contents.data.content) throw new Error('File workflow tidak ditemukan atau tidak dapat dibaca.');
  const workflowText=Buffer.from(contents.data.content.replace(/\n/g,''),'base64').toString('utf8');
  if(!/workflow_dispatch\s*:/m.test(workflowText)) throw new Error('Workflow belum memiliki pemicu workflow_dispatch. Gunakan workflow NEXA APK Builder.');
  const builderScript=await ghRequest(token,`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/scripts/build_project.py?ref=${encodeURIComponent(ref)}`);
  if(builderScript.data.type!=='file') throw new Error('Repository belum berisi scripts/build_project.py. Push seluruh source NEXA APK Builder ke repository template terlebih dahulu.');
  return {githubUser:repository.data.owner?.login || owner,repository:repository.data.full_name,private:repository.data.private,defaultBranch:repository.data.default_branch};
}
async function setRepoVariable(token,owner,repo,name,value) {
  const base=`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/variables/${encodeURIComponent(name)}`;
  try { await ghRequest(token,base,{method:'PATCH',body:JSON.stringify({name,value})}); }
  catch (e) {
    if(e.status!==404) throw e;
    await ghRequest(token,`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/variables`,{method:'POST',body:JSON.stringify({name,value})});
  }
}
async function setRepoSecret(token,owner,repo,name,value) {
  await sodium.ready;
  const key=await ghRequest(token,`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/secrets/public-key`);
  const publicKey=sodium.from_base64(key.data.key,sodium.base64_variants.ORIGINAL);
  const encrypted=sodium.crypto_box_seal(sodium.from_string(value),publicKey);
  const encryptedValue=sodium.to_base64(encrypted,sodium.base64_variants.ORIGINAL);
  await ghRequest(token,`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/secrets/${encodeURIComponent(name)}`,{
    method:'PUT',body:JSON.stringify({encrypted_value:encryptedValue,key_id:key.data.key_id})
  });
}

app.get('/api/health',(req,res)=>res.json({ok:true,service:'nexa-apk-builder'}));

app.get('/api/auth/state',async(req,res)=>{
  const sec=await readSecurity();
  const id=parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const session=sessions.get(id);
  res.json({hasAdmin:!!sec?.passwordHash,authenticated:!!session&&session.expires>Date.now(),setupComplete:!!(await readSetup()).configured});
});
app.post('/api/auth/bootstrap',authLimiter,async(req,res)=>{
  if(await readSecurity()) return res.status(409).json({error:'Admin sudah dibuat. Silakan masuk.'});
  const password=String(req.body?.password||'');
  if(password.length<12) return res.status(400).json({error:'Gunakan kata sandi minimal 12 karakter.'});
  const salt=crypto.randomBytes(16);
  const hash=await scrypt(password,salt,64);
  try { await fs.writeFile(securityFile,JSON.stringify({passwordHash:hash.toString('hex'),salt:salt.toString('hex'),createdAt:new Date().toISOString()}),{mode:0o600,flag:'wx'}); } catch (error) { if (error.code === 'EEXIST') return res.status(409).json({error:'Admin sudah dibuat. Silakan masuk.'}); throw error; }
  const id=crypto.randomBytes(32).toString('base64url');
  sessions.set(id,{expires:Date.now()+12*60*60*1000}); setSessionCookie(res,req,id);
  res.json({ok:true});
});
app.post('/api/auth/login',authLimiter,async(req,res)=>{
  const security=await readSecurity(); if(!security) return res.status(409).json({error:'Buat admin terlebih dahulu.'});
  const password=String(req.body?.password||'');
  const candidate=await scrypt(password,Buffer.from(security.salt,'hex'),64);
  const expected=Buffer.from(security.passwordHash,'hex');
  if(candidate.length!==expected.length || !crypto.timingSafeEqual(candidate,expected)) return res.status(401).json({error:'Kata sandi tidak cocok.'});
  const id=crypto.randomBytes(32).toString('base64url');
  sessions.set(id,{expires:Date.now()+12*60*60*1000}); setSessionCookie(res,req,id);
  res.json({ok:true});
});
app.post('/api/auth/logout',requireAuth,(req,res)=>{const id=parseCookies(req.headers.cookie)[SESSION_COOKIE];sessions.delete(id);res.clearCookie(SESSION_COOKIE,{httpOnly:true,sameSite:'strict',secure:req.secure||req.get('x-forwarded-proto')==='https',path:'/'});res.json({ok:true});});

app.get('/api/config',requireAuth,(req,res)=>res.json({maxUploadMb:Number(process.env.MAX_UPLOAD_MB)||100}));
app.get('/api/setup',requireAuth,async(req,res)=>{
  const s=await readSetup();
  res.json({configured:!!s.configured,owner:s.owner||'',repo:s.repo||'',ref:s.ref||'main',workflowFile:s.workflowFile||'.github/workflows/build-apk.yml',backendUrl:s.backendUrl||'',githubUser:s.githubUser||'',hasToken:!!s.githubToken,updatedAt:s.updatedAt||null});
});
app.post('/api/setup/test',requireAuth,async(req,res)=>{
  try {
    const input=req.body||{};
    const old=await readSetup();
    const token=String(input.token||'').trim() || (old.githubToken?decrypt(old.githubToken):'');
    const result=await inspectGitHub({owner:String(input.owner||'').trim(),repo:String(input.repo||'').trim(),ref:String(input.ref||'main').trim(),workflowFile:String(input.workflowFile||'.github/workflows/build-apk.yml').trim(),token});
    res.json({ok:true,...result,checks:['Akun GitHub terverifikasi','Repository dapat dibaca','Workflow ditemukan dan mendukung workflow_dispatch']});
  } catch(e) {
    let message=e.message||'Pemeriksaan GitHub gagal.';
    if(e.status===401) message='Token ditolak GitHub. Periksa token dan masa berlakunya.';
    else if(e.status===403) message='Token belum memiliki izin yang diperlukan. Periksa Contents Read dan akses ke repository.';
    else if(e.status===404) message='Repository, branch, atau file workflow tidak ditemukan. Pastikan seluruh source builder sudah di-push.';
    res.status(400).json({error:message});
  }
});
app.post('/api/setup',requireAuth,async(req,res)=>{
  try {
    const input=req.body||{}; const old=await readSetup();
    const owner=String(input.owner||'').trim(); const repo=String(input.repo||'').trim();
    const ref=String(input.ref||'main').trim(); const workflowFile=String(input.workflowFile||'.github/workflows/build-apk.yml').trim();
    const rawBackendUrl=String(input.backendUrl||'').trim();
    let parsedBackend; try { parsedBackend=new URL(rawBackendUrl); } catch { throw new Error('URL backend tidak valid.'); }
    if(parsedBackend.protocol!=='https:' || parsedBackend.username || parsedBackend.password || parsedBackend.search || parsedBackend.hash) throw new Error('URL backend harus HTTPS publik tanpa username, password, query, atau hash.');
    const backendUrl=rawBackendUrl.replace(/\/+$/,'');
    const token=String(input.token||'').trim() || (old.githubToken?decrypt(old.githubToken):'');
    if(!/^https:\/\//i.test(backendUrl)) throw new Error('URL backend harus HTTPS publik agar GitHub Actions dapat menghubunginya.');
    const inspected=await inspectGitHub({owner,repo,ref,workflowFile,token});
    let webhookSecret; try { webhookSecret=old.webhookSecret?decrypt(old.webhookSecret):crypto.randomBytes(36).toString('hex'); } catch { webhookSecret=crypto.randomBytes(36).toString('hex'); }
    // Automatically provision the runner URL and callback secret in the selected repository.
    await setRepoVariable(token,owner,repo,'BACKEND_URL',backendUrl);
    await setRepoSecret(token,owner,repo,'BUILDER_WEBHOOK_SECRET',webhookSecret);
    const saved={configured:true,owner,repo,ref,workflowFile,backendUrl,githubUser:inspected.githubUser,githubToken:encrypt(token),webhookSecret:encrypt(webhookSecret),updatedAt:new Date().toISOString()};
    await saveSetup(saved);
    res.json({ok:true,configured:true,repository:inspected.repository,githubUser:inspected.githubUser,updatedAt:saved.updatedAt,message:'GitHub berhasil dihubungkan. BACKEND_URL dan BUILDER_WEBHOOK_SECRET sudah dipasang otomatis.'});
  } catch(e) {
    let message=e.message||'Setup gagal disimpan.';
    if(e.status===401) message='Token ditolak GitHub. Periksa token dan pastikan belum kedaluwarsa.';
    else if(e.status===403) message='Akses ditolak. Token perlu izin Actions: Read and write, Secrets: Read and write, Variables: Read and write, serta Contents: Read.';
    else if(e.status===404) message='Repository atau workflow tidak ditemukan, atau token tidak memiliki akses.';
    res.status(400).json({error:message});
  }
});
app.post('/api/setup/clear-token',requireAuth,async(req,res)=>{
  const s=await readSetup(); if(!s.configured)return res.status(404).json({error:'Setup belum dibuat.'});
  delete s.githubToken; await saveSetup(s); res.json({ok:true});
});

app.get('/api/builds',requireAuth,async(req,res)=>res.json((await listBuilds()).map(publicBuild)));
app.post('/api/builds',requireAuth,upload.fields([{name:'sourceZip',maxCount:1},{name:'appIcon',maxCount:1}]),async(req,res)=>{
  let sourcePath,iconPath;
  try {
    const settings=await readSetup();
    if(!settings.configured||!settings.githubToken) throw new Error('Setup build belum lengkap. Buka ikon Setup dan hubungkan GitHub terlebih dahulu.');
    const config=JSON.parse(req.body.config||'{}');
    const required=['appName','packageName','versionName','versionCode','sourceType'];
    for(const k of required) if(!String(config[k]??'').trim()) throw new Error(`Kolom ${k} wajib diisi.`);
    if(String(config.appName).length>40) throw new Error('Nama aplikasi maksimal 40 karakter.');
    if(!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(config.packageName) || config.packageName.length>200 || config.packageName.split('.').some(part=>JAVA_RESERVED_IDENTIFIERS.has(part))) throw new Error('Package name tidak valid atau memakai kata yang dicadangkan Java. Contoh: com.example.app');
    if(/[\u0000-\u001f\u007f]/u.test(config.appName)) throw new Error('Nama aplikasi tidak boleh berisi karakter kontrol.');
    if(!/^\d+(\.\d+){0,3}$/.test(config.versionName) || config.versionName.length>30) throw new Error('Version name tidak valid.');
    if(!/^\d+$/.test(String(config.versionCode)) || Number(config.versionCode)<1 || Number(config.versionCode)>2147483647) throw new Error('Version code harus angka positif maksimal 2.147.483.647.');
    if(!['website','zip'].includes(config.sourceType)) throw new Error('Sumber build tidak dikenal.');
    if(!['23','26','28','30'].includes(String(config.minAndroid||'23'))) throw new Error('Minimum Android tidak didukung.');
    if(!['unspecified','portrait','landscape'].includes(String(config.orientation||'unspecified'))) throw new Error('Orientasi aplikasi tidak valid.');
    if(config.sourceType==='website') { let site; try { site=new URL(config.websiteUrl||''); } catch { throw new Error('URL website tidak valid.'); } if(site.protocol!=='https:' || !site.hostname || site.username || site.password || String(config.websiteUrl).length>2048) throw new Error('Website harus menggunakan URL HTTPS yang valid (maksimal 2.048 karakter).'); }
    if(config.sourceType==='zip' && !req.files?.sourceZip?.[0]) throw new Error('Upload ZIP proyek Android terlebih dahulu.');
    if(req.files?.sourceZip?.[0]) {
      const f=req.files.sourceZip[0]; sourcePath=f.path; await fs.chmod(sourcePath,0o600);
      const handle=await fs.open(sourcePath,'r'); const signature=Buffer.alloc(4);
      await handle.read(signature,0,4,0); await handle.close();
      const zipSignatures=[Buffer.from([0x50,0x4b,0x03,0x04]),Buffer.from([0x50,0x4b,0x05,0x06]),Buffer.from([0x50,0x4b,0x07,0x08])];
      if(!zipSignatures.some(x=>signature.equals(x))) throw new Error('File proyek bukan ZIP yang valid.');
    }
    if(req.files?.appIcon?.[0]) {
      const f=req.files.appIcon[0]; const ext=path.extname(f.originalname).toLowerCase();
      if(!['.png','.jpg','.jpeg','.webp'].includes(ext)) throw new Error('Ikon harus PNG, JPG, atau WEBP.');
      if(f.size > 10*1024*1024) throw new Error('Ukuran ikon maksimal 10 MB.');
      const handle=await fs.open(f.path,'r'); const signature=Buffer.alloc(12);
      await handle.read(signature,0,12,0); await handle.close();
      const png=signature.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      const jpeg=signature[0]===0xff && signature[1]===0xd8 && signature[2]===0xff;
      const webp=signature.toString('ascii',0,4)==='RIFF' && signature.toString('ascii',8,12)==='WEBP';
      if(!(png||jpeg||webp)) throw new Error('Isi ikon tidak cocok dengan PNG, JPG, atau WEBP.');
      iconPath=f.path; await fs.chmod(iconPath,0o600);
    }
    const allowedPermissions=new Set(['INTERNET','ACCESS_FINE_LOCATION','ACCESS_COARSE_LOCATION','CAMERA','READ_MEDIA_IMAGES','READ_MEDIA_VIDEO','READ_MEDIA_AUDIO','POST_NOTIFICATIONS','BLUETOOTH_CONNECT','BLUETOOTH_SCAN','RECORD_AUDIO','VIBRATE']);
    config.permissions=Array.isArray(config.permissions)?[...new Set(config.permissions.filter(x=>allowedPermissions.has(x)))].slice(0,30):[];
    const id=crypto.randomUUID();
    const b={id,config,sourcePath,iconPath,status:'queued',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),logs:[]};
    await saveBuild(b);
    const token=decrypt(settings.githubToken);
    const workflowId=encodeURIComponent(path.posix.basename(settings.workflowFile));
    const endpoint=`/repos/${encodeURIComponent(settings.owner)}/${encodeURIComponent(settings.repo)}/actions/workflows/${workflowId}/dispatches`;
    try {
      await ghRequest(token,endpoint,{method:'POST',body:JSON.stringify({ref:settings.ref,inputs:{build_id:id}})});
    } catch(e) {
      b.status='failed';b.error=e.status===404?'Workflow tidak ditemukan. Periksa Setup dan branch.':e.message;b.updatedAt=new Date().toISOString();await saveBuild(b);throw new Error(`GitHub Actions gagal dipanggil: ${b.error}`);
    }
    b.dispatchedAt=new Date().toISOString(); await saveBuild(b); res.status(202).json(publicBuild(b));
  } catch(e) {
    if(sourcePath) await fs.rm(sourcePath,{force:true}).catch(()=>{});
    if(iconPath) await fs.rm(iconPath,{force:true}).catch(()=>{});
    for(const f of Object.values(req.files||{}).flat()) if(f?.path && f.path!==sourcePath && f.path!==iconPath) await fs.rm(f.path,{force:true}).catch(()=>{});
    res.status(400).json({error:e.message||'Build tidak dapat dibuat.'});
  }
});
app.get('/api/builds/:id',requireAuth,async(req,res)=>{const b=await readBuild(req.params.id);if(!b)return res.sendStatus(404);res.json(publicBuild(b));});
app.get('/api/builds/:id/download',requireAuth,async(req,res)=>{const b=await readBuild(req.params.id);if(!b?.resultPath)return res.sendStatus(404);res.download(b.resultPath,`${b.config.appName.replace(/[^a-z0-9_-]/gi,'_')}.apk`);});

app.get('/api/worker/builds/:id/input',requireWorker,async(req,res)=>{const b=await readBuild(req.params.id);if(!b)return res.sendStatus(404);res.json({id:b.id,config:b.config,hasSource:!!b.sourcePath,hasIcon:!!b.iconPath});});
app.get('/api/worker/builds/:id/source',requireWorker,async(req,res)=>{const b=await readBuild(req.params.id);if(!b?.sourcePath)return res.sendStatus(404);res.download(b.sourcePath,'source.zip');});
app.get('/api/worker/builds/:id/icon',requireWorker,async(req,res)=>{const b=await readBuild(req.params.id);if(!b?.iconPath)return res.sendStatus(404);res.download(b.iconPath,'icon'+path.extname(b.iconPath));});
app.post('/api/worker/builds/:id/status',requireWorker,async(req,res)=>{const b=await readBuild(req.params.id);if(!b)return res.sendStatus(404);if(!['queued','running'].includes(req.body.status))return res.status(400).json({error:'Gunakan endpoint hasil atau gagal untuk menyelesaikan build.'});if(!['success','failed'].includes(b.status))b.status=req.body.status;b.updatedAt=new Date().toISOString();if(req.body.message)b.logs=[...(b.logs||[]),String(req.body.message).slice(0,500)].slice(-100);await saveBuild(b);res.json({ok:true});});
async function removeBuildInputs(build) {
  const paths=[build.sourcePath,build.iconPath].filter(Boolean);
  build.sourcePath=null; build.iconPath=null;
  await Promise.all(paths.map(p=>fs.rm(p,{force:true}).catch(()=>{})));
}
app.post('/api/worker/builds/:id/result',requireWorker,resultUpload.single('apk'),async(req,res)=>{
  const b=await readBuild(req.params.id);
  if(!b||!req.file) {
    if(req.file?.path) await fs.rm(req.file.path,{force:true}).catch(()=>{});
    return res.status(400).json({error:'APK tidak ditemukan.'});
  }
  try {
    const handle=await fs.open(req.file.path,'r'); const signature=Buffer.alloc(4); await handle.read(signature,0,4,0); await handle.close();
    if(!signature.equals(Buffer.from([0x50,0x4b,0x03,0x04])) || req.file.size < 1024) throw new Error('File hasil bukan APK ZIP yang valid.');
    const dest=path.join(STORE,`${b.id}.apk`); await fs.rename(req.file.path,dest); await fs.chmod(dest,0o600);
    b.resultPath=dest; b.status='success'; b.updatedAt=new Date().toISOString(); await removeBuildInputs(b); await saveBuild(b); res.json({ok:true});
  } catch(error) { await fs.rm(req.file.path,{force:true}).catch(()=>{}); throw error; }
});
app.post('/api/worker/builds/:id/fail',requireWorker,async(req,res)=>{const b=await readBuild(req.params.id);if(!b)return res.sendStatus(404);if(b.status==='success'&&b.resultPath)return res.status(409).json({error:'Build ini sudah selesai dengan sukses.'});b.status='failed';b.error=String(req.body.error||'Build gagal').slice(0,1000);b.updatedAt=new Date().toISOString();await removeBuildInputs(b);await saveBuild(b);res.json({ok:true});});

app.use((err,req,res,next)=>{
  if(err instanceof multer.MulterError) return res.status(400).json({error:err.code==='LIMIT_FILE_SIZE'?`File terlalu besar. Batas upload sumber ${Number(process.env.MAX_UPLOAD_MB)||100} MB dan hasil APK ${Number(process.env.MAX_APK_UPLOAD_MB)||300} MB.`:'Upload file gagal.'});
  console.error(err); res.status(500).json({error:'Terjadi kesalahan internal.'});
});
const port=Number(process.env.PORT||3000);
app.listen(port,'0.0.0.0',()=>console.log(`NEXA APK BUILDER listening on ${port}`));
