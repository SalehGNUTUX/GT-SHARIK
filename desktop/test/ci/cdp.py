# runs a JS expression in the emulator app's page (debug build only)
import sys,json,socket,urllib.request,base64,os,struct
t=json.load(urllib.request.urlopen('http://127.0.0.1:9333/json'))[0]['webSocketDebuggerUrl']
path='/'+t.split('/',3)[3]; s=socket.create_connection(('127.0.0.1',9333),10); s.settimeout(40)
s.sendall((f'GET {path} HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\nSec-WebSocket-Version: 13\r\n\r\n').encode())
b=b''
while b'\r\n\r\n' not in b: b+=s.recv(4096)
b=b.split(b'\r\n\r\n',1)[1]
m=json.dumps({'id':1,'method':'Runtime.evaluate','params':{'expression':sys.argv[1],'awaitPromise':True,'returnByValue':True,'userGesture':True}}).encode()
k=os.urandom(4); n=len(m); h=b'\x81'+(bytes([0x80|n]) if n<126 else b'\xfe'+struct.pack('>H',n)); s.sendall(h+k+bytes(c^k[i%4] for i,c in enumerate(m)))
def need(n):
    global b
    while len(b)<n: b+=s.recv(65536)
    r,b2=b[:n],b[n:]; globals()['b']=b2; return r
while True:
    h=need(2); n=h[1]&127
    if n==126: n=struct.unpack('>H',need(2))[0]
    elif n==127: n=struct.unpack('>Q',need(8))[0]
    d=json.loads(need(n))
    if d.get('id')==1: r=d['result']; print(json.dumps(r.get('result',{}).get('value',r),ensure_ascii=False)); break
