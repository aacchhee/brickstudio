"""Every name in every role: blocks, Python, a saved file, the simulator and Check must agree.

One name is used for a variable, a list, a My Block and an input at the same time, in all
combinations, or two names each stand for several things. The suite takes a sample of them.
python -m tests.test_studio_names 0 4 runs the first of four parts of the whole set.
"""

from itertools import chain, product
import sys
import unittest

from studio.api import respond
from studio.language import HEAD, composed, names_of

# Words that Python or the reader uses, names that a new block has, and letters with two spellings.
WORDS = ("max", "min", "sum", "int", "len", "str", "list", "abs", "print", "bool", "time", "math", "random", "studio",
         "lesson", "classroom", "ClassroomRobot", "__name__", "score", "scores", "greet", "value", "x", "x_2", "max_2", "g", "g_x", "count",
         "line", "kept", "a4_hz", "write", "Zähler", "Za\u0308hler", "ﬁ", "å" * 40)
VARIABLE = (None, "set", "never set", "changed", "set inside", "read, set inside", "set, changed inside", "read inside, set later")
LIST = (None, "filled", "filled inside", "never filled")
VALUES = {"number": (3, 7), "decimal": (2.5, -1.5), "text": ("a", "b"),
          "yes/no": (dict(op="greater", args=[2, 1]), dict(op="less", args=[2, 1])),
          "mixed": (5, dict(op="greater", args=[2, 1]))}


def step(op, *args, **more):
    return dict(op=op, args=list(args), **more)


def lesson(name, variable, items, block, inside, words, kind, wheels):
    """One lesson. The name stands for everything that is not None or False."""
    first, second = VALUES[kind]
    read, helper = step("variable", name), "g" if name != "g" else "h"
    start = [step("wheels", "A", "D"), step("start_drive", 0, 20)] if wheels else []
    body = []           # of the other My Block
    if variable and variable.startswith("set") and variable != "set inside":
        start.append(step("set", name, first))
    if variable in ("read, set inside", "read inside, set later"):
        start.append(step("write", read, 1))
    if variable in ("changed", "set, changed inside"):
        body.append(step("change", name, second))
    if variable in ("set inside", "read, set inside"):
        body.append(step("set", name, second))
    unset = variable == "never set"     # The lesson stops where it reads the name, so that comes last.
    if variable and (inside or not unset):
        body.append(step("write", read, 2))
    if items in ("filled", "filled inside"):
        (start if items == "filled" else body).extend([step("append", first, name), step("append", second, name)])
    start.append(step("call", helper, second if inside else ""))
    if variable == "read inside, set later":
        start += [step("set", name, second), step("call", helper, second if inside else "")]
    if variable and not unset:
        start.append(step("write", read, 3))
    if items:
        shown = [step("contains", second, name), step("size", name)]
        if words and kind != "text":
            shown.append(step("total", name))
        if words and items != "never filled":
            shown.append(step("find", second, name))
            shown += [step("highest", name), step("lowest", name)] if kind != "text" else []
        start += [step("write", v, 4) for v in shown]
        body.append(step("write", shown[-1], 5))
    if words and variable and not unset:
        start += [step("write", step("or", read, read), 10), step("set", "both", step("and", read, True))]
        start.append(step("write", step("plus", step("less", 1, 2), step("variable", "both")), 11))
    if words:
        start += [step("write", v, 6) for v in (step("most", 5, 6), step("least", 5, 6), step("trunc", 2.5))]
    if block:
        start += [step("write", step("result", name, first), 7), step("call", name, first)]
    if unset:
        start.append(step("write", step("plus", read, 1), 3))
    if inside:
        body += [step("set", name, first), step("write", read, 8)]
    stacks = [step("start", body=start), step("define", helper, name if inside else "", body=body or [step("wait", 0)])]
    if block:
        stacks.append(step("define", name, "a", body=[step("write", step("variable", "a"), 9), step("return", 99)]))
    return stacks


def lessons():
    for name, options in product(WORDS, product(VARIABLE, LIST, (False, True), (False, True), (False, True))):
        for i, kind in enumerate(VALUES):
            yield lesson(name, *options, kind, wheels=i % 2)


PAIRS = (("max", "x"), ("x", "x_2"), ("max", "max_2"), ("list", "sum"), ("int", "time"), ("score", "greet"), ("g", "g_x"),
         ("classroom", "lesson"), ("Zähler", "Za\u0308hle"), ("tick", "max"))
ROLES = tuple(product((False, True), repeat=4))      # variable, list, My Block, input of the other's My Block


def pair(names, roles, event):
    """Two names. Each stands for several things, and each has a My Block that uses the other."""
    start, stacks = [], []
    for i, (name, other, (variable, items, block, _), (*_, given)) in enumerate(zip(
            names, names[::-1], roles, roles[::-1])):
        read = step("variable", name)
        if variable:
            start += [step("set", name, i + 5), step("change", name, 2)]
        if items:
            start += [step("append", i + 1, name), step("append", 9, name)]
            start.append(step("write", step("find", 9, name), 1))
        # The input of this My Block has the other name.
        body = [step("write", step("variable", other), 2)] if given else []
        if variable:
            body += [step("change", name, 1), step("write", read, 3)]
        if items:
            body.append(step("write", step("highest", name), 4))
        body.append(step("return", step("or", step("variable", other), step("less", 2, 1)) if given else 3))
        if block:
            stacks.append(step("define", name, other if given else "", body=body))
            start.append(step("write", step("or", step("result", name, 4 if given else ""), step("greater", 1, 2)), 5))
            start.append(step("write", step("result", name, 0 if given else ""), 6))
        if variable:
            start.append(step("write", step("most", read, 1), 7))
        if items:
            start.append(step("write", step("contains", read if variable else 2, name), 8))
    if event:
        start.append(step("broadcast_wait", names[0]))
        stacks.append(step("receive", names[0], body=[b for b in start if b["op"] == "write"]))
    return [step("start", body=start), *stacks]


