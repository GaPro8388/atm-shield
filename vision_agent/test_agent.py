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

if __name__=='__main__':
    unittest.main()
