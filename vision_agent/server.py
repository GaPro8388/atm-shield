"""Loopback-only demo host. Run with python -m vision_agent.server."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import json
import mimetypes
from .agent import VisionAgent, MAX_BYTES

ROOT=Path(__file__).resolve().parents[1]
PORT=8765
HOST=f'127.0.0.1:{PORT}'
ORIGIN='http://'+HOST
ASSETS={'index.html','field.html','styles.css','field.css','ocr.css','icon.svg','manifest.webmanifest',
        'app.js','field-app.js','field-model.js','field-store.js','core.js','data.js','db.js',
        'ocr-ui.js','ocr-parser.js','authorization-layout.js','document-engine.js','vision-review.js','sw.js'}
AGENT=VisionAgent()

class Handler(BaseHTTPRequestHandler):
    timeout=180
    def log_message(self,*args):
        pass
    def reply(self,status,payload,content_type='application/json; charset=utf-8'):
        self.send_response(status)
        self.send_header('Content-Type',content_type)
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Length',str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
    def json(self,status,value):
        self.reply(status,json.dumps(value,ensure_ascii=False).encode('utf-8'))
    def host_ok(self):
        return self.headers.get('Host')==HOST
    def do_GET(self):
        if not self.host_ok():
            return self.json(403,{'error':'Host không được phép.'})
        path=urlsplit(self.path).path.lstrip('/') or 'field.html'
        if path=='api/vision/health':
            return self.json(200,{'mode':'local-demo','engine':'paddleocr','ready':'not-probed'})
        if path not in ASSETS and not (path.startswith(('icons/','vendor/ocr/')) and '..' not in path.split('/')):
            return self.json(404,{'error':'Không tìm thấy.'})
        file=(ROOT/path).resolve()
        if not file.is_relative_to(ROOT) or not file.is_file():
            return self.json(404,{'error':'Không tìm thấy.'})
        data=file.read_bytes()
        if path in {'field.html','index.html'}:
            data=data.replace(b'<head>',b'<head><meta name="shield-vision-local" content="1">',1)
        self.reply(200,data,mimetypes.guess_type(file.name)[0] or 'application/octet-stream')
    def do_POST(self):
        if (not self.host_ok() or self.headers.get('Origin')!=ORIGIN
                or self.headers.get('X-Shield-Vision')!='local-demo'):
            return self.json(403,{'error':'Chỉ cho phép giao diện cục bộ cùng nguồn.'})
        if urlsplit(self.path).path!='/api/vision/scan':
            return self.json(404,{'error':'Không tìm thấy.'})
        try:
            size=int(self.headers.get('Content-Length','0'))
        except ValueError:
            size=0
        if not 0<size<=MAX_BYTES or self.headers.get_content_type()!='image/png':
            return self.json(400,{'error':'Yêu cầu PNG không hợp lệ.'})
        try:
            data=self.rfile.read(size)
            if len(data)!=size or not data.startswith(b'\x89PNG\r\n\x1a\n'):
                return self.json(400,{'error':'Ảnh PNG không hợp lệ.'})
            self.json(200,AGENT.scan(data))
        except RuntimeError:
            self.json(503,{'error':'Agent chưa sẵn sàng hoặc đang bận.'})
        except Exception:
            # Do not expose OCR text, image bytes, filesystem or stack trace.
            self.json(422,{'error':'Không xử lý được ảnh. Kiểm tra mô hình cục bộ và thử ảnh giả lập khác.'})

if __name__=='__main__':
    print('ATM SHIELD Vision DEMO: '+ORIGIN+'/field.html (chỉ máy này, dữ liệu giả lập)')
    ThreadingHTTPServer(('127.0.0.1',PORT),Handler).serve_forever()
