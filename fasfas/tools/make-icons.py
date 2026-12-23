import cairocffi as cairo, math
def draw(c,S,pad=0):
    c.rectangle(0,0,S,S);c.set_source_rgb(1,.773,.122);c.fill();c.save();k=S*(1-pad*2)/100;c.translate(S/2,S/2);c.rotate(-.22);c.scale(k,k);c.translate(-40*1.0,-52)
    def seed():c.move_to(40,2);c.curve_to(58,26,74,44,74,64);c.arc(40,64,34,0,math.pi);c.curve_to(6,44,22,26,40,2);c.close_path()
    seed();c.set_source_rgb(.141,.102,.063);c.fill();seed();c.clip();c.set_source_rgb(1,.953,.816);c.set_line_width(4.6);c.set_line_cap(cairo.LINE_CAP_ROUND)
    c.move_to(40,14);c.curve_to(35,34,24,48,24,66);c.curve_to(24,80,28,86,30,90);c.stroke();c.move_to(40,14);c.curve_to(45,34,56,48,56,66);c.curve_to(56,80,52,86,50,90);c.stroke();c.move_to(40,14);c.line_to(40,96);c.stroke();c.restore()
for s,p in((180,.12),(192,.1),(512,.1)):
    f=cairo.ImageSurface(cairo.FORMAT_ARGB32,s,s);draw(cairo.Context(f),s,p);f.write_to_png(f'public/icons/icon-{s}.png')
f=cairo.ImageSurface(cairo.FORMAT_ARGB32,512,512);draw(cairo.Context(f),512,.2);f.write_to_png('public/icons/maskable-512.png')
open('public/icons/icon.svg','w').write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="26" fill="#FFC51F"/><g transform="rotate(-12 60 60) translate(20 8)"><path d="M40 2C58 26 74 44 74 64A34 34 0 0 1 6 64C6 44 22 26 40 2Z" fill="#241A10"/><path d="M40 14C35 34 24 48 24 66q0 14 6 24M40 14c5 20 16 34 16 52q0 14-6 24M40 14v82" stroke="#FFF3D0" stroke-width="4.5" fill="none" stroke-linecap="round"/></g></svg>')
