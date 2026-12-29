"""Note names such as C4 and F#4, tuned by one A4.

Blocks and Python show names. The simulator and the EV3 work with numbers, so a
lesson is translated just before it is simulated or built. A lesson that sets
a4_hz tunes all of its notes with it. In every other lesson A4 is 440 Hz.
"""

import re

from ev3libs.language import SourceProgram, every
from ev3libs.reader import node

NAMES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
SHIFT = {"": 0, "#": 1, "♯": 1, "b": -1, "♭": -1}
TUNING = "a4_hz"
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


def default_tuning(stacks):
    """Notes before the first a4_hz sound at 440 Hz, as they do without it."""
    start = next((s for s in stacks if s["op"] == "start"), None)
    if start is None:
        return False
    for block in start["body"]:
        if block["op"] == "set" and block["args"][0] == TUNING:
            return False
        if block["op"] not in ("set", "volume", "delete_all"):
            break
    return True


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
    initial = bool(tunings) and default_tuning(program)
    if initial:
        tunings.append(440)
    fixed = [hz for hz in tunings if type(hz) in (int, float)]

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
            if len(fixed) == len(tunings) and not any(250 <= round(hz * factor) <= 10000 for hz in fixed):
                refuse("use a frequency of 250 to 10000 Hz", block)
        hz = node("round", node("multiply", node("variable", TUNING), factor))
        return dict(block, op="beep", args=[hz, seconds])
    stacks = [changed(stack, change) for stack in program]
    if initial:
        start = next(s for s in stacks if s["op"] == "start")
        start["body"].insert(0, node("set", TUNING, 440))
    if isinstance(program, SourceProgram):
        return SourceProgram(stacks, program.source, program.shared)
    return stacks
