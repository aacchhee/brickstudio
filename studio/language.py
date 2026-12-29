"""Convert lesson programs to Python for the editor and for exported files."""

from textwrap import dedent, indent
from unicodedata import normalize

from ev3libs.language import (MAX_SOURCE_CHARS, OPS, Located, SourceProgram, event_initializers, every, parameters,
                              render, suite, tidy, validate)
from ev3libs.language import from_python as parse_python, stacks_of as read_stacks
from ev3libs.operations import OPERATIONS
from ev3libs.reader import BUILTINS, LIST_OPERATIONS, node

from .catalog import BLOCKS, SHARED
from .comments import preserve
from .notes import named
from .reader import MODULES


HEAD = "from studio import classroom, ClassroomRobot\n\n\n@classroom\ndef lesson(robot: ClassroomRobot):\n"
DEFAULT_INPUT = BLOCKS["call"]["args"]["arguments"]
LIST_READERS = {"contains", "find", "total", "lowest", "highest"}
TAIL = '\n\n\nif __name__ == "__main__":\n    lesson.run()\n'


def python_only(program):
    """The steps that blocks cannot show."""
    return [b for b in every(program) if b["op"] not in BLOCKS and b["op"] not in SHARED]


def keys(step):
    return OPERATIONS[step["op"]]["args"]


def sure(v):
    """Is this value yes or no, also when Python works it out?"""
    if not isinstance(v, dict):
        return isinstance(v, bool)
    return all(map(sure, v["args"])) if v["op"] in ("and", "or") else OPERATIONS[v["op"]]["kind"] == "bool"


def natural(program, steps=None):
    """Rewrite block habits as a student would write them: f(1, 2), for i in range(3), global score.

    With steps, rewrite only those steps of the program."""
    known = {b["args"][0]: parameters(b["args"][1]) for b in program if b["op"] == "define"}
    names = {b["args"][0] for b in every(program) if b["op"] in ("set", "change", "variable")}
    own = {name for ps in known.values() for name in ps}
    callable_ = {f for f in known if f not in names | own and f not in BUILTINS and f not in BLOCKS
                 and f != "lesson"}

    def value(v):
        if not isinstance(v, dict):
            return v
        if v["op"] == "result":
            return applied(v)
        return dict(v, args=inputs(v))

    def inputs(step):
        """In a condition "a or b" can stand as it is."""
        return [(value if key == "condition" or step["op"] in ("and", "or", "not") else stated)(v)
                for key, v in zip(keys(step), step["args"])]

    def stated(v):
        """In Python "a or b" is one of the two values. The block says yes or no."""
        new = value(v)
        return {"op": "apply", "args": ["bool", new]} if isinstance(v, dict) and v["op"] in ("and", "or") and not sure(
            v) else new

    def applied(b):
        name, packed = b["args"]
        wanted, values = known.get(name), [packed]
        while isinstance(values[-1], dict) and values[-1]["op"] == "args":
            values[-1:] = values[-1]["args"]
        if name in callable_ and (len(wanted) == len(values) or not wanted and packed in ("", DEFAULT_INPUT)):
            return {"op": "apply", "args": [name, *(map(stated, values) if wanted else ())]}
        return {"op": b["op"], "args": [name, stated(packed)]}

    def body(blocks):
        out = []
        for b in blocks:
            new = applied(b) if b["op"] == "call" else dict(b, args=inputs(b))
            for field in ("body", "otherwise"):
                if field in b:
                    new[field] = body(b[field])
            before = out[-1] if out else None
            counted = before and new["op"] == "repeat" and before["op"] == "set" and counting(before, new)
            if counted:
                out[-1] = counted
            else:
                out.append(new)
        return out

    if steps is not None:
        return body(steps)
    out = []
    for stack in program:
        new = dict(stack, body=body(stack["body"]), args=inputs(stack))
        if stack["op"] == "define":
            elsewhere = {b["args"][0] for b in every([s for s in program if s is not stack])
                         if b["op"] in ("set", "change", "variable")}
            shared = sorted({b["args"][0] for b in every(stack["body"]) if b["op"] in ("set", "change")}
                            & elsewhere - set(known[stack["args"][0]]))
            if shared:
                new["body"].insert(0, {"op": "global", "args": [], "names": shared})
        out.append(new)
    return out


