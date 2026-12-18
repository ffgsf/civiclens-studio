"""原创《灯塔邮差》：画面完全由几何图形组成，无外部图片和字体。"""
from math import cos, sin, pi, exp, sqrt
from pathlib import Path
import argparse
import random
import subprocess
import tempfile
import wave

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw

W, H, FPS, SECONDS = 1280, 720, 24, 12
HORIZON = 340
DOCK = 8.0                    # 抵达码头的时间，单位为秒
S = 2                         # 超采样倍率
TAU = 2 * pi
OUT = Path(__file__).resolve().parent


def clamp(x):
    return min(1, max(0, x))


def ease(x):
    u = clamp(x)
    return u * u * (3 - 2 * u)


def rgb(code):
    return tuple(bytes.fromhex(code.lstrip("#")))


def mix(a, b, t):
    return tuple(round(x+(y-x)*t) for x, y in zip(rgb(a), rgb(b)))


def gradient(stops):
    values = np.array([rgb(c) for _, c in stops], dtype=float)
    ys = [y for y, _ in stops]
    rows = np.stack([np.interp(np.arange(H), ys, channel) for channel in values.T], axis=-1)
    image = Image.fromarray(rows.astype('uint8')[:, None, :])
    return image.resize((W*S, H*S), Image.Resampling.BILINEAR)


DAY = gradient([(0, '276577'), (137, '69aaa5'), (238, 'f5c483'), (339, 'fa9160'),
                (340, 'ffc27e'), (378, '4d9e99'), (510, '176f78'), (719, '062c45')])
NIGHT = gradient([(0, '112d4c'), (180, '355576'), (260, 'a47679'), (339, 'f18456'),
                  (340, 'e39164'), (378, '327782'), (510, '164b64'), (719, '072438')])
rng = random.Random(569)
STARS = [(rng.randrange(35, W-35), rng.randrange(12, 195), rng.uniform(.5, 1.9), rng.random()*6)
         for _ in range(100)]
RIPPLES = [(rng.uniform(0,W), rng.uniform(0,176), rng.uniform(3,44), rng.random()*TAU)
           for _ in range(310)]


def swell(x, t):
    return 7*sin(.018*x - 2.3*t) + 3*sin(.036*x - 1.7*t + .4)


