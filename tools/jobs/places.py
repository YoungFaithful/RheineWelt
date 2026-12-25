# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj"]
# ///
"""The places of the jobs (regions/de-0211-duesseldorf/content/jobs/places.json): kitchens that deliver, taxi ranks, hospitals.

    uv run tools/jobs/places.py --pbf $GAME_DATA/city/osm/area.osm.pbf \
        --pois $GAME_DATA/city/map/pois.json --out regions/de-0211-duesseldorf/content/jobs/places.json

Every pizza place, and of the other kitchens a few per district. Where one stops for a place is not
in the list: the game looks for free ground beside the road itself, once the road is loaded.
About every third pizza place, and those in Hasselsstraße, carry `special`: they can be the pick-up of a
shady delivery, so their real name is left out of the list and only the invented one is written. Every
other place has both; src/core/names.ts shows the invented one unless a build asks for real names.
Data (c) OpenStreetMap contributors, ODbL 1.0.
"""
import argparse
import json
import math
from pathlib import Path

import osmium
from pyproj import Transformer

SOUTH = {"Benrath", "Hassels", "Garath", "Urdenbach"}
# Invented names for a build with invented names: first word by what the kitchen makes, then one of the second words.
FIRST = {
    "pizza": ["Pizzeria", "Pizza-Taxi", "Trattoria", "Pizza-Eck", "Pizza-Express", "Ristorante", "Steinofen", "Pizzastube"],
    "doener": ["Grillhaus", "Kebap-Eck", "Drehspieß", "Imbiss"],
    "asia": ["Bambusgarten", "Wok-Haus", "Imbiss", "Teehaus"],
    "burger": ["Burger-Werk", "Grillbude", "Diner"],
    "essen": ["Gasthof", "Zur Einkehr", "Speisekammer", "Wirtshaus"],
}
ITALIAN = ["Vulkano", "Zio Ravioli", "Nonna Ernesta", "Quattro Stazioni", "Bella Panne", "Don Teigo", "Tutto Krumm", "Capo Calzone",
           "Mamma Mirakel", "Porto Fernando", "Schiefer Ofen", "La Mezzanotte", "Ponte Sette", "Il Mofa", "Cento Funghi", "Da Rollo",
           "Casa Salamini", "Al Gasometro", "Piccolo Tornado", "Due Gomme", "Luna Storta", "Forno Rosso Matto", "Bosco Basilico", "Zia Peperona",
           "Lago Mio", "Tre Oliven", "Conte Mozzarello", "Grande Kruste", "Via Presto", "Sette Tomaten", "Da Mimmolo", "Monte Käse",
           "La Scatola", "Sole Nero", "Vento Caldo", "Nonno Rocky", "Campo Grano", "Isola Origano", "Bruno Bruciato", "Santa Salsa"]
SECOND = {
    "pizza": ITALIAN,
    "doener": ["Bosporus-Blick", "Sultanine", "Ali Baba Süd", "Zum Goldenen Spieß", "Efes-Stübchen", "Halbmond", "Scharf mit Alles", "Anatolia-Hof", "Onkel Cem", "Taxim"],
    "asia": ["Drei Drachen", "Lotus Süd", "Glückskeks", "Zum Roten Panda", "Mekong-Ufer", "Goldener Karpfen", "Jadetor", "Nudelwolke"],
    "burger": ["Doppeldecker", "Route Rhein", "Zum Dicken Karl", "Rostfrei", "Blechdose", "Highway Süd"],
    "essen": ["Rheinblick", "Zum Anker", "Alte Schmiede", "Zur Linde", "Bei Hilde", "Kupferkessel", "Zum Schiefen Eck", "Deichgraf", "Bergische Stube", "Zum Letzten Heller", "Mühlenrad", "Pappelhof", "Zum Fährmann", "Kesselhaus"],
}
KINDS = ((("pizza", "italian_pizza"), "pizza"), (("kebab", "doner", "turkish", "falafel"), "doener"),
         (("chinese", "asian", "thai", "vietnamese", "sushi", "japanese", "korean", "indian"), "asia"), (("burger", "american"), "burger"))


# world metres: east of E0, south of N0 (as in the bake tools)
E0, N0 = 351000.0, 5669000.0
UTM = Transformer.from_crs(4326, 25832, always_xy=True)
# Kinds of place a taxi is sent to, the better known first.
GOALS = {("sight", "castle"): 1, ("sight", "zoo"): 1, ("sight", "attraction"): 2, ("sight", "museum"): 2, ("culture", "townhall"): 2, ("culture", "theatre"): 2, ("culture", "marketplace"): 3,
         ("culture", "cinema"): 3, ("sports", "stadium"): 2, ("sports", "ice_rink"): 2, ("swimming", "water_park"): 3, ("boat", "ferry_terminal"): 2, ("boat", "marina"): 4, ("park", "park"): 4,
         ("hotel", "hotel"): 5, ("pub", "pub"): 5}
