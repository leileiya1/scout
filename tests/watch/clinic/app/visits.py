def average_wait(visits):
    """Average minutes a patient waited today, shown on the front desk screen."""
    return sum(v["waited"] for v in visits) / len(visits)
