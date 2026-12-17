"""Move one lens at fixed camera and compare sky patches on the native GPU."""
import struct, subprocess, tempfile
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    path=Path(tmp)
    commands=[]
    # Static observer. Flags select the bright sky with no foreground streams.
    header=[960,560,960,560,480,280,668,0,1,6,0,0,3.45,1,0,0,0,1,0,0,0,1,2,0,0,0]
    def packet(name,left=340,right=620,reverse=False):
        a=[(left-480)*3.45/668,0,-3.45,.89,0,0,0]
        b=[(right-480)*3.9/668,0,-3.9,1,.48,0,1]
        f=path/name
        f.write_bytes(struct.pack('<40f',*header,*(b+a if reverse else a+b)))
        commands.append(f)
    packet('pair')
    packet('leftOnly',right=1280)
    packet('rightOnly',left=-320)
    # Pass through the midpoint, including exactly superposed axes.
    for i in range(5):packet('fly'+str(i),right=346-i*3)
    packet('return',reverse=True)
    subprocess.run([Path(__file__).resolve().parents[2]/'windows/target/release/examples/render',*commands],check=True)
    def read(name):return (path/(name+'.rgba')).read_bytes()
    pair=read('pair')
    assert pair==read('return')
    def changed(a,b,x,y,w,h):
        return sum(abs(a[i]-b[i])>6 for j in range(y,y+h)
                   for i in range((j*960+x)*4,(j*960+x+w)*4,4))
    for name,x in [('leftOnly',620),('rightOnly',340)]:
        other=read(name)
        # About four shadow radii above/below the centre, away from disk gas.
        delta=sum(changed(pair,other,x-50,y,100,35) for y in (125,400))
        print(name,delta)
        assert delta>60
        assert changed(pair,other,10,40,65,200)==0
    seq=[read('fly'+str(i)) for i in range(5)]
    for a,b in zip(seq,seq[1:]):
        assert 0<changed(a,b,200,120,280,320)<32000
        assert changed(a,b,780,20,150,500)==0
    print('PASS two lenses, moving neighbour, overlap, stationary far sky, order independence')
