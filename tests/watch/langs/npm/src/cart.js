// Prices of what is in a cart.
export function total(items) {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0)
}

export function cheapest(items) {
  const sorted = [...items].sort((a, b) => a.price - b.price)
  return sorted[0].name
}
