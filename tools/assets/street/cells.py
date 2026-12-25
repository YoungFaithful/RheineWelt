"""Where each surface sits in the atlases: x, y, width, height in pixels, y down."""
SIZE = 1024
CELLS = {
    "wood": (0, 0, 1024, 256),      # four plank strips of 64 px, 2 m long
    "paint": (0, 256, 512, 256), "galv": (512, 256, 256, 256), "iron": (768, 256, 256, 256),
    "concrete": (0, 512, 256, 256), "plastic": (256, 512, 256, 256), "steel": (512, 512, 256, 256),
    "rubber": (768, 512, 128, 128), "flat": (896, 512, 128, 128),
    "brick": (0, 768, 512, 256),    # 1.4 m x 0.7 m
    "render": (512, 768, 256, 256), "granite": (768, 768, 256, 256),
}
CUT = {
    "mesh": (0, 0, 256, 256),       # 0.4 m x 0.4 m, tiles
    "spokes": (256, 0, 256, 256), "grass": (0, 256, 256, 128), "flowers": (256, 256, 256, 256), "weed": (0, 384, 256, 128),
}
DECALS = {                          # flat pictures on the ground, blended
    "manhole": (0, 0, 256, 256), "drain": (256, 0, 256, 256), "hydrant": (512, 0, 256, 160), "valve": (512, 160, 96, 96),
    "stain": (768, 0, 256, 256), "crack1": (0, 256, 512, 256), "crack2": (512, 256, 256, 512), "patch": (0, 512, 512, 256),
    "leaves": (768, 256, 256, 256), "litter": (768, 512, 256, 256), "gum": (0, 768, 256, 256), "moss": (256, 768, 512, 128), "puddle": (768, 768, 256, 256),
}
# picture atlas "prints" (labels, posters, panels); filled by signs.py
PRINTS = {
    "stop": (0, 0, 256, 400), "timetable": (256, 0, 128, 180), "clock": (384, 0, 128, 128),
    "poster1": (512, 0, 170, 250), "poster2": (682, 0, 170, 250), "poster3": (852, 0, 170, 250),
    "locker": (512, 250, 384, 256), "ticket": (256, 180, 128, 220), "meter": (384, 128, 128, 200),
    "map": (0, 400, 256, 190), "hydrant": (384, 328, 128, 102), "postbox": (256, 400, 128, 160),
    "cabinet": (384, 430, 128, 160), "guide": (512, 506, 256, 64), "bikesfree": (512, 570, 128, 70),
    "residents": (640, 570, 128, 70), "street": (0, 590, 512, 128), "igloo": (768, 506, 128, 128),
    "paper": (896, 250, 128, 128), "housenr": (896, 378, 128, 64), "poster4": (0, 718, 170, 250), "poster5": (170, 718, 170, 250),
    "aboard": (340, 718, 170, 255), "clothes": (896, 442, 128, 128),
}
# road signs: atlas cell, outline, real width and height in metres, StVO number
SIGNS = {
    "stop":       ((0, 0, 256, 256), "octagon", .90, .90, "206"),
    "give-way":   ((256, 0, 256, 256), "triangle-down", .90, .78, "205"),
    "priority":   ((512, 0, 256, 256), "diamond", .60, .60, "306"),
    "speed-30":   ((768, 0, 256, 256), "round", .60, .60, "274-30"),
    "zone-30":    ((0, 256, 256, 256), "square", .60, .60, "274.1"),
    "zone-30-end": ((256, 256, 256, 256), "square", .60, .60, "274.2"),
    "no-entry":   ((512, 256, 256, 256), "round", .60, .60, "267"),
    "parking":    ((768, 256, 256, 256), "square", .60, .60, "314"),
    "crossing":   ((0, 512, 256, 256), "square", .60, .60, "350"),
    "dead-end":   ((256, 512, 256, 256), "square", .60, .60, "357"),
    "no-stopping": ((512, 512, 256, 256), "round", .42, .42, "283"),
    "no-parking": ((768, 512, 256, 256), "round", .42, .42, "286"),
    "cycleway":   ((0, 768, 256, 256), "round", .42, .42, "237"),
    "shared-path": ((256, 768, 256, 256), "round", .42, .42, "240"),
    "play-street": ((512, 768, 256, 166), "square", 1.00, .65, "325.1"),
    "one-way":    ((768, 768, 256, 96), "square", .80, .30, "220"),
}