def frame(t, width=W):
    """按绝对时间计算一帧，可以直接跳到任意时间查看结果。"""
    dusk = ease(t / SECONDS)
    frame_image = Image.blend(DAY, NIGHT, dusk)
    draw = ImageDraw.Draw(frame_image, "RGBA")

    def pts(seq):
        return [(round(x*S),round(y*S)) for x,y in seq]

    def poly(seq, fill):
        draw.polygon(pts(seq), fill=fill)

    def path(seq, fill, thick=1):
        draw.line(pts(seq), fill=fill, width=max(1,round(thick*S)),joint="curve")

    def oval(x, y, a, b, fill):
        draw.ellipse(pts([(x-a,y-b),(x+a,y+b)]),fill=fill)

    def rect(x, y, w, h, fill, r=0):
        draw.rounded_rectangle(pts([(x,y),(x+w,y+h)]),radius=r*S,fill=fill)

    def sparkle(x,y,r,alpha):
        poly([(x,y-r),(x+r*.22,y-r*.17),(x+r*.74,y),(x+r*.22,y+r*.17),
              (x,y+r),(x-r*.22,y+r*.17),(x-r*.74,y),(x-r*.22,y-r*.17)],(255,247,208,int(alpha)))

    def glow(x, y, r, opacity):
        for n in range(12,0,-1):
            oval(x,y,r*n/12,r*n/12,(255,207,107,round(opacity*(13-n)*1.5)))

    for x,y,r,p in STARS:
        a = (145+76*sin(t*2+p))*(.36+.64*dusk)
        oval(x,y,r,r,(255,255,210,int(a)))
        if r>1.65:
            sparkle(x,y,r*(1.96+.83*sin(t*2+p)),a)

    sun_y = 250+7.7*t
    glow(423,sun_y,207,.65)
    oval(423,sun_y,69,69,'#ffdf96')
    oval(423,sun_y,64,64,'#fff0be')
    for x,y,w in [(114,151,136),(235,220,197),(570,107,120),(789,171,191),
                  (736,237,85),(940,87,51),(4,265,72),(331,247,105)]:
        x += t*w*.027
        c = (255,219,180,int(146-96*dusk))
        poly([(x-w*.61,y+5),(x-w*.15,y-3),(x,y-13),(x+w*.15,y-12),
              (x+w*.23,y-6),(x+w*.37,y-4),(x+w*.58,y+5)],c)
        path([(x-w*.47,y+10),(x+w*.21,y+10)],c,1.3)
    for number,(x,y,scale) in enumerate([(640,164,1),(592,186,.7),(707,143,.79),(667,198,.53)]):
        x -= t*42
        y += 12*sin(.7*t+number)
        wing = sin(t*5+number*.89)
        for side in [-1,1]:
            poly([(x,y),(x+side*5*scale,y-7*scale),(x+side*12*scale,y-9*wing*scale-4),
                  (x+side*24*scale,y-14*wing*scale-1),(x+side*12*scale,y-6*wing*scale),(x,y+3)],
                 '#264452')
    # 远山和近处的岛屿，轮廓按景深依次叠放。
    def ridge(points, tone):
        poly([(points[0][0],HORIZON),*points,(points[-1][0],HORIZON)],tone)
    ridge([(0,305),(169,292),(210,299),(284,290),(335,314),(401,325),(448,332),
           (527,314),(561,315),(648,291),(692,283),(725,289),(849,252),(901,266),
           (945,265),(1057,304),(1152,274),(1280,276)],mix('bc8870','554861',dusk))
    ridge([(0,260),(74,248),(111,258),(158,255),(237,296),(296,310),(340,333),(378,340)],
          mix('467978','2d465a',dusk))
    ridge([(576,340),(621,325),(680,317),(726,300),(818,302),(917,269),(967,280),(1061,322),
           (1189,274),(1280,240)],mix('467978','2d465a',dusk))
    ridge([(0,285),(80,301),(192,317),(245,333),(274,340)],mix('235764','1a3c51',dusk))
    for i in range(25):
        x=724+i*8
        h=5+int(6*sin(i*46)**2)
        y=321-5*sin(i*.41)
        rect(x,y-h,6,h+4,'#2c515a')
        if i%3!=0:
            rect(x+2,y-h+2,2,2,'#ffd885')
    ridge([(675,340),(711,322),(764,315),(786,318),(865,310),(948,300),(1004,313),(1058,333)],
          mix('245565','1e4057',dusk))
    # 水面从地平线向前移动，越靠近镜头，涟漪越长。
    sea = Image.blend(DAY.crop((0,HORIZON*S,W*S,512*S)),NIGHT.crop((0,HORIZON*S,W*S,512*S)),dusk)
    frame_image.paste(sea,(0,HORIZON*S))
    for x,d,length,p in RIPPLES:
        y=HORIZON+d+sin(t*2+p)*d*.015
        offset=(x+sin(t+p)*11+W)%W
        n=length*(.3+d/100)*(.83+.3*sin(p+t*2))
        color=(255,242,187,99) if p>3 else (15,74,83,72)
        path([(offset-n*.5,y),(offset+n*.5,y)],color,1+d/116)
    for i in range(52):
        x=423+sin(i*16.84+t*.95)*(.85*i+14)
        y=HORIZON+2+i*2.35+sin(3*t+i*.5)*1.4
        oval(x,y,(13+10*sin(i*.52+t*2))*(1+i*.035),1.1,(255,213,122,199-3*i))

    # 岸上灯塔。来信到达后，光束扫过海面。
    light=ease((t-9.24)/.43)
    lx,ly=1085,138
    if light:
        angle=.29*sin((t-9.55)*2.15)-.03
        for spread,opacity in [(.13,42),(.084,34),(.038,28)]:
            poly([(lx,ly-9),(-20,ly+1105*(angle-spread)),(-20,ly+1105*(angle+spread)),(lx,ly+9)],
                 (255,227,140,int(light*opacity)))
    # 柏树、岩岸和木栈桥。
    for i in range(15):
        x=1136+i*13
        h=65+43*sin(i*5.9)**2
        for j in range(3):
            y=286-24*sin(i*.3)**2-h+j*h*.21
            a=13+j*5
            poly([(x,y),(x-a,y+h*.58),(x+a,y+h*.58)],['#194553','#245952','#125359'][i%3])
    poly([(927,388),(977,340),(1012,285),(1101,261),(1160,286),(1198,259),(1282,244),(1282,431),
          (1199,414),(1122,400),(1050,403)],'#12374a')
    poly([(933,381),(1004,293),(1044,292),(1025,329),(1057,317),(1016,377)],'#406260')
    poly([(1034,387),(1116,310),(1157,317),(1123,377),(1106,353)],'#244b56')
    poly([(1152,386),(1192,309),(1245,300),(1272,268),(1282,275),(1282,402)],'#264e54')
    poly([(982,320),(1010,280),(1056,263),(1118,263),(1156,278),(1231,248),(1282,241),(1282,273),
          (1207,286),(1172,312),(1061,295)],'#266b62')
    poly([(997,300),(1023,274),(1070,260),(1131,271),(1190,265),(1232,246),(1282,239),
          (1192,276),(1122,281),(1044,277)],'#8fa658')
    # 红白条纹的塔身与灯室。
    poly([(1062,158),(1108,158),(1127,287),(1043,287)],'#fff1ce')
    for y in [179,238]:
        d=(y-158)*.147
        poly([(1062-d,y),(1108+d,y),(1112+d,y+24),(1058-d,y+24)],'#dd5837')
    poly([(1093,158),(1108,158),(1127,287),(1096,287)],(45,58,79,76))
    rect(1056,155,58,9,'#18394b',1)
    rect(1066,119,38,38,'#19374a',3)
    window=mix('7b9e9c','fffbd7',light)
    for i in range(3):
        rect(1070+i*11,124,8,24,window,1)
    rect(1060,116,50,5,'#183748',2)
    poly([(1058,116),(1085,95),(1112,116)],'#df5736')
    poly([(1085,95),(1112,116),(1092,116)],'#aa4839')
    path([(1085,86),(1085,98)],'#224055',3)
    oval(1085,85,3,3,'#ffc174')
    for i in range(7):
        rect(1053+i*10.5,143,1.5,14,'#213949')
    rect(1052,142,66,2,'#213949')
    for y in [180,217]:
        rect(1073,y,8,13,'#305461',3)
    rect(1068,257,17,30,'#213f4e',8)
    rect(1068,273,17,14,'#213f4e')
    rect(1072,262,8,10,window,2)
    rect(1040,285,90,6,'#1e404c',2)
    if light:
        glow(lx,ly,73,light*2.8)
        sparkle(lx,ly,24+6*sin(8*t),light*238)
    for x in range(951,1160,47):
        rect(x,359,9,62,'#123344')
        rect(x,352,9,7,'#da9955',2)
        path([(x+8,362),(x+25,368),(x+47,362)],'#193843',2)
    rect(940,376,260,8,'#734336')
    rect(940,375,260,3,'#ecab61')
    rect(982,335,5,39,'#4d312c')
    rect(968,320,33,22,'#b3362e',4)
    rect(970,322,29,9,'#f57344',3)
    rect(972,327,15,2,'#282b31')
    # 船体的局部坐标系沿波面法线摆动。航行末段减速靠岸。
    u=clamp(t/DOCK)
    bx=138+716*(1-(1-u)**1.38)
    by=475-51*ease(u)+swell(bx,t)
    pitch=.36*(swell(bx+12,t)-swell(bx-12,t))/24-.028*(1-u)
    def boat(x,y):
        return (bx+x*cos(pitch)-y*sin(pitch),by+x*sin(pitch)+y*cos(pitch))
    def panel(coords,fill):
        poly([boat(x,y) for x,y in coords],fill)
    def box(x,y,w,h,fill):
        panel([(x,y),(x+w,y),(x+w,y+h),(x,y+h)],fill)
    def cord(points,color,weight=2):
        path([boat(*xy) for xy in points],color,weight)
    def wheel(x,y,r,c):
        oval(*boat(x,y),r,r,c)
    # 烟囱蒸汽随风扩散。
    for i in range(6):
        age=(t*.33+i/6)%1
        oval(*boat(-49-119*age,-105-68*age+sin(age*8+t*2)*7),6+age*22,6+age*13,
             (248,234,199,int(162*(1-age)**1.4)))
    oval(bx-6,by+10,119,13,(3,48,65,150))
    for i in range(13):
        a=(t*.72+i/13)%1
        oval(bx-84-a*(86+55*(1-u)),by+2+sin(a*10+i)*7,6+a*29,1.3+a,
             (214,248,218,int(150*(1-a))))
    box(-48,-102,19,58,'#154458')
    box(-52,-110,27,11,'#e24f32')
    box(-48,-92,19,7,'#fecf86')
    cord([(22,-76),(22,-143)],'#123d51',3)
    panel([(22,-140),(-10,-137+3*sin(4*t)),(-31,-141+4*sin(5*t)),(-23,-133),
           (-31,-125+4*sin(5*t)),(-11,-121+3*sin(4*t)),(22,-124)],'#f05839')
    wheel(22,-143,3.5,'#ffc458')
    cord([(22,-128),(87,-24)],'#9a6136',1.4)
    cord([(22,-128),(-85,-29)],'#9a6136',1.4)
    box(-31,-78,74,55,'#ffe6b2')
    box(-31,-78,13,55,'#e59856')
    box(-39,-85,90,10,'#254553')
    box(-35,-88,84,5,'#ef5732')
    for j in range(3):
        a=-14+19*j
        box(a,-72,14,24,'#26546a')
        box(a+2,-69,10,18,'#ffd783')
        box(a+2,-69,10,5,'#ed9a57')
    # 信封模型同时用于船上的邮件图案和送信动画。
    def letter(x,y,size,tilt):
        def loc(a,b):
            return (x+size*(a*cos(tilt)-b*sin(tilt)),y+size*(a*sin(tilt)+b*cos(tilt)))
        corners=[loc(-18,-12),loc(18,-12),loc(18,12),loc(-18,12)]
        poly(corners,'#fff3ce')
        path(corners+[corners[0]],'#a75338',size*1.6)
        path([corners[0],loc(0,2),corners[1]],'#be653e',size*1.5)
        oval(x,y,3.1*size,3.1*size,'#d9402c')
    # 一封信沿抛物线由船头飞进码头信箱。
    progress=clamp((t-DOCK)/1.27)
    ex,ey=boat(68,-52)
    if progress<1:
        if progress>0:
            for j in range(1,8):
                a=progress-j*.048
                if a>0:
                    sparkle(ex+(982-ex)*a,ey+(327-ey)*a-338*a*(1-a),6-.6*j,240-24*j)
        letter(ex+(982-ex)*progress,ey+(327-ey)*progress-338*progress*(1-progress),
               (1+sin(pi*progress)*.5)*(1-ease((progress-.85)/.15)),pitch-.19+sin(progress*TAU)*.21)
    cord([(-87,-27),(-87,-48),(-32,-48)],'#2a414c',3)
    panel([(-104,-39),(-50,-36),(34,-35),(110,-49),(90,-11),(65,8),(-79,8)],'#f28426')
    panel([(-103,-39),(-50,-36),(32,-35),(111,-49),(108,-40),(33,-26),(-97,-30)],'#ffd986')
    panel([(-93,-18),(86,-17),(103,-30),(90,-9),(58,13),(-74,13)],'#cf4726')
    panel([(-85,-3),(82,-3),(60,12),(-74,12)],'#113e4c')
    cord([(-104,-40),(-35,-35),(33,-36),(111,-50)],'#63372a',4)
    for k in range(3):
        wheel(8+k*18,-18,5.8,'#fad89a')
        wheel(8+k*18,-18,3.7,'#0d455c')
    wheel(-43,-31,15,'#fff5cd')
    wheel(-43,-31,9,'#dc492c')
    wheel(-43,-31,6,'#163e4c')
    for a in [0,pi*.5,pi,pi*1.5]:
        cord([(-43+9*cos(a),-31+9*sin(a)),(-43+15*cos(a),-31+15*sin(a))],'#ee4a29',5)
    # 前景浪层覆盖船底，避免船看起来浮在水面上方。
    for j,(height,amplitude,rate,fill,foam) in enumerate([
        (457,9,1.1,'#237b7e','#62afb0'),(493,17,1.45,'#075568','#419294'),
        (548,20,1.72,'#104457','#237585'),(617,21,2.02,'#0a344a','#166072'),
        (684,30,2.25,'#092b40','#17485b')]):
        def water(x):
            if j==0:
                return height+19-51*ease(u)+swell(x,t)+3*exp(-((x-bx)/60)**2)
            return height+amplitude*(sin(x*.012-j*.9-rate*t)+.31*sin(x*.024+j*.9-1.25*rate*t))
        line=[(x,water(x)) for x in range(-4,W+6,4)]
        poly(line+[(W,H),(0,H)],fill)
        path(line,foam,2.8 if j==0 else 2)
        for n in range(14):
            x=(n*118+j*37+t*(18+5*j))%(W+108)-105
            depth=11+(n*11+j*4)%35
            path([(x+k,water(x+k)+depth) for k in range(0,18+(n*17)%77,4)],foam,1.4)
        if not j:
            for side in [1,-1]:
                path([(bx+side*x,water(bx+side*x)) for x in range(50,117,2)],'#c2ead4',3.6)
            for j2 in range(11):
                a=(j2/11+t*1.3)%1
                oval(bx+87+23*a,by+1-39*a*(1-a),2.4*(1-a),2.4*(1-a),(217,246,213,200))
    return frame_image.resize((width,round(width*9/16)),Image.Resampling.BILINEAR)

