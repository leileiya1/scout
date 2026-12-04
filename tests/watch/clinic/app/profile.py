def display_name(user):
    """The name shown on the patient card: the nickname if one was given, else the full name."""
    return user.get("nickname").strip() or user["name"]
