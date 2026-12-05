import { bestOffer, saved } from '@shop/pricing'

export function line(product) {
  const price = bestOffer(product)
  return price === null ? `${product.name}: sold out` : `${product.name}: ${price}, ${saved(product.full, price)}% off`
}
