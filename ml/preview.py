"""Display-only detectors and HUD. Never used for trained-model extraction."""
import cv2
import numpy as np
from glosses import display_label

HAND_EDGES=[(0,1),(1,2),(2,3),(3,4),(0,5),(5,6),(6,7),(7,8),
            (5,9),(9,10),(10,11),(11,12),(9,13),(13,14),(14,15),(15,16),
            (13,17),(0,17),(17,18),(18,19),(19,20)]
FACE_LOOPS=[(10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109),
            (33,160,158,133,153,144),(362,385,387,263,373,380),
            (61,40,37,0,267,270,291,321,314,17,84,91)]
POSE_EDGES=[(11,12),(11,13),(13,15),(12,14),(14,16),(11,23),(12,24),(23,24)]
FACE_FEATURES=[
    ('Eye R',(33,160,158,133,153,144),(255,220,70),True),
    ('Eye L',(362,385,387,263,373,380),(255,220,70),True),
    ('Brow R',(70,63,105,66,107),(90,240,160),False),
    ('Brow L',(336,296,334,293,300),(90,240,160),False),
    ('Nose',(168,6,197,195,5,4,1,19,94,2),(80,190,255),False),
    ('Lips',(61,40,37,0,267,270,291,321,314,17,84,91),(180,110,255),True),
    ('Inner mouth',(78,81,13,311,308,402,14,178),(100,230,255),True),
]


class NextWordButton:
    """Mouse coordinates use the displayed image's coordinate space (HighGUI)."""
    def __init__(self):
        self.bounds=None
        self.clicked=False

    def on_mouse(self,event,x,y,flags,param):
        if event==cv2.EVENT_LBUTTONUP and self.bounds is not None:
            left,top,right,bottom=self.bounds
            if left<=x<right and top<=y<bottom:
                self.clicked=True

    def draw(self,canvas,visible):
        if not visible:
            self.bounds=None
            self.clicked=False
            return canvas
        width=canvas.shape[1]
        toolbar=np.full((86,width,3),22,np.uint8)
        self.bounds=(width-260,12,width-20,72)
        left,top,right,bottom=self.bounds
        cv2.rectangle(toolbar,(left,top),(right,bottom),(90,215,130),-1)
        cv2.putText(toolbar,'Next word >',(left+20,top+39),cv2.FONT_HERSHEY_SIMPLEX,.85,(15,25,15),2,cv2.LINE_AA)
        cv2.putText(toolbar,'Result paused - click Next word to continue',(20,49),cv2.FONT_HERSHEY_SIMPLEX,.75,(235,235,235),2,cv2.LINE_AA)
        return np.vstack([toolbar,canvas])


class SentenceToolbar:
    def __init__(self):
        self.buttons=[]
        self.action=None

    def on_mouse(self,event,x,y,flags,param):
        if event==cv2.EVENT_LBUTTONUP:
            for action,(left,top,right,bottom) in self.buttons:
                if left<=x<right and top<=y<bottom:
                    self.action=action

    def draw(self,canvas,*,has_result,accepted,has_words,can_confirm,busy,allow_record=False,sequence_live=False,can_next=False,review_mode=False,pause_seconds=2,finish_seconds=5,word_live=False):
        toolbar=np.full((190,canvas.shape[1],3),22,np.uint8)
        self.buttons=[]
        definitions=[('add','Review word (A)' if review_mode else 'Accept word (A)',has_result and not accepted),
                     ('next','Next word',has_result or has_words or can_next),
                     ('generate','Make sentence (G)',has_words),
                     ('confirm','Confirm sentence (Y)',can_confirm)]
        for i,(action,label,enabled) in enumerate(definitions):
            left=20+i*310; top=12; right=left+290; bottom=70
            enabled=enabled and not busy
            cv2.rectangle(toolbar,(left,top),(right,bottom),(90,215,130) if enabled else (60,60,60),-1)
            cv2.putText(toolbar,label,(left+12,top+37),cv2.FONT_HERSHEY_SIMPLEX,.72,(15,25,15) if enabled else (160,160,160),2,cv2.LINE_AA)
            if enabled: self.buttons.append((action,(left,top,right,bottom)))
        note='X corrects any word ID; J/K selects; D deletes; [/] reorders. Confirm medical meaning only after review.' if review_mode else 'Next word: capture one sign > Accept word > repeat > Make sentence. Record is a separate multi-word session.'
        if allow_record:
            enabled=not busy or sequence_live or word_live
            rect=(20,82,330,137)
            cv2.rectangle(toolbar,rect[:2],rect[2:],(80,100,240) if enabled else (60,60,60),-1)
            text='Stop recording (V)' if sequence_live else 'Record (V)'
            cv2.putText(toolbar,text,(32,117),cv2.FONT_HERSHEY_SIMPLEX,.72,(240,240,240),2,cv2.LINE_AA)
            if enabled: self.buttons.append(('record',rect))
            cv2.putText(toolbar,f'Word pause: {pause_seconds:g}s | Session finish: {finish_seconds:g}s (same timer)',(355,117),cv2.FONT_HERSHEY_SIMPLEX,.65,(230,230,230),1,cv2.LINE_AA)
        cv2.putText(toolbar,note,(20,172),cv2.FONT_HERSHEY_SIMPLEX,.65,(230,230,230),1,cv2.LINE_AA)
        return np.vstack([toolbar,canvas])