def score(dest):
    """合成低音、柔和钟音及送信提示，振幅留出余量。"""
    hz=44100
    times=np.arange(SECONDS*hz)/hz
    signal=np.zeros_like(times)
    for i,freq in enumerate([196,146.83,164.81,130.81]):
        s=times-i*3
        signal+=np.clip(np.minimum(s,3.6-s)*2,0,1)*(.035*np.sin(TAU*freq*s)+.016*np.sin(TAU*freq*1.5*s))
    notes=[(0,392),(.55,493.88),(1.35,587.33),(2.31,440),(3,293.66),(3.6,440),
           (4.21,587.33),(5.25,659.26),(6,493.88),(6.75,392),(7.36,329.63),
           (8.04,523.25),(8.36,659.26),(8.72,783.99),(9.26,1046.5),(9.29,1318.51),
           (10.15,659.26),(10.65,523.25)]
    for instant,f in notes:
        u=np.maximum(0,times-instant)
        envelope=(1-np.exp(-65*u))*np.exp(-2.5*u)
        signal+=envelope*(.092*np.sin(TAU*f*u)+.027*np.sin(TAU*f*2.015*u)+.008*np.sin(TAU*f*3.1*u))
    signal*=np.clip((SECONDS-times)/.8,0,1)
    with wave.open(str(dest),'w') as stream:
        stream.setparams((1,2,hz,0,'NONE','NONE'))
        stream.writeframes((signal*32767).astype('<i2').tobytes())


