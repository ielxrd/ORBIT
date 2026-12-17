"""Native EGL readback. Isolate emitted light, the projected volume and its loop."""
import os, struct, tempfile, subprocess
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    path=Path(tmp)
    commands=[]
    def packet(name,style=0,t=0,x=0,flags=0):
        raw=[960,560,960,560,590,284,668,t,1,flags,x,0,3.45,1,0,0,0,1,0,0,0,1,
             1,0,0,0,-x,0,-3.45,1,0,0,style]
        f=path/name
        f.write_bytes(struct.pack('<33f',*raw))
        commands.append(f)
    packet("off",flags=2)
    for i in range(4): packet(str(i),i)
    packet('cycle',t=192)
    packet('mid',t=17)
    packet('fly',x=1.6)
    packet('bright',flags=4)
    packet('brightOff',flags=6)
    packet('offAgain',flags=2)
    packet('back')
    subprocess.run([Path(__file__).resolve().parents[2]/'windows/target/release/examples/render',*commands],check=True)
    def rect(name,x,y,w,h):
        data=(path/(name+'.rgba')).read_bytes()
        return b''.join(data[(j*960+x)*4:(j*960+x+w)*4] for j in range(y,y+h))
    def region(name):return rect(name,205,340,215,155)
    def diff(a,b):
        return sum(abs(x-y)>6 for x,y in zip(a,b))
    assert region('off')==region('offAgain')
    assert diff(region('0'),region('off'))>1000
    assert diff(region('bright'),region('brightOff'))>1000
    patch=lambda name:rect(name,35,100,100,110)
    assert patch('off')==patch('0')
    # Mipmapped bloom may move the last bit of an 8-bit channel.
    assert max(abs(a-b) for a,b in zip(patch('bright'),patch('brightOff')))<=1
    assert sum(patch('bright')[0::4])>sum(patch('0')[0::4])
    print('PASS cold start without attractor, sky brightness, cache on/off/on')
    assert region('0')==region('back')
    assert diff(region('0'),region('mid'))>1000
    assert diff(region('0'),region('fly'))>1000
    assert diff(region('0'),region('cycle'))<15
    results=[]
    for i in range(4):
        name=str(i)
        # Glow from the luminous ring can reach the lower corner of the
        # integration region. Compare a distant sky patch byte for byte.
        assert rect(name,35,100,100,110)==rect('0',35,100,100,110)
        assert diff(region(name),region('0'))==0
        # y=270 crosses foreground accretion gas. Sample the unobscured shadow above it.
        assert rect(name,587,280,6,6)==rect('0',587,280,6,6)
        assert max(rect(name,587,280,6,6)[0::4])<5
        light=rect(name,525,230,130,94)
        results.append([sum(light[j::4]) for j in range(3)])
    orange,blue,red,white=results
    assert orange[0]>orange[1]>orange[2] and blue[2]>blue[1]>blue[0] and red[0]/red[2]>orange[0]/orange[2]
    assert max(white)/min(white)<1.12,results
    print('PASS 4 spectra, constant shadow and sky, depth parallax, 192s loop', results)