def draw_clear(frame, results):
    if results is None: return
    height,width=frame.shape[:2]
    def label(text,point,color):
        x=max(2,min(width-cv2.getTextSize(text,cv2.FONT_HERSHEY_SIMPLEX,.4,1)[0][0]-2,point[0]))
        y=max(14,min(height-4,point[1]))
        cv2.putText(frame,text,(x,y),cv2.FONT_HERSHEY_SIMPLEX,.4,(0,0,0),3,cv2.LINE_AA)
        cv2.putText(frame,text,(x,y),cv2.FONT_HERSHEY_SIMPLEX,.4,color,1,cv2.LINE_AA)
    def draw(group,edges,color,radius):
        pixels=[(round(p.x*width),round(p.y*height)) for p in group]
        for a,b in edges:
            if a<len(pixels) and b<len(pixels):
                cv2.line(frame,pixels[a],pixels[b],(15,15,15),5,cv2.LINE_AA)
                cv2.line(frame,pixels[a],pixels[b],color,2,cv2.LINE_AA)
        for x,y in pixels:
            if 0<=x<width and 0<=y<height:
                cv2.circle(frame,(x,y),radius+1,(10,10,10),-1,cv2.LINE_AA)
                cv2.circle(frame,(x,y),radius,color,-1,cv2.LINE_AA)
    for i,group in enumerate(results[0].hand_landmarks):
        draw(group,HAND_EDGES,(70,235,100) if i==0 else (255,190,50),4)
    for group in results[1].pose_landmarks:
        # Suppress low-confidence joints instead of drawing a misleading torso.
        visible={i for i,p in enumerate(group) if getattr(p,'visibility',1.)>=.5}
        edges=[(a,b) for a,b in POSE_EDGES if a in visible and b in visible]
        joints=sorted({i for edge in edges for i in edge})
        draw([group[i] for i in joints],[(joints.index(a),joints.index(b)) for a,b in edges],(220,160,255),3)
        for name,i in [('R shoulder',12),('L shoulder',11),('R elbow',14),('L elbow',13),('R wrist',16),('L wrist',15),('R hip',24),('L hip',23)]:
            if i in joints:
                label(name,(round(group[i].x*width)+6,round(group[i].y*height)-6),(220,160,255))
    for group in results[2].face_landmarks:
        # Keep only subdued eye and lip contours; hands and torso dominate.
        for name,ids,color,closed in FACE_FEATURES:
            if name not in ('Eye R','Eye L','Lips'): continue
            color=(135,145,145)
            subset=[group[i] for i in ids]
            edges=[(i,i+1) for i in range(len(subset)-1)]
            if closed: edges.append((len(subset)-1,0))
            draw(subset,edges,color,1)


def render(frame,message,status,controls,result,preview_ms,extra_rows=()):
    width=1280
    video=cv2.resize(frame,(width,round(frame.shape[0]*width/frame.shape[1])))
    rows=[]
    if result:
        top=result['top_three'][0]
        title=('LOW CONFIDENCE: ' if result['low_confidence'] else '')+display_label(top)+f"  Confidence: {top['confidence']:.1%}"
        rows.append((title,1.6,(80,210,255) if result['low_confidence'] else (100,255,140)))
        for rank,p in enumerate(result['top_three'][1:],2):
            rows.append((f"{rank}. {display_label(p)}  {p['confidence']:.1%}",.7,(215,215,215)))
    rows.extend(extra_rows)
    rows.append((message,.75,(235,235,235)))
    rows.extend([(status+f' | Preview detection {preview_ms:.0f} ms',.65,(185,190,195)),(controls,.6,(175,180,185))])
    wrapped=[]
    for text,scale,color in rows:
        line=''
        for word in text.split():
            candidate=(line+' '+word).strip()
            if line and cv2.getTextSize(candidate,cv2.FONT_HERSHEY_SIMPLEX,scale,2)[0][0]>width-40:
                wrapped.append((line,scale,color)); line=word
            else: line=candidate
        if line: wrapped.append((line,scale,color))
    panel=np.full((sum(round(38*scale+9) for _,scale,_ in wrapped)+18,width,3),22,np.uint8)
    y=12
    for text,scale,color in wrapped:
        y+=round(30*scale+8)
        cv2.putText(panel,text,(20,y),cv2.FONT_HERSHEY_SIMPLEX,scale,color,2,cv2.LINE_AA)
    return np.vstack([panel,video])
