#!/usr/bin/env python3
"""Regression tests for both supported APK input modes."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

SCRIPT = Path(__file__).with_name('build_project.py')

BASE_CONFIG = {
    'appName': 'NEXA Sample',
    'packageName': 'com.nexa.sample',
    'versionName': '1.2.3',
    'versionCode': '12',
    'minAndroid': '23',
    'orientation': 'portrait',
    'permissions': ['INTERNET', 'CAMERA', 'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'RECORD_AUDIO'],
}


def run_builder(work, source_type, website_url='https://example.com'):
    cfg = dict(BASE_CONFIG)
    cfg.update({'sourceType': source_type, 'websiteUrl': website_url})
    input_path = work / 'input.json'
    input_path.write_text(json.dumps({'config': cfg}), encoding='utf-8')
    output = work / 'dist'
    result = subprocess.run(
        [sys.executable, str(SCRIPT), '--input', str(input_path), '--workdir', str(work), '--output', str(output)],
        text=True, capture_output=True,
    )
    if result.returncode:
        raise AssertionError(result.stdout + result.stderr)
    return cfg, work / 'project', (work / 'project-root.txt').read_text().strip()


class BuildProjectTests(unittest.TestCase):
    def test_website_generates_installable_webview_project_files(self):
        with tempfile.TemporaryDirectory() as temp:
            work = Path(temp)
            cfg, project, root = run_builder(work, 'website')
            self.assertEqual(Path(root), project.resolve())
            gradle = (project / 'app/build.gradle').read_text()
            manifest = (project / 'app/src/main/AndroidManifest.xml').read_text()
            java = next((project / 'app/src/main/java').rglob('MainActivity.java')).read_text()
            self.assertIn("com.android.application' version '8.13.2", (project / 'build.gradle').read_text())
            self.assertIn('compileSdk 36', gradle)
            self.assertIn('targetSdk 36', gradle)
            self.assertIn("applicationId 'com.nexa.sample'", gradle)
            self.assertIn('android.permission.INTERNET', manifest)
            self.assertIn('android.permission.CAMERA', manifest)
            self.assertIn('android.permission.ACCESS_COARSE_LOCATION', manifest)
            self.assertIn('android.permission.ACCESS_FINE_LOCATION', manifest)
            self.assertIn('android.permission.ACCESS_FINE_LOCATION', manifest)
            self.assertIn('android.permission.ACCESS_COARSE_LOCATION', manifest)
            strings = (project / 'app/src/main/res/values/strings.xml').read_text()
            self.assertIn('formatted="false"', strings)
            self.assertIn('ALLOW_CAMERA = true', java)
            self.assertIn('ALLOW_MICROPHONE = true', java)
            self.assertIn('ALLOW_LOCATION = true', java)
            self.assertIn('WindowInsets.Type.systemBars()', java)
            self.assertIn('onShowFileChooser', java)
            self.assertIn('onPermissionRequest', java)
            self.assertIn('locationGranted = hasPermission', java)
            self.assertIn('webView.setDownloadListener', java)
            self.assertIn('onGeolocationPermissionsShowPrompt', java)
            self.assertIn('onBackPressed', java)
            self.assertIn('https://example.com', java)
            self.assertIn('firstHost.startsWith("www.")', java)
            self.assertTrue((project / 'app/src/main/res/drawable-nodpi/nexa_icon.png').is_file())

    def test_android_app_name_with_special_characters_is_written_as_literal(self):
        with tempfile.TemporaryDirectory() as temp:
            work = Path(temp)
            cfg = dict(BASE_CONFIG, appName="Nexa's 100% <Builder>", sourceType='website', websiteUrl='https://example.com')
            input_path = work / 'input.json'
            input_path.write_text(json.dumps({'config': cfg}), encoding='utf-8')
            result = subprocess.run([sys.executable, str(SCRIPT), '--input', str(input_path), '--workdir', str(work), '--output', str(work/'dist')], text=True, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            strings = (work / 'project/app/src/main/res/values/strings.xml').read_text()
            self.assertIn('formatted="false"', strings)
            self.assertIn("Nexa\\'s 100% &lt;Builder&gt;", strings)

    def test_unselected_runtime_permissions_are_disabled_in_webview(self):
        with tempfile.TemporaryDirectory() as temp:
            work = Path(temp)
            cfg = dict(BASE_CONFIG, sourceType='website', websiteUrl='https://example.com', permissions=['INTERNET'])
            input_path = work / 'input.json'
            input_path.write_text(json.dumps({'config': cfg}), encoding='utf-8')
            result = subprocess.run([sys.executable, str(SCRIPT), '--input', str(input_path), '--workdir', str(work), '--output', str(work/'dist')], text=True, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            manifest = (work / 'project/app/src/main/AndroidManifest.xml').read_text()
            java = next((work / 'project/app/src/main/java').rglob('MainActivity.java')).read_text()
            self.assertNotIn('android.permission.CAMERA', manifest)
            self.assertNotIn('android.permission.ACCESS_FINE_LOCATION', manifest)
            self.assertIn('ALLOW_CAMERA = false', java)
            self.assertIn('ALLOW_MICROPHONE = false', java)
            self.assertIn('ALLOW_LOCATION = false', java)

    def test_nested_zip_project_patches_package_versions_and_manifest(self):
        with tempfile.TemporaryDirectory() as temp:
            work = Path(temp)
            root = work / 'sample-wrapper'
            app = root / 'app'
            (app / 'src/main').mkdir(parents=True)
            (root / 'settings.gradle').write_text("rootProject.name = 'sample'\ninclude ':app'\n")
            (root / 'build.gradle').write_text("plugins { id 'com.android.application' version '8.7.3' apply false }\n")
            (app / 'build.gradle').write_text('''plugins { id 'com.android.application' }
android {
    namespace 'old.example'
    compileSdk 35
    defaultConfig {
        applicationId 'old.example'
        minSdk 21
        versionCode 1
        versionName '0.1'
    }
}
''')
            (app / 'src/main/AndroidManifest.xml').write_text('''<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:label="Old">
    <activity android:name=".MainActivity" android:exported="true">
      <intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>
    </activity>
  </application>
</manifest>''')
            (app / 'src/main/java').mkdir(parents=True)
            zip_path = work / 'source.zip'
            with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as zf:
                for file in root.rglob('*'):
                    if file.is_file(): zf.write(file, file.relative_to(work).as_posix())
            cfg = dict(BASE_CONFIG, sourceType='zip', websiteUrl='')
            input_path = work / 'input.json'
            input_path.write_text(json.dumps({'config': cfg}), encoding='utf-8')
            (work / 'project').mkdir()
            (work / 'source.zip').write_bytes(zip_path.read_bytes())
            result = subprocess.run([sys.executable, str(SCRIPT), '--input', str(input_path), '--workdir', str(work), '--output', str(work/'dist')], text=True, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            project_root = Path((work / 'project-root.txt').read_text().strip())
            self.assertEqual(project_root.name, 'sample-wrapper')
            gradle = (project_root / 'app/build.gradle').read_text()
            self.assertIn('namespace "com.nexa.sample"', gradle)
            self.assertIn('applicationId "com.nexa.sample"', gradle)
            self.assertIn('minSdk 23', gradle)
            self.assertIn('versionCode 12', gradle)
            self.assertIn("versionName \"1.2.3\"", gradle)
            manifest = (project_root / 'app/src/main/AndroidManifest.xml').read_text()
            self.assertIn('NEXA Sample', manifest)
            self.assertIn('android:screenOrientation="portrait"', manifest)
            self.assertIn('android.permission.CAMERA', manifest)
            self.assertIn('android.permission.ACCESS_COARSE_LOCATION', manifest)
            self.assertIn('android.permission.ACCESS_FINE_LOCATION', manifest)

    def test_kotlin_gradle_dsl_metadata(self):
        with tempfile.TemporaryDirectory() as temp:
            file = Path(temp) / 'build.gradle.kts'
            file.write_text('''plugins { id("com.android.application") }
android {
    namespace = "old.example"
    compileSdk = 35
    defaultConfig {
        applicationId = "old.example"
        minSdk = 21
        versionCode = 1
        versionName = "0.1"
    }
}
''')
            from build_project import patch_gradle_metadata
            patch_gradle_metadata(file, BASE_CONFIG)
            result = file.read_text()
            for expected in ['namespace = "com.nexa.sample"','applicationId = "com.nexa.sample"','minSdk = 23','versionCode = 12','versionName = "1.2.3"']:
                self.assertIn(expected, result)

    def test_zip_path_traversal_is_rejected(self):
        from build_project import safe_extract
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / 'bad.zip'
            dest = Path(temp) / 'out'
            with zipfile.ZipFile(archive, 'w') as zf:
                zf.writestr('../escape.txt', 'bad')
            with zipfile.ZipFile(archive) as zf:
                with self.assertRaisesRegex(ValueError, 'tidak aman'):
                    safe_extract(zf, dest)
            self.assertFalse((Path(temp) / 'escape.txt').exists())

    def test_zip_duplicate_path_is_rejected(self):
        from build_project import safe_extract
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / 'duplicate.zip'
            with zipfile.ZipFile(archive, 'w') as zf:
                zf.writestr('app/file.txt', 'one')
                zf.writestr('app/file.txt', 'two')
            with zipfile.ZipFile(archive) as zf:
                with self.assertRaisesRegex(ValueError, 'duplikat'):
                    safe_extract(zf, Path(temp) / 'out')


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).parent))
    unittest.main(verbosity=2)
