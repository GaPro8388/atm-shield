"""Pixel-based separator proposals for a cropped synthetic/test authorization ROI.

Candidates are not validated group boundaries. No bank-specific values, exact
coordinates, machine IDs, or real images are stored. Header/footer text anchors
or operator confirmation must resolve ambiguous lines before recognition.
"""
import cv2
import numpy as np

def divider_candidates(gray):
    if not isinstance(gray, np.ndarray) or gray.ndim != 2 or gray.dtype != np.uint8:
        raise ValueError("Expected a grayscale uint8 crop")
    h, w = gray.shape
    if h < 100 or w < 100:
        return []
    edges = cv2.Canny(gray, 15, 45)
    lines = cv2.HoughLinesP(edges, 1, np.pi/1800,
        threshold=max(35, int(w*.057)),
        minLineLength=int(w*.40), maxLineGap=max(8, int(w*.026)))
    candidates = []
    if lines is None:
        return []
    for x1,y1,x2,y2 in lines[:,0]:
        dx = int(x2-x1)
        if abs(dx) < w*.40:
            continue
        slope = float(y2-y1)/dx
        if abs(slope) > .04:
            continue
        y = float(y1+slope*(w/2-x1))
        if 0 <= y < h:
            candidates.append((y,slope,abs(dx)))
    merged = []
    for y,slope,length in sorted(candidates):
        if merged and y-merged[-1][-1][0] <= max(5,h*.012):
            merged[-1].append((y,slope,length))
        else:
            merged.append([(y,slope,length)])
    return [
        {"y": round(sum(y*l for y,_,l in a)/sum(l for _,_,l in a),1),
         "slope": round(sum(s*l for _,s,l in a)/sum(l for _,_,l in a),5)}
        for a in merged
    ]
