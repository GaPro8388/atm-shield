import unittest
from unittest.mock import patch
from .agent import reflow, VisionAgent

class AgentTests(unittest.TestCase):
    def test_physical_rows(self):
        self.assertEqual(reflow(['0012','ATM:','903','Tổng'],[[100,10,130,22],[10,10,60,22],[160,11,190,23],[10,40,60,52]]),'ATM: 0012 903\nTổng')
    def test_blank(self):
        self.assertEqual(reflow([],[]),'')
    def test_two_passes_with_mocked_image_and_model(self):
        class Model:
            def predict(self,view):
                return [{'rec_texts':['ATM:','0012'],'rec_boxes':[[0,0,40,12],[100,0,130,12]]}]
        with patch('vision_agent.agent.decode_image',return_value='synthetic'),patch('vision_agent.agent.prepare_views',return_value=['a','b']),patch.dict('os.environ',{'SHIELD_VISION_MODEL':''}):
            data=VisionAgent(Model()).scan(b'fake')
        self.assertEqual(data['readings'],['ATM: 0012','ATM: 0012'])
        self.assertIsNone(data['vision'])
    def test_optional_vision_failure_is_not_ocr_failure(self):
        class Model:
            def predict(self,view):
                return [{'rec_texts':[],'rec_boxes':[]}]
        def fail(*args):
            raise RuntimeError()
        with patch('vision_agent.agent.decode_image',return_value='synthetic'),patch('vision_agent.agent.prepare_views',return_value=['a','b']):
            result=VisionAgent(Model(),fail).scan(b'fake')
        self.assertEqual(result['visionStatus'],'unavailable')
        self.assertEqual(result['readings'],['',''])

    def test_server_rejects_cross_origin_and_private_files(self):
        import http.client
        import threading
        from http.server import ThreadingHTTPServer
        from . import server
        host=ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        thread=threading.Thread(target=host.serve_forever,daemon=True)
        thread.start()
        conn=http.client.HTTPConnection('127.0.0.1',host.server_port,timeout=5)
        headers={'Host':server.HOST}
        try:
            conn.request('GET','/vision_agent/agent.py',headers=headers)
            res=conn.getresponse();self.assertEqual(res.status,404);res.read()
            conn.request('POST','/api/vision/scan',body=b'fake',headers={**headers,'Origin':'https://example.invalid','X-Shield-Vision':'local-demo','Content-Type':'image/png'})
            res=conn.getresponse();self.assertEqual(res.status,403);res.read()
            with patch.object(server.AGENT,'scan',return_value={'engine':'paddleocr','readings':['x','x']}):
                conn.request('POST','/api/vision/scan',body=b'\x89PNG\r\n\x1a\nfixture',headers={**headers,'Origin':server.ORIGIN,'X-Shield-Vision':'local-demo','Content-Type':'image/png'})
                res=conn.getresponse();self.assertEqual(res.status,200);res.read()
        finally:
            conn.close();host.shutdown();host.server_close()

if __name__=='__main__':
    unittest.main()
