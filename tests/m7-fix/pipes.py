"""Controlled OS pipes. No ssh executable, interfaces or external files opened."""
import subprocess as sp,sys,time
from host_receipt import bounded
for name,code,deadline,cancel,want in [
    ('exact cap',"import os;os.write(1,b'x'*512)",2,False,b'x'*512),
    ('multiple chunks one byte over',"import os;os.write(1,b'x'*513)",2,False,None),
    ('stderr first byte',"import os,time;os.write(2,b'x'*8192);time.sleep(8)",2,False,None),
    ('timeout without output',"import time;time.sleep(8)",.08,False,None),
    ('cancel active producer',"import time;time.sleep(8)",2,True,None),
    ('bad exit',"import sys;sys.exit(3)",2,False,None)]:
    start=time.monotonic();p=sp.Popen([sys.executable,'-IB','-c',code],stdout=sp.PIPE,stderr=sp.PIPE)
    actual=bounded(p,start+deadline,lambda:cancel and time.monotonic()-start>.04)
    assert actual==want and p.poll() is not None and time.monotonic()-start<1.5
    print('PASS',name,'OS producer reaped')