def render(dest):
    with tempfile.TemporaryDirectory() as tmp:
        audio=Path(tmp)/'bells.wav'
        score(audio)
        args=[imageio_ffmpeg.get_ffmpeg_exe(),'-loglevel','error','-nostdin','-y',
              '-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),
              '-i','pipe:0','-i',str(audio),'-vcodec','libx264','-crf','20',
              '-pix_fmt','yuv420p','-preset','medium','-threads','4','-movflags','+faststart',
              '-acodec','aac','-b:a','96k',str(dest)]
        with subprocess.Popen(args,stdin=subprocess.PIPE) as ffmpeg:
            try:
                for i in range(FPS*SECONDS):
                    ffmpeg.stdin.write(frame(i/FPS).tobytes())
                    if i%FPS==0:
                        print(f'{i//FPS} s',flush=True)
            finally:
                ffmpeg.stdin.close()
            if ffmpeg.wait():
                raise RuntimeError('编码失败')
    print(dest,dest.stat().st_size,'bytes')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--output',type=Path,default=OUT/'movie.mp4')
    parser.add_argument('--still',type=float,help='只画指定秒的一帧，输出到 PNG')
    opts=parser.parse_args()
    if opts.still is not None:
        frame(opts.still).save(opts.output.with_suffix('.png'))
    else:
        render(opts.output)
