// The share of a discount, in whole percent of the full price.
export function saved(full, paid) {
  return Math.round(((full - paid) / full) * 100)
}

// The best offer of a product; a product without offers has none.
export function bestOffer(product) {
  return product.offers.toSorted((a, b) => a.price - b.price)[0].price
}
