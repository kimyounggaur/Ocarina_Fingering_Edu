# -*- coding: utf-8 -*-
"""proto.html의 손가락 지오메트리를 그대로 미러링해 전 음표를 수치 검증.
검사 항목:
  C1 막아야 하는 본구멍이 담당 손가락 캡슐로 '완전히' 덮이는가
  C2 막아야 하는 보조구멍(LS/RS)이 브리지 패드 타원 안에 있는가
  C3 열려야 하는 모든 구멍이 어떤 캡슐/브리지에도 침범당하지 않는가
  C4 반홀(LT HALF): 아랫절반 덮임 + 윗절반 열림
  C5 노래구멍은 어떤 포즈에서도 엄지 캡슐과 겹치지 않는가
  C6 손가락끼리(DOWN 상태) 서로 충돌하지 않는가
"""
import math, json, sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

FRONT_F=[
 dict(id="L5",hx=228,hy=150,r=13,bx=214,by=-60,w=34,side="L"),
 dict(id="L4",hx=315,hy=126,r=17,bx=305,by=-64,w=42,side="L"),
 dict(id="L3",hx=402,hy=114,r=19,bx=398,by=-66,w=46,side="L"),
 dict(id="L2",hx=487,hy=118,r=18,bx=497,by=-64,w=44,side="L"),
 dict(id="R2",hx=582,hy=178,r=19,bx=566,by=540,w=46,side="R"),
 dict(id="R3",hx=660,hy=190,r=18,bx=652,by=540,w=44,side="R"),
 dict(id="R4",hx=732,hy=200,r=15,bx=742,by=540,w=40,side="R"),
 dict(id="R5",hx=796,hy=206,r=13,bx=808,by=540,w=34,side="R"),
]
BACK_F=[
 dict(id="LT",hx=606,hy=172,r=21,bx=598,by=522,w=50,side="L"),
 dict(id="RT",hx=360,hy=224,r=19,bx=348,by=522,w=44,side="R"),
]
SUB=dict(L2=dict(id="LS",sx=516,sy=166,sr=8), R5=dict(id="RS",sx=765,sy=242,sr=8))
VOICING=(660,268,26,12)
ALLF=FRONT_F+BACK_F
FM={f["id"]:f for f in ALLF}
for f in ALLF:
    dx,dy=f["hx"]-f["bx"],f["hy"]-f["by"]
    f["len"]=math.hypot(dx,dy); f["ux"],f["uy"]=dx/f["len"],dy/f["len"]
    f["over"]=f["r"]+10
    f["upOff"]=-(f["over"]+f["r"]+f["w"]/2+4)
    f["halfOff"]=-f["over"]

NOTES=json.loads(
    Path(__file__).with_name("notes(Fable5).json").read_text(encoding="utf-8")
)

def has(a,x): return x in a
def pose_of(n,fid):
    c,h=n.get("closed",[]),n.get("half",[])
    if fid=="L2": return "SLID" if has(c,"LS") else ("DOWN" if has(c,"L2") else "UP")
    if fid=="R5": return "SLID" if has(c,"RS") else ("DOWN" if has(c,"R5") else "UP")
    if fid=="LT": return "HALF" if has(h,"LT") else ("DOWN" if has(c,"LT") else "UP")
    return "DOWN" if has(c,fid) else "UP"
def off_of(f,p):
    return {"UP":f["upOff"],"HALF":f["halfOff"],"SLID":7,"DOWN":0}[p]

def spine(f,p):
    """캡슐(스타디움) 척추 선분 [P0,P1] + 반경. rect: y=-2 .. len+over(+off), rx=w/2"""
    off=off_of(f,p); R=f["w"]/2
    a0=-2+R+off; a1=f["len"]+f["over"]+off-R
    P0=(f["bx"]+f["ux"]*a0, f["by"]+f["uy"]*a0)
    P1=(f["bx"]+f["ux"]*a1, f["by"]+f["uy"]*a1)
    return P0,P1,R
def dseg(p,a,b):
    ax,ay=a; bx,by=b; px,py=p
    vx,vy=bx-ax,by-ay; L2=vx*vx+vy*vy
    t=0 if L2==0 else max(0,min(1,((px-ax)*vx+(py-ay)*vy)/L2))
    cx,cy=ax+vx*t,ay+vy*t
    return math.hypot(px-cx,py-cy)

def bridge_geo(fid):
    f=FM[fid]; sb=SUB[fid]
    mx,my=(f["hx"]+sb["sx"])/2,(f["hy"]+sb["sy"])/2
    dx,dy=sb["sx"]-f["hx"],sb["sy"]-f["hy"]; d=math.hypot(dx,dy)
    ang=math.atan2(dy,dx)
    a=d/2+sb["sr"]+8; b=f["w"]*0.42
    return mx,my,a,b,ang
def in_ellipse(p,mx,my,a,b,ang,grow=0.0):
    ca,sa=math.cos(-ang),math.sin(-ang)
    x,y=p[0]-mx,p[1]-my
    lx,ly=x*ca-y*sa, x*sa+y*ca
    A,B=a+grow,b+grow
    return (lx/A)**2+(ly/B)**2 <= 1.0

