"""Note names, one A4 for the whole lesson, and lessons written with note numbers."""

import json
import unittest

from studio import Lesson, from_python
from studio.api import respond
from studio.notes import name, number


def tones(source):
    events = respond({"method": "simulate", "source": source})["events"]
    return [event[2] for event in events if event[1] == "tone"]


def problems(source):
    return [(p["line"], p["code"]) for p in respond({"method": "problems", "source": source})["problems"]]


def program(source):
    return respond({"method": "convert", "source": source})["program"]


class Names(unittest.TestCase):
    def test_every_note_has_one_name(self):
        for value in range(128):
            self.assertEqual(number(name(value)), value)
        for text in ("A#4", "A♯4", "Bb4", "B♭4", "bb4"):
            self.assertEqual(number(text), 70)
        for text in ("H4", "C", "4", "C44", "", "G#9", None, 60):
            self.assertIsNone(number(text))

    def test_names_and_numbers_sound_the_same(self):
        self.assertEqual(tones("robot.note('C4', 0.2)\nrobot.note(60, 0.2)\nrobot.note('Bb4', 0.2)"), [262, 262, 466])
        self.assertEqual(Lesson(from_python("robot.note('A4', 1)")).compile(),
                         Lesson(from_python("robot.note(69, 1)")).compile())

    def test_python_shows_names_and_keeps_the_students_text(self):
        source = "robot.note(60, 0.2)  # first\nrobot.note(\"Db5\", 1)\n"
        steps = program(source)
        self.assertEqual([b["args"][0] for b in steps[0]["body"]], ["C4", "C#5"])
        convert = json.loads(json.dumps({"method": "convert", "program": steps}))
        self.assertEqual(respond(dict(convert, previous=source))["source"], source)
        self.assertEqual(respond(convert)["source"], "robot.note('C4', 0.2)\nrobot.note('C#5', 1)\n")

    def test_a_sharp_is_not_a_comment(self):
        source = "robot.note('C#4', 1)  # sharp\n"
        steps = program(source)
        steps[0]["body"].append({"op": "note", "args": ["D#4", 1]})
        text = respond({"method": "convert", "program": steps, "previous": source})["source"]
        self.assertEqual(text, source + "robot.note('D#4', 1)\n")

    def test_wrong_names_are_explained_at_their_line(self):
        self.assertEqual(problems("robot.note('H4', 1)\nrobot.note('C4', 1)\nrobot.note('C', 1)"),
                         [(1, "Tone"), (3, "Tone")])
        self.assertEqual(problems("robot.note('B3', 1)"), [(1, "Tone")])
        self.assertEqual(problems("tune = 'C4'\nrobot.note(tune, 1)"), [(2, "NoteName")])
        self.assertEqual(problems("a4_hz = 494\ntune = 'C4'\nrobot.note(tune, 1)"), [(3, "NoteName")])


