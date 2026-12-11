"""Independent replay of the public Ashen Gate tabletop practice journal.

Python 3.10+ standard library. Mirrors tabletop-rules-v1/ashen-gate-content-v1.
No hosted gameplay authority, network, model, storage writes or arbitrary state
imports. Only a bounded action journal is accepted, replayed from seed 17.
"""
import argparse
import copy
import json
import re
import sys

REGIONS = {
    "gatehouse": ("lantern-market", "ashfield-crossing"),
    "lantern-market": ("gatehouse", "watchtower", "whisper-grove"),
    "watchtower": ("lantern-market", "whisper-grove"),
    "whisper-grove": ("lantern-market", "watchtower", "old-archive"),
    "old-archive": ("whisper-grove", "ashfield-crossing"),
    "ashfield-crossing": ("gatehouse", "old-archive"),
}
COPIES = {"scout": 3, "focus": 3, "guard": 2, "parley": 2, "mend": 2}
CARDS = [f"{card}:{n}" for card, count in COPIES.items() for n in range(1, count + 1)]
MASK = 0xffffffff
FIELDS = {"MOVE": "destination", "PLAY_CARD": "card_id", "END_TURN": None, "RESTART": None}


def shuffle(cards, seed, round_no):
    deck = list(cards)
    cursor = (seed ^ ((round_no + 1) * 0x9e3779b9)) & MASK
    cursor = cursor or 0x6d2b79f5
    for i in range(len(deck) - 1, 0, -1):
        cursor = (cursor ^ (cursor << 13)) & MASK
        cursor ^= cursor >> 17
        cursor = (cursor ^ (cursor << 5)) & MASK
        j = cursor % (i + 1)
        deck[i], deck[j] = deck[j], deck[i]
    return deck


def draw(state):
    while len(state["hand"]) < 3:
        if not state["deck"]:
            if not state["discard"]:
                break
            state["reshuffleCount"] += 1
            state["deck"] = shuffle(state["discard"], state["seed"], state["reshuffleCount"])
            state["discard"] = []
        state["hand"].append(state["deck"].pop(0))


def start(seed=17):
    if type(seed) is not int or not 1 <= seed <= MASK:
        raise ValueError("invalid_seed")
    state = {
        "scenarioId": "ashen-gate-broken-seal", "rulesetVersion": "tabletop-rules-v1",
        "contentVersion": "ashen-gate-content-v1", "seed": seed, "reshuffleCount": 0,
        "attempt": 1, "revision": 0, "status": "active", "outcome": None,
        "day": 1, "turnNo": 1, "actionPoints": 3, "location": "gatehouse", "health": 4,
        "deck": shuffle(CARDS, seed, 0), "hand": [], "discard": [],
        "objectives": {"watchtower": False, "wardKey": False, "sealRestored": False},
        "events": {"supplyFound": False, "guardPending": False, "guardCleared": False},
        "moves": 0, "cardsPlayed": 0,
        "history": [{"revision": 0, "attempt": 1, "day": 1, "type": "START",
                     "detail": "ashen-gate-broken-seal"}],
    }
    draw(state)
    return state


def clean(action):
    if not isinstance(action, dict) or not isinstance(action.get("type"), str) or action["type"] not in FIELDS:
        raise ValueError("local_save_invalid")
    field = FIELDS[action["type"]]
    if set(action) != ({"type", field} if field else {"type"}):
        raise ValueError("local_save_invalid")
    if field and (not isinstance(action[field], str) or len(action[field].encode("utf-16-le", "surrogatepass")) > 160):
        raise ValueError("local_save_invalid")
    return action


def record(state, kind, detail):
    state["revision"] += 1
    state["history"].append({"revision": state["revision"], "attempt": state["attempt"],
                             "day": state["day"], "type": kind, "detail": detail})
    return state


