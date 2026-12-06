#!/usr/bin/env python3
"""Prepare a Website WebView project or safely patch a conventional Android Gradle ZIP."""
import argparse
import html
import json
import os
import re
import shutil
import stat
import zipfile
from pathlib import Path, PurePosixPath
import xml.etree.ElementTree as ET

ANDROID_NS = 'http://schemas.android.com/apk/res/android'
ET.register_namespace('android', ANDROID_NS)
SKIP_DIRS = {'.git', '.gradle', '.idea', 'build', 'node_modules', '.kotlin'}


def safe_extract(zf, dest, max_files=5000, max_bytes=500 * 1024 * 1024, max_ratio=300):
    """Extract ZIP entries without traversal, symlinks, duplicate names, or zip bombs."""
    infos = zf.infolist()
    if len(infos) > max_files:
        raise ValueError(f'ZIP berisi terlalu banyak file (maksimal {max_files}).')
    root = Path(dest).resolve()
    root.mkdir(parents=True, exist_ok=True)
    total = 0
    seen = set()
    for info in infos:
        raw_name = info.filename
        if not raw_name or '\\' in raw_name or '\x00' in raw_name:
            raise ValueError('ZIP berisi nama file yang tidak aman.')
        p = PurePosixPath(raw_name)
        mode = (info.external_attr >> 16) & 0o170000
        if p.is_absolute() or '..' in p.parts or (p.parts and re.match(r'^[A-Za-z]:', p.parts[0])) or mode == stat.S_IFLNK:
            raise ValueError('ZIP berisi path absolut, traversal, atau symlink yang tidak aman.')
        normalized = p.as_posix().rstrip('/')
        if not normalized:
            continue
        if normalized in seen:
            raise ValueError('ZIP berisi nama file duplikat.')
        seen.add(normalized)
        if info.file_size < 0 or info.compress_size < 0:
            raise ValueError('Informasi ukuran ZIP tidak valid.')
        if info.file_size > 0 and info.compress_size == 0:
            raise ValueError('ZIP berisi entri terkompresi yang tidak valid.')
        if info.compress_size and info.file_size / info.compress_size > max_ratio:
            raise ValueError('ZIP memiliki rasio kompresi terlalu tinggi dan ditolak demi keamanan.')
        total += info.file_size
        if total > max_bytes:
            raise ValueError(f'Ukuran ekstraksi ZIP melebihi batas {max_bytes // (1024 * 1024)} MB.')
        target = (root / Path(*p.parts)).resolve()
        if os.path.commonpath([str(root), str(target)]) != str(root):
            raise ValueError('ZIP mencoba menulis di luar folder proyek.')
        if info.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        actual = 0
        with zf.open(info, 'r') as src, open(target, 'xb') as out:
            while True:
                chunk = src.read(1024 * 1024)
                if not chunk:
                    break
                actual += len(chunk)
                if actual > max_bytes or actual > info.file_size:
                    raise ValueError('Isi ZIP melebihi ukuran yang dinyatakan.')
                out.write(chunk)
        if actual != info.file_size:
            raise ValueError('Ukuran file hasil ekstraksi ZIP tidak cocok.')