class Tempo(unittest.TestCase):
    def test_notes_and_rests_match_an_explicit_tempo(self):
        for source in ("robot.note('C4', 60 / tempo_bpm)", "robot.wait(30 / tempo_bpm)",
                       "def pause():\n    robot.wait(15 / tempo_bpm)\npause()"):
            with self.subTest(source=source):
                default = Lesson(from_python(source))
                explicit = Lesson(from_python("tempo_bpm = 120\n" + source))
                self.assertEqual(problems(source), [])
                self.assertEqual(default.simulate(), explicit.simulate())
                self.assertEqual(default.compile(), explicit.compile())
                self.assertNotIn("tempo_bpm =", default.python())

    def test_a_change_applies_to_following_notes_even_across_iterations(self):
        source = "for i in range(2):\n    robot.note('A4', 60 / tempo_bpm)\n    tempo_bpm = 60"
        self.assertEqual(problems(source), [])
        lesson = Lesson(from_python(source))
        self.assertEqual([e[3] for e in lesson.simulate()["events"] if e[1] == "tone"], [.5, 1])
        self.assertEqual(lesson.compile(), Lesson(from_python("tempo_bpm = 120\n" + source)).compile())

    def test_double_the_initial_tempo(self):
        source = "tempo_bpm = tempo_bpm * 2\nrobot.note('A4', 60 / tempo_bpm)"
        self.assertEqual(Lesson(from_python(source)).simulate()["seconds"], .25)
        self.assertEqual(problems(source), [])

    def test_event_without_start_can_play_a_note(self):
        source = "with robot.when_button('center', 'pressed'):\n    robot.note('C4', 60 / tempo_bpm)"
        self.assertEqual(problems(source), [])
        self.assertTrue(Lesson(from_python(source)).compile())

    def test_event_conditions_see_the_initial_tempo(self):
        for prefix, beat in (("", .5), ("tempo_bpm = 60\n", 1)):
            source = prefix + """with robot.when_timer(60 / tempo_bpm):
    robot.note('A4', 30 / tempo_bpm)"""
            self.assertEqual(problems(source), [])
            lesson = Lesson(from_python(source))
            self.assertTrue(lesson.compile())
            tones = [e for e in lesson.simulate()["events"] if e[1] == "tone"]
            self.assertEqual(len(tones), 1)
            self.assertAlmostEqual(tones[0][0], beat, delta=.021)
            self.assertEqual(tones[0][3], beat / 2)

    def test_timer_before_a_later_tempo_change_or_with_several_starts(self):
        event = """with robot.when_timer(60 / tempo_bpm):
    robot.note('A4', 30 / tempo_bpm)"""
        starts = "with robot.start():\n    robot.wait(1)\nwith robot.start():\n    robot.wait(2)\n"
        for prefix in (starts, "robot.volume(80)\n", "label = 'hi'\n", "f = True\n", "robot.delete_all('s')\n"):
            with self.subTest(prefix=prefix):
                source = prefix + ("" if prefix == starts else "tempo_bpm = 60\n") + event
                lesson = Lesson(from_python(source))
                self.assertEqual(problems(source), [])
                self.assertTrue(lesson.compile())
                events = lesson.simulate()["events"]
                self.assertEqual([e[3] for e in events if e[1] == "tone"], [.25 if prefix == starts else .5])

    def test_event_only_lesson_can_change_tuning_after_the_first_beat(self):
        source = """with robot.when(True):
    robot.note('A4', 60 / tempo_bpm)
    a4_hz = 494
    robot.note('A4', 60 / tempo_bpm)"""
        self.assertEqual(problems(source), [])
        self.assertTrue(Lesson(from_python(source)).compile())
        self.assertEqual(tones(source), [440, 494])

    def test_seconds_and_parameter_names_are_left_alone(self):
        self.assertEqual(problems("robot.wait(tempo_bpm)"), [(1, "Unset")])
        source = "def pause(beats, tempo_bpm):\n    robot.wait(beats / tempo_bpm)\npause(60, 60)"
        result = Lesson(from_python(source)).simulate()
        self.assertEqual(result["seconds"], 1)
        self.assertNotIn("tempo_bpm", result["variables"])


