import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const STORE = path.join(ROOT, 'storage');
await fs.mkdir(DATA, {recursive:true}); await fs.mkdir(STORE, {recursive:true});
const app = express();
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:'1mb'}));
app.use(express.static(path.join(ROOT,'public')));
const limiter = rateLimit({windowMs:60_000,limit:30,standardHeaders:true,legacyHeaders:false});
app.use('/api/',limiter);
const upload = multer({dest:STORE,limits:{fileSize:(Number(process.env.MAX_UPLOAD_MB)||100)*1024*1024,files:2}});
const env = (k, fallback='') => process.env[k] || fallback;
const safeEqual = (a,b) => {const x=Buffer.from(String(a)); const y=Buffer.from(String(b)); return x.length===y.length && crypto.timingSafeEqual(x,y)};
function auth(req,res,next){const expected=env('DASHBOARD_PASSWORD'); if(!expected) return next(); const supplied=req.headers['x-dashboard-password'] || req.query.key || ''; if(!safeEqual(supplied,expected)) return res.status(401).json({error:'Autentikasi dashboard diperlukan.'}); next();}
function worker(req,res,next){const got=(req.headers.authorization||'').replace(/^Bearer\s+/i,''); if(!env('BUILDER_WEBHOOK_SECRET') || !safeEqual(got,env('BUILDER_WEBHOOK_SECRET'))) return res.status(401).json({error:'Worker tidak terautentikasi.'}); next();}
const file = id => path.join(DATA,`${id}.json`);
async function readBuild(id){try{return JSON.parse(await fs.readFile(file(id),'utf8'))}catch{return null}}
async function saveBuild(b){await fs.writeFile(file(b.id),JSON.stringify(b,null,2));}
async function listBuilds(){const names=(await fs.readdir(DATA)).filter(n=>n.endsWith('.json')); const rows=await Promise.all(names.map(n=>readBuild(n.slice(0,-5)))); return rows.filter(Boolean).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
function publicBuild(b){const {sourcePath,iconPath,resultPath,...safe}=b; return {...safe,download: b.status==='success' && resultPath ? `/api/builds/${b.id}/download` : null};}
app.get('/api/config',auth,(req,res)=>res.json({maxUploadMb:Number(env('MAX_UPLOAD_MB','100')),authenticated:!!env('DASHBOARD_PASSWORD')}));
app.get('/api/builds',auth,async(req,res)=>res.json((await listBuilds()).map(publicBuild)));
app.post('/api/builds',auth,upload.fields([{name:'sourceZip',maxCount:1},{name:'appIcon',maxCount:1}]),async(req,res)=>{
 let sourcePath,iconPath;
 try {
  const config=JSON.parse(req.body.config||'{}');
  const required=['appName','packageName','versionName','versionCode','sourceType'];
  for(const k of required) if(!String(config[k]??'').trim()) throw new Error(`Kolom ${k} wajib diisi.`);
  if(!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(config.packageName)) throw new Error('Package name tidak valid. Contoh: com.example.app');
  if(!/^\d+(\.\d+){0,3}$/.test(config.versionName)) throw new Error('Version name tidak valid.');
  if(!/^\d+$/.test(String(config.versionCode))) throw new Error('Version code harus angka.');
  if(!['website','zip'].includes(config.sourceType)) throw new Error('Sumber build tidak dikenal.');
  if(config.sourceType==='website' && (!/^https:\/\//i.test(config.websiteUrl||''))) throw new Error('Website harus menggunakan HTTPS.');
  if(config.sourceType==='zip' && !req.files?.sourceZip?.[0]) throw new Error('Upload ZIP proyek Android terlebih dahulu.');
  if(config.sourceType==='website' && !config.websiteUrl) throw new Error('URL website wajib diisi.');
  if(req.files?.sourceZip?.[0]) sourcePath=req.files.sourceZip[0].path;
  if(req.files?.appIcon?.[0]) {const f=req.files.appIcon[0]; const ext=path.extname(f.originalname).toLowerCase(); if(!['.png','.jpg','.jpeg','.webp'].includes(ext)) throw new Error('Ikon harus PNG, JPG, atau WEBP.'); iconPath=f.path;}
  const id=crypto.randomUUID(); const b={id,config,sourcePath,iconPath,status:'queued',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),logs:[]}; await saveBuild(b);
  const owner=env('GH_OWNER'),repo=env('GH_REPO'),token=env('GH_TOKEN'); if(!owner||!repo||!token) throw new Error('Konfigurasi GitHub belum lengkap di backend.');
  const url=`https://api.github.com/repos/${owner}/${repo}/actions/workflows/${env('GH_WORKFLOW_FILE','build-apk.yml')}/dispatches`;
  const response=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},body:JSON.stringify({ref:env('GH_REF','main'),inputs:{build_id:id}})});
  if(!response.ok) throw new Error(`GitHub Actions menolak permintaan (${response.status}). Periksa token dan workflow.`);
  b.dispatchedAt=new Date().toISOString(); await saveBuild(b); res.status(202).json(publicBuild(b));
 }catch(e){if(sourcePath) await fs.rm(sourcePath,{force:true}).catch(()=>{}); if(iconPath) await fs.rm(iconPath,{force:true}).catch(()=>{}); res.status(400).json({error:e.message||'Build tidak dapat dibuat.'});}
});
app.get('/api/builds/:id',auth,async(req,res)=>{const b=await readBuild(req.params.id); if(!b)return res.sendStatus(404); res.json(publicBuild(b));});
app.get('/api/builds/:id/download',auth,async(req,res)=>{const b=await readBuild(req.params.id); if(!b?.resultPath)return res.sendStatus(404); res.download(b.resultPath,`${b.config.appName.replace(/[^a-z0-9_-]/gi,'_')}.apk`);});
app.get('/api/worker/builds/:id/input',worker,async(req,res)=>{const b=await readBuild(req.params.id); if(!b)return res.sendStatus(404); res.json({id:b.id,config:b.config,hasSource:!!b.sourcePath,hasIcon:!!b.iconPath});});
app.get('/api/worker/builds/:id/source',worker,async(req,res)=>{const b=await readBuild(req.params.id); if(!b?.sourcePath)return res.sendStatus(404); res.download(b.sourcePath,'source.zip');});
app.get('/api/worker/builds/:id/icon',worker,async(req,res)=>{const b=await readBuild(req.params.id); if(!b?.iconPath)return res.sendStatus(404); res.download(b.iconPath,'icon'+path.extname(b.iconPath));});
app.post('/api/worker/builds/:id/status',worker,async(req,res)=>{const b=await readBuild(req.params.id); if(!b)return res.sendStatus(404); b.status=['queued','running','success','failed'].includes(req.body.status)?req.body.status:'running'; b.updatedAt=new Date().toISOString(); if(req.body.message)b.logs=[...(b.logs||[]),String(req.body.message).slice(0,500)].slice(-100); await saveBuild(b); res.json({ok:true});});
app.post('/api/worker/builds/:id/result',worker,upload.single('apk'),async(req,res)=>{const b=await readBuild(req.params.id); if(!b||!req.file)return res.status(400).json({error:'APK tidak ditemukan.'}); const dest=path.join(STORE,`${b.id}.apk`); await fs.rename(req.file.path,dest); b.resultPath=dest;b.status='success';b.updatedAt=new Date().toISOString();await saveBuild(b);res.json({ok:true});});
app.post('/api/worker/builds/:id/fail',worker,async(req,res)=>{const b=await readBuild(req.params.id);if(!b)return res.sendStatus(404);b.status='failed';b.error=String(req.body.error||'Build gagal').slice(0,1000);b.updatedAt=new Date().toISOString();await saveBuild(b);res.json({ok:true});});
const port=Number(env('PORT','3000')); app.listen(port,'0.0.0.0',()=>console.log(`NEXA APK BUILDER listening on ${port}`));
