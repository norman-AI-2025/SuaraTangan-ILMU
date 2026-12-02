"""Display-only framing checks; never modify recognition or capture decisions."""
import math
import cv2
import numpy as np
from diagnostics import select_hands


def correctly_framed(results):
    hands,pose,face=results
    sides=select_hands(hands)
    if len(sides)!=2 or not pose.pose_landmarks or not face.face_landmarks:
        return False
    def inside(p,left,top,right,bottom):
        return (math.isfinite(p.x) and math.isfinite(p.y)
                and left<=p.x<=right and top<=p.y<=bottom)
    head=face.face_landmarks[0]
    if not head or not all(inside(p,.32,.06,.68,.39) for p in head): return False
    if max(p.x for p in head)-min(p.x for p in head)<.08: return False
    body=pose.pose_landmarks[0]
    if len(body)<17: return False
    if any(not math.isfinite(getattr(body[i],'visibility',0))
           or getattr(body[i],'visibility',0)<.6 or not inside(body[i],.14,.28,.86,.90)
           for i in (11,12,13,14,15,16)): return False
    if not all(.32<=body[i].y<=.55 for i in (11,12)): return False
    shoulder_width=abs(body[11].x-body[12].x)
    if not .18<=shoulder_width<=.48: return False
    if not .40<=(body[11].x+body[12].x)/2<=.60: return False
    return all(inside(p,.12,.12,.88,.91) for _,points in sides.values() for p in points)


def draw_positioning_guide(frame, ready):
    """Rounded corner brackets and a quiet head/shoulder silhouette, no HUD."""
    h,w=frame.shape[:2]
    color=(104,211,48) if ready else (255,255,255)  # BGR, Apple green
    thickness=max(1,round(w/480))
    # Rounded quarter-circle corners, sized in pixels to retain circular bends.
    radius=max(4,round(min(w,h)*.025)); length=round(min(w,h)*.085)
    for x,y,sx,sy in ((.12,.07,1,1),(.88,.07,-1,1),(.12,.93,1,-1),(.88,.93,-1,-1)):
        px,py=round(x*w),round(y*h)
        angles=np.linspace(math.pi,1.5*math.pi,18)
        corner=[(px+sx*(radius+radius*math.cos(a)),py+sy*(radius+radius*math.sin(a))) for a in angles]
        points=[(px,py+sy*length),*corner,(px+sx*length,py)]
        cv2.polylines(frame,[np.rint(points).astype(np.int32)],False,color,thickness,cv2.LINE_AA)
    # Subdued body guidelines sit below the face; never trace or obscure fingers.
    layer=frame.copy()
    cv2.ellipse(layer,(round(.5*w),round(.23*h)),(round(.09*w),round(.145*h)),0,0,360,color,thickness,cv2.LINE_AA)
    def curve(points):
        p=np.asarray(points)
        t=np.linspace(0,1,48)[:,None]
        return (1-t)**3*p[0]+3*(1-t)**2*t*p[1]+3*(1-t)*t**2*p[2]+t**3*p[3]
    for side in (-1,1):
        points=curve([(.5+side*.055,.39),(.5+side*.07,.46),(.5+side*.23,.37),(.5+side*.24,.59)])
        cv2.polylines(layer,[np.rint(points*[w,h]).astype(np.int32)],False,color,thickness,cv2.LINE_AA)
        points=curve([(.5+side*.24,.59),(.5+side*.27,.69),(.5+side*.25,.79),(.5+side*.25,.86)])
        cv2.polylines(layer,[np.rint(points*[w,h]).astype(np.int32)],False,color,thickness,cv2.LINE_AA)
    cv2.addWeighted(layer,.55,frame,.45,0,dst=frame)
