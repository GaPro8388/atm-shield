"""Experimental pixel-only numeric row proposals; never verified fields."""
import cv2
import numpy as np

def propose_rows(gray):
    if gray.ndim != 2 or gray.dtype != np.uint8:
        raise ValueError("Expected grayscale uint8")
    h,w=gray.shape
    if min(h,w)<100 or max(h,w)>2048:
        raise ValueError("Unsupported ROI dimensions")
    mask=cv2.adaptiveThreshold(gray,255,cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                               cv2.THRESH_BINARY_INV,31,9)
    rules=cv2.morphologyEx(mask,cv2.MORPH_OPEN,
                           np.ones((1,max(25,w//5)),np.uint8))
    ink=cv2.bitwise_and(mask,cv2.bitwise_not(rules))
    # Join nearby glyphs horizontally, not vertically.
    joined=cv2.dilate(ink,np.ones((3,max(3,w//100)),np.uint8))
    n,_,stats,_=cv2.connectedComponentsWithStats(joined)
    boxes=[]
    for x,y,bw,bh,area in stats[1:]:
        if bh<5 or bw<3 or area<12:
            continue
        boxes.append((max(0,int(x)-2),max(0,int(y)-2),
                      min(w,int(x+bw)+2),min(h,int(y+bh)+2)))
    return sorted(boxes,key=lambda b:(b[1],b[0]))

def coverage(boxes, expected):
    """Diagnostic only: one proposal must cover each nonblank oracle field's ink.
    Oracle boxes are evaluation inputs only, never detector inputs.
    """
    hits=0
    for x0,y0,x1,y1 in expected:
        if any(max(0,min(x1,b[2])-max(x0,b[0]))*
               max(0,min(y1,b[3])-max(y0,b[1])) >= .5*(x1-x0)*(y1-y0)
               for b in boxes):
            hits+=1
    return hits

if __name__=="__main__":
    from benchmark_document import document
    from pathlib import Path
    fonts=sorted(Path("/usr/share/fonts/truetype/liberation2").glob("*Sans*.ttf"))
    if not fonts:
        raise RuntimeError("Independent font unavailable")
    for seed,counts in ((951101,(2,0,3,1,0,4)),(951103,(0,4,1,2,3))):
        gray,boxes,expected,_,_=document(seed,counts,fonts[seed%len(fonts)])
        for name,img in (("clean",gray),("blur",cv2.GaussianBlur(gray,(5,5),1.2)),
                         ("dim",np.uint8(gray.astype(np.float32)*.55))):
            proposals=propose_rows(img)
            targets=[]
            for key,(x0,y0,x1,y1) in boxes.items():
                if not expected[key]:
                    continue
                yy,xx=np.where(gray[y0:y1,x0:x1]<100)
                if len(xx):
                    targets.append((x0+int(xx.min()),y0+int(yy.min()),
                                    x0+int(xx.max())+1,y0+int(yy.max())+1))
            print(seed,name,"ink_coverage",coverage(proposals,targets),
                  "/",len(targets),"proposals",len(proposals),flush=True)
    print("Diagnostic only; no semantic assignment, blank verification or acceptance.")
