from PIL import Image, ImageDraw, ImageFont, ImageFilter

import sys

S = 2
W, H = 1600, 1100
SCHEME = sys.argv[1] if len(sys.argv) > 1 else "iris"
OUT = rf"C:\Users\dongj\Documents\MyProject\playgrand\workbench-mvp\design\idea-workbench-{SCHEME}.png"
FONT = r"C:\Windows\Fonts\msyh.ttc"
FONT_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"

C = {
    "bg": "#F6F7F9", "surface": "#FFFFFF", "text": "#24262B", "secondary": "#60656F",
    "muted": "#9297A1", "border": "#E5E7EC", "soft": "#F8F9FB", "accent": "#6558D9",
    "accent_dark": "#5046BE", "accent_soft": "#F0EEFD", "accent_border": "#D8D3FA",
    "success": "#32836D", "success_soft": "#EAF6F1", "line": "#ECEEF2",
}

PALETTES = {
    "iris": {},
    "ocean": {
        "bg": "#F3F6F9", "surface": "#FFFFFF", "text": "#20303F", "secondary": "#5C6C7B",
        "muted": "#8C9AA7", "border": "#DFE6EC", "soft": "#F6F9FB", "accent": "#2F6FDB",
        "accent_dark": "#245BB7", "accent_soft": "#ECF3FD", "accent_border": "#CFDEF6",
        "success": "#168776", "success_soft": "#E7F5F1", "line": "#E8EEF2",
    },
    "warm": {
        "bg": "#FAF7F2", "surface": "#FFFEFC", "text": "#352E29", "secondary": "#706359",
        "muted": "#A09286", "border": "#E9E0D6", "soft": "#FAF5EF", "accent": "#B9623C",
        "accent_dark": "#9C4E30", "accent_soft": "#F8ECE3", "accent_border": "#EAD0C0",
        "success": "#5B8168", "success_soft": "#EDF4EB", "line": "#EFE7DE",
    },
    "dark": {
        "bg": "#111419", "surface": "#1A1E24", "text": "#EDF1F6", "secondary": "#AAB2BE",
        "muted": "#77818F", "border": "#303741", "soft": "#22272F", "accent": "#8290FF",
        "accent_dark": "#6876E8", "accent_soft": "#252B44", "accent_border": "#3A4265",
        "success": "#55B99A", "success_soft": "#1D3531", "line": "#2A3039",
    },
}
if SCHEME not in PALETTES:
    raise ValueError(f"Unknown scheme: {SCHEME}")
C.update(PALETTES[SCHEME])

img = Image.new("RGB", (W*S, H*S), C["bg"])
d = ImageDraw.Draw(img)
_font_cache = {}

def font(size, bold=False):
    key = (size, bold)
    if key not in _font_cache:
        _font_cache[key] = ImageFont.truetype(FONT_BOLD if bold else FONT, int(size*S))
    return _font_cache[key]

def coords(box):
    return tuple(int(v*S) for v in box)

def rr(box, radius=12, fill=None, outline=None, width=1, draw=None):
    target = draw or d
    target.rounded_rectangle(coords(box), radius=int(radius*S), fill=fill, outline=outline, width=max(1, int(width*S)))

def line(points, fill, width=1):
    d.line([(int(x*S), int(y*S)) for x,y in points], fill=fill, width=max(1,int(width*S)))

def txt(x, y, value, size=14, color=None, bold=False, anchor=None):
    d.text((int(x*S), int(y*S)), value, font=font(size,bold), fill=color or C["text"], anchor=anchor)

def tw(value, size=14, bold=False):
    return d.textlength(value, font=font(size,bold)) / S

def wrap(value, max_width, size=14, bold=False):
    lines, current = [], ""
    for ch in value:
        if ch == "\n":
            lines.append(current); current = ""; continue
        trial = current + ch
        if current and tw(trial, size, bold) > max_width:
            lines.append(current); current = ch
        else:
            current = trial
    if current: lines.append(current)
    return lines

def paragraph(x, y, value, max_width, size=14, color=None, bold=False, line_height=24, max_lines=None):
    lines = wrap(value, max_width, size, bold)
    if max_lines: lines = lines[:max_lines]
    for i, row in enumerate(lines):
        txt(x, y+i*line_height, row, size, color, bold)
    return y + len(lines)*line_height