def counting(before, loop):
    """i = -1, repeat 3 { i += 1 … } is for i in range(3)."""
    name, first = before["args"]
    times, inside = loop["args"][0], loop["body"]
    if not inside or inside[0]["op"] != "change" or inside[0]["args"][0] != name:
        return None
    step = inside[0]["args"][1]
    if type(first) is not int or type(step) is not int or step == 0 or any(
            b["op"] in ("set", "change", "count") and b["args"][0] == name for b in every(inside[1:])):
        return None
    start = first + step
    if type(times) is int and times > 0:
        stop = start + times * step
    elif isinstance(times, dict) and start == 0 and step == 1 and not any(
            b["op"] == "variable" and b["args"][0] == name for b in every([times])):
        stop = times
    else:
        return None
    return {"op": "count", "args": [name, start, stop, step], "body": inside[1:]}


def lists_read(steps):
    return {b["args"][-1] for b in steps if b["op"] in LIST_READERS}


def renamed(value, inputs, place, new):
    """A copy with new names. The keys say what a name stands for, and in which function if it is an input."""
    if not isinstance(value, dict):
        return value
    out = dict(value, args=[renamed(v, inputs, place, new) for v in value["args"]])
    for kind, names in NAMES.items():
        at = names.get(value["op"])
        if at is not None:
            name = value["args"][at]
            owner = place if kind == "variable" and name in inputs else None
            out["args"][at] = new.get((kind, owner, name), name)
    for field in ("body", "otherwise"):
        if field in value:
            out[field] = [renamed(b, inputs, place, new) for b in value[field]]
    return out


def inputs_of(stack):
    return parameters(stack["args"][1]) if stack["op"] == "define" else ()


NAMES = {"variable": {"set": 0, "change": 0, "variable": 0},
         "function": {"define": 0, "call": 0, "result": 0},
         "list": {**{op: next(i for i, v in enumerate(BLOCKS[op]["args"].values()) if str(v).startswith("@"))
                     for op in LIST_OPERATIONS}, **dict.fromkeys(LIST_READERS, -1)}}


def distinct(program, new):
    """The same steps with the new names. Some of the functions may have theirs already."""
    old = {name: key[2] for key, name in new.items() if key[0] == "function"}
    out = []
    for stack in program:
        inputs = inputs_of(stack)
        place = old.get(stack["args"][0], stack["args"][0]) if stack["op"] == "define" else None
        fresh = renamed(stack, inputs, place, new)
        if stack["op"] == "define":
            fresh["args"][1] = ", ".join(new.get(("variable", place, p), p) for p in inputs)
        out.append(fresh)
    return out


def names_of(program):
    """Everything in the lesson that has a name: what it is, the function if it is an input, and the name."""
    found = set()
    for stack in program:
        found |= {("variable", stack["args"][0], name) for name in inputs_of(stack)}
        for b in every([stack]):
            found |= {(kind, None, b["args"][at[b["op"]]]) for kind, at in NAMES.items() if b["op"] in at
                      and (kind != "variable" or b["args"][0] not in inputs_of(stack))}
    order = {key: i for i, key in enumerate(NAMES)}
    return sorted(found, key=lambda key: (key[1] is not None, order[key[0]], key[1] or "", key[2]))


def composed(program):
    """Names as Python spells them: ä can be typed as one character or two."""
    new = {key: normalize("NFKC", key[2]) for key in names_of(program) if normalize("NFKC", key[2]) != key[2]}
    return distinct(program, new) if new else program


def numbered_names(program):
    """A new name for everything that is called like something else in the lesson, or like a word of Python."""
    names = names_of(program)
    words = {*BUILTINS, *MODULES, "lesson", "classroom", "ClassroomRobot", "__name__"}      # see HEAD and TAIL
    used, seen, new = {name for _, _, name in names}, words, {}
    for key in names:
        name, number = key[2], 2
        if name in seen:
            while f"{name[:28]}_{number}" in used:
                number += 1
            new[key] = f"{name[:28]}_{number}"
            used.add(new[key])
        seen.add(name)
    return new


def meaning(source, new=()):
    """The order of executable stacks matters for startup and event polling."""
    stacks = stacks_of(source)
    if new:
        stacks = distinct(stacks, new)
    ordered = [exact(s) for s in stacks if s["op"] != "define"]
    return ordered + sorted(exact(s) for s in stacks if s["op"] == "define")


