"""Only fictitious shapes and codes; never load operational photos in CI."""
import unittest
import cv2
import numpy as np
from layout import divider_candidates, rectify_roi, crop_confirmed_fields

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

    def test_rectified_perspective_preserves_dividers(self):
        body=np.full((700,1000),240,np.uint8)
        ys=[45,130,230,335,445,555,625]
        for y in ys:
            cv2.line(body,(35,y),(965,y),70,2)
        for i,y in enumerate(ys[:-1]):
            cv2.putText(body,'Group',(50,y+25),cv2.FONT_HERSHEY_SIMPLEX,.6,60,1)
            if i%2==0:
                cv2.putText(body,'0011  222',(55,y+50),cv2.FONT_HERSHEY_SIMPLEX,.6,60,1)
        src=np.float32([[0,0],[999,0],[999,699],[0,699]])
        corners=np.float32([[120,70],[1100,140],[1040,850],[60,760]])
        photo=cv2.warpPerspective(body,cv2.getPerspectiveTransform(src,corners),(1200,950),borderValue=255)
        photo=cv2.GaussianBlur(photo,(3,3),.7)
        corrected=rectify_roi(photo,corners)
        actual=divider_candidates(corrected)
        self.assertEqual(len(actual),len(ys))
        for candidate,y in zip(actual,ys):
            self.assertLess(abs(candidate['y']/corrected.shape[0]-y/700),.012)

    def test_rectify_rejects_invalid_corners(self):
        image=np.full((500,800),255,np.uint8)
        for corners in ([[10,10],[700,400],[700,10],[10,400]],
                        [[-1,10],[700,10],[700,400],[10,400]],
                        [[10,10],[20,10],[20,20],[10,20]]):
            with self.subTest(corners=corners):
                with self.assertRaises(ValueError):
                    rectify_roi(image,corners)

    def test_low_light_gradient_and_variable_group_count(self):
        # Independent geometry fixture; no operational values.
        rng = np.random.default_rng(81273)
        h,w=760,1100
        ys=[55,180,345,510,680]
        image=np.full((h,w),220,np.uint8)
        for y in ys:
            cv2.line(image,(45,y),(1055,y),125,2)
        for i,y in enumerate(ys[:-1]):
            cv2.putText(image,'Group',(65,y+30),cv2.FONT_HERSHEY_SIMPLEX,.65,90,1)
            if i != 1:
                cv2.putText(image,'0007  111',(70,y+65),cv2.FONT_HERSHEY_SIMPLEX,.65,90,1)
        light=np.linspace(.43,.78,w)[None,:]
        image=np.clip(image.astype(float)*light+rng.normal(0,1.2,(h,w)),0,255).astype(np.uint8)
        image=cv2.GaussianBlur(image,(3,3),.65)
        actual=divider_candidates(image)
        self.assertEqual(len(actual),len(ys))
        for candidate,y in zip(actual,ys):
            self.assertLess(abs(candidate['y']-y),5)

    def test_confirmed_fields_preserve_pixels_and_blank(self):
        rng = np.random.default_rng(90217)
        body = rng.integers(0, 256, (120, 180), dtype=np.uint8)
        body[60:90, 10:50] = 255
        boxes = {"code": (0, 0, 40, 30), "amount": (40, 0, 100, 30),
                 "blank": (10, 60, 50, 90), "total": (100, 90, 180, 120)}
        crops = crop_confirmed_fields(body, boxes)
        self.assertEqual(set(crops), set(boxes))
        for name, (x0, y0, x1, y1) in boxes.items():
            np.testing.assert_array_equal(crops[name], body[y0:y1, x0:x1])
            self.assertFalse(np.shares_memory(crops[name], body))
        self.assertTrue(np.all(crops["blank"] == 255))

    def test_confirmed_fields_reject_invalid_boxes(self):
        body = np.full((120, 180), 255, np.uint8)
        for fields in ({}, {"a": (-1, 0, 10, 10)}, {"a": (0, 0, 181, 10)},
                       {"a": (0, 0, 0, 10)}, {"a": (0., 0, 10, 10)},
                       {"": (0, 0, 10, 10)},
                       {"a": (0, 0, 10, 10), "b": (9, 9, 20, 20)}):
            with self.subTest(fields=fields):
                with self.assertRaises(ValueError):
                    crop_confirmed_fields(body, fields)

if __name__=='__main__':
    unittest.main()
