# The lights of the room, each on its own and all in white: the browser gives them their colour and strength. A light is a
# function that puts it in the room and returns what it made, so that it can be taken out again.
from craft import *  # noqa: F403

W = 1.32  # half the room's width
# the window in each side wall: y from, y to, z from, z to. The browser knows these numbers too: the sun comes through them.
WIN = (-1.62, -0.17, 0.90, 2.24)
CEIL = 2.62
LAMP = (0.97, -0.72)  # where the lamp stands that every room begins with


def area(name, at, size, power, face, spread=math.pi):
    l = bpy.data.lights.new(name, "AREA")
    l.shape = "RECTANGLE"
    l.size, l.size_y = size
    l.energy = power
    l.spread = spread
    o = bpy.data.objects.new(name, l)
    o.location = at
    o.rotation_euler = face
    scene.collection.objects.link(o)
    o.visible_camera = False
    return [o]


Q = math.pi / 2
y0, y1, z0, z1 = WIN
ym, zm = (y0 + y1) / 2, (z0 + z1) / 2


def on_wall(u0, v0, u1, v1, power, off=0.05):
    """A lit rectangle on the wall (a window, the film), shining into the room."""
    return area("panel", ((X(u0) + X(u1)) / 2, -off, (Z(v0) + Z(v1)) / 2), (X(u1) - X(u0), Z(v0) - Z(v1)), power, (-Q, 0, 0))


def lamp():
    l = bpy.data.lights.new("bulb", "POINT")
    l.energy = 14
    l.shadow_soft_size = 0.028
    o = bpy.data.objects.new("bulb", l)
    o.location = (LAMP[0], LAMP[1], TABLE_Z + 0.285)
    scene.collection.objects.link(o)
    return [o]


def string():
    out = []
    for i in range(34):
        t = i / 33
        half = 0 if t < 0.5 else 1
        u = t * 2 - half
        ux = 70 + 730 * half + 730 * u
        vy = 22 + 46 * 4 * u * (1 - u) + 20
        l = bpy.data.lights.new("lamp", "POINT")
        l.energy = 0.32
        l.shadow_soft_size = 0.02
        o = bpy.data.objects.new("lamp", l)
        o.location = (X(ux), -0.075, Z(vy))
        scene.collection.objects.link(o)
        o.visible_camera = False
        out.append(o)
    return out


LIGHTS = {
    # the soft light of each person's sky, in through the window on their side
    "sideA": lambda: area("sideA", (-W - 0.06, ym, zm), (y1 - y0, z1 - z0), 26, (Q, 0, -Q)),
    "sideB": lambda: area("sideB", (W + 0.06, ym, zm), (y1 - y0, z1 - z0), 26, (Q, 0, Q)),
    # each person's own window on the wall, where it hangs on the first day
    "faceA": lambda: on_wall(100, 230, 440, 485, 9),
    "faceB": lambda: on_wall(1160, 230, 1500, 485, 9),
    # the film, in the middle of the wall
    "film": lambda: on_wall(480, 112, 1120, 510, 16),
    # the table lamp, and the string of lamps along the top of the wall
    "lamp": lamp,
    "string": string,
    # the light that is simply in a room, from everywhere
    "fill": lambda: area("fill", (0, -2.0, CEIL - 0.02), (2.8, 3.6), 44, (0, 0, 0)),
}
