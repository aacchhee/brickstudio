"""On-brick cues for passive recording, synchronized with the EV3 sampler."""

import ev3_dc as ev
from ev3libs.native import Compiler, Kinds, NativeLesson
from ev3libs import Lesson
from panel import COLORS


class _Signals:
    """Wrap just this sampler. Neither signal waits or changes the sample clock."""

    def __init__(self, sampler):
        self.sampler = sampler
        self.worker = sampler.worker
        self.deadline = sampler.deadline

    def begin(self, compiler):
        # The sampler waits for its first valid row, including sensor warm-up.
        self.sampler.begin(compiler)
        compiler.t.emit(ev.opUI_Write, ev.LED, COLORS.index("orange"))
        compiler.t.emit(ev.opSound, ev.TONE, 25, 880, 100)

    def finish(self, thread):
        # The supervisor has stopped the worker. CSV writing follows the cue.
        thread.emit(ev.opUI_Write, ev.LED, COLORS.index("green"))
        thread.emit(ev.opSound, ev.TONE, 25, 440, 240)
        self.sampler.finish(thread)


class _RecorderCompiler(Compiler):
    def supervisor(self):
        self.sampler = _Signals(self.sampler)
        return super().supervisor()


class Recorder(NativeLesson):
    """Compile a fixed passive stack. Never alter or play the student's lesson."""

    def __init__(self, capture):
        self.capture = capture
        program = Lesson.from_python("while True:\n    robot.wait(1)").program
        kinds = Kinds(program)
        facts = Compiler(program, kinds, capture=capture).facts
        done = _RecorderCompiler(program, kinds, facts, capture)
        self._image = done.image_bytes()
        self.required = done.required
        self._blocks = done.numbered
        self.motor_mask = facts.motors
        self.endless = True
