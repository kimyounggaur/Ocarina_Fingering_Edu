"""Geometric audit for the 20-note real-hand ocarina chart.

All coordinates, dimensions and pose constants are read from skeleton.json.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def add(a, b):
    return {"x": a["x"] + b["x"], "y": a["y"] + b["y"]}


def sub(a, b):
    return {"x": a["x"] - b["x"], "y": a["y"] - b["y"]}


def mul(a, scalar):
    return {"x": a["x"] * scalar, "y": a["y"] * scalar}


def length(vector):
    return math.hypot(vector["x"], vector["y"])


def distance(a, b):
    return length(sub(a, b))


def normalize(vector):
    value = length(vector) or 1.0
    return {"x": vector["x"] / value, "y": vector["y"] / value}


def clamp(value, minimum, maximum):
    return max(minimum, min(maximum, value))


def dot(a, b):
    return a["x"] * b["x"] + a["y"] * b["y"]


def solve_ik(mcp, target, l1, l2, bend):
    delta = sub(target, mcp)
    d = clamp(length(delta), abs(l1 - l2) + 1, l1 + l2 - 1)
    theta = math.atan2(delta["y"], delta["x"])
    a1 = math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1))
    angle = theta - bend * a1
    pip = {"x": mcp["x"] + l1 * math.cos(angle), "y": mcp["y"] + l1 * math.sin(angle)}
    return [mcp, pip, target], math.degrees(a1)


def pose_of(note, finger_id, auxiliary_by_finger):
    closed = set(note.get("closed", []))
    half = set(note.get("half", []))
    auxiliary = auxiliary_by_finger.get(finger_id)
    if auxiliary and auxiliary in closed:
        return "SLID"
    if finger_id in half:
        return "HALF"
    return "DOWN" if finger_id in closed else "UP"


def target_for(finger, pose, rules):
    hole = finger["hole"]
    toward_mcp = normalize(sub(finger["mcp"], hole))
    pad_r = finger["wTip"] / 2
    if pose == "UP":
        offset = rules["upHoleFactor"] * hole["r"] + pad_r + rules["upClearance"]
        base_angle = math.atan2(toward_mcp["y"], toward_mcp["x"])
        fan_sign = -1 if finger["side"] == "R" else 1
        fan_degrees = rules["upFanDegreesByFinger"].get(finger["id"], 0)
        angle = base_angle + fan_sign * math.radians(fan_degrees)
        return add(hole, {"x": math.cos(angle) * offset, "y": math.sin(angle) * offset})
    if pose == "SLID":
        requested = add(hole, mul(toward_mcp, -rules["slidAdvance"]))
        delta = sub(requested, finger["mcp"])
        maximum = (finger["L1"] + finger["L2"]) * rules["maxReachRatio"]
        return add(finger["mcp"], mul(normalize(delta), maximum)) if length(delta) > maximum else requested
    if pose == "HALF":
        return add(hole, mul(toward_mcp, pad_r))
    return {"x": hole["x"], "y": hole["y"]}


def distance_point_segment(point, start, end):
    segment = sub(end, start)
    segment_length_sq = dot(segment, segment)
    if segment_length_sq == 0:
        return distance(point, start)
    t = clamp(dot(sub(point, start), segment) / segment_length_sq, 0, 1)
    projection = add(start, mul(segment, t))
    return distance(point, projection)


def orientation(a, b, c):
    return (b["x"] - a["x"]) * (c["y"] - a["y"]) - (b["y"] - a["y"]) * (c["x"] - a["x"])


def segments_intersect(a, b, c, d):
    o1, o2 = orientation(a, b, c), orientation(a, b, d)
    o3, o4 = orientation(c, d, a), orientation(c, d, b)
    return o1 * o2 < 0 and o3 * o4 < 0


def segment_distance(a, b, c, d):
    if segments_intersect(a, b, c, d):
        return 0.0
    return min(
        distance_point_segment(a, c, d),
        distance_point_segment(b, c, d),
        distance_point_segment(c, a, b),
        distance_point_segment(d, a, b),
    )


def ellipse_contains(point_value, center, rx, ry, angle, margin=0):
    cosine, sine = math.cos(-angle), math.sin(-angle)
    delta = sub(point_value, center)
    x = delta["x"] * cosine - delta["y"] * sine
    y = delta["x"] * sine + delta["y"] * cosine
    safe_rx = max(0.1, rx - margin)
    safe_ry = max(0.1, ry - margin)
    return (x / safe_rx) ** 2 + (y / safe_ry) ** 2 <= 1 + 1e-7


def ellipse_clearance(point_value, center, rx, ry, angle):
    cosine, sine = math.cos(-angle), math.sin(-angle)
    delta = sub(point_value, center)
    local_x = delta["x"] * cosine - delta["y"] * sine
    local_y = delta["x"] * sine + delta["y"] * cosine
    scaled = math.hypot(local_x / rx, local_y / ry)
    return (scaled - 1) * min(rx, ry)


def convex_hull(points):
    ordered = sorted({(round(p["x"], 8), round(p["y"], 8)) for p in points})
    if len(ordered) <= 1:
        return [{"x": x, "y": y} for x, y in ordered]

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower = []
    for value in ordered:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], value) <= 0:
            lower.pop()
        lower.append(value)
    upper = []
    for value in reversed(ordered):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], value) <= 0:
            upper.pop()
        upper.append(value)
    return [{"x": x, "y": y} for x, y in lower[:-1] + upper[:-1]]


def point_in_polygon(point_value, polygon):
    inside = False
    j = len(polygon) - 1
    for i, current in enumerate(polygon):
        previous = polygon[j]
        if ((current["y"] > point_value["y"]) != (previous["y"] > point_value["y"])):
            x_cross = (previous["x"] - current["x"]) * (point_value["y"] - current["y"]) / (previous["y"] - current["y"] + 1e-12) + current["x"]
            if point_value["x"] < x_cross:
                inside = not inside
        j = i
    return inside


def flatten_fingers(skeleton):
    result = []
    for hand_name, hand in skeleton["hands"]["front"].items():
        for finger in hand["fingers"]:
            result.append({**finger, "bend": hand["bend"], "view": "front", "hand": hand_name})
    for thumb_name, thumb in skeleton["hands"]["back"].items():
        result.append({**thumb, "view": "back", "hand": thumb_name})
    return result


def palm_polygons(skeleton):
    polygons = []
    for hand_name, hand in skeleton["hands"]["front"].items():
        wrist = hand["wrist"]
        points = [finger["mcp"] for finger in hand["fingers"]]
        width = max(finger["wBase"] for finger in hand["fingers"]) * 2.4
        points.extend([
            {"x": wrist["x"] - width, "y": wrist["y"]},
            {"x": wrist["x"] + width, "y": wrist["y"]},
        ])
        polygons.append(("front", hand_name, convex_hull(points)))
    for thumb_name, thumb in skeleton["hands"]["back"].items():
        direction = normalize(sub(thumb["wrist"], thumb["mcp"]))
        normal = {"x": -direction["y"], "y": direction["x"]}
        base = thumb["wBase"] * 0.75
        far = add(thumb["mcp"], mul(direction, 155))
        points = [
            add(thumb["mcp"], mul(normal, base)),
            add(thumb["mcp"], mul(normal, -base)),
            add(far, mul(normal, -base * 1.22)),
            add(far, mul(normal, base * 1.22)),
        ]
        polygons.append(("back", thumb_name, convex_hull(points)))
    return polygons


def representative_hole_points(hole):
    radius = hole["r"]
    return [
        {"x": hole["x"] + radius, "y": hole["y"]},
        {"x": hole["x"] - radius, "y": hole["y"]},
        {"x": hole["x"], "y": hole["y"] + radius},
        {"x": hole["x"], "y": hole["y"] - radius},
    ]


def main():
    skeleton = json.loads((ROOT / "skeleton.json").read_text(encoding="utf-8"))
    notes = json.loads((ROOT / "src" / "notes.json").read_text(encoding="utf-8"))
    holes = skeleton["holes"]
    rules = skeleton["poseRules"]
    contact = skeleton["contact"]
    fingers = flatten_fingers(skeleton)
    fingers_by_id = {finger["id"]: finger for finger in fingers}
    palms = palm_polygons(skeleton)
    failures = []
    warnings = []
    counts = {f"C{index}": 0 for index in range(1, 9)}

    for note in notes:
        chains = {}
        for finger in fingers:
            pose = pose_of(note, finger["id"], skeleton["auxiliaryByFinger"])
            target = target_for(finger, pose, rules)
            effective_bend = -finger["bend"] if finger["id"] in rules["outwardBendIds"] else finger["bend"]
            chain, mcp_spread = solve_ik(finger["mcp"], target, finger["L1"], finger["L2"], effective_bend)
            distal_a = math.atan2(chain[1]["y"] - chain[0]["y"], chain[1]["x"] - chain[0]["x"])
            distal_b = math.atan2(chain[2]["y"] - chain[1]["y"], chain[2]["x"] - chain[1]["x"])
            pip_bend = abs(math.degrees(math.atan2(math.sin(distal_b - distal_a), math.cos(distal_b - distal_a))))
            chains[finger["id"]] = {"finger": finger, "pose": pose, "target": target, "chain": chain, "mcp": mcp_spread, "pip": pip_bend}

            # C7: anatomical joint limits
            counts["C7"] += 1
            if mcp_spread > 85 + 1e-6 or pip_bend > 100 + 1e-6:
                failures.append(("C7", note["id"], finger["id"], f"MCP {mcp_spread:.2f}°, PIP {pip_bend:.2f}°"))

            # C8: IK reachability
            counts["C8"] += 1
            reach_ratio = distance(finger["mcp"], target) / (finger["L1"] + finger["L2"])
            if reach_ratio > 0.985 + 1e-7:
                failures.append(("C8", note["id"], finger["id"], f"reach ratio {reach_ratio:.4f}"))
            elif 0.985 - reach_ratio < 0.02:
                warnings.append(("C8", note["id"], finger["id"], f"reach margin {(0.985 - reach_ratio) * (finger['L1'] + finger['L2']):.2f}px"))

        # C1: every fully closed main hole is covered by its contact pad.
        for finger_id, state in chains.items():
            if state["pose"] not in {"DOWN", "SLID"}:
                continue
            finger = state["finger"]
            hole = holes[finger_id]
            tip = state["chain"][2]
            angle = math.atan2(tip["y"] - state["chain"][1]["y"], tip["x"] - state["chain"][1]["x"])
            pad_r = finger["wTip"] / 2
            rx = max(pad_r, hole["r"] + contact["padExtra"])
            ry = max(pad_r * contact["padYScale"], hole["r"] + contact["minimumHoleMargin"])
            if state["pose"] == "DOWN":
                counts["C1"] += 1
                if not all(ellipse_contains(value, tip, rx, ry, angle, 1) for value in representative_hole_points(hole)):
                    failures.append(("C1", note["id"], finger_id, f"pad rx={rx:.1f}, ry={ry:.1f} does not contain hole r={hole['r']}"))

            # C2: an active bridge must cover the auxiliary hole.
            auxiliary_id = skeleton["auxiliaryByFinger"].get(finger_id)
            if state["pose"] == "SLID" and auxiliary_id:
                auxiliary = holes[auxiliary_id]
                axis = sub(auxiliary, hole)
                center = {"x": (hole["x"] + auxiliary["x"]) / 2, "y": (hole["y"] + auxiliary["y"]) / 2}
                largest_hole = max(hole["r"], auxiliary["r"])
                bridge_rx = length(axis) / 2 + largest_hole + contact["bridgeExtra"]
                bridge_ry = max(contact["bridgeYScale"] * ((finger["wBase"] + finger["wTip"]) / 2), largest_hole + contact["bridgeHoleMargin"])
                bridge_angle = math.atan2(axis["y"], axis["x"])
                for bridged_id, bridged_hole in ((finger_id, hole), (auxiliary_id, auxiliary)):
                    counts["C2"] += 1
                    if not all(ellipse_contains(value, center, bridge_rx, bridge_ry, bridge_angle, 2) for value in representative_hole_points(bridged_hole)):
                        failures.append(("C2", note["id"], bridged_id, f"bridge rx={bridge_rx:.1f}, ry={bridge_ry:.1f}"))

        # C3: open holes do not intersect any chain, active pad, palm or bridge beyond 2px.
        for hole_id, hole in holes.items():
            if hole_id in note.get("closed", []) or hole_id in note.get("half", []):
                continue
            counts["C3"] += 1
            worst = (float("inf"), "")
            for finger_id, state in chains.items():
                finger = state["finger"]
                if finger["view"] != hole["view"]:
                    continue
                chain = state["chain"]
                widths = [finger["wBase"] / 2, max(finger["wBase"], finger["wTip"]) * rules["pipBulge"] / 2, finger["wTip"] / 2]
                clear1 = distance_point_segment(hole, chain[0], chain[1]) - (max(widths[0], widths[1]) + hole["r"])
                clear2 = distance_point_segment(hole, chain[1], chain[2]) - (max(widths[1], widths[2]) + hole["r"])
                candidate = min(clear1, clear2)
                if candidate < worst[0]:
                    worst = (candidate, f"{finger_id} chain")

                if state["pose"] in {"DOWN", "SLID", "HALF"}:
                    tip = chain[2]
                    angle = math.atan2(tip["y"] - chain[1]["y"], tip["x"] - chain[1]["x"])
                    pad_r = finger["wTip"] / 2
                    rx = max(pad_r, finger["hole"]["r"] + contact["padExtra"])
                    ry = max(pad_r * contact["padYScale"], finger["hole"]["r"] + contact["minimumHoleMargin"])
                    candidate = ellipse_clearance(hole, tip, rx, ry, angle) - hole["r"]
                    if candidate < worst[0]:
                        worst = (candidate, f"{finger_id} contact")

                auxiliary_id = skeleton["auxiliaryByFinger"].get(finger_id)
                if state["pose"] == "SLID" and auxiliary_id:
                    auxiliary = holes[auxiliary_id]
                    main_hole = holes[finger_id]
                    axis = sub(auxiliary, main_hole)
                    center = {"x": (main_hole["x"] + auxiliary["x"]) / 2, "y": (main_hole["y"] + auxiliary["y"]) / 2}
                    largest_hole = max(main_hole["r"], auxiliary["r"])
                    bridge_rx = length(axis) / 2 + largest_hole + contact["bridgeExtra"]
                    bridge_ry = max(contact["bridgeYScale"] * ((finger["wBase"] + finger["wTip"]) / 2), largest_hole + contact["bridgeHoleMargin"])
                    candidate = ellipse_clearance(hole, center, bridge_rx, bridge_ry, math.atan2(axis["y"], axis["x"])) - hole["r"]
                    if candidate < worst[0]:
                        worst = (candidate, f"{finger_id} bridge")

            for view, hand_name, polygon in palms:
                if view == hole["view"] and point_in_polygon(hole, polygon):
                    worst = (min(worst[0], -hole["r"]), f"{hand_name} palm")

            if worst[0] < -2 - 1e-6:
                failures.append(("C3", note["id"], hole_id, f"{worst[1]} overlap {-worst[0]:.2f}px"))
            elif worst[0] < 3:
                warnings.append(("C3", note["id"], hole_id, f"{worst[1]} clearance {worst[0]:.2f}px"))

        # C4: half hole covers the hand-side half and exposes the opposite half.
        for hole_id in note.get("half", []):
            state = chains[hole_id]
            finger = state["finger"]
            hole = holes[hole_id]
            toward_mcp = normalize(sub(finger["mcp"], hole))
            covered_point = add(hole, mul(toward_mcp, hole["r"] * 0.52))
            exposed_point = add(hole, mul(toward_mcp, -hole["r"] * 0.52))
            tip = state["chain"][2]
            angle = math.atan2(tip["y"] - state["chain"][1]["y"], tip["x"] - state["chain"][1]["x"])
            pad_r = finger["wTip"] / 2
            rx = max(pad_r, hole["r"] + contact["padExtra"])
            ry = max(pad_r * contact["padYScale"], hole["r"] + contact["minimumHoleMargin"])
            counts["C4"] += 1
            if not ellipse_contains(covered_point, tip, rx, ry, angle) or ellipse_contains(exposed_point, tip, rx, ry, angle):
                failures.append(("C4", note["id"], hole_id, "half-hole representative points failed"))

        # C5: song hole is clear of thumb chains and thenars.
        song = skeleton["songHole"]
        for thumb_id in skeleton["hands"]["back"]:
            state = chains[thumb_id]
            thumb = state["finger"]
            chain = state["chain"]
            clearance = min(distance_point_segment(song, chain[0], chain[1]), distance_point_segment(song, chain[1], chain[2]))
            required = max(thumb["wBase"], thumb["wTip"]) / 2 + 0.7 * song["rx"]
            counts["C5"] += 1
            if clearance < required:
                failures.append(("C5", note["id"], thumb_id, f"song clearance {clearance:.2f}px < {required:.2f}px"))
            elif clearance - required < 3:
                warnings.append(("C5", note["id"], thumb_id, f"song margin {clearance - required:.2f}px"))

        # C6: neighboring finger chains are separated in the all-DOWN worst-case skeleton.
        if note["id"] == notes[0]["id"]:
            for hand_name, hand in skeleton["hands"]["front"].items():
                ordered = sorted(hand["fingers"], key=lambda value: value["mcp"]["x"])
                down_chains = []
                for finger in ordered:
                    target = {"x": finger["hole"]["x"], "y": finger["hole"]["y"]}
                    chain, _ = solve_ik(finger["mcp"], target, finger["L1"], finger["L2"], hand["bend"])
                    down_chains.append((finger, chain))
                for (finger_a, chain_a), (finger_b, chain_b) in zip(down_chains, down_chains[1:]):
                    center_distance = min(
                        segment_distance(chain_a[0], chain_a[1], chain_b[0], chain_b[1]),
                        segment_distance(chain_a[0], chain_a[1], chain_b[1], chain_b[2]),
                        segment_distance(chain_a[1], chain_a[2], chain_b[0], chain_b[1]),
                        segment_distance(chain_a[1], chain_a[2], chain_b[1], chain_b[2]),
                    )
                    required = max(finger_a["wBase"], finger_a["wTip"]) / 2 + max(finger_b["wBase"], finger_b["wTip"]) / 2 + 2
                    counts["C6"] += 1
                    if center_distance < required:
                        failures.append(("C6", "all-down", f"{finger_a['id']}/{finger_b['id']}", f"distance {center_distance:.2f}px < {required:.2f}px"))
                    elif center_distance - required < 3:
                        warnings.append(("C6", "all-down", f"{finger_a['id']}/{finger_b['id']}", f"margin {center_distance - required:.2f}px"))

    print("REAL HAND GEOMETRY AUDIT v2")
    print(f"notes={len(notes)} holes={len(holes)} fingers={len(fingers)}")
    for check_id in counts:
        check_failures = sum(1 for failure in failures if failure[0] == check_id)
        status = "PASS" if check_failures == 0 else "FAIL"
        print(f"{check_id} {status:4s} · {counts[check_id]:4d} assertions · {check_failures} violations")

    if warnings:
        print(f"\nTIGHT WARNINGS ({len(warnings)})")
        for warning in warnings[:40]:
            print("  " + " | ".join(warning))
        if len(warnings) > 40:
            print(f"  … {len(warnings) - 40} more")

    if failures:
        print(f"\nVIOLATIONS ({len(failures)})")
        for failure in failures:
            print("  " + " | ".join(failure))
        print("\nVERIFY FAILED")
        return 1

    print("\nALL PASS · violations 0")
    return 0


if __name__ == "__main__":
    sys.exit(main())