# Goals that belong to a company or a club: marked `business`, so that their name follows the names switch (hotels, pubs and cinemas always are).
PRIVATE = {"Henkel Saal", "Kunstverein für die Rheinlande und Westfalen", "Marionettentheater Düsseldorf", "Apollo Varieté Theater", "Düsseldorfer Sport Club 99", "Museum Forum 8",
           "Kunstfenster Flingern", "Sammlung Philara", "Event-Theater Schwanenhöfe", "Capitol Theater", "Savoy Theater", "Forum Freies Theater", "Theaterfabrik Düsseldorf", "Düsseldorfer YC",
           "KaBARett FLiN", "Bonsai-Museum Düsseldorf", "Theaterkantine", "Motor-Yacht-Club Düsseldorf", "Classic Remise Düsseldorf", "Theater an der Luegallee", "Rheinblick 741",
           "Theater der Klänge", "PSD Bank Dome", "Modellbahnclub Düsseldorf", "Düsseldorfer Segel Club"}
NOT_THERE = ("mahn", "fkk", "schul", "gymnasium", "jugend", "kinder", "archiv", "friedhof", "grab", "gmbh", " e.v", "e. v", "treff", "innenhof", "ak47", "klassenzimmer", "gedenk", "zementquarzit")
# The hospitals with an ambulance bay: id in the map data -> plain name of 2005, invented name.
HOSPITALS = {
    "r19724581": ("Krankenhaus Benrath", "Krankenhaus Süd"),
    "r1464095": ("Uniklinik Düsseldorf", "Klinikum am Park"),
    "w396697731": ("Evangelisches Krankenhaus", "Krankenhaus Unterbilk"),
    "w106299660": ("Marien-Hospital", "Krankenhaus Pempelfort"),
    "w23204777": ("Krankenhaus Gerresheim", "Krankenhaus Ost"),
    "w789811538": ("Krankenhaus Heerdt", "Krankenhaus am Handweiser"),
    "w191535500": ("Augusta-Krankenhaus", "Krankenhaus Nord"),
    "n4734082621": ("Krankenhaus Kaiserswerth", "Krankenhaus am Rhein"),
}

# Where the ambulance stands, if not in the street nearest to the middle of the hospital.
BAYS = {"r19724581": {"street": "Urdenbacher Allee"}, "r1464095": {"street": "Moorenstraße", "x": -5444.0, "z": -5301.0}}


def station(name: str) -> str:
    short = name.replace("Düsseldorf-", "").replace("Düsseldorf ", "")
    return short if any(w in short.lower() for w in ("bahnhof", "flughafen")) else f"Bahnhof {short}"


def ware(tags: dict, name: str) -> str:
    cuisine = set(tags.get("cuisine", "").replace(",", ";").replace(" ", "").split(";"))
    low = name.lower()
    if "pizz" in low or cuisine & {"pizza"}:
        return "pizza"
    if any(w in low for w in ("kebap", "kebab", "döner", "gyros")):
        return "doener"
    for words, kind in KINDS[1:]:
        if cuisine & set(words):
            return kind
    return "essen"


