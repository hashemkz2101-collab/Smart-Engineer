"""Wall outlines for DXF export. A port of packages/cad-engine/src/walls.ts (wallOutlines, wallEdges):
walls of one level that meet are mitred or cut back, and only the outer boundary is kept, so a CAD
drawing has no lines inside a junction. A wall with doors or windows is taken as the solid pieces between
them (wall_pieces, a port of wallPieces in openings.ts), and opening_symbol ports openingSymbol. Keep the
two in step."""
import math

MIN_SINE = 0.1
MAX_MITRE = 4
TOUCH_MM = 0.5
EDGE_EPS = 1e-9
MIN_PIECE_MM = 0.01
SIDE_MM = 0.5


def _cross(a, b) -> float:
    return a[0] * b[1] - a[1] * b[0]


def _left(d):
    return (-d[1], d[0])


def _step(p, d, k):
    return (p[0] + d[0] * k, p[1] + d[1] * k)


def _unit(a, b):
    length = math.hypot(b[0] - a[0], b[1] - a[1])
    return ((b[0] - a[0]) / length, (b[1] - a[1]) / length)


def _meet(p1, d1, p2, d2):
    t = _cross((p2[0] - p1[0], p2[1] - p1[1]), d2) / _cross(d1, d2)
    return _step(p1, d1, t)


def _start(w):
    return (w.start.x, w.start.y)


def _end(w):
    return (w.end.x, w.end.y)


def _flat(w) -> bool:
    return w.start.x == w.end.x and w.start.y == w.end.y


def wall_outline(w) -> list:
    """[start+n, end+n, end-n, start-n] with n the left normal of start -> end."""
    (x1, y1), (x2, y2) = _start(w), _end(w)
    length = math.hypot(x2 - x1, y2 - y1)
    nx = -(y2 - y1) / length * w.thicknessMm / 2
    ny = (x2 - x1) / length * w.thicknessMm / 2
    return [(x1 + nx, y1 + ny), (x2 + nx, y2 + ny), (x2 - nx, y2 - ny), (x1 - nx, y1 - ny)]


def _set_corners(ring: list, at_start: bool, left, right) -> None:
    if at_start:
        ring[0], ring[3] = left, right
    else:
        ring[2], ring[1] = left, right


def wall_outlines(walls: list) -> dict:
    outlines = {w.id: wall_outline(w) for w in walls if not _flat(w)}
    by_level: dict = {}
    for w in walls:
        if not _flat(w):
            by_level.setdefault(w.levelId, []).append(w)
    for w in walls:
        if _flat(w):
            continue
        others = [o for o in by_level.get(w.levelId, []) if o is not w]
        for at_start in (True, False):
            joint = _start(w) if at_start else _end(w)
            d_a = _unit(joint, _end(w) if at_start else _start(w))
            h_a = w.thicknessMm / 2
            touching = [o for o in others if _start(o) == joint or _end(o) == joint]
            if len(touching) == 1:
                o = touching[0]
                d_b = _unit(joint, _end(o) if _start(o) == joint else _start(o))
                if abs(_cross(d_a, d_b)) < MIN_SINE:
                    continue
                h_b = o.thicknessMm / 2
                a, b = _step(joint, _left(d_a), h_a), _step(joint, _left(d_a), -h_a)
                c, d = _step(joint, _left(d_b), -h_b), _step(joint, _left(d_b), h_b)
                corner_l, corner_r = _meet(a, d_a, c, d_b), _meet(b, d_a, d, d_b)
                reach = MAX_MITRE * max(w.thicknessMm, o.thicknessMm)
                if math.dist(corner_l, joint) > reach or math.dist(corner_r, joint) > reach:
                    continue
                _set_corners(outlines[w.id], at_start, corner_l, corner_r)
            elif not touching:
                host = None
                for o in others:
                    u = _unit(_start(o), _end(o))
                    v = (joint[0] - o.start.x, joint[1] - o.start.y)
                    along = u[0] * v[0] + u[1] * v[1]
                    if abs(_cross(u, v)) <= TOUCH_MM and TOUCH_MM < along < math.dist(_start(o), _end(o)) - TOUCH_MM:
                        host = o
                        break
                if host is None:
                    continue
                u = _unit(_start(host), _end(host))
                if abs(_cross(d_a, u)) < MIN_SINE:
                    continue
                side = 1 if _cross(u, d_a) > 0 else -1
                face = _step(_start(host), _left(u), side * host.thicknessMm / 2)
                corner_l = _meet(_step(joint, _left(d_a), h_a), d_a, face, u)
                corner_r = _meet(_step(joint, _left(d_a), -h_a), d_a, face, u)
                _set_corners(outlines[w.id], at_start, corner_l, corner_r)
    return outlines


