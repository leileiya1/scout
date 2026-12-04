# An owned service's passive export, not inspection of another Python process.
import sys, json, threading
print(json.dumps(dict(runtime='cpython',version='.'.join(map(str,sys.version_info[:3])),
                      metrics=dict(allocatedBlocks=sys.getallocatedblocks(),liveThreads=threading.active_count()))))