def exact(step):
    """Everything about a step. Its text can hide a difference: size * 2 also repeats a text."""
    if isinstance(step, list):
        return [exact(v) for v in step]
    if isinstance(step, dict):
        return repr({key: exact(part) for key, part in step.items()})
    return int(step) if isinstance(step, float) and step.is_integer() else step         # 1.0 is written as 1


def needed(new, right):
    """The new names that a text cannot do without. With all of them it is right."""
    groups = [list(new)]
    while groups:
        group = groups.pop()
        fewer = {key: name for key, name in new.items() if key not in group}
        if right(fewer):
            new = fewer
        elif len(group) > 1:
            half = len(group) // 2
            groups += [group[half:], group[:half]]
    return new


def prepared(program):
    """The steps that the text spells out. They mean the same as the blocks.

    With a name of its own for each thing the text is always right. A lesson keeps every name that
    does not make the text mean something else: max(5, 6) beside a block called max gives max_2."""
    program = with_lists(program)
    new = numbered_names(program)
    if not new:
        return program

    def read(names):
        """What the text means, bare and as a file. The other new names are filled in afterwards."""
        return [meaning(written(distinct(program, names), bare), new) for bare in (True, False)]

    def right(names):
        try:
            return read(names) == goal
        except (ValueError, SyntaxError):
            return False

    try:
        goal = read(new)
    except (ValueError, SyntaxError) as error:
        # Another step is the reason that the text cannot be read. The reader must find that one.
        try:
            read({})
        except (ValueError, SyntaxError) as other:
            if str(other) == str(error):
                return program
        return distinct(program, new)
    return distinct(program, needed(new, right))


def with_lists(stacks):
    """Python must make a list before it can add it up or look in it. Blocks need not."""
    steps = list(every(stacks))
    made = {name for b in steps if b["op"] in LIST_OPERATIONS
            for name, default in zip(b["args"], BLOCKS[b["op"]]["args"].values()) if str(default).startswith("@")}
    read = lists_read(steps)
    empty = [node("delete_all", name) for name in sorted(read - made)]
    if not empty:
        return stacks
    start, prefix = event_initializers(stacks)
    if start is None:
        return [node("start", body=empty), *stacks]
    # A generated list declaration must not delay settings the first poll needs.
    body = prefix + empty + start["body"][len(prefix):]
    return [dict(s, body=body) if s is start else s for s in stacks]


def positions(steps):
    """x.index(v) + 1 is the position itself, because lists in blocks count from 1."""
    def value(v):
        if not isinstance(v, dict):
            return v
        v["args"] = list(map(value, v["args"]))
        if v["op"] == "plus" and v["args"][1] == 1 and isinstance(v["args"][0], dict) and v["args"][0]["op"] == "minus":
            found, one = v["args"][0]["args"]
            if one == 1 and isinstance(found, dict) and found["op"] == "find":
                return found
        return v

    for step in steps:
        value(step)
        positions(step.get("body", ()))
        positions(step.get("otherwise", ()))
    return steps


def to_python(program, previous=None, bare=False):
    """The lesson as a file for any Python editor. Bare text is what Brick Studio shows."""
    validate(program)
    source = getattr(program, "source", "")
    return preserve(previous if previous is not None else source, written(prepared(program), bare))


def written(program, bare):
    """The text of prepared steps."""
    stacks = natural(named(program))
    starts = [s for s in stacks if s["op"] == "start"]
    if len(starts) == 1 and all(s["op"] in ("start", "define") for s in stacks):
        # A program with functions reads like any Python file: the functions first.
        text = "\n\n\n".join([*(indent(render(s), "    ") for s in stacks if s["op"] == "define"),
                               suite(starts[0]["body"])])
    else:
        text = "\n\n".join(suite([s]) for s in stacks)
    return tidy(dedent(text)) + "\n" if bare else HEAD + text + TAIL


def from_python(source):
    parsed = parse_python(source, wrapper_module="studio")
    return SourceProgram(positions(named(parsed)), source, parsed.shared)


def stacks_of(source, issues=None):
    return positions(named(read_stacks(source, issues, wrapper_module="studio")))