def write_launcher_icon(icon_path, app_module):
    from PIL import Image, ImageDraw, ImageOps
    dst = app_module / 'src/main/res/drawable-nodpi'
    dst.mkdir(parents=True, exist_ok=True)
    canvas = Image.new('RGBA', (512, 512), (8, 215, 101, 255))
    if icon_path and Path(icon_path).exists():
        with Image.open(icon_path) as src:
            src.load()
            image = ImageOps.contain(src.convert('RGBA'), (440, 440), method=Image.Resampling.LANCZOS)
        canvas.alpha_composite(image, ((512 - image.width) // 2, (512 - image.height) // 2))
    else:
        draw = ImageDraw.Draw(canvas)
        draw.rounded_rectangle((42, 42, 470, 470), radius=92, outline=(0, 0, 0, 255), width=20)
        draw.line((160, 350, 350, 160), fill=(255, 255, 255, 255), width=38)
        draw.line((290, 135, 380, 225), fill=(255, 255, 255, 255), width=38)
        draw.line((125, 385, 205, 305), fill=(255, 255, 255, 255), width=38)
    canvas.save(dst / 'nexa_icon.png', format='PNG', optimize=True)


def _java_activity(package, website_url, permissions):
    url = json.dumps(website_url, ensure_ascii=True)
    allow_camera = 'CAMERA' in permissions
    allow_microphone = 'RECORD_AUDIO' in permissions
    allow_location = bool({'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'} & set(permissions))
    return f'''package {package};

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.SafeBrowsingResponse;
import android.webkit.SslErrorHandler;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebBackForwardList;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.net.http.SslError;
import android.os.Environment;

public class MainActivity extends Activity {{
    private static final String START_URL = {url};
    private static final boolean ALLOW_CAMERA = {str(allow_camera).lower()};
    private static final boolean ALLOW_MICROPHONE = {str(allow_microphone).lower()};
    private static final boolean ALLOW_LOCATION = {str(allow_location).lower()};
    private static final int FILE_CHOOSER_REQUEST = 4101;
    private static final int WEB_PERMISSION_REQUEST = 4102;
    private static final int GEO_PERMISSION_REQUEST = 4103;

    private WebView webView;
    private ProgressBar progress;
    private TextView errorView;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingWebPermission;
    private String[] pendingWebResources;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;

    @Override protected void onCreate(Bundle state) {{
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        webView = new WebView(this);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        errorView = new TextView(this);
        errorView.setText("Koneksi gagal. Ketuk di sini untuk mencoba lagi.");
        errorView.setTextSize(16);
        errorView.setGravity(Gravity.CENTER);
        errorView.setPadding(dp(28), dp(24), dp(28), dp(24));
        errorView.setVisibility(View.GONE);
        errorView.setOnClickListener(v -> webView.reload());
        root.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(-1, dp(3), Gravity.TOP);
        root.addView(progress, progressParams);
        root.addView(errorView, new FrameLayout.LayoutParams(-1, -1));
        // Android 15/16 edge-to-edge: keep WebView content clear of status/navigation bars.
        if (Build.VERSION.SDK_INT >= 30) {{
            root.setOnApplyWindowInsetsListener((view, insets) -> {{
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            }});
        }}
        setContentView(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) settings.setSafeBrowsingEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false);
        webView.setWebViewClient(new SafeWebViewClient());
        webView.setWebChromeClient(new SafeChromeClient());
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, length) -> {{
            if (url != null && (url.startsWith("https://") || url.startsWith("mailto:"))) openExternal(url);
            else Toast.makeText(this, "Tautan unduhan tidak aman atau tidak didukung.", Toast.LENGTH_LONG).show();
        }});
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        if (state != null) {{
            WebBackForwardList restored = webView.restoreState(state);
            if (restored != null && restored.getSize() > 0) return;
        }}
        webView.loadUrl(START_URL);
    }}

    private int dp(int value) {{ return (int) (value * getResources().getDisplayMetrics().density + 0.5f); }}

    private boolean isSameSite(String target) {{
        try {{
            Uri start = Uri.parse(START_URL);
            Uri next = Uri.parse(target);
            if (!"https".equalsIgnoreCase(next.getScheme()) || start.getHost() == null || next.getHost() == null) return false;
            String firstHost = start.getHost().toLowerCase(java.util.Locale.ROOT);
            String nextHost = next.getHost().toLowerCase(java.util.Locale.ROOT);
            String firstRoot = firstHost.startsWith("www.") ? firstHost.substring(4) : firstHost;
            String nextRoot = nextHost.startsWith("www.") ? nextHost.substring(4) : nextHost;
            return firstRoot.equals(nextRoot);
        }} catch (Exception ignored) {{ return false; }}
    }}

    private void openExternal(String target) {{
        try {{ startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(target))); }}
        catch (ActivityNotFoundException | SecurityException e) {{
            Toast.makeText(this, "Tidak ada aplikasi untuk membuka tautan ini.", Toast.LENGTH_SHORT).show();
        }}
    }}

    private class SafeWebViewClient extends WebViewClient {{
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {{
            String target = request.getUrl().toString();
            if (isSameSite(target)) return false;
            if (target.startsWith("https://") || target.startsWith("mailto:") || target.startsWith("tel:")) {{
                openExternal(target);
            }}
            return true;
        }}
        @Override public boolean shouldOverrideUrlLoading(WebView view, String target) {{
            if (isSameSite(target)) return false;
            if (target.startsWith("https://") || target.startsWith("mailto:") || target.startsWith("tel:")) openExternal(target);
            return true;
        }}
        @Override public void onPageStarted(WebView view, String url, Bitmap icon) {{
            errorView.setVisibility(View.GONE);
            progress.setVisibility(View.VISIBLE);
            progress.setProgress(5);
        }}
        @Override public void onPageFinished(WebView view, String url) {{
            progress.setProgress(100);
            progress.setVisibility(View.GONE);
        }}
        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {{
            if (request.isForMainFrame()) {{
                progress.setVisibility(View.GONE);
                errorView.setText("Halaman tidak dapat dimuat. Periksa koneksi internet, lalu ketuk untuk mencoba lagi.");
                errorView.setVisibility(View.VISIBLE);
            }}
        }}
        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {{
            handler.cancel();
            progress.setVisibility(View.GONE);
            errorView.setText("Sertifikat keamanan website tidak valid. Demi keamanan, halaman diblokir.");
            errorView.setVisibility(View.VISIBLE);
        }}
    }}

    private class SafeChromeClient extends WebChromeClient {{
        @Override public void onProgressChanged(WebView view, int value) {{
            progress.setProgress(value);
            if (value >= 100) progress.setVisibility(View.GONE);
        }}
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {{
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {{
                Intent intent = params.createIntent();
                startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                return true;
            }} catch (ActivityNotFoundException | SecurityException e) {{
                fileCallback = null;
                Toast.makeText(MainActivity.this, "Pemilih file tidak tersedia.", Toast.LENGTH_SHORT).show();
                return false;
            }}
        }}
        @Override public void onPermissionRequest(PermissionRequest request) {{
            runOnUiThread(() -> requestWebPermissions(request));
        }}
        @Override public void onPermissionRequestCanceled(PermissionRequest request) {{
            if (pendingWebPermission == request) clearWebPermission();
        }}
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {{
            if (!ALLOW_LOCATION) {{ callback.invoke(origin, false, false); return; }}
            if (hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION) || hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)) {{
                callback.invoke(origin, true, false);
                return;
            }}
            pendingGeoOrigin = origin;
            pendingGeoCallback = callback;
            requestPermissions(new String[] {{Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION}}, GEO_PERMISSION_REQUEST);
        }}
    }}

    private boolean hasPermission(String permission) {{
        return Build.VERSION.SDK_INT < 23 || checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }}

    private void requestWebPermissions(PermissionRequest request) {{
        if (pendingWebPermission != null) pendingWebPermission.deny();
        java.util.ArrayList<String> needed = new java.util.ArrayList<>();
        java.util.ArrayList<String> resources = new java.util.ArrayList<>();
        for (String resource : request.getResources()) {{
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource) && ALLOW_CAMERA) {{
                resources.add(resource);
                if (!hasPermission(Manifest.permission.CAMERA)) needed.add(Manifest.permission.CAMERA);
            }} else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource) && ALLOW_MICROPHONE) {{
                resources.add(resource);
                if (!hasPermission(Manifest.permission.RECORD_AUDIO)) needed.add(Manifest.permission.RECORD_AUDIO);
            }}
        }}
        if (resources.isEmpty()) {{ request.deny(); return; }}
        if (needed.isEmpty()) {{ request.grant(resources.toArray(new String[0])); return; }}
        pendingWebPermission = request;
        pendingWebResources = resources.toArray(new String[0]);
        requestPermissions(needed.toArray(new String[0]), WEB_PERMISSION_REQUEST);
    }}

    private void clearWebPermission() {{ pendingWebPermission = null; pendingWebResources = null; }}

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {{
        super.onRequestPermissionsResult(requestCode, permissions, results);
        boolean granted = results.length > 0;
        for (int result : results) if (result != PackageManager.PERMISSION_GRANTED) granted = false;
        if (requestCode == WEB_PERMISSION_REQUEST) {{
            PermissionRequest request = pendingWebPermission;
            String[] resources = pendingWebResources;
            clearWebPermission();
            if (request != null) {{ if (granted && resources != null) request.grant(resources); else request.deny(); }}
        }} else if (requestCode == GEO_PERMISSION_REQUEST) {{
            GeolocationPermissions.Callback callback = pendingGeoCallback;
            String origin = pendingGeoOrigin;
            pendingGeoCallback = null; pendingGeoOrigin = null;
            boolean locationGranted = hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION) || hasPermission(Manifest.permission.ACCESS_FINE_LOCATION);
            if (callback != null && origin != null) callback.invoke(origin, locationGranted, false);
        }}
    }}

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {{
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && fileCallback != null) {{
            Uri[] result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            fileCallback.onReceiveValue(result);
            fileCallback = null;
        }}
    }}

    @Override protected void onSaveInstanceState(Bundle state) {{
        super.onSaveInstanceState(state);
        if (webView != null) webView.saveState(state);
    }}

    @Override public void onBackPressed() {{
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }}

    @Override protected void onDestroy() {{
        if (fileCallback != null) {{ fileCallback.onReceiveValue(null); fileCallback = null; }}
        if (pendingWebPermission != null) {{ pendingWebPermission.deny(); clearWebPermission(); }}
        if (webView != null) {{ webView.stopLoading(); webView.setWebChromeClient(null); webView.setWebViewClient(null); webView.destroy(); webView = null; }}
        super.onDestroy();
    }}
}}
'''


def write_web_project(project, cfg, icon):
    project.mkdir(parents=True, exist_ok=True)
    package = cfg['packageName']
    java_dir = project / 'app/src/main/java' / Path(*package.split('.'))
    java_dir.mkdir(parents=True, exist_ok=True)
    (project / 'settings.gradle').write_text(
        "pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\n"
        "dependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }\n"
        "rootProject.name = 'NexaWebBuild'\ninclude ':app'\n", encoding='utf-8')
    (project / 'build.gradle').write_text("plugins { id 'com.android.application' version '8.13.2' apply false }\n", encoding='utf-8')
    (project / 'gradle.properties').write_text(
        'org.gradle.jvmargs=-Xmx3g -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\n', encoding='utf-8')
    app_dir = project / 'app'
    app_dir.mkdir(exist_ok=True)
    (app_dir / 'build.gradle').write_text(f'''plugins {{ id 'com.android.application' }}

android {{
    namespace '{package}'
    compileSdk 36
    defaultConfig {{
        applicationId '{package}'
        minSdk {int(cfg.get('minAndroid', 23))}
        targetSdk 36
        versionCode {int(cfg['versionCode'])}
        versionName {json.dumps(cfg['versionName'])}
    }}
}}
''', encoding='utf-8')
    values = app_dir / 'src/main/res/values'
    values.mkdir(parents=True, exist_ok=True)
    # Android string resources have escaping rules beyond XML entities. Keep literal
    # percent signs and escape quotes/reserved leading markers so unusual app names
    # do not make aapt fail during resource compilation.
    android_name = str(cfg['appName']).replace('\\', '\\\\').replace("'", "\\'").replace('"', '\\"')
    if android_name.startswith(('@', '?')):
        android_name = '\\' + android_name
    xml_name = html.escape(android_name, quote=False)
    (values / 'strings.xml').write_text(
        '<resources><string name="app_name" formatted="false">' + xml_name + '</string></resources>', encoding='utf-8')
    orientation = cfg.get('orientation', 'unspecified')
    perms = set(cfg.get('permissions', []))
    perms.discard('INTERNET')
    if perms.intersection({'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'}):
        perms.update({'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'})
    permission_xml = '\n'.join(
        f'<uses-permission android:name="android.permission.{p}" />'
        for p in sorted(perms) if re.fullmatch(r'[A-Z0-9_]+', p))
    manifest = f'''<manifest xmlns:android="{ANDROID_NS}">
    <uses-permission android:name="android.permission.INTERNET" />
    {permission_xml}
    <application android:label="@string/app_name" android:icon="@drawable/nexa_icon"
        android:theme="@android:style/Theme.Material.Light.NoActionBar"
        android:usesCleartextTraffic="false" android:allowBackup="false">
        <activity android:name=".MainActivity" android:exported="true"
            android:screenOrientation="{orientation}" android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>'''
    manifest_path = app_dir / 'src/main/AndroidManifest.xml'
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(manifest, encoding='utf-8')
    (java_dir / 'MainActivity.java').write_text(_java_activity(package, cfg['websiteUrl'], perms), encoding='utf-8')
    write_launcher_icon(icon, app_dir)


def _iter_files(root):
    for base, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for name in files:
            yield Path(base) / name


def _find_block(text, name, start=0):
    match = re.search(r'\b' + re.escape(name) + r'\s*\{', text[start:])
    if not match:
        return None
    brace_open = start + match.end() - 1
    depth = 0
    quote = None
    triple = False
    line_comment = False
    block_comment = False
    i = brace_open
    while i < len(text):
        ch = text[i]
        nxt = text[i + 1] if i + 1 < len(text) else ''
        if line_comment:
            if ch == '\n': line_comment = False
        elif block_comment:
            if ch == '*' and nxt == '/': block_comment = False; i += 1
        elif quote:
            if triple:
                if text[i:i+3] == quote * 3: quote = None; triple = False; i += 2
            elif ch == '\\': i += 1
            elif ch == quote: quote = None
        elif ch == '/' and nxt == '/': line_comment = True; i += 1
        elif ch == '/' and nxt == '*': block_comment = True; i += 1
        elif ch in ('"', "'"):
            if text[i:i+3] == ch * 3: quote = ch; triple = True; i += 2
            else: quote = ch
        elif ch == '{': depth += 1
        elif ch == '}':
            depth -= 1
            if depth == 0: return brace_open, i
        i += 1
    return None


def _set_gradle_field(block_text, field_names, value, kotlin=False, quoted=False):
    names = '|'.join(re.escape(n) for n in field_names)
    pattern = re.compile(r'(?m)^(\s*)(?:' + names + r')\s*(?:=\s*)?[^\r\n;]+')
    replacement_value = json.dumps(value) if quoted else str(value)
    replacement_name = field_names[0] + (' = ' if kotlin else ' ')
    replacement = lambda m: m.group(1) + replacement_name + replacement_value
    if pattern.search(block_text):
        return pattern.sub(replacement, block_text, count=1), True
    indent = '        ' if kotlin else '        '
    line = f'{indent}{field_names[0]}' + (' = ' if kotlin else ' ') + replacement_value + '\n'
    opening = block_text.find('{')
    if opening < 0:
        raise ValueError('Blok konfigurasi Gradle tidak valid.')
    return block_text[:opening+1] + '\n' + line + block_text[opening+1:], False


def patch_gradle_metadata(gradle_path, cfg):
    text = gradle_path.read_text(encoding='utf-8', errors='replace')
    kotlin = gradle_path.name.endswith('.kts')
    android_block = _find_block(text, 'android')
    if not android_block:
        raise ValueError(f'Blok android {{}} tidak ditemukan pada {gradle_path.name}. Proyek ini memerlukan konfigurasi Gradle manual.')
    a, b = android_block
    android_text = text[a:b+1]
    android_text, _ = _set_gradle_field(android_text, ['namespace'], cfg['packageName'], kotlin=kotlin, quoted=True)
    default_block = _find_block(android_text, 'defaultConfig')
    if not default_block:
        raise ValueError(f'Blok defaultConfig {{}} tidak ditemukan pada {gradle_path.name}. Proyek ini memerlukan konfigurasi Gradle manual.')
    d1, d2 = default_block
    default_text = android_text[d1:d2+1]
    default_text, _ = _set_gradle_field(default_text, ['applicationId'], cfg['packageName'], kotlin=kotlin, quoted=True)
    default_text, _ = _set_gradle_field(default_text, ['versionName'], cfg['versionName'], kotlin=kotlin, quoted=True)
    default_text, _ = _set_gradle_field(default_text, ['versionCode'], int(cfg['versionCode']), kotlin=kotlin)
    default_text, _ = _set_gradle_field(default_text, ['minSdk', 'minSdkVersion'], int(cfg.get('minAndroid', 23)), kotlin=kotlin)
    android_text = android_text[:d1] + default_text + android_text[d2+1:]
    text = text[:a] + android_text + text[b+1:]
    gradle_path.write_text(text, encoding='utf-8')


def find_android_project(project):
    files = list(_iter_files(project))
    settings = [p for p in files if p.name in ('settings.gradle', 'settings.gradle.kts')]
    if not settings:
        raise ValueError('ZIP bukan proyek Android Gradle: settings.gradle atau settings.gradle.kts tidak ditemukan.')
    settings.sort(key=lambda p: (len(p.relative_to(project).parts), p.as_posix()))
    project_root = settings[0].parent
    manifests = [p for p in _iter_files(project_root) if p.name == 'AndroidManifest.xml' and p.parent.name == 'main' and p.parent.parent.name == 'src']
    if not manifests:
        raise ValueError('AndroidManifest.xml pada folder src/main tidak ditemukan.')
    ranked = []
    for manifest in manifests:
        module = manifest.parent.parent.parent
        gradle = next((p for p in (module / 'build.gradle', module / 'build.gradle.kts') if p.is_file()), None)
        if not gradle:
            continue
        content = gradle.read_text(encoding='utf-8', errors='replace')
        score = 0
        if 'com.android.application' in content or 'android.application' in content: score += 4
        if re.search(r'<action[^>]+android\.intent\.action\.MAIN', manifest.read_text(encoding='utf-8', errors='replace')): score += 2
        if 'applicationId' in content: score += 1
        ranked.append((score, manifest, module, gradle))
    if not ranked:
        raise ValueError('Modul aplikasi Android tidak ditemukan. Pastikan ZIP berisi modul app dengan build.gradle atau build.gradle.kts.')
    ranked.sort(key=lambda item: (-item[0], len(item[1].parts)))
    _, manifest, module, gradle = ranked[0]
    if not (module / 'src/main').is_dir():
        raise ValueError('Struktur modul aplikasi Android tidak lengkap.')
    return project_root, manifest, module, gradle


def patch_manifest(manifest_path, cfg, icon_path, module):
    try:
        tree = ET.parse(manifest_path)
    except ET.ParseError as exc:
        raise ValueError(f'AndroidManifest.xml tidak valid: {exc}') from exc
    root = tree.getroot()
    if root.tag != 'manifest':
        raise ValueError('Root AndroidManifest.xml tidak valid.')
    app = root.find('application')
    if app is None:
        raise ValueError('Elemen application tidak ditemukan pada manifest.')
    app.set(f'{{{ANDROID_NS}}}label', cfg['appName'])
    if icon_path and Path(icon_path).exists():
        write_launcher_icon(icon_path, module)
        app.set(f'{{{ANDROID_NS}}}icon', '@drawable/nexa_icon')
        app.set(f'{{{ANDROID_NS}}}roundIcon', '@drawable/nexa_icon')
    orientation = cfg.get('orientation', 'unspecified')
    launcher = None
    for activity in list(app):
        if activity.tag not in ('activity', 'activity-alias'):
            continue
        has_main = any(
            child.tag == 'intent-filter' and
            any(x.attrib.get(f'{{{ANDROID_NS}}}name') == 'android.intent.action.MAIN' for x in list(child)) and
            any(x.attrib.get(f'{{{ANDROID_NS}}}name') == 'android.intent.category.LAUNCHER' for x in list(child))
            for child in list(activity)
        )
        if has_main:
            launcher = activity
            break
    if launcher is None:
        launcher = next((x for x in list(app) if x.tag == 'activity'), None)
    if launcher is not None:
        launcher.set(f'{{{ANDROID_NS}}}screenOrientation', orientation)
    existing = {x.attrib.get(f'{{{ANDROID_NS}}}name') for x in list(root) if x.tag == 'uses-permission'}
    permissions = set(cfg.get('permissions', []))
    permissions.add('INTERNET') if cfg.get('sourceType') == 'website' else None
    if permissions.intersection({'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'}):
        permissions.update({'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'})
    for permission in sorted(permissions):
        if not re.fullmatch(r'[A-Z0-9_]+', permission):
            continue
        name = f'android.permission.{permission}'
        if name in existing:
            continue
        element = ET.Element('uses-permission', {f'{{{ANDROID_NS}}}name': name})
        root.insert(list(root).index(app), element)
    tree.write(manifest_path, encoding='utf-8', xml_declaration=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--input', required=True)
    parser.add_argument('--workdir', required=True)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    work = Path(args.workdir)
    data = json.loads(Path(args.input).read_text(encoding='utf-8'))
    cfg = data['config']
    project = work / 'project'
    icon = work / 'icon' if (work / 'icon').exists() else None
    if cfg['sourceType'] == 'website':
        write_web_project(project, cfg, icon)
        project_root = project
    elif cfg['sourceType'] == 'zip':
        project.mkdir(parents=True, exist_ok=True)
        source = work / 'source.zip'
        if not source.is_file() or not zipfile.is_zipfile(source):
            raise ValueError('File sumber bukan ZIP yang valid.')
        with zipfile.ZipFile(source) as zf:
            safe_extract(zf, project)
        project_root, manifest, module, gradle = find_android_project(project)
        patch_manifest(manifest, cfg, icon, module)
        patch_gradle_metadata(gradle, cfg)
    else:
        raise ValueError('Jenis sumber build tidak dikenal.')
    Path(args.output).mkdir(parents=True, exist_ok=True)
    (work / 'project-root.txt').write_text(str(project_root.resolve()), encoding='utf-8')


if __name__ == '__main__':
    main()
