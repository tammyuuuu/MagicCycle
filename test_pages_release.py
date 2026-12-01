import json
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest

from verify_pages_release import canonical, verify_local, verify_remote


ROOT = Path(__file__).resolve().parent / 'docs'


class PagesReleaseTests(unittest.TestCase):
    @unittest.skipUnless(sys.platform == 'linux' and shutil.which('google-chrome'), 'requires Linux Chrome')
    def test_fund_ocr_on_linux_browser(self):
        # Drive the shipped Pages bundle under a project subpath. The browser gets
        # a new profile and a generated numeric image; all requests are loopback.
        result = []
        done = threading.Event()
        probe = r"""<meta charset="utf-8"><iframe id="app" src="/MagicCycle/"></iframe><script>
        app.onload=async()=>{
          try {
            const w=app.contentWindow,d=w.document;
            await w.XingxunLoader.navigate('plan');
            const c=d.createElement('canvas');c.width=520;c.height=120;
            const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,520,120);
            ctx.fillStyle='black';ctx.font='44px sans-serif';ctx.fillText('12345.67',30,74);
            const blob=await new Promise(ok=>c.toBlob(ok)), input=d.querySelector('#ledgerShots');
            const files=new w.DataTransfer();files.items.add(new w.File([blob],'sample.png',{type:'image/png'}));
            input.files=files.files;input.dispatchEvent(new w.Event('change'));
            const box=d.querySelector('#ledgerScan'),preview=box.querySelector('[data-preview]');
            if(!preview.disabled)throw Error('Premature preview');
            while(box.dataset.ocrState==='running')await new Promise(ok=>setTimeout(ok,100));
            if(box.dataset.ocrState!=='ready')throw Error(box.querySelector('[data-progress]').textContent);
            if(!box.querySelector('pre').textContent.replace(/\s/g,'').includes('12345.67')||preview.disabled)
              throw Error('Numeric screenshot did not complete');
            await fetch('/result',{method:'POST',body:'ok'});
          } catch(e){await fetch('/result',{method:'POST',body:String(e)});}
        };</script>"""

        class Handler(SimpleHTTPRequestHandler):
            def do_GET(self):
                if self.path == '/probe':
                    body = probe.encode()
                    self.send_response(200)
                    self.send_header('Content-Type', 'text/html; charset=utf-8')
                    self.end_headers()
                    self.wfile.write(body)
                elif self.path.startswith('/MagicCycle/'):
                    self.path = self.path.removeprefix('/MagicCycle')
                    super().do_GET()
                else:
                    self.send_error(404)

            def do_POST(self):
                if self.path != '/result':
                    return self.send_error(404)
                result.append(self.rfile.read(min(int(self.headers['Content-Length']), 4096)).decode())
                self.send_response(204)
                self.end_headers()
                done.set()

            def log_message(self, *args):
                pass

        with tempfile.TemporaryDirectory() as profile, ThreadingHTTPServer(
                ('127.0.0.1', 0), partial(Handler, directory=ROOT)) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            browser = subprocess.Popen([shutil.which('google-chrome'), '--headless', '--disable-gpu',
                '--no-first-run', '--disable-background-networking', '--user-data-dir='+profile,
                f'http://127.0.0.1:{server.server_port}/probe'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                self.assertTrue(done.wait(120), 'OCR never finished in Linux Chrome')
                self.assertEqual(result, ['ok'])
            finally:
                browser.terminate()
                browser.wait(timeout=15)
                server.shutdown()

    def fetch(self, name):
        return canonical(name, (ROOT / name).read_bytes())

    def test_complete_release_and_data(self):
        local, _ = verify_local(ROOT)
        remote, _ = verify_remote(ROOT, 'https://example.test/MagicCycle/', self.fetch)
        self.assertEqual(local, remote)

    def test_rejects_old_published_version(self):
        def fetch(name):
            content = self.fetch(name)
            if name == 'pwa-manifest.json':
                manifest = json.loads(content)
                manifest['version'] = 'old-release'
                return json.dumps(manifest).encode()
            return content
        with self.assertRaisesRegex(ValueError, 'Published release'):
            verify_remote(ROOT, '', fetch)

    def test_rejects_partial_asset_deployment(self):
        def fetch(name):
            return b'old HTML' if name == 'index.html' else self.fetch(name)
        with self.assertRaisesRegex(ValueError, 'hash mismatch: index.html'):
            verify_remote(ROOT, '', fetch)

    def test_rejects_outdated_market_snapshot(self):
        def fetch(name):
            if name == 'index.json':
                rows = json.loads(self.fetch(name))
                rows[0]['date'] = '2000-01-01'
                return json.dumps(rows).encode()
            return self.fetch(name)
        with self.assertRaisesRegex(ValueError, 'Published data differs: index.json'):
            verify_remote(ROOT, '', fetch)

    def test_rejects_old_service_worker(self):
        def fetch(name):
            return b'old worker' if name == 'sw.js' else self.fetch(name)
        with self.assertRaisesRegex(ValueError, 'service worker differs'):
            verify_remote(ROOT, '', fetch)


if __name__ == '__main__':
    unittest.main()
