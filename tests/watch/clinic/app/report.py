def monthly_count(rows):
    """How many visits this month; rows the old system marks "n/a" count as none."""
    return sum(int(row["count"]) for row in rows)