def main() -> None:
    a = argparse.ArgumentParser()
    a.add_argument("--pbf", required=True)
    a.add_argument("--pois", required=True)
    a.add_argument("--out", required=True)
    a = a.parse_args()
    tags: dict[str, dict] = {}
    names: set[str] = set()
    taxis: list[tuple[str, float, float]] = []
    for o in osmium.FileProcessor(a.pbf).with_locations().with_filter(osmium.filter.KeyFilter("amenity")):
        t = {k: v for k, v in o.tags}
        if t["amenity"] == "taxi" and o.type_str() in "nw":
            at = [o.location] if o.type_str() == "n" else [n.location for n in o.nodes if n.location.valid()]
            e, n = UTM.transform(sum(p.lon for p in at) / len(at), sum(p.lat for p in at) / len(at))
            taxis.append((o.type_str() + str(o.id), round(e - E0, 1), round(N0 - n, 1)))
        names.add(t.get("name", "").lower())
        tags[o.type_str() + str(o.id)] = t
    pois = json.loads(Path(a.pois).read_text())["pois"]

    food = []
    for p in pois:
        if p["category"] not in ("restaurant", "snack") or not p.get("name"):
            continue
        kind = ware(tags.get(p["id"], {}), p["name"])
        food.append({"id": p["id"], "type": p["type"], "name": p["name"], "ware": kind, "district": p.get("district", ""),
                     "street": p.get("street", ""), "x": round(p["x"], 1), "z": round(p["z"], 1), "chain": bool(p.get("chain"))})
    food.sort(key=lambda p: int(p["id"][1:]))
    chosen = [p for p in food if p["ware"] == "pizza"]
    order = {"doener": 0, "burger": 1, "asia": 1, "essen": 2}
    for d in sorted({p["district"] for p in food} - {""}):
        have = [p for p in chosen if p["district"] == d]
        want = 4 if d in SOUTH else 2
        rest = sorted((p for p in food if p["district"] == d and p["ware"] != "pizza"), key=lambda p: (order[p["ware"]], p["type"] != "fast_food", int(p["id"][1:])))
        for apart in (350, 150):  # not next door to another
            for p in rest:
                if want and p not in have and all(math.hypot(p["x"] - q["x"], p["z"] - q["z"]) > apart for q in have):
                    have.append(p)
                    chosen.append(p)
                    want -= 1
    # an invented name for each, the pizza places of the special delivery first
    for kind in FIRST:
        first, second = FIRST[kind], SECOND[kind]
        pool = [f"{f} {second[(k + i * 7) % len(second)]}" for k in range(len(second)) for i, f in enumerate(first)]
        pool = [n for n in dict.fromkeys(pool) if n.lower() not in names]
        those = [p for p in chosen if p["ware"] == kind]
        assert len(those) <= len(pool), (kind, len(those), len(pool))
        for p, n in zip(those, pool):
            p["invented"] = n
    pizza = [p for p in chosen if p["ware"] == "pizza" and not p["chain"]]
    special = [p for p in pizza if p["street"] == "Hasselsstraße"] + [p for p in pizza if p["street"] != "Hasselsstraße"][::3]
    for p in special:
        p["special"] = True
    chosen.sort(key=lambda p: (p["district"] not in SOUTH, p["district"], int(p["id"][1:])))

    # taxi ranks: named after the station or the street beside them; one for several drawn side by side
    stations = [p for p in pois if p["category"] == "station" and p.get("name")]
    ranks: list[dict] = []
    for i, x, z in sorted(taxis):
        if any(math.hypot(r["x"] - x, r["z"] - z) < 250 for r in ranks):
            continue
        near = min(stations, key=lambda p: math.hypot(p["x"] - x, p["z"] - z))
        named = [p for p in pois if p.get("street") and p.get("district") and math.hypot(p["x"] - x, p["z"] - z) < 400]
        if not named:
            continue  # outside the city
        by = min(named, key=lambda p: math.hypot(p["x"] - x, p["z"] - z))
        at_station = math.hypot(near["x"] - x, near["z"] - z) < 220
        ranks.append({"id": f"taxi-{i}", "name": station(near["name"]) if at_station else by["street"], "x": x, "z": z})
    where = {p["id"]: p for p in pois}
    hospitals = [{"id": f"klinik-{i}", "name": n, "invented": inv, "x": where[i]["x"], "z": where[i]["z"], **BAYS.get(i, {})} for i, (n, inv) in HOSPITALS.items()]

    # where a taxi goes: public places by their names; no schools, no memorials of the persecution, no offices
    def fine(p: dict) -> bool:
        if any(w in p["name"].lower() for w in NOT_THERE):
            return False
        return (p["category"], p["type"]) in GOALS or p["category"] == "station"

    goals: list[dict] = []
    for d in sorted({p["district"] for p in pois if p.get("district")}):
        have: list[dict] = []
        those = [p for p in pois if p.get("district") == d and p.get("name") and fine(p)]
        those.sort(key=lambda p: (GOALS.get((p["category"], p["type"]), 0), p["id"]))
        for p in those:
            if len(have) < 9 and all(math.hypot(p["x"] - q["x"], p["z"] - q["z"]) > 200 and p["name"] != q["name"] for q in have):
                have.append(p)
        for p in have:
            name = station(p["name"]) if p["category"] == "station" else p["name"]
            goals.append({"id": p["id"], "type": p["type"], "name": name, "x": round(p["x"], 1), "z": round(p["z"], 1), **({"business": True} if p["category"] in ("hotel", "pub") or p["type"] == "cinema" or p["name"] in PRIVATE else {})})

    def line(p: dict) -> dict:
        return {k: p[k] for k in ("id", "type", "ware", "name", "invented", "special", "district", "street", "x", "z") if p.get(k) not in (None, "") and not (k == "name" and p.get("special"))}

    out = {"credit": "© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)", "kitchens": [line(p) for p in chosen], "ranks": ranks, "hospitals": hospitals, "goals": goals}
    body = json.dumps(out, ensure_ascii=False, indent=0).replace(",\n\"", ", \"").replace("{\n", "{").replace("\n}", "}")
    Path(a.out).write_text(body + "\n")
    print(len(chosen), "kitchens,", len(pizza), "pizza places,", len(special), "special")
    print(len(goals), "goals:", "; ".join(g["name"] for g in goals))
    print(len(ranks), "ranks:", "; ".join(f"{r['name']} {r['x']:.0f} {r['z']:.0f}" for r in ranks))
    for p in chosen:
        if p["district"] in SOUTH:
            print(p["district"], "|", p["ware"], "|", "(special)" if p.get("special") else p["name"], "|", p["street"], "|", p.get("invented", ""), "|", p["x"], p["z"])


main()
