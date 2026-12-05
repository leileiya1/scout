// Package cart has the prices of what is in a cart.
package cart

import "sort"

// Item is one line of a cart.
type Item struct {
	Name     string
	Price    int
	Quantity int
}

// Customer is who buys; a guest has no Address.
type Customer struct {
	Name    string
	Address *Address
}

// Address is where it goes.
type Address struct{ City string }

// Total counts quantities.
func Total(items []Item) int {
	sum := 0
	for _, i := range items {
		sum += i.Price * i.Quantity
	}
	return sum
}

// Cheapest names the item with the lowest price.
func Cheapest(items []Item) string {
	sorted := append([]Item(nil), items...)
	sort.Slice(sorted, func(a, b int) bool { return sorted[a].Price < sorted[b].Price })
	return sorted[0].Name
}

// Destination is the city an order goes to.
func Destination(c *Customer) string {
	return c.Address.City
}
