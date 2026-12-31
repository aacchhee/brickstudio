"""Editor palette and labels for the EV3 lesson operations."""

from ev3libs.operations import DEFAULTS, ROBOT_CALLS

GROUPS = dict(Motors="#2465c5", Movement="#ad3782", Display="#7046c7", Sound="#b4387b",
              Events="#ac6500", Control="#bd510b", Sensors="#007e90", Operators="#26774e",
              Variables="#bd5009", **{"My Blocks": "#c03956"})


PALETTE = {
    "Motors": (
        "motor_until motor motor_at motor_to motor_start motor_start_at motor_power "
        "motor_stop motor_speed motor_brake reset_degrees degrees speed"
    ),
    "Movement": (
        "drive_until drive move steer tank start_drive start_steer start_tank "
        "stop_moving move_speed wheels move_brake"
    ),
    "Display": "image_for image write draw line pixel clear led",
    "Sound": "sound start_sound beep start_beep stop_sounds volume note",
    "Events": (
        "start when_color when_touch when_distance when_angle when_button when receive "
        "broadcast broadcast_wait mark when_timer"
    ),
    "Control": "wait wait_until repeat forever until if if_else stop stop_others",
    "Sensors": (
        "light_is reflection calibrate wait_color color_is color ambient_is ambient "
        "wait_touch pressed wait_distance distance_is distance temperature wait_angle angle_is "
        "angle reset_angle gyro_rate rgb proximity remote_is remote beacon_heading beacon_distance "
        "wait_button button_is button timer reset_timer"
    ),
    "Operators": (
        "random plus minus multiply divide less equal greater and or not join length "
        "mod round math"
    ),
    "Variables": "variable set change items append delete delete_all insert replace item size",
    "My Blocks": "define call args result return",
}

# A heading stands above the first block of its part of the menu.
HEADINGS = {"motor_until": "headStops", "motor_start": "headRuns", "motor_brake": "headSettings",
            "degrees": "headReadings", "drive_until": "headStops", "start_drive": "headDrives",
            "wheels": "headSettings"}

# These have a better block: one move shows its own speed, and "wait until" takes any condition.
# Python still knows them, so they open as blocks but stay out of the menu.
HIDDEN = set("motor motor_start motor_speed move steer start_steer move_speed "
             "wait_color wait_touch wait_distance wait_angle wait_button".split())

BLOCKS = {
    op: dict(group=group, kind=ROBOT_CALLS[op]["kind"], args=ROBOT_CALLS[op]["args"],
             **({"heading": HEADINGS[op]} if op in HEADINGS else {}),
             **({"hidden": True} if op in HIDDEN else {}))
    for group, names in PALETTE.items()
    for op in names.split()
}

# Notes have names here. The library counts them.
BLOCKS["note"]["args"] = dict(BLOCKS["note"]["args"], note="C4")

# Python writes these without "robot.". Their blocks stand in web/music.js, some behind one menu.
SHARED = {"most", "least", "highest", "lowest", "total", "trunc", "contains", "find"}

# What a student wrote, for the message that blocks have no such step.
WRITTEN = {"leave": "return", "choose": "if … else", "power": "**", "decimals": "{:.1f}", "occurs": "count()",
           "sort": "sort()", "copies": "*", "print": "print()", "atan2": "atan2()", "pairs": "str()",
           "nothing": "None", "is_none": "None", "bits": "& | ^", "gcd": "math.gcd()", "power_mod": "pow()", "fail": "assert",
           "letter": "text[0]", "part": "text[1:3]", "members": "{1, 2}", "groups": "{'a': [1, 2]}",
           "to_number": "int()", "inside": "in", **dict.fromkeys("pair pair_of unpair".split(), "(2, 3)"),
           **dict.fromkeys("cell columns put row set_row add_row delete_row".split(), "table[0][1]"),
           **dict.fromkeys("combine spread copy_array matmul dot transpose full identity solve".split(), "numpy")}
