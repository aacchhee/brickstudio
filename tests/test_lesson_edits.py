"""Source edits and name resolution across both directions of the editor."""
import unittest

from studio import from_python
from studio.api import respond
from studio.keep import unwrap, wrap
from studio.language import node, to_python


class LessonEdits(unittest.TestCase):
    def test_duplicate_waits_keep_their_own_comments(self):
        source = "robot.wait( 1 )  # first\nrobot.wait(1.0)   # second\n"
        for i in (0, 1):
            lesson = from_python(source)
            lesson[0]["body"][i]["args"][0] = 2
            result = respond(dict(method="convert", program=lesson, previous=source))
            self.assertTrue(result["keeps"])
            lines = result["source"].splitlines()
            self.assertEqual(lines[1-i], source.splitlines()[1-i])
            self.assertIn(("first", "second")[i], lines[i])
            self.assertEqual(unwrap(wrap(result["source"])), result["source"])

    def test_ambiguous_duplicate_removal_needs_confirmation(self):
        source = "robot.wait(1)  # first\nrobot.wait(1)  # second\n"
        lesson = from_python(source)
        lesson[0]["body"].pop()
        result = respond(dict(method="convert", program=lesson, previous=source))
        self.assertFalse(result["keeps"])

    def test_multiline_condition_preserves_the_body(self):
        body = '    robot.write( "A" , 1 )  # Keep\n    robot.wait(1)\n'
        source = "if (\n    3 > 1\n):\n" + body
        lesson = from_python(source)
        lesson[0]["body"][0]["args"][0]["args"][0] = 4
        result = respond(dict(method="convert", program=lesson, previous=source))
        self.assertTrue(result["keeps"])
        self.assertTrue(result["source"].endswith(body))
        self.assertIn("4 > 1", result["source"])

    def test_generated_builtin_calls_are_callable_in_python(self):
        for name, value in (("bool", node("or", 0, 1)), ("int", node("trunc", 1.7)), ("max", node("most", 2, 1))):
            lesson = [node("start", body=[node("set", name, 4), node("set", "answer", value)])]
            scope = {}
            source = to_python(lesson, bare=True)
            exec(source, scope)
            self.assertEqual(scope["answer"], {"bool": True, "int": 1, "max": 2}[name])
            self.assertIn(name + "_2 = 4", source)

    def test_without_decimals_remains_editable(self):
        source = "robot.write(int(1), 1)"
        for _ in range(2):
            lesson = respond(dict(method="convert", source=source))["program"]
            value = lesson[0]["body"][0]["args"][0]
            self.assertEqual(value, node("trunc", 1))
            source = to_python(lesson, bare=True)
        value["args"][0] = 1.75
        self.assertEqual(respond(dict(method="simulate", program=lesson))["events"][0][2], 1)

    def test_repetition_names_only_the_operator(self):
        result = respond(dict(method="convert", source="robot.write(1 * 'go', 1)"))
        self.assertEqual(result["pythonOnly"], [{"name": "*", "line": 1}])