def _clip(ring: list, f, bound: float, keep_ge: bool) -> list:
    """The ring clipped to the half-plane f(p) >= bound (keep_ge) or f(p) <= bound."""
    sign = 1 if keep_ge else -1
    out = []
    for i, a in enumerate(ring):
        b = ring[(i + 1) % len(ring)]
        ga, gb = sign * (f(a) - bound), sign * (f(b) - bound)
        if ga >= 0:
            out.append(a)
        if (ga > 0 and gb < 0) or (ga < 0 and gb > 0):
            t = ga / (ga - gb)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def wall_pieces(w, outline: list, openings) -> list:
    """The solid parts of a wall outline between its openings, each a ring in the corner order of the
    outline. The first and last piece keep the (mitred or cut back) ends of the outline."""
    mine = sorted((o for o in openings if o.wallId == w.id), key=lambda o: o.offsetMm)
    if not mine:
        return [outline]
    d = _unit(_start(w), _end(w))

    def along(p):
        return (p[0] - w.start.x) * d[0] + (p[1] - w.start.y) * d[1]

    spans, low = [], -math.inf
    for o in mine:
        spans.append((low, o.offsetMm))
        low = o.offsetMm + o.widthMm
    spans.append((low, math.inf))
    out = []
    for low, high in spans:
        if high - low < MIN_PIECE_MM:
            continue
        ring = outline
        if low != -math.inf:
            ring = _clip(ring, along, low, True)
        if high != math.inf and ring:
            ring = _clip(ring, along, high, False)
        if len(ring) >= 3:
            out.append(ring)
    return out


def opening_symbol(w, o) -> tuple:
    """(segments, arcs) of the plan symbol of an opening, in millimetres. A window: the two faces and the
    centre line across the opening. A door: the leaf, open at 90 degrees from its hinge on the face of the
    swing side, and the arc of its free end as (centre, radius, start degrees, sweep degrees)."""
    d = _unit(_start(w), _end(w))
    n = _left(d)
    half = w.thicknessMm / 2
    a0, a1 = o.offsetMm, o.offsetMm + o.widthMm

    def at(along, side):
        return (w.start.x + d[0] * along + n[0] * side, w.start.y + d[1] * along + n[1] * side)

    if o.type == "window":
        return [(at(a0, side), at(a1, side)) for side in (half, 0, -half)], []
    sign = 1 if o.swing == "left" else -1
    hinge = at(a0 if o.hinge == "start" else a1, sign * half)
    tip = (hinge[0] + n[0] * sign * o.widthMm, hinge[1] + n[1] * sign * o.widthMm)
    closed = d if o.hinge == "start" else (-d[0], -d[1])
    opened = (n[0] * sign, n[1] * sign)

    def angle(v):
        return math.degrees(math.atan2(v[1], v[0])) % 360

    start = angle(closed) if _cross(closed, opened) > 0 else angle(opened)
    return [(hinge, tip)], [(hinge, o.widthMm, start, 90.0)]


def _inside(p, ring) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        a, b = ring[i], ring[j]
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
            inside = not inside
        j = i
    return inside