def pairs():
    for names, first, second, event in product(PAIRS, ROLES, ROLES, (False, True)):
        yield pair(names, (first, second), event)


def reply(method, **request):
    return respond(dict(method=method, **request))


def shown(program):
    """What the lesson writes in the simulator, or the reason that it stops."""
    try:
        out = reply("simulate", program=program)
    except ValueError as error:
        return str(error)
    return out["problem"]["code"] if "problem" in out else [e[1:] for e in out["events"]]


def checked(program):
    """What Check says: the motors of the lesson, or the reason that it is refused."""
    try:
        return reply("compile", program=program)["mask"]
    except ValueError as error:
        return str(error)


def roles(program):
    return sorted((kind, function is not None) for kind, function, _ in names_of(program))


def faults(program):
    """Everything that does not agree."""
    result, robot = shown(program), checked(program)
    text = reply("convert", program=program)["source"]
    back = reply("convert", source=text)
    if "pythonOnly" in back:
        return ["Python only"]
    again = back["program"]
    found = []
    if shown(again) != result:
        found.append(f"simulated {result}, after Python {shown(again)}")
    if checked(again) != robot:
        found.append(f"checked {robot}, after Python {checked(again)}")
    if not back["keeps"] or reply("convert", program=again, previous=text)["source"] != text:
        found.append("the text changes without an edit")
    if reply("convert", program=again)["source"] != text:
        found.append("the text is not stable")
    saved = reply("wrap", source=text)["source"]
    if not saved.startswith(HEAD) or reply("unwrap", source=saved)["source"] != text:
        found.append("the saved file is not the same lesson")
    elif shown(reply("convert", source=saved)["program"]) != result:
        found.append("the saved file does something else")
    edit = [dict(s, body=[*s["body"], step("write", step("most", 1, 2), 12)]) if s["op"] == "start" else s for s in again]
    edited = reply("convert", program=edit, previous=text)["source"]
    if shown(reply("convert", source=edited)["program"]) != shown(edit):
        found.append("an edit in blocks changes the result")
    if roles(again) != roles(composed(program)):
        found.append(f"{names_of(program)} became {names_of(again)}")
    names = [name for _, _, name in names_of(composed(program))]
    kept = {name for _, _, name in names_of(again)}
    if len(set(names)) == len(names) and not set(names) & set(WORDS[:WORDS.index("score")]) and kept != set(names):
        found.append(f"names {names} became {kept}")
    return found and [*found, text]


def places():
    """An input that is called like a variable, a list or a My Block which holds something else."""
    n = step("variable", "size")
    uses = [step(op, *args) for op in ("plus", "minus", "multiply", "divide", "mod", "less", "equal", "most", "least")
            for args in ((n, 2), (2, n), (n, n))] + [step("trunc", n), step("round", n), step("math", "abs", n), step("not", n),
                                                     step("length", n), step("join", n, "!"), step("or", n, 0)]
    for (kind, (first, _)), use, inner in product(VALUES.items(), uses, (False, True)):
        body = [step("return", use)]
        if inner:       # the block works on, with the input as its own variable
            body.insert(0, step("set", "size", step("plus", n, 1)))
        for outside in ([step("set", "size", first)], [step("append", first, "size")],
                        [step("set", "size", first), step("append", 3, "size")]):
            read = [step("write", n, 2)] if outside[0]["op"] == "set" else []
            yield [step("start", body=[*outside, step("write", step("result", "work", 4), 1), *read]),
                   step("define", "work", "size", body=body)]


class EveryName(unittest.TestCase):
    def test_a_sample_of_all_names_roles_and_values(self):
        for i, program in enumerate(lessons()):
            if i % 997 == 0:
                with self.subTest(program=program):
                    self.assertEqual(faults(program), [])

    def test_an_input_called_like_something_else(self):
        for i, program in enumerate(places()):
            if i % 11 == 0:
                with self.subTest(program=program):
                    self.assertEqual(faults(program), [])

    def test_a_sample_of_two_names(self):
        for i, program in enumerate(pairs()):
            if i % 251 == 0:
                with self.subTest(program=program):
                    self.assertEqual(faults(program), [])


if __name__ == "__main__":
    part, parts = map(int, sys.argv[1:])
    count = bad = 0
    for i, program in enumerate(chain(places(), pairs(), lessons())):
        if i % parts == part:
            count += 1
            try:
                found = faults(program)
            except Exception as error:
                found = [f"{type(error).__name__}: {error}"]
            if found:
                bad += 1
                print(i, *found, sep="\n    ")
    print(count, "lessons,", bad, "with a fault")
