package com.acme.shop;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.logging.Level;
import java.util.logging.Logger;

public final class Server {
    private static final Logger LOG = Logger.getLogger("shop");

    private static String answer(String path) {
        return switch (path) {
            case "/health" -> "ok";
            case "/total" -> String.valueOf(Cart.total(List.of(new Cart.Item("pen", 3, 2))));
            // An empty cart, two ways.
            case "/average" -> String.valueOf(Cart.averagePrice(List.of()));
            case "/cheapest" -> Cart.cheapest(List.of());
            default -> throw new IllegalArgumentException("no such page");
        };
    }

    private static void handle(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        if (path.equals("/thread")) new Thread(() -> Cart.averagePrice(List.of()), "mailer").start();
        String said = "queued";
        int status = 200;
        try {
            if (!path.equals("/thread")) said = answer(path);
        } catch (RuntimeException e) {
            // A wrapped one, as a framework throws it on; and one logged as it is.
            if (path.equals("/cheapest")) LOG.log(Level.SEVERE, "request failed", new IllegalStateException("could not answer", e));
            else LOG.log(Level.SEVERE, "request failed", e);
            said = "error";
            status = 500;
        }
        byte[] body = said.getBytes();
        exchange.sendResponseHeaders(status, body.length);
        try (var out = exchange.getResponseBody()) { out.write(body); }
    }

    public static void main(String[] args) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 8080), 0);
        server.createContext("/", Server::handle);
        server.setExecutor(Executors.newFixedThreadPool(2));
        server.start();
        System.out.println("listening");
    }
}