def _touch_params(a, b, c, d) -> list:
    r, s = (b[0] - a[0], b[1] - a[1]), (d[0] - c[0], d[1] - c[1])
    len2 = r[0] * r[0] + r[1] * r[1]
    den = _cross(r, s)
    if abs(den) > 1e-9 * math.sqrt(len2 * (s[0] * s[0] + s[1] * s[1])):
        ca = (c[0] - a[0], c[1] - a[1])
        t, u = _cross(ca, s) / den, _cross(ca, r) / den
        if -EDGE_EPS <= t <= 1 + EDGE_EPS and -EDGE_EPS <= u <= 1 + EDGE_EPS:
            return [min(1.0, max(0.0, t))]
        return []
    out = []
    for p in (c, d):
        v = (p[0] - a[0], p[1] - a[1])
        if abs(_cross(r, v)) / math.sqrt(len2) <= 1e-6:
            out.append((v[0] * r[0] + v[1] * r[1]) / len2)
    return [t for t in out if EDGE_EPS < t < 1 - EDGE_EPS]


def wall_edges(walls: list, openings=()) -> list:
    """The outer boundary of the walls of each level as ((x, y), (x, y)) pieces."""
    return [piece for level in _edges_by_level(walls, openings) for piece in level]


def _edges_by_level(walls: list, openings=()) -> list:
    outlines = wall_outlines(walls)
    levels: dict = {}
    for w in walls:
        if not _flat(w):
            levels.setdefault(w.levelId, []).extend(wall_pieces(w, outlines[w.id], openings))
    result = []
    for rings in levels.values():
        out = []
        result.append(out)
        boxes = [(min(p[0] for p in g), max(p[0] for p in g), min(p[1] for p in g), max(p[1] for p in g)) for g in rings]

        def near(i, j):
            return (i != j and boxes[i][0] <= boxes[j][1] + 1 and boxes[j][0] <= boxes[i][1] + 1
                    and boxes[i][2] <= boxes[j][3] + 1 and boxes[j][2] <= boxes[i][3] + 1)

        for i, ring in enumerate(rings):
            others = [g for j, g in enumerate(rings) if near(i, j)]
            centre = (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
            for k in range(len(ring)):
                a, b = ring[k], ring[(k + 1) % len(ring)]
                length = math.dist(a, b)
                if length < MIN_PIECE_MM:
                    continue
                ts = [0.0, 1.0]
                for other in others:
                    for m in range(len(other)):
                        ts += _touch_params(a, b, other[m], other[(m + 1) % len(other)])
                ts.sort()
                direction = _unit(a, b)
                normal = _left(direction)
                for n in range(1, len(ts)):
                    if (ts[n] - ts[n - 1]) * length < MIN_PIECE_MM:
                        continue
                    p, q = _step(a, direction, ts[n - 1] * length), _step(a, direction, ts[n] * length)
                    mid = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
                    away = 1 if (mid[0] - centre[0]) * normal[0] + (mid[1] - centre[1]) * normal[1] >= 0 else -1
                    beside = _step(mid, normal, away * SIDE_MM)
                    if not any(_inside(beside, g) for g in others):
                        out.append((p, q))
    return result


def wall_polylines(walls: list, openings=()) -> list:
    """The boundary pieces joined into polylines: [(points, closed)], points rounded to 0.001 mm.
    Each level is joined on its own, so walls on different levels never merge."""
    return [line for pieces in _edges_by_level(walls, openings) for line in _join(pieces)]


def _join(pieces: list) -> list:
    def key(p):
        return (round(p[0], 3), round(p[1], 3))

    at: dict = {}
    for i, (p, q) in enumerate(pieces):
        at.setdefault(key(p), []).append(i)
        at.setdefault(key(q), []).append(i)
    used = [False] * len(pieces)
    result = []

    def other_end(i, k):
        p, q = pieces[i]
        return q if key(p) == k else p

    for first in range(len(pieces)):
        if used[first]:
            continue
        used[first] = True
        p, q = pieces[first]
        chain = [p, q]
        while True:
            k = key(chain[-1])
            nxt = [i for i in at[k] if not used[i]]
            if len(at[k]) != 2 or not nxt:
                break
            used[nxt[0]] = True
            chain.append(other_end(nxt[0], k))
        closed = len(chain) > 2 and key(chain[0]) == key(chain[-1])
        if closed:
            chain.pop()
        result.append(([(round(x, 3) + 0.0, round(y, 3) + 0.0) for x, y in chain], closed))
    return result
