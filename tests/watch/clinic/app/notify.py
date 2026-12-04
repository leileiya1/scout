import socket


def send_sms(number, text, host="127.0.0.1", port=9):
    """Hands a text message to the SMS gateway."""
    with socket.create_connection((host, port), timeout=2) as s:
        s.sendall(f"{number}:{text}\n".encode())