def chip(x, y, value, fg=None, bg=None, border=None, size=11):
    w = tw(value, size) + 18
    rr((x,y,x+w,y+25), 12.5, bg or C["soft"], border)
    txt(x+9,y+4,value,size,fg or C["secondary"])
    return x+w

def button(x,y,w,value,primary=False,h=38,size=13):
    rr((x,y,x+w,y+h),9,C["accent"] if primary else C["surface"],None if primary else C["border"])
    txt(x+w/2,y+h/2-1,value,size,C["surface"] if primary else C["secondary"],primary,anchor="mm")

def circle(cx,cy,r,fill,outline=None,width=1):
    d.ellipse(coords((cx-r,cy-r,cx+r,cy+r)),fill=fill,outline=outline,width=max(1,int(width*S)))

def check(cx,cy,color=C["success"]):
    line([(cx-4,cy),(cx-1,cy+3),(cx+5,cy-4)],color,1.6)

def shadow_panel(box, radius=16):
    layer = Image.new("RGBA", img.size, (0,0,0,0))
    ld = ImageDraw.Draw(layer)
    ld.rounded_rectangle(coords((box[0],box[1]+4,box[2],box[3]+8)),radius=radius*S,fill=(30,35,50,18))
    blurred = layer.filter(ImageFilter.GaussianBlur(12*S))
    img.paste(blurred,(0,0),blurred)

# Header mark and title
rr((48,38,80,70),10,C["accent_soft"])
circle(60,52,2.5,C["accent"]); circle(68,58,2.5,C["accent"]); circle(70,47,2.5,C["accent"])
line([(60,52),(68,58),(70,47)],C["accent"],1.3)
txt(94,30,"Idea 推进台",28,C["text"],True)
txt(96,69,"让有价值的想法，持续获得下一步进展",13,C["muted"])
button(1370,36,154,"＋  记录 Idea",True,42,14)

# Primary navigation and compact automation
chip(48,105,"待我决策  1",C["accent"],C["accent_soft"],None,13)
txt(184,111,"推进中  0",13,C["secondary"])
txt(278,111,"收集箱  1",13,C["secondary"])
txt(366,111,"已归档",13,C["secondary"])
circle(1106,123,4,C["success"])
txt(1119,114,"自动推进中 · 每天 1 次",12.5,C["secondary"])
button(1330,103,104,"立即运行",False,38,12.5)
button(1432,103,66,"设置",False,38,12.5)

# Right reading surface shadow and panels
shadow_panel((428,168,1552,1040),18)
rr((428,168,1552,1040),18,C["surface"],C["border"])

# Left list header
txt(48,182,"我的 Idea",15,C["text"],True)
txt(356,184,"排序",11,C["muted"])

# Selected idea card
rr((48,222,400,410),14,C["accent_soft"],C["accent_border"],1)
rr((48,238,52,394),2,C["accent"])
x = chip(66,238,"孵化",C["secondary"],C["surface"],None,10.5)
chip(x+6,238,"待我决策",C["accent"],C["surface"],None,10.5)
paragraph(66,278,"产品推进工作台：让 AI 自动评估、孵化并推进个人 Idea",308,15,C["text"],True,23,3)
txt(66,351,"下一动作",10.5,C["muted"])
paragraph(66,370,"体验推进台，确认是否真正减少推进负担",306,12.5,C["secondary"],False,19,2)

# Inbox idea card
rr((48,426,400,586),14,C["surface"],C["border"])
x = chip(66,442,"Idea",C["secondary"],C["soft"],None,10.5)
chip(x+6,442,"待评估",C["muted"],C["soft"],None,10.5)
paragraph(66,480,"租一台服务器做 AI 服务站，只服务团队约 5 人",306,14.5,C["text"],True,23,2)
txt(66,538,"等待 AI 完成低成本评估",12,C["muted"])
txt(66,560,"进入队列 · 自动调研",11,C["muted"])

# Quiet queue note, not another bordered container
circle(62,1000,3,C["muted"])
txt(74,990,"队列按优先级与复盘时间动态排序",11,C["muted"])