def transition(previous, action):
    action = clean(action)
    kind = action["type"]
    if kind == "RESTART":
        if previous["status"] == "active":
            raise ValueError("session_not_finished")
        state = start(previous["seed"])
        state["attempt"] = previous["attempt"] + 1
        state["revision"] = previous["revision"]
        state["history"] = copy.deepcopy(previous["history"])
        return record(state, kind, "new_attempt")
    if previous["status"] != "active":
        raise ValueError("session_finished")
    state = copy.deepcopy(previous)
    if kind == "MOVE":
        dest = action["destination"]
        if dest not in REGIONS:
            raise ValueError("unknown_region")
        if state["events"]["guardPending"]:
            raise ValueError("resolve_crossing_first")
        if dest not in REGIONS[state["location"]]:
            raise ValueError("nonadjacent_move")
        if state["actionPoints"] < 1:
            raise ValueError("insufficient_action_points")
        state["actionPoints"] -= 1
        state["location"] = dest
        state["moves"] += 1
        if dest == "watchtower":
            state["objectives"]["watchtower"] = True
        if dest == "whisper-grove" and not state["events"]["supplyFound"]:
            state["events"]["supplyFound"] = True
            state["health"] = min(5, state["health"] + 1)
        if dest == "ashfield-crossing" and not state["events"]["guardCleared"]:
            state["events"]["guardPending"] = True
        return record(state, kind, dest)
    if kind == "PLAY_CARD":
        card = action["card_id"]
        if card not in state["hand"]:
            raise ValueError("card_not_in_hand")
        card_type = card.split(":")[0]
        if state["actionPoints"] < 1:
            raise ValueError("insufficient_action_points")
        if card_type == "focus" and (state["location"] != "old-archive" or
                                    not state["objectives"]["watchtower"] or state["objectives"]["wardKey"]):
            raise ValueError("ward_key_prerequisite")
        if card_type in ("guard", "parley") and not state["events"]["guardPending"]:
            raise ValueError("no_crossing_to_resolve")
        if card_type == "mend" and (state["location"] != "gatehouse" or not state["objectives"]["wardKey"]):
            raise ValueError("seal_prerequisite")
        state["actionPoints"] -= 1
        state["hand"].remove(card)
        state["cardsPlayed"] += 1
        if card_type == "scout":
            draw(state)
        if card_type == "focus":
            state["objectives"]["wardKey"] = True
        if card_type in ("guard", "parley"):
            state["events"]["guardPending"] = False
            state["events"]["guardCleared"] = True
        if card_type == "mend":
            state["objectives"]["sealRestored"] = True
            state["status"] = "won"
            state["outcome"] = "seal_restored"
        state["discard"].append(card)
        return record(state, kind, card_type)
    if state["day"] == 3:
        state["status"] = "lost"
        state["outcome"] = "third_nightfall"
        state["actionPoints"] = 0
        return record(state, kind, "third_nightfall")
    state["day"] += 1
    state["turnNo"] += 1
    state["actionPoints"] = 3
    state["discard"].extend(state["hand"])
    state["hand"] = []
    draw(state)
    return record(state, kind, "new_day")


def replay(journal):
    if (not isinstance(journal, dict) or set(journal) != {"version", "actions"} or
            type(journal["version"]) is not int or journal["version"] != 1 or
            not isinstance(journal["actions"], list) or len(journal["actions"]) > 256):
        raise ValueError("local_save_invalid")
    state = start()
    for action in journal["actions"]:
        state = transition(state, action)
    return {"state": state, "actions": journal["actions"]}


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("local_save_invalid")
        result[key] = value
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    try:
        raw = sys.stdin.buffer.read(65537)
        if len(raw) > 65536:
            raise ValueError("local_save_invalid")
        result = replay(json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object))
        print(json.dumps(result, ensure_ascii=True, indent=2, allow_nan=False))
    except (ValueError, UnicodeError, RecursionError, TypeError) as exc:
        print("local_save_invalid: " + str(exc), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
