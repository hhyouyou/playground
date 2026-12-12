from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

ROOT = Path(r"C:\Users\dongj\Documents\MyProject\playgrand\workbench-mvp\design")
FONT = r"C:\Windows\Fonts\msyh.ttc"
BOLD = r"C:\Windows\Fonts\msyhbd.ttc"
W, H = 1600, 1300
img = Image.new("RGB", (W,H), "#F0F2F5")
d = ImageDraw.Draw(img)

def f(size,bold=False): return ImageFont.truetype(BOLD if bold else FONT,size)
def text(x,y,value,size=14,color="#24262B",bold=False): d.text((x,y),value,font=f(size,bold),fill=color)

text(40,26,"推进台配色方案",28,"#24262B",True)
text(40,69,"同一布局、同一信息层级，只比较色彩带来的不同气质",14,"#737982")

items = [
    ("iris", "01  鸢尾紫", "当前方案 · 轻盈、创造力", "#6558D9"),
    ("ocean", "02  海蓝青绿", "推荐 · 清晰、专业、耐看", "#2F6FDB"),
    ("warm", "03  米白陶橙", "温暖、个人化、低压", "#B9623C"),
    ("dark", "04  石墨深色", "沉浸、聚焦、科技感", "#8290FF"),
]
positions = [(40,120),(820,120),(40,700),(820,700)]
thumb_w, thumb_h = 740, 509
for (scheme,title,desc,color),(x,y) in zip(items,positions):
    d.ellipse((x,y+4,x+12,y+16),fill=color)
    text(x+22,y-3,title,19,"#24262B",True)
    text(x+22,y+28,desc,13,"#737982")
    ty = y+58
    source = Image.open(ROOT / f"idea-workbench-{scheme}.png").convert("RGB").resize((thumb_w,thumb_h),Image.Resampling.LANCZOS)
    mask = Image.new("L",(thumb_w,thumb_h),0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle((0,0,thumb_w-1,thumb_h-1),radius=14,fill=255)
    img.paste(source,(x,ty),mask)
    d.rounded_rectangle((x,ty,x+thumb_w-1,ty+thumb_h-1),radius=14,outline="#D8DCE2",width=1)

out = ROOT / "idea-workbench-color-comparison.png"
img.save(out,quality=95)
print(out)
