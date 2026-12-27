import json,struct,numpy as np,cv2,io
P='../../www/models/robot.glb'
def load(path=P):
    d=open(path,'rb').read();n=struct.unpack('<I',d[12:16])[0];j=json.loads(d[20:20+n]);off=20+n+8
    T={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32};N={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
    def acc(i):
        a=j['accessors'][i];b=j['bufferViews'][a['bufferView']];t=T[a['componentType']];k=N[a['type']];sz=np.dtype(t).itemsize*k;st=b.get('byteStride',sz)
        o=off+b.get('byteOffset',0)+a.get('byteOffset',0);raw=np.frombuffer(d,np.uint8,count=st*(a['count']-1)+sz,offset=o)
        idx=(np.arange(a['count'])[:,None]*st+np.arange(sz)[None]).ravel();v=raw[idx].tobytes();v=np.frombuffer(v,t).reshape(a['count'],k).astype(np.float64 if t==np.float32 else np.int64)
        if a.get('normalized'):v=v/np.iinfo(t).max
        return v
    p=j['meshes'][0]['primitives'][0];A=p['attributes']
    sk=j['skins'][0];names=[j['nodes'][q].get('name','') for q in sk['joints']]
    return dict(j=j,pos=acc(A['POSITION']).astype(float),nor=acc(A['NORMAL']).astype(float),uv=acc(A['TEXCOORD_0']).astype(float),jo=acc(A['JOINTS_0']),we=acc(A['WEIGHTS_0']).astype(float),idx=acc(p['indices']).reshape(-1,3).astype(int),names=names,ibm=acc(sk['inverseBindMatrices']).reshape(-1,4,4))
if __name__=='__main__':
    g=load();print(g['pos'].min(0),g['pos'].max(0),g['uv'].min(0),g['uv'].max(0),g['j'].get('extensionsUsed'),g['j']['materials'][0]['pbrMetallicRoughness'])
    dom=g['jo'][np.arange(len(g['pos'])),g['we'].argmax(1)]
    for k in range(len(g['names'])):
        m=dom==k
        if m.sum()>8:print(g['names'][k],m.sum(),g['pos'][m].min(0).round(3),g['pos'][m].max(0).round(3))