# Detail header: reading state, not a title input
txt(460,192,"产品推进工作台：让 AI 自动评估、孵化并推进个人 Idea",21,C["text"],True)
circle(1484,204,2,C["muted"]); circle(1492,204,2,C["muted"]); circle(1500,204,2,C["muted"])

# Stage stepper
circle(469,253,9,C["success_soft"]); check(469,253)
txt(487,243,"Idea",12,C["secondary"])
line([(531,253),(584,253)],C["accent_border"],2)
circle(600,253,9,C["accent"]); circle(600,253,3,C["surface"])
txt(618,243,"孵化",12,C["accent"],True)
line([(662,253),(715,253)],C["border"],2)
circle(731,253,8,C["surface"],C["border"]); txt(749,243,"产品",12,C["muted"])

# Decision hero
rr((452,292,1528,454),14,C["accent_soft"],C["accent_border"])
rr((452,312,456,434),2,C["accent"])
circle(482,323,14,C["surface"])
txt(482,322,"!",16,C["accent"],True,anchor="mm")
txt(508,309,"需要你的决定",16,C["text"],True)
paragraph(508,340,"MVP 已完成真实 Worker 闭环与并发验证。接下来要确认：它是否真正减少了你的推进负担？",956,14,C["secondary"],False,23,2)
button(508,396,112,"继续验证",True,36,13)
button(632,396,112,"调整方向",False,36,13)
txt(764,405,"暂停 / 归档",12,C["muted"])
txt(1336,405,"查看验证报告  →",12,C["accent"])

# Detail tabs
for x, label in [(452,"概览"),(540,"证据与产物"),(666,"推进记录"),(780,"设置")]:
    txt(x,486,label,13,C["accent"] if label=="概览" else C["secondary"],label=="概览")
line([(452,522),(500,522)],C["accent"],2)
line([(452,523),(1528,523)],C["line"],1)

# Overview: next action
txt(452,550,"下一动作",12,C["muted"])
txt(452,578,"实际体验推进台，确认不读完整对话也能理解进展",17,C["text"],True)
txt(452,612,"下次复盘：2026 年 12 月 2 日",12.5,C["secondary"])
txt(1444,576,"编辑  →",12,C["accent"])
line([(452,650),(1528,650)],C["line"],1)

# Two-column hypothesis and uncertainty, without boxed form fields
circle(462,684,4,C["accent"])
txt(478,674,"价值假设",13.5,C["text"],True)
paragraph(452,708,"把快速记录、动态下一动作和证据时间线放在同一工作台，用户只处理关键决策，也能持续获得可体验的验证成果。",486,14,C["secondary"],False,25)
line([(976,680),(976,802)],C["line"],1)
circle(1006,684,4,C["accent"])
txt(1022,674,"关键不确定性",13.5,C["text"],True)
paragraph(1000,708,"用户能否只凭下一动作、最近结论和待我决策理解进展；动态队列是否足以替代固定项目日历。",496,14,C["secondary"],False,25)

# Latest progress and artifacts
line([(452,824),(1528,824)],C["line"],1)
txt(452,850,"最近进展",13.5,C["text"],True)
chip(1420,844,"已完成",C["success"],C["success_soft"],None,11)
circle(464,889,9,C["success_soft"]); check(464,889)
paragraph(486,878,"9 项测试通过；真实 Host 已拒绝过期表单覆盖，清单与推进台状态同步符合预期。",960,14,C["secondary"],False,24)

txt(452,938,"相关产物",11.5,C["muted"])
rr((452,962,662,1000),9,C["soft"],C["border"])
rr((466,970,478,986),2,None,C["accent"]); line([(469,975),(475,975)],C["accent"],1); line([(469,979),(475,979)],C["accent"],1)
txt(492,973,"实验记录.md",12,C["secondary"])
rr((674,962,852,1000),9,C["soft"],C["border"])
rr((688,974,704,986),2,None,C["accent"]); line([(688,974),(693,970),(699,970),(703,974)],C["accent"],1)
txt(714,973,"插件源码",12,C["secondary"])
txt(1320,974,"查看全部证据  →",12,C["accent"])

# Downsample for crisp antialiasing
img = img.resize((W,H),Image.Resampling.LANCZOS)
img.save(OUT,quality=95)
print(OUT)
