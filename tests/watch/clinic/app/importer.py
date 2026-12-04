import json


def load_record(text):
    """A record sent by the lab system. An empty body means the lab has nothing yet."""
    record = json.loads(text)
    return {"id": record["id"], "result": record.get("result")}
