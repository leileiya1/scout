package com.acme.shop;

import java.util.Comparator;
import java.util.List;

/** Prices of what is in a cart. */
public final class Cart {
    public record Item(String name, int price, int quantity) {}

    private Cart() {}

    public static int total(List<Item> items) {
        return items.stream().mapToInt(i -> i.price() * i.quantity()).sum();
    }

    public static String cheapest(List<Item> items) {
        return items.stream().min(Comparator.comparingInt(Item::price)).get().name();
    }

    public static int averagePrice(List<Item> items) {
        return total(items) / items.size();
    }
}
