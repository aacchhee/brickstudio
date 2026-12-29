"""Note names such as C4 and F#4, tuned by one A4.

Blocks and Python show names. The simulator and the EV3 work with numbers, so a
lesson is translated just before it is simulated or built. A lesson that sets
a4_hz tunes all of its notes with it. In every other lesson A4 is 440 Hz.
Notes and rests measured in beats start at 120 BPM.
"""

import re

from ev3libs.language import SourceProgram, event_initializers, every, parameters
from ev3libs.loops import THINKING, steps
from ev3libs.reader import node

NAMES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
SHIFT = {"": 0, "#": 1, "♯": 1, "b": -1, "♭": -1}
TUNING = "a4_hz"
TEMPO = "tempo_bpm"
A4 = 69


def number(name):
    """C4 is 60. The octave changes at C."""
    found = re.fullmatch(r"([A-Ga-g])([#♯b♭]?)(-?\d)", name.strip()) if isinstance(name, str) else None
    if not found:
        return None
    letter, accidental, octave = found.groups()
    value = (int(octave) + 1) * 12 + NAMES.index(letter.upper()) + SHIFT[accidental]
    return value if 0 <= value <= 127 else None


def name(value):
    return f"{NAMES[value % 12]}{value // 12 - 1}"


def changed(block, change):
    """Copy a statement with its place in the text and on the canvas."""
    new = type(block)(change(block))
    for key in ("line", "path"):
        if hasattr(block, key):
            setattr(new, key, getattr(block, key))
    if hasattr(block, "line"):
        new.origin = block
    for field in ("body", "otherwise"):
        if field in block:
            new[field] = [changed(b, change) for b in block[field]]
    return new


def named(program):
    """Spell each written note in one way: 60, "c4" and "C4" are the same note."""
    def change(block):
        if block.get("op") != "note" or not block.get("args"):
            return block
        first, *rest = block["args"]
        value = first if type(first) is int and 0 <= first <= 127 else number(first)
        return block if value is None else dict(block, args=[name(value), *rest])
    return [changed(stack, change) for stack in program]


def written(build):
    """Build a translated lesson, and point at the student's own step if that fails."""
    def attempt(program):
        try:
            return build(numbered(program))
        except (ValueError, TypeError, ArithmeticError, RecursionError) as error:
            block = getattr(error, "block", None)
            if block is not None:
                error.block = getattr(block, "origin", block)
            raise
    return attempt


def uses_beats(stack):
    """Look for the duration used by the note and rest shortcuts in music.js."""
    if stack["op"] == "define" and TEMPO in parameters(stack["args"][1]):
        return False
    for block in every([stack]):
        if block["op"] in ("note", "wait"):
            duration = block["args"][-1]
            if (isinstance(duration, dict) and duration["op"] == "divide"
                    and duration["args"][1] == node("variable", TEMPO)):
                return True
    return False


def needs_default(program, name):
    """Leave an explicit initial tempo or tuning alone."""
    start, prefix = event_initializers(program)
    if start is None:
        return True
    if any(s["op"].startswith("when") for s in program):
        # A condition can read either setting before the Start stack runs.
        return not any(b["op"] == "set" and b["args"][0] == name for b in prefix)
    for block in start["body"]:
        # Only a reference or a function call can read the old setting.
        # An unrelated calculation must not make a later invalid tuning valid.
        if any(v["op"] == "result" or (v["op"] == "variable" and v["args"][0] == name)
               for v in every([block])):
            return True
        if block["op"] == "set" and block["args"][0] == name:
            return False
        if block["op"] not in ("set", "volume", "delete_all"):
            break
    return True


def notes_before_tuning(program):
    """Notes that can use 440 Hz, including in calls from event conditions.

    Follow a function only if a call can precede the first unconditional
    assignment. A conditional assignment alone cannot rule out the default.
    """
    functions = {s["args"][0]: s for s in program if s["op"] == "define"}
    first = next((s for s in program if s["op"] == "start"), None)
    # A condition can run before Start. Its body runs after the initial
    # assignments, unless Start can pause before reaching the tuning.
    def can_pause(prefix):
        # Calculations, including nested return expressions, take no simulated
        # time. Follow calls once, without recursing through student code.
        pending, seen = [prefix], set()
        while pending:
            body = pending.pop()
            if any(b["op"] not in THINKING | {"volume"} or b["op"] in ("forever", "until")
                   for b in steps(body)):
                return True
            for b in every(body):
                if b["op"] in ("call", "result") and b["args"][0] not in seen:
                    name = b["args"][0]
                    seen.add(name)
                    if name in functions:
                        pending.append(functions[name]["body"])
        return False

    sets_early = False
    for index, step in enumerate(first["body"] if first else ()):
        if step["op"] == "set" and step["args"][0] == TUNING:
            sets_early = not can_pause(first["body"][:index])
            break
    pending = [s for s in program if s["op"] != "define"]
    notes = set()
    while pending:
        stack = pending.pop()
        prefix = [v for v in stack["args"] if isinstance(v, dict)]
        body = stack["body"] if not sets_early or stack is first or stack["op"] == "define" else ()
        for step in body:
            prefix.append(step)
            if step["op"] == "set" and step["args"][0] == TUNING:
                break
        for b in every(prefix):
            if b["op"] == "note":
                notes.add(id(b))
            elif b["op"] in ("call", "result"):
                target = functions.pop(b["args"][0], None)
                if target is not None:
                    pending.append(target)
    return notes


def refuse(message, block):
    error = ValueError(message)
    error.block = block
    raise error


def numbered(program):
    """The same lesson for the simulator and the EV3."""
    # A change is relative to the previous tuning. Leave dynamic range
    # checks to the simulator and EV3 when the possible values are unknown.
    tunings = [b["args"][1] if b["op"] == "set" else None for b in every(program)
               if b["op"] in ("set", "change") and b["args"][0] == TUNING]
    initial = bool(tunings) and needs_default(program, TUNING)
    fixed = [hz for hz in tunings if type(hz) in (int, float)]
    early = notes_before_tuning(program) if initial and len(fixed) == len(tunings) else set()
    with_default = [*fixed, 440]

    def change(block):
        if block["op"] != "note":
            return block
        pitch, seconds = block["args"]
        if isinstance(pitch, str):
            pitch = number(pitch)
            if pitch is None:
                refuse("Use a note name such as C4", block)
        if not tunings:
            return dict(block, args=[pitch, seconds])
        if isinstance(pitch, dict):
            steps = node("divide", node("multiply", node("minus", pitch, A4), node("math", "ln", 2)), 12)
            factor = node("math", "exp", steps)
        else:
            factor = 2 ** ((pitch - A4) / 12)
            possible = with_default if id(block) in early else fixed
            if len(fixed) == len(tunings) and not any(250 <= round(hz * factor) <= 10000 for hz in possible):
                refuse("use a frequency of 250 to 10000 Hz", block)
        hz = node("round", node("multiply", node("variable", TUNING), factor))
        return dict(block, op="beep", args=[hz, seconds])
    stacks = [changed(stack, change) for stack in program]
    start = next((s for s in stacks if s["op"] == "start"), None)
    beats = any(uses_beats(s) for s in program) and needs_default(program, TEMPO)
    if start is None and (initial or beats):
        # An event-only lesson also needs the initial tuning and tempo.
        start = node("start", body=[])
        stacks.insert(0, start)
    if initial:
        start["body"].insert(0, node("set", TUNING, 440))
    if beats:
        start["body"].insert(0, node("set", TEMPO, 120))
    if isinstance(program, SourceProgram):
        return SourceProgram(stacks, program.source, program.shared)
    return stacks
