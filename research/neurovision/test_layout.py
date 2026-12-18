"""Only fictitious shapes and codes; never load operational photos in CI."""
import unittest
import cv2
import numpy as np
from layout import divider_candidates

class LayoutTest(unittest.TestCase):
    def test_uneven_six_groups_including_empty_rows(self):
        h,w=1000,1400
        image=np.full((h,w),236,np.uint8)
        ys=[40,160,300,420,550,690,815]
        for y in ys:
            cv2.line(image,(70,y),(1320,y+18),160,1)
        for i,y in enumerate(ys[:-1]):
            cv2.putText(image,'Group header',(100,y+34),cv2.FONT_HERSHEY_SIMPLEX,.7,20,1)
            cv2.putText(image,'Quantity     Amount',(110,y+63),cv2.FONT_HERSHEY_SIMPLEX,.7,20,1)
            if i%2==0:
                cv2.putText(image,'Code: 0001  0022',(110,y+93),cv2.FONT_HERSHEY_SIMPLEX,.7,20,1)
        cv2.putText(image,'Grand count and total',(110,875),cv2.FONT_HERSHEY_SIMPLEX,.9,20,1)
        actual=divider_candidates(image)
        self.assertEqual(len(actual),7)
        for candidate,y in zip(actual,ys):
            self.assertLess(abs(candidate['y']-(y+9)),4)
        print("PASS seven divider proposals for six uneven synthetic groups including blanks")

    def test_blank_is_not_a_document(self):
        self.assertEqual(divider_candidates(np.full((500,800),255,np.uint8)),[])

if __name__=='__main__':
    unittest.main()
