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
        # Research hypothesis: tolerate modest camera roll in separator proposals.
        # This is a geometric search bound, not an acceptance threshold.
        if abs(slope) > np.tan(np.deg2rad(6.0)):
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


def rectify_roi(gray, corners, max_side=1600):
    """Rectify confirmed body corners (TL, TR, BR, BL); never infer fields."""
    if not isinstance(gray, np.ndarray) or gray.ndim != 2 or gray.dtype != np.uint8:
        raise ValueError("Expected grayscale uint8 image")
    pts = np.asarray(corners, dtype=np.float32)
    h, w = gray.shape
    if pts.shape != (4, 2) or not np.isfinite(pts).all():
        raise ValueError("Four finite corners required")
    if np.any(pts < 0) or np.any(pts[:,0] >= w) or np.any(pts[:,1] >= h):
        raise ValueError("Corners outside image")
    edges = np.roll(pts, -1, axis=0) - pts
    turns = edges[:,0]*np.roll(edges[:,1],-1)-edges[:,1]*np.roll(edges[:,0],-1)
    if np.any(turns <= 0) or cv2.contourArea(pts) < 10000:
        raise ValueError("Invalid or tiny convex ROI")
    lengths = np.linalg.norm(edges, axis=1)
    width, height = max(lengths[0], lengths[2]), max(lengths[1], lengths[3])
    if not isinstance(max_side, int) or not 100 <= max_side <= 2048:
        raise ValueError("Invalid output bound")
    scale = min(1., max_side/max(width,height))
    ow, oh = round(width*scale), round(height*scale)
    if min(ow,oh) < 100:
        raise ValueError("ROI too narrow")
    dst = np.float32([[0,0],[ow-1,0],[ow-1,oh-1],[0,oh-1]])
    matrix = cv2.getPerspectiveTransform(pts,dst)
    return cv2.warpPerspective(gray,matrix,(ow,oh),flags=cv2.INTER_LINEAR,
                               borderMode=cv2.BORDER_REPLICATE)


def crop_confirmed_fields(gray, fields):
    """Extract manually labeled numeric field ROIs, without guessing semantics.

    fields maps unique labels to integer (left, top, right, bottom) boxes
    in rectified body coordinates. Return original grayscale pixels, not
    thresholded glyphs, so the frozen recognizer can use its own preprocessing.
    Empty ink is not proof of an empty group; callers must verify that separately.
    """
    if not isinstance(gray, np.ndarray) or gray.ndim != 2 or gray.dtype != np.uint8:
        raise ValueError("Expected grayscale uint8 body")
    if not isinstance(fields, dict) or not fields:
        raise ValueError("Confirmed field boxes required")
    h, w = gray.shape
    result = {}
    boxes = []
    for name, box in fields.items():
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Field label required")
        if not isinstance(box, (tuple, list)) or len(box) != 4:
            raise ValueError("Expected four box coordinates")
        if any(type(v) is not int for v in box):
            raise ValueError("Expected integer coordinates")
        x0, y0, x1, y1 = box
        if not (0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h):
            raise ValueError("Field outside body or empty")
        if any(x0 < b[2] and x1 > b[0] and y0 < b[3] and y1 > b[1] for b in boxes):
            raise ValueError("Overlapping confirmed fields")
        boxes.append(box)
        result[name] = gray[y0:y1, x0:x1].copy()
    return result
