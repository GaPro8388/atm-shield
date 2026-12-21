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

def propose_rows_normalized(gray):
    """Single hypothesis: local background normalization before unchanged detector."""
    if gray.ndim != 2 or gray.dtype != np.uint8:
        raise ValueError("Expected grayscale uint8")
    h, w = gray.shape
    if min(h,w)<100 or max(h,w)>2048:
        raise ValueError("Unsupported ROI dimensions")
    # Closing estimates the light paper background without using field labels.
    k = max(31, (min(h,w)//12)|1)
    background = cv2.morphologyEx(gray, cv2.MORPH_CLOSE,
                                  cv2.getStructuringElement(cv2.MORPH_RECT,(k,k)))
    normalized = cv2.divide(gray, np.maximum(background,1), scale=255)
    return propose_rows(normalized)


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


def strict_metrics(boxes, expected):
    """Numeric-target diagnostic; unmatched proposals may include headings."""
    def overlap(a,b):
        return max(0,min(a[2],b[2])-max(a[0],b[0])) * max(0,min(a[3],b[3])-max(a[1],b[1]))
    links=[[i for i,t in enumerate(expected) if overlap(p,t)>0] for p in boxes]
    candidates=[[] for _ in expected]
    for j,ids in enumerate(links):
        if len(ids)==1:
            i=ids[0]
            t=expected[i]
            if overlap(boxes[j],t)==(t[2]-t[0])*(t[3]-t[1]):
                candidates[i].append(j)
    touches=[sum(i in ids for ids in links) for i in range(len(expected))]
    return dict(exact_unique=sum(len(c)==1 and touches[i]==1 for i,c in enumerate(candidates)),
                targets=len(expected), merged=sum(len(ids)>1 for ids in links),
                unmatched=sum(not ids for ids in links),
                duplicate_targets=sum(n>1 for n in touches))

def check_strict_metrics():
    t=[(0,0,10,10),(20,0,30,10)]
    assert strict_metrics([(0,0,5,10)],t)["exact_unique"]==0
    assert strict_metrics([(0,0,30,10)],t)["merged"]==1
    assert strict_metrics(t,t)["exact_unique"]==2
    assert strict_metrics([t[0],t[0]],t)["duplicate_targets"]==1
    assert strict_metrics([t[0],(0,0,5,10)],t)["exact_unique"]==0
    assert strict_metrics([t[0],(0,0,5,10)],t)["duplicate_targets"]==1

if __name__=="__main__":
    check_strict_metrics()
    from benchmark_document import document
    from pathlib import Path
    fonts=sorted(Path("/usr/share/fonts/truetype/liberation2").glob("*Sans*.ttf"))
    if not fonts:
        raise RuntimeError("Independent font unavailable")
    for seed,counts in ((951101,(2,0,3,1,0,4)),(951103,(0,4,1,2,3))):
        gray,boxes,expected,_,_=document(seed,counts,fonts[seed%len(fonts)])
        for name,img in (("clean",gray),("blur",cv2.GaussianBlur(gray,(5,5),1.2)),
                         ("dim",np.uint8(gray.astype(np.float32)*.55)),
                         ("uneven_light",np.uint8(gray.astype(np.float32)*
                            np.linspace(.38,1.0,gray.shape[1],dtype=np.float32)[None,:]))):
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
                  "/",len(targets),"proposals",len(proposals),
                  "strict",strict_metrics(proposals,targets),flush=True)
            normalized = propose_rows_normalized(img)
            print(seed,name,"background_normalized","proposals",len(normalized),
                  "strict",strict_metrics(normalized,targets),flush=True)
    print("Diagnostic only; no semantic assignment, blank verification or acceptance.")