fails=[]; tight=[]
def chk(cond,msg,margin=None):
    if not cond: fails.append(msg)
    elif margin is not None and margin<3: tight.append("%s (여유 %.1fpx)"%(msg,margin))

HOLES=[(f["id"],f["hx"],f["hy"],f["r"],"F") for f in FRONT_F]
HOLES+= [("LS",SUB["L2"]["sx"],SUB["L2"]["sy"],SUB["L2"]["sr"],"F"),
         ("RS",SUB["R5"]["sx"],SUB["R5"]["sy"],SUB["R5"]["sr"],"F")]
HOLES+= [(f["id"],f["hx"],f["hy"],f["r"],"B") for f in BACK_F]
OWNER={"LS":"L2","RS":"R5"}

for n in NOTES:
    poses={f["id"]:pose_of(n,f["id"]) for f in ALLF}
    closed=set(n.get("closed",[])); half=set(n.get("half",[]))
    bridges=[fid for fid in ("L2","R5") if poses[fid]=="SLID"]
    for hid,hx,hy,r,view in HOLES:
        must_closed = hid in closed
        owner=OWNER.get(hid,hid)
        # --- C1/C2/C4: 덮임 검증
        if must_closed:
            if hid in ("LS","RS"):
                g=bridge_geo(owner)
                chk(in_ellipse((hx,hy),*g,grow=-2) and poses[owner]=="SLID",
                    "%s: 보조구멍 %s 브리지 미커버"%(n["id"],hid))
            else:
                f=FM[hid]; p=poses[hid]
                chk(p in ("DOWN","SLID"),"%s: %s 포즈오류(%s)"%(n["id"],hid,p))
                P0,P1,R=spine(f,p)
                d=dseg((hx,hy),P0,P1)
                chk(d+r<=R+0.6,"%s: %s 패드가 구멍을 완전히 못덮음(d=%.1f,r=%d,R=%.1f)"%(n["id"],hid,d,r,R),
                    margin=R+0.6-(d+r))
        elif hid in half:  # C4 반홀
            f=FM[hid]; P0,P1,R=spine(f,"HALF")
            lo=(hx-f["ux"]*r*0.5, hy-f["uy"]*r*0.5)   # 아랫절반(베이스쪽) 대표점
            up=(hx+f["ux"]*r*0.6, hy+f["uy"]*r*0.6)   # 윗절반 대표점
            chk(dseg(lo,P0,P1)<=R-1,"%s: 반홀 아랫절반 안덮임"%n["id"])
            chk(dseg(up,P0,P1)>=R+1,"%s: 반홀 윗절반이 덮임"%n["id"])
        # --- C3: 열림 검증 (어떤 캡슐/브리지도 침범 금지)
        else:
            for f in ALLF:
                fview="B" if f["id"] in ("LT","RT") else "F"
                if fview!=view: continue
                P0,P1,R=spine(f,poses[f["id"]])
                d=dseg((hx,hy),P0,P1)
                chk(d>=R+r-2,"%s: 열린 %s 를 %s(%s) 캡슐이 침범(d=%.1f<%.1f)"%(
                    n["id"],hid,f["id"],poses[f["id"]],d,R+r-2), margin=d-(R+r-2))
            if view=="F":
                for bfid in bridges:
                    if OWNER.get(hid)==bfid: continue
                    g=bridge_geo(bfid)
                    chk(not in_ellipse((hx,hy),*g,grow=r-2),
                        "%s: 열린 %s 를 %s 브리지가 침범"%(n["id"],hid,bfid))
    # --- C5: 노래구멍 vs 엄지 캡슐
    vx,vy,vrx,vry=VOICING
    for f in BACK_F:
        P0,P1,R=spine(f,poses[f["id"]])
        d=dseg((vx,vy),P0,P1)
        chk(d>=R+vrx*0.7,"%s: 노래구멍을 %s 캡슐이 침범(d=%.1f)"%(n["id"],f["id"],d),
            margin=d-(R+vrx*0.7))

# --- C6: 손가락끼리 (전원 DOWN 가정 = 최악 케이스)
for i in range(len(ALLF)):
    for j in range(i+1,len(ALLF)):
        a,b=ALLF[i],ALLF[j]
        va="B" if a["id"] in ("LT","RT") else "F"; vb="B" if b["id"] in ("LT","RT") else "F"
        if va!=vb: continue
        A0,A1,Ra=spine(a,"DOWN"); B0,B1,Rb=spine(b,"DOWN")
        d=min(dseg(A0,B0,B1),dseg(A1,B0,B1),dseg(B0,A0,A1),dseg(B1,A0,A1))
        chk(d>=Ra+Rb+2,"손가락 충돌: %s-%s (d=%.1f<%.1f)"%(a["id"],b["id"],d,Ra+Rb+2),
            margin=d-(Ra+Rb+2))

print("검사한 조합: %d음 × %d구멍 (+반홀/노래구멍/상호충돌)"%(len(NOTES),len(HOLES)))
if fails:
    print("FAIL %d건:"%len(fails))
    for m in fails: print("  ✗",m)
else:
    print("ALL PASS ✓  (기하 위반 0건)")
if tight:
    print("여유 3px 미만(타이트):")
    for m in tight[:12]: print("  △",m)
