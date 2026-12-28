"""Use the same lesson on Windows, Android and in a normal Python project."""

import sys

# For the legacy "python -m studio" entry point Python imports this package
# before __main__. Remove the implicit lesson directory before importing even
# standard library helpers such as random. Normal library imports are untouched.
if (sys.argv[:1] == ["-m"] and not sys.flags.isolated and "-m" in sys.orig_argv
        and sys.orig_argv[sys.orig_argv.index("-m") + 1] in ("studio", "studio.__main__")):
    import os
    sys.path[:] = [p for p in sys.path if os.path.realpath(p) != os.path.realpath(os.getcwd())]

import inspect
import json
from textwrap import dedent

from ev3libs import Lesson as CompiledLesson

from .language import from_python, to_python
from .hints import ClassroomRobot as ClassroomRobot
from .notes import written


class Lesson(CompiledLesson):
    def python(self):
        return to_python(self.program)

    def simulate(self, *args, **kwargs):
        return written(lambda program: CompiledLesson(program).simulate(*args, **kwargs))(self.program)

    def robot(self, *, capture=None):
        return written(lambda program: CompiledLesson(program).robot(capture=capture))(self.program)

    def run(self):
        """The Run button in VS Code always starts an offline simulation."""
        print(json.dumps(self.simulate(), indent=2))


def classroom(function) -> Lesson:
    return Lesson(from_python(dedent(inspect.getsource(function))))
