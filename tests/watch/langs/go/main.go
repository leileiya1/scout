package main

import (
	"fmt"
	"log"
	"net/http"

	"example.com/shop/cart"
)

func main() {
	http.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "ok") })
	http.HandleFunc("/total", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, cart.Total([]cart.Item{{Name: "pen", Price: 3, Quantity: 2}}))
	})
	// An empty cart: net/http catches the panic and logs it.
	http.HandleFunc("/cheapest", func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, cart.Cheapest(nil)) })
	// A guest without an address: a nil pointer.
	http.HandleFunc("/destination", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, cart.Destination(&cart.Customer{Name: "guest"}))
	})
	// In a goroutine of its own nobody catches it: the process goes down.
	http.HandleFunc("/later", func(w http.ResponseWriter, r *http.Request) {
		go cart.Destination(&cart.Customer{Name: "guest"})
		fmt.Fprint(w, "queued")
	})
	log.Println("listening")
	log.Fatal(http.ListenAndServe("127.0.0.1:8080", nil))
}
