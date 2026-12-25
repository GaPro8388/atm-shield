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


def propose_rows_directional(gray, dividers):
    """Diagnostic: remove long ink runs along observed separator slopes.
    Work on a temporary binary mask; original grayscale remains untouched.
    """
    h, w = gray.shape
    mask = cv2.adaptiveThreshold(gray,255,cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                                 cv2.THRESH_BINARY_INV,31,9)
    length = max(25, w//5) | 1
    rules = np.zeros_like(mask)
    for slope in sorted({round(d["slope"], 2) for d in dividers}):
        rise = int(round(slope*(length-1)/2))
        half = abs(rise)
        kernel = np.zeros((2*half+1,length),np.uint8)
        cv2.line(kernel,(0,half-rise),(length-1,half+rise),1,1)
        rules |= cv2.morphologyEx(mask,cv2.MORPH_OPEN,kernel)
    ink = cv2.bitwise_and(mask,cv2.bitwise_not(rules))
    joined = cv2.dilate(ink,np.ones((3,max(3,w//100)),np.uint8))
    _,_,stats,_ = cv2.connectedComponentsWithStats(joined)
    return sorted([(max(0,int(x)-2),max(0,int(y)-2),
                    min(w,int(x+bw)+2),min(h,int(y+bh)+2))
                   for x,y,bw,bh,area in stats[1:]
                   if bh>=5 and bw>=3 and area>=12],key=lambda b:(b[1],b[0]))


def propose_rows_local_rules(gray, dividers):
    """Candidate: remove long runs only near observed divider geometry."""
    h, w = gray.shape
    mask = cv2.adaptiveThreshold(gray,255,cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                                 cv2.THRESH_BINARY_INV,31,9)
    rules = np.zeros_like(mask)
    length = max(25, w//5) | 1
    xs = np.arange(w)
    ys = np.arange(h)[:,None]
    for d in dividers:
        slope = d["slope"]
        rise = int(round(slope*(length-1)/2))
        half = abs(rise)
        kernel = np.zeros((2*half+1,length),np.uint8)
        cv2.line(kernel,(0,half-rise),(length-1,half+rise),1,1)
        opened = cv2.morphologyEx(mask,cv2.MORPH_OPEN,kernel)
        center = d["y"] + slope*(xs-w/2)
        corridor = np.abs(ys-center) <= 3
        rules |= np.where(corridor,opened,0).astype(np.uint8)
    ink = cv2.bitwise_and(mask,cv2.bitwise_not(rules))
    joined = cv2.dilate(ink,np.ones((3,max(3,w//100)),np.uint8))
    _,_,stats,_ = cv2.connectedComponentsWithStats(joined)
    return sorted([(max(0,int(x)-2),max(0,int(y)-2),
                    min(w,int(x+bw)+2),min(h,int(y+bh)+2))
                   for x,y,bw,bh,area in stats[1:]
                   if bh>=5 and bw>=3 and area>=12],key=lambda b:(b[1],b[0]))


def propose_group_bands(gray, directional=False, local_rules=False):
    """Assign whole proposals to pixel-derived bands; reject ambiguous crossings.

    Band indices are geometric candidates, not verified group identities.
    No expected count, field labels or numeric values enter this detector.
    """
    from layout import divider_candidates
    dividers = divider_candidates(gray)
    boxes = (propose_rows_local_rules(gray, dividers) if local_rules and dividers
             else propose_rows_directional(gray, dividers) if directional and dividers
             else propose_rows(gray))
    assigned, ambiguous = [], []
    for box in boxes:
        x0, y0, x1, y1 = box
        offsets = [(d["y"] + d["slope"] * (x - gray.shape[1]/2))
                   for d in dividers for x in (x0, x1)]
        if any(min(a,b) < y1 and max(a,b) >= y0
               for a,b in zip(offsets[::2], offsets[1::2])):
            ambiguous.append(box)
            continue
        band = sum(d["y"] + d["slope"]*((x0+x1)/2-gray.shape[1]/2)
                   < y0 for d in dividers)
        assigned.append((band, box))
    return dividers, assigned, ambiguous


def propose_group_bands_deskewed(gray):
    """Research candidate: estimate roll from separators, retain affine mapping.

    All returned boxes are in the corrected image coordinates. No oracle
    angle or field labels enter this function. Uncertain roll is not corrected.
    """
    from layout import divider_candidates
    dividers = divider_candidates(gray)
    h, w = gray.shape
    matrix = np.eye(2, 3, dtype=np.float64)
    angles = np.degrees(np.arctan([d["slope"] for d in dividers]))
    angle = float(np.median(angles)) if len(angles) >= 3 else 0.
    if (len(angles) >= 3 and abs(angle) >= .15
            and np.median(np.abs(angles-angle)) <= .5):
        matrix = cv2.getRotationMatrix2D((w/2, h/2), angle, 1.)
        # Expand canvas so correction cannot silently crop edge fields.
        corners = np.array([[0,0,1],[w,0,1],[w,h,1],[0,h,1]])
        mapped = corners @ matrix.T
        lo = np.floor(mapped.min(axis=0))
        hi = np.ceil(mapped.max(axis=0))
        ow, oh = (hi-lo).astype(int)
        if max(ow, oh) <= 2048:
            matrix[:,2] -= lo
            gray = cv2.warpAffine(gray, matrix, (int(ow),int(oh)),
                                  borderValue=255)
        else:
            matrix = np.eye(2, 3, dtype=np.float64)
    return gray, matrix, propose_group_bands(gray)


def band_metrics(dividers, assigned, targets, expected_bands):
    """Oracle group labels used only for evaluation, never for assignment."""
    correct = 0
    for target, expected_band in zip(targets, expected_bands):
        x0,y0,x1,y1 = target
        hits = [(band,b) for band,b in assigned
                if min(x1,b[2])>max(x0,b[0]) and min(y1,b[3])>max(y0,b[1])]
        if len(hits)==1:
            band,b=hits[0]
            correct += int(band==expected_band and b[0]<=x0 and b[1]<=y0
                           and b[2]>=x1 and b[3]>=y1)
    return dict(correct_band_fields=correct, targets=len(targets),
                divider_candidates=len(dividers))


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
            expected_bands=[]
            for key,(x0,y0,x1,y1) in boxes.items():
                if not expected[key]:
                    continue
                yy,xx=np.where(gray[y0:y1,x0:x1]<100)
                if len(xx):
                    expected_bands.append(len(counts)+1 if key.startswith('grand_') else int(key.split(':')[0])+1)
                    targets.append((x0+int(xx.min()),y0+int(yy.min()),
                                    x0+int(xx.max())+1,y0+int(yy.max())+1))
            print(seed,name,"ink_coverage",coverage(proposals,targets),
                  "/",len(targets),"proposals",len(proposals),
                  "strict",strict_metrics(proposals,targets),flush=True)
            normalized = propose_rows_normalized(img)
            print(seed,name,"background_normalized","proposals",len(normalized),
                  "strict",strict_metrics(normalized,targets),flush=True)
            dividers, assigned, ambiguous = propose_group_bands(img)
            print(seed,name,"group_bands",band_metrics(dividers,assigned,targets,expected_bands),
                  "expected_dividers",len(counts)+1,"ambiguous",len(ambiguous),flush=True)
    # Separate diagnostic: rotate both pixels and evaluation labels. The detector
    # receives pixels only; the transform is never supplied to it.
    for seed,counts in ((951211,(0,2,1,0,3,4)),(951223,(1,0,4,2,3))):
        gray,boxes,expected,_,_=document(seed,counts,fonts[seed%len(fonts)])
        h,w=gray.shape
        for angle in (-3.,-1.5,1.5,3.):
            matrix=cv2.getRotationMatrix2D((w/2,h/2),angle,1.)
            img=cv2.warpAffine(gray,matrix,(w,h),borderValue=255)
            targets,labels=[],[]
            for key,(x0,y0,x1,y1) in boxes.items():
                if not expected[key]:
                    continue
                yy,xx=np.where(gray[y0:y1,x0:x1]<100)
                if not len(xx):
                    continue
                pts=np.column_stack((xx+x0,yy+y0,np.ones(len(xx)))) @ matrix.T
                lo=np.floor(pts.min(axis=0)).astype(int)
                hi=np.ceil(pts.max(axis=0)).astype(int)+1
                if np.any(lo<0) or hi[0]>w or hi[1]>h:
                    continue
                targets.append((*lo.tolist(),*hi.tolist()))
                labels.append(len(counts)+1 if key.startswith('grand_') else int(key.split(':')[0])+1)
            dividers,assigned,ambiguous=propose_group_bands(img)
            print(seed,"rotation",angle,"group_bands",
                  band_metrics(dividers,assigned,targets,labels),
                  "clipped_fields",sum(bool(v) for v in expected.values())-len(targets),
                  "expected_dividers",len(counts)+1,"ambiguous",len(ambiguous),flush=True)
            dd, aa, amb = propose_group_bands(img, directional=True)
            print(seed,"rotation",angle,"directional_candidate",
                  band_metrics(dd,aa,targets,labels),
                  "strict",strict_metrics([b for _,b in aa]+amb,targets),
                  "ambiguous",len(amb),flush=True)
            ld, la, lm = propose_group_bands(img, local_rules=True)
            print(seed,"rotation",angle,"local_rules_candidate",
                  band_metrics(ld,la,targets,labels),
                  "strict",strict_metrics([b for _,b in la]+lm,targets),
                  "ambiguous",len(lm),flush=True)
            # Full-document diagnostic: clipped or invisible fields remain failures.
            total_fields = sum(bool(v) for v in expected.values())
            for candidate, ds0, aa0, amb0 in (
                    ("baseline", dividers, assigned, ambiguous),
                    ("directional", dd, aa, amb),
                    ("local_rules", ld, la, lm)):
                strict = strict_metrics([b for _, b in aa0] + amb0, targets)
                bands = band_metrics(ds0, aa0, targets, labels)
                print(seed, "rotation", angle, "full_roi", candidate,
                      dict(exact_unique=strict["exact_unique"],
                           correct_band_fields=bands["correct_band_fields"],
                           targets=total_fields,
                           missing_or_clipped=total_fields-len(targets)),
                      flush=True)
            corrected, correction, (ds, assigned2, ambiguous2) = propose_group_bands_deskewed(img)
            # Compose transforms only for evaluation; never feed labels to detector.
            combined = correction @ np.vstack((matrix, [0.,0.,1.]))
            corrected_targets, corrected_labels = [], []
            for key,(x0,y0,x1,y1) in boxes.items():
                if not expected[key]:
                    continue
                yy,xx=np.where(gray[y0:y1,x0:x1]<100)
                if not len(xx):
                    continue
                source_pts=np.column_stack((xx+x0,yy+y0,np.ones(len(xx))))
                # Deskew cannot recover ink clipped by the original capture.
                captured=source_pts @ matrix.T
                capture_lo=np.floor(captured.min(axis=0)).astype(int)
                capture_hi=np.ceil(captured.max(axis=0)).astype(int)+1
                if np.any(capture_lo<0) or capture_hi[0]>w or capture_hi[1]>h:
                    continue
                pts=source_pts @ combined.T
                lo=np.floor(pts.min(axis=0)).astype(int)
                hi=np.ceil(pts.max(axis=0)).astype(int)+1
                corrected_targets.append((*lo.tolist(),*hi.tolist()))
                corrected_labels.append(len(counts)+1 if key.startswith('grand_') else int(key.split(':')[0])+1)
            print(seed,"rotation",angle,"deskew_candidate",
                  band_metrics(ds,assigned2,corrected_targets,corrected_labels),
                  "ambiguous",len(ambiguous2),flush=True)
            strict = strict_metrics([b for _,b in assigned2]+ambiguous2,
                                    corrected_targets)
            bands = band_metrics(ds,assigned2,corrected_targets,corrected_labels)
            print(seed,"rotation",angle,"full_roi","deskew",
                  dict(exact_unique=strict["exact_unique"],
                       correct_band_fields=bands["correct_band_fields"],
                       targets=total_fields,
                       missing_or_clipped=total_fields-len(corrected_targets)),
                  flush=True)
    print("Diagnostic only; no semantic assignment, blank verification or acceptance.")
