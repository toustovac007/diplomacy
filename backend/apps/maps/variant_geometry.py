"""Trace shared vector borders from the province index grid of a variant."""
from collections import defaultdict
from math import hypot


def join_raster_gaps(labels, width, height, radius=4, *, lake_pixels=()):
    """Fill the thin lines between regions by expanding all regions together."""
    def neighbors(index):
        x = index % width
        if x > 0:
            yield index - 1
        if x < width - 1:
            yield index + 1
        if index >= width:
            yield index - width
        if index < (height - 1) * width:
            yield index + width

    lakes = max(labels) + 1
    for index in lake_pixels:
        labels[index] = lakes
    frontier = []
    for index, region in enumerate(labels):
        if not region:
            adjacent = next((other for other in neighbors(index) if labels[other]), None)
            if adjacent is not None:
                frontier.append((index, labels[adjacent]))
    for _ in range(radius):
        for index, region in frontier:
            labels[index] = region
        following = {}
        for index, region in frontier:
            for other in neighbors(index):
                if not labels[other]:
                    following.setdefault(other, region)
        frontier = following.items()

    # Small enclosed voids are printing marks or slivers where wide lines meet.
    # Preserve the larger lakes as separate, decorative water.
    visited = bytearray(len(labels))
    for start, region in enumerate(labels):
        if region or visited[start]:
            continue
        visited[start] = 1
        component = [start]
        touches_frame = False
        surrounding = set()
        for index in component:
            if index < width or index >= (height - 1) * width or index % width in (0, width - 1):
                touches_frame = True
            for other in neighbors(index):
                if labels[other]:
                    surrounding.add(labels[other])
                elif not visited[other]:
                    visited[other] = 1
                    component.append(other)
        if touches_frame:
            continue
        fill = min(surrounding) if len(component) <= 24 else lakes
        for index in component:
            labels[index] = fill
    return lakes


def shared_chains(labels, width, height):
    stride = width + 1
    graph = defaultdict(dict)
    remaining = {}

    def add(a, b, left, right):
        if left != right:
            graph[a][b] = (left, right)
            graph[b][a] = (right, left)
            remaining[a, b] = None

    for y in range(height):
        for x in range(width):
            offset = y * width + x
            vertex = y * stride + x
            region = labels[offset]
            add(vertex, vertex + 1, labels[offset - width] if y else 0, region)
            add(vertex, vertex + stride, region, labels[offset - 1] if x else 0)
            if y == height - 1:
                add(vertex + stride, vertex + stride + 1, region, 0)
            if x == width - 1:
                add(vertex + 1, vertex + stride + 1, 0, region)

    def has_edge(a, b):
        return (a, b) in remaining or (b, a) in remaining

    def trace(start, next_vertex):
        sides = graph[start][next_vertex]
        nodes = [start]
        current = start
        while True:
            if (current, next_vertex) in remaining:
                del remaining[current, next_vertex]
            else:
                del remaining[next_vertex, current]
            nodes.append(next_vertex)
            if len(graph[next_vertex]) != 2 or next_vertex == start:
                break
            following = next(node for node in graph[next_vertex] if node != current)
            current, next_vertex = next_vertex, following
        return sides, [(node % stride, node // stride) for node in nodes]

    for start, outgoing in graph.items():
        if len(outgoing) != 2:
            for node in outgoing:
                if has_edge(start, node):
                    yield trace(start, node)
    while remaining:
        yield trace(*next(iter(remaining)))


def simplify(points, tolerance=1.1):
    """Deviations below one reference pixel are raster steps, not geography."""
    keep = {0, len(points) - 1}
    pending = [(0, len(points) - 1)]
    while pending:
        start, end = pending.pop()
        x, y = points[start]
        dx, dy = points[end][0] - x, points[end][1] - y
        length_squared = dx * dx + dy * dy
        best = tolerance * tolerance
        furthest = None
        for index in range(start + 1, end):
            px, py = points[index][0] - x, points[index][1] - y
            along = max(0, min(1, (px * dx + py * dy) / length_squared)) if length_squared else 0
            squared = (px - along * dx) ** 2 + (py - along * dy) ** 2
            if squared > best:
                best, furthest = squared, index
        if furthest is not None:
            keep.add(furthest)
            pending.extend(((start, furthest), (furthest, end)))

    result = [points[index] for index in sorted(keep)]
    # Retain tiny islands and lakes even if the tolerance would erase a loop.
    return points if points[0] == points[-1] and len(result) < 4 else result


def point_text(point):
    return f"{point[0]:.2f}".rstrip("0").rstrip(".") + " " + f"{point[1]:.2f}".rstrip("0").rstrip(".")


def round_corner(vertex, neighbor):
    length = hypot(neighbor[0] - vertex[0], neighbor[1] - vertex[1])
    fraction = min(.23, 3.2 / length)
    return tuple(value + fraction * (next_value - value) for value, next_value in zip(vertex, neighbor))


def curve(points):
    commands = []
    for previous, vertex, following in zip(points, points[1:], points[2:]):
        commands.append("L" + point_text(round_corner(vertex, previous)))
        commands.append("Q" + point_text(vertex) + " " + point_text(round_corner(vertex, following)))
    commands.append("L" + point_text(points[-1]))
    return "".join(commands)


def direction(a, b):
    return ((1, 0), (0, 1), (-1, 0), (0, -1)).index((b[0] - a[0], b[1] - a[1]))


def province_paths(labels, width, height):
    """Emit the same curve once for its stroke and in both adjoining fills."""
    contours = defaultdict(lambda: defaultdict(list))
    strokes = defaultdict(list)
    for (left, right), original in shared_chains(labels, width, height):
        points = simplify(original)
        forward = curve(points)
        strokes[tuple(sorted((left, right)))].append("M" + point_text(points[0]) + forward)
        for region, route, geometry in ((right, original, forward), (left, original[::-1], curve(points[::-1]))):
            if region:
                contours[region][route[0]].append((route[-1], direction(*route[:2]), direction(*route[-2:]), geometry))

    paths = {}
    priorities = {1: 0, 0: 1, 3: 2, 2: 3}
    for region, outgoing in contours.items():
        components = []
        while outgoing:
            start = next(iter(outgoing))
            point = start
            commands = ["M" + point_text(start)]
            pick = 0
            while True:
                choices = outgoing[point]
                end, _, heading, geometry = choices.pop(pick)
                if not choices:
                    del outgoing[point]
                commands.append(geometry)
                if end == start:
                    components.append("".join(commands) + "Z")
                    break
                point = end
                turn = outgoing[point]
                pick = min(range(len(turn)), key=lambda index: priorities[(turn[index][1] - heading) % 4])
        paths[region] = "".join(components)
    return paths, {sides: "".join(segments) for sides, segments in strokes.items()}
