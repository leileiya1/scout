"""Runs in the test container. Kept outside /app, so only the shop's own frames count as project code."""
import os, random, time, traceback
from shop.service import apply_coupon, cart_page, refund

def asked(name):
    if os.path.exists(f"/tmp/{name}"):
        os.remove(f"/tmp/{name}")
        return True

print("shop up", flush=True)
while True:
    for name, call in {"empty-cart": lambda: cart_page([]), "coupon": lambda: apply_coupon(100, "SPRING"), "refund": lambda: refund({"items": [{"price": 100, "qty": 2}]})}.items():
        if asked(name):
            try:
                call()
            except Exception:
                traceback.print_exc()
    if asked("traffic"):
        for _ in range(20000):
            print(f'10.0.{random.randrange(256)}.{random.randrange(256)} - "GET /cart/{random.randrange(10**6)} HTTP/1.1" '
                  f'{random.choice([200, 200, 200, 304, 404])} {random.randrange(9000)} "Mozilla/5.0 (X11; Linux x86_64)" {random.random():.3f}s')
        print("traffic done", flush=True)
    if asked("leak"):
        hog = []
        while True:
            hog.append(bytearray(4 << 20))
            time.sleep(0.02)
    time.sleep(0.2)
