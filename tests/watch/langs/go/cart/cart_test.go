package cart

import "testing"

func TestTotal(t *testing.T) {
	if got := Total([]Item{{"pen", 3, 2}}); got != 6 {
		t.Fatalf("got %d", got)
	}
}

func TestCheapest(t *testing.T) {
	if got := Cheapest([]Item{{"book", 9, 1}, {"pen", 1, 1}}); got != "pen" {
		t.Fatalf("got %s", got)
	}
}
