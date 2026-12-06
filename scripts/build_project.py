import argparse, json, os, re, shutil, stat, zipfile, html
from pathlib import Path, PurePosixPath

ROOT=Path(__file__).resolve().parents[1]

def safe_extract(zf, dest, max_files=5000, max_bytes=500*1024*1024):
    infos=zf.infolist()
    if len(infos)>max_files: raise ValueError('ZIP berisi terlalu banyak file')
    total=0
    for info in infos:
        p=PurePosixPath(info.filename)
        mode=(info.external_attr >> 16) & 0o170000
        if p.is_absolute() or '..' in p.parts or mode==stat.S_IFLNK: raise ValueError('ZIP berisi path atau symlink tidak aman')
        total+=info.file_size
        if total>max_bytes: raise ValueError('Ukuran ekstraksi ZIP terlalu besar')
        target=dest.joinpath(*p.parts)
        if info.is_dir(): target.mkdir(parents=True,exist_ok=True)
        else:
            target.parent.mkdir(parents=True,exist_ok=True)
            with zf.open(info) as src, open(target,'wb') as out: shutil.copyfileobj(src,out)

def write_web_project(project, cfg, icon):
    package=cfg['packageName']; java_dir=project/'app/src/main/java'/Path(*package.split('.')); java_dir.mkdir(parents=True,exist_ok=True)
    (project/'settings.gradle').write_text("pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\ndependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }\nrootProject.name = 'NexaWebBuild'\ninclude ':app'\n")
    (project/'build.gradle').write_text("plugins { id 'com.android.application' version '8.7.3' apply false }\n")
    (project/'gradle.properties').write_text('org.gradle.jvmargs=-Xmx2g -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\n')
    (project/'app').mkdir(exist_ok=True)
    (project/'app/build.gradle').write_text(f"""plugins {{ id 'com.android.application' }}

android {{
    namespace '{package}'
    compileSdk 35
    defaultConfig {{ applicationId '{package}'; minSdk {int(cfg.get('minAndroid',23))}; targetSdk 35; versionCode {int(cfg['versionCode'])}; versionName '{cfg['versionName']}' }}
}}
""")
    (project/'app/src/main/res/values').mkdir(parents=True,exist_ok=True)
    (project/'app/src/main/res/values/strings.xml').write_text(f'<resources><string name="app_name">{html.escape(cfg["appName"])}</string></resources>')
    orientation=cfg.get('orientation','unspecified')
    perms=set(cfg.get('permissions',[])); perms.add('INTERNET')
    permission_xml='\n'.join(f'<uses-permission android:name="android.permission.{p}" />' for p in sorted(perms) if re.fullmatch(r'[A-Z0-9_]+',p))
    (project/'app/src/main/AndroidManifest.xml').write_text(f'''<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.INTERNET" />{permission_xml}<application android:label="@string/app_name" android:icon="@drawable/nexa_icon" android:theme="@android:style/Theme.Material.Light.NoActionBar" android:usesCleartextTraffic="false"><activity android:name=".MainActivity" android:exported="true" android:screenOrientation="{orientation}"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity></application></manifest>''')
    (java_dir/'MainActivity.java').write_text(f'''package {package};
import android.app.Activity; import android.os.Bundle; import android.webkit.WebView; import android.webkit.WebViewClient;
public class MainActivity extends Activity {{ @Override public void onCreate(Bundle b) {{ super.onCreate(b); WebView w=new WebView(this); w.setWebViewClient(new WebViewClient()); w.getSettings().setJavaScriptEnabled(true); w.getSettings().setDomStorageEnabled(true); setContentView(w); w.loadUrl("{cfg['websiteUrl']}"); }} }}''')
    if icon and icon.exists():
        # Store the provided icon as an app resource; launcher density variants should be generated for production release.
        dst=project/'app/src/main/res/drawable-nodpi';dst.mkdir(parents=True,exist_ok=True); ext=icon.suffix.lower() if icon.suffix.lower() in ['.png','.webp'] else '.png'; shutil.copy2(icon,dst/('nexa_icon'+ext))

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--input',required=True);ap.add_argument('--workdir',required=True);ap.add_argument('--output',required=True);a=ap.parse_args()
    work=Path(a.workdir);cfg=json.loads(Path(a.input).read_text())['config'];project=work/'project'
    if cfg['sourceType']=='website': write_web_project(project,cfg,work/'icon' if (work/'icon').exists() else None)
    else:
        project.mkdir(parents=True,exist_ok=True)
        with zipfile.ZipFile(work/'source.zip') as zf: safe_extract(zf,project)
        # Apply metadata to a conventional Android app module manifest; fail clearly if no Android project is found.
        manifests=list(project.glob('**/src/main/AndroidManifest.xml'))
        if not manifests or not (list(project.glob('**/settings.gradle')) or list(project.glob('**/settings.gradle.kts'))): raise ValueError('ZIP bukan proyek Android Gradle yang dikenali.')
        manifest=manifests[0]; text=manifest.read_text(errors='replace')
        if 'android:label=' not in text: text=text.replace('<application','<application android:label="'+cfg['appName'].replace('&','&amp;')+'"',1)
        for p in cfg.get('permissions',[]):
            if re.fullmatch(r'[A-Z0-9_]+',p) and f'android.permission.{p}' not in text: text=text.replace('<application',f'<uses-permission android:name="android.permission.{p}" />\n<application',1)
        manifest.write_text(text)
        # Only simple Gradle applicationId/version declarations are adjusted automatically.
        for gradle in list(project.glob('**/build.gradle'))+list(project.glob('**/build.gradle.kts')):
            s=gradle.read_text(errors='replace')
            s=re.sub(r"applicationId\s*[= ]\s*['\"][^'\"]+['\"]",f"applicationId '{cfg['packageName']}'",s)
            s=re.sub(r"versionName\s*[= ]\s*['\"][^'\"]+['\"]",f"versionName '{cfg['versionName']}'",s)
            s=re.sub(r'versionCode\s*[= ]\s*\d+',f"versionCode {int(cfg['versionCode'])}",s)
            gradle.write_text(s)
    Path(a.output).mkdir(parents=True,exist_ok=True)
if __name__=='__main__': main()
