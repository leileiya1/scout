package com.acme.shop;

import java.util.List;

/** Run with -ea: every check is a plain assert, so nothing has to be downloaded. */
public final class CartTest {
    public static void main(String[] args) {
        var items = List.of(new Cart.Item("pen", 1, 3), new Cart.Item("book", 9, 1));
        assert Cart.total(items) == 12 : "total";
        assert Cart.cheapest(items).equals("pen") : "cheapest";
        assert Cart.averagePrice(items) == 6 : "average";
        System.out.println("ok");
    }
}
