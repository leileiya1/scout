def invoice_total(order):
    """What the patient pays, in cents. Orders without a discount pay the full price."""
    return sum(line["cents"] for line in order["lines"]) - order["discount"]
