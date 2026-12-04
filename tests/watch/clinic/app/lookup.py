CODES = {"A01": "checkup", "B12": "vaccination"}


def service_name(code):
    """The service a booking code stands for."""
    return CODES[code]