class Tuning(unittest.TestCase):
    def test_all_notes_follow_a4(self):
        notes = "robot.note('A4', 0.2)\nrobot.note('C5', 0.2)\np = 69\nrobot.note(p, 0.2)"
        self.assertEqual(tones(notes), [440, 523, 440])
        self.assertEqual(tones("a4_hz = 880\n" + notes), [880, 1047, 880])
        self.assertEqual(tones("a4_hz = 440\n" + notes), tones(notes))
        self.assertEqual(problems("a4_hz = 880\n" + notes), [])

    def test_a_list_that_blocks_make_first_hides_no_low_note(self):
        low = [{"op": "start", "args": [], "body": [
            {"op": "set", "args": ["a4_hz", 100]}, {"op": "note", "args": ["A4", 1]},
            {"op": "write", "args": [{"op": "contains", "args": [1, "s"]}, 1]}]}]
        text = respond(dict(method="convert", program=low))["source"]
        self.assertIn("robot.delete_all('s')", text)
        self.assertEqual([code for _, code in problems(text)], ["Tone"])

    def test_beeps_stay(self):
        self.assertEqual(tones("a4_hz = 880\nrobot.beep(523, 0.1)"), [523])

    def test_unrelated_calculation_does_not_hide_an_invalid_tuning(self):
        for first in ("x = robot.timer()", "robot.volume(80)", "def harmless():\n    return 42\nx = harmless()"):
            for event in ("", "\nwith robot.when(True):\n    robot.write('ok', 1)"):
                source = first + "\na4_hz = 100\nrobot.note('A4', 1)" + event
                self.assertEqual(problems(source), [(len(first.splitlines()) + 2, "Tone")])
                with self.assertRaisesRegex(ValueError, "250 to 10000"):
                    Lesson(from_python(source)).compile()

    def test_initial_tuning_precedes_the_timer_body(self):
        source = "x = robot.timer()\na4_hz = 100\nwith robot.when_timer(1):\n    robot.note('A4', 1)"
        self.assertEqual(problems(source), [(4, "Tone")])
        self.assertEqual(tones(source.replace("= 100", "= 494")), [494])
        for expr in ("40 + 2", "robot.timer()", "abs(-42)"):
            helpers = f"def calc():\n    return {expr}\ndef other():\n    return calc()\n"
            self.assertEqual(problems(helpers + source.replace("robot.timer()", "other()")), [(8, "Tone")])
        delayed = source.replace("x = robot.timer()", "robot.wait(2)")
        self.assertEqual(tones(delayed), [440])
        paused = "def pause():\n    robot.wait(2)\n    return 0\n" + source.replace("robot.timer()", "pause()")
        self.assertEqual(tones(paused), [440])

    def test_tuning_in_called_notes_depends_on_when_the_call_runs(self):
        play = "def play():\n    robot.note('A4', 1)\ndef tune():\n    play()\n"
        event = "with robot.when(True):\n    robot.write('ok', 1)"
        for earlier in ("x = robot.timer()", "def harmless():\n    return 42\nx = harmless()"):
            source = play + earlier + "\na4_hz = 100\ntune()\n" + event
            self.assertEqual(problems(source), [(2, "Tone")])
            with self.assertRaisesRegex(ValueError, "250 to 10000"):
                Lesson(from_python(source)).compile()
            self.assertEqual(tones(source.replace("= 100", "= 494")), [494])
        self.assertEqual(tones(play + "tune()\na4_hz = 100"), [440])

    def test_tuning_before_a_calculation_or_first_event(self):
        self.assertEqual(tones("a4_hz = a4_hz * 2\nrobot.note('A4', 1)"), [880])
        source = """def beat():
    robot.note('A4', 0.1)
    return True
robot.volume(80)
a4_hz = 494
with robot.when(beat()):
    robot.wait(0.1)"""
        self.assertTrue(Lesson(from_python(source)).compile())
        self.assertEqual(tones(source)[0], 440)

    def test_earlier_notes_keep_440(self):
        self.assertEqual(tones("robot.note('A4', 0.1)\na4_hz = 494\nrobot.note('A4', 0.1)"), [440, 494])
        self.assertEqual(tones("for i in range(2):\n    robot.note('A4', 0.1)\n    a4_hz = 494"), [440, 494])

    def test_range_includes_default_and_relative_tunings(self):
        for source in ("robot.note('C4', 0.1)\na4_hz = 400", "a4_hz = 400\na4_hz += 40\nrobot.note('C4', 0.1)"):
            self.assertEqual(tones(source), [262])
            self.assertTrue(respond({"method": "compile", "source": source})["size"])
            self.assertEqual(problems(source), [])

    def test_functions_follow_too(self):
        self.assertEqual(tones("def tune():\n    robot.note('A4', 0.1)\na4_hz = 494\ntune()"), [494])

    def test_notes_out_of_range_are_named(self):
        self.assertEqual(problems("a4_hz = 400\nrobot.note('A4', 1)\nrobot.note('C4', 1)"), [(3, "Tone")])
        self.assertEqual(problems("a4_hz = 880\nrobot.note('C3', 1)"), [])
        self.assertEqual(problems("a4_hz = 0\nrobot.note('A4', 1)"), [(2, "Tone")])

    def test_a_refused_note_in_the_simulation_points_at_the_block(self):
        problem = respond({"method": "simulate", "source": "a4_hz = 100 + 20\nrobot.note('A4', 1)"})["problem"]
        self.assertEqual((problem["path"], problem["op"]), ([0, "body", 1], "note"))


if __name__ == "__main__":
    unittest.main()
