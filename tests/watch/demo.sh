#!/bin/sh
# Create a demo project with a real bug, plus a local bare repo as its remote. Usage: demo.sh <new-dir>
set -eu
root=$1
mkdir "$root"
root=$(cd "$root" && pwd -P)
git init -q --bare -b main "$root/remote.git"
git init -q -b main "$root/shop"
cd "$root/shop"
git config user.name demo
git config user.email demo@example.invalid
mkdir shop tests
touch shop/__init__.py tests/__init__.py
printf '.aiops/\n__pycache__/\n' > .gitignore
cat > shop/cart.py <<'PY'
def average_price(items):
    """Average unit price shown on the cart page, in cents."""
    total = sum(item["price"] * item["qty"] for item in items)
    count = sum(item["qty"] for item in items)
    return total // count
PY
cat > shop/coupon.py <<'PY'
COUPONS = {"WELCOME": {"percent": 10}}


def discount_percent(code):
    """Discount for a coupon the customer typed in; an unknown coupon gives no discount."""
    return COUPONS[code]["percent"]
PY
cat > shop/payment.py <<'PY'
def refund_cents(order):
    """What to pay back. The handling fee is kept; an order without a fee is refunded in full."""
    return sum(item["price"] * item["qty"] for item in order["items"]) - order["fee"]
PY
cat > shop/service.py <<'PY'
from shop.cart import average_price
from shop.coupon import discount_percent
from shop.payment import refund_cents


def cart_page(items):
    return {"items": len(items), "average": average_price(items)}


def apply_coupon(total, code):
    return total * (100 - discount_percent(code)) // 100


def refund(order):
    return {"refund": refund_cents(order)}
PY
mkdir -p .github/workflows
cat > .github/workflows/test.yml <<'YML'
name: test
on: pull_request
permissions:
  contents: read
jobs:
  unittest:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
      - run: python3 -m unittest
YML
cat > tests/test_cart.py <<'PY'
import unittest

from shop.service import cart_page


class CartTest(unittest.TestCase):
    def test_average(self):
        page = cart_page([{"price": 100, "qty": 1}, {"price": 200, "qty": 1}])
        self.assertEqual(page, {"items": 2, "average": 150})


if __name__ == "__main__":
    unittest.main()
PY
printf '# shop\n\nRun tests: python3 -m unittest\n' > README.md
git add . && git commit -qm 'shop demo'
git remote add origin "$root/remote.git"
git push -qu origin main
echo "$root/shop"
