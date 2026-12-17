"""Small deterministic EGL probes. Run on Linux after cargo build --release --example render."""
from pathlib import Path
import tempfile, struct, subprocess

with tempfile.TemporaryDirectory() as work:
    base=Path(work)
    inputs=[]
    for name,depth,t,width in [('empty',0,0,960),('far',5,0,960),('near',2,0,960),('time',0,10,960),('resize',0,2,640),('repeat',0,0,960)]:
        data=[width,560,960,560,590,284,668,t,1,0,0,0,3.45,1,0,0,0,1,0,0,0,1,1,int(depth>0),0,0,0,0,-3.45,1,0,0,0]
        if depth:
            r=depth*.022
            data.extend([590,284,668*.022,depth,r,0,0,-depth/r,1,1,.8,.2,.3,1,0,0,1,0])
        inputs.append(base/name)
        inputs[-1].write_bytes(struct.pack('<%df'%len(data),*data))
    subprocess.run([Path(__file__).resolve().parents[2]/'windows/target/release/examples/render',*inputs],check=True)
    def read(name,x=580,y=266,w=20,h=20):
        data=(base/(name+'.rgba')).read_bytes()
        return b''.join(data[(j*960+x)*4:(j*960+x+w)*4] for j in range(y,y+h))
    assert read('empty')==read('far')==read('repeat')
    assert max(abs(a-b) for a,b in zip(read('empty'),read('near')))>50
    assert (base/'resize.rgba').stat().st_size==640*560*4
    a,b=(read(name,240,380,195,120) for name in ('empty','time'))
    delta=sum(abs(x-y)>6 for x,y in zip(a,b))
    assert delta>150,delta
    assert read('empty',810,415)==read('time',810,415)
    print('PASS native depth, animated attractor, quiet background, resize, repeat')
