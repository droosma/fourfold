#!/usr/bin/env python3
"""Make the test pictures of the phone design with a local image model.

Usage: generate.py [name ...]      (no name: every picture that does not exist yet)
Needs an image server with the WebUI API (/sdapi/v1/txt2img), such as sd-server of
stable-diffusion.cpp. IMAGE_API is its address, IMAGE_API_KEY its key if it has one,
IMAGE_MODEL the model name for a router. SEED makes another variant. RAW keeps the
full PNG files.
"""
import base64, io, json, os, pathlib, sys, tempfile, time, urllib.request
from PIL import Image, ImageOps

HERE = pathlib.Path(__file__).parent
API = os.environ.get("IMAGE_API", "http://127.0.0.1:8368")
RAW = pathlib.Path(os.environ.get("RAW", tempfile.gettempdir())) / "fourfold-art"

TREE = ("Realistic nature photograph of one single {}, the whole tree from the roots to the top, centred, "
        "filling the frame, standing alone in a misty meadow, plain pale grey foggy background, soft overcast "
        "light, natural muted colours, fine bark and leaf detail, no people, no text")
GUEST = ("Realistic wildlife photograph, close-up of {}, centred, large in the frame, plain dark blurred forest "
         "background, soft natural light, natural muted colours, sharp fine detail, no people, no text")

PICTURES = {
    "t-pine": TREE.format("old Scots pine, tall bare orange-brown trunk, irregular flat blue-green crown"),
    "t-alder": TREE.format("black alder, narrow cone-shaped dark green crown, dark fissured trunk"),
    "t-rowan": TREE.format("rowan tree, rounded crown with many clusters of bright red berries"),
    "t-hornbeam": TREE.format("old European hornbeam, very broad dome-shaped light green crown, short grey fluted trunk"),
    "t-aspen": TREE.format("aspen in autumn, slender pale trunk, narrow crown of golden yellow leaves"),
    "t-yew": TREE.format("ancient yew, very dark green dense low wide crown, thick twisted red-brown trunk"),
    "t-bare": TREE.format("leafless oak in winter, bare dark branches"),
    "g-nuthatch": GUEST.format("a Eurasian nuthatch, blue-grey back, orange-buff belly, black eye stripe, side view"),
    "g-siskin": GUEST.format("a male Eurasian siskin, small yellow-green finch with a black cap and streaked flanks, side view"),
    "g-raven": GUEST.format("the head and shoulders of a common raven, heavy black bill, glossy black feathers, against a lighter grey background"),
    "g-stork": GUEST.format("the head, neck and breast of a black stork, glossy black neck, long red bill, white belly"),
    "g-mistletoe": GUEST.format("European mistletoe, Viscum album: forked smooth green stems, each tip with exactly two narrow leathery green leaves with rounded ends in a V shape, and a small cluster of round white berries where the two leaves meet"),
    "g-toad": GUEST.format("a common toad, brown warty skin, copper eye, three-quarter view"),
    "g-newt": GUEST.format("an Alpine newt, Ichthyosaura alpestris, a small salamander-like amphibian with a dark blue-grey back, black spots along the flank and a bright plain orange belly, whole animal with head, four legs and long tail, side view on wet moss"),
    "g-slowworm": GUEST.format("a slow worm, a legless lizard like a small smooth bronze snake, its small head with a dark eye clearly visible and raised in front, long tapering body in a loose S curve on green moss"),
    "g-anemone": GUEST.format("one white wood anemone flower with six petals and yellow stamens"),
    "g-morel": GUEST.format("one morel mushroom, brown honeycomb cap, pale stem, on the forest floor"),
    "g-beetle": GUEST.format("a Carabus ground beetle, slender long oval black body with a metallic violet rim, narrow head with jaws, long thin legs and long thread-like antennae, seen from above, walking on pale bark"),
    "g-elk": GUEST.format("the head of a bull Eurasian elk, the moose Alces alces, with broad palmate antlers"),
    "g-bison": GUEST.format("the head of a European bison, dark brown shaggy fur, short curved horns, front view"),
    "g-wildcat": GUEST.format("the face of a European wildcat, grey-brown striped fur, green eyes, front view"),
    "g-weasel": GUEST.format("a least weasel, chestnut back, white throat and belly, alert, looking at the camera"),
    "g-ivy": GUEST.format("common ivy, glossy dark green lobed leaves with pale veins, climbing on bark"),
    "g-hawkmoth": GUEST.format("an elephant hawk-moth, Deilephila elpenor, at rest: streamlined triangle shape like a jet, narrow pointed forewings swept back, olive green with bright pink bands, furry pink and olive body, white legs, seen from above on dark bark"),
}

# The variant that was chosen, when it is not 42.
SEEDS = {"g-slowworm": 7, "g-beetle": 7, "g-mistletoe": 1, "g-hawkmoth": 3, "g-newt": 3}

# The part of the picture that is kept, for guests that are small in it: left, top, right, bottom.
CROP = {"g-nuthatch": (.15, .18, .93, .96), "g-siskin": (.2, .2, .98, .98),
        "g-stork": (.22, .12, .9, .8), "g-weasel": (.2, .1, .85, .75)}


def make(name):
    tree = name.startswith("t-")
    w, h = (832, 896) if tree else (768, 768)
    body = {"prompt": PICTURES[name], "width": w, "height": h, "steps": 9, "cfg_scale": 1.0,
            "seed": int(os.environ.get("SEED", SEEDS.get(name, 42)))}
    if os.environ.get("IMAGE_MODEL"):
        body["model"] = os.environ["IMAGE_MODEL"]
    headers = {"Content-Type": "application/json"}
    if os.environ.get("IMAGE_API_KEY"):
        headers["Authorization"] = "Bearer " + os.environ["IMAGE_API_KEY"]
    start = time.time()
    request = urllib.request.Request(API + "/sdapi/v1/txt2img", json.dumps(body).encode(), headers)
    with urllib.request.urlopen(request, timeout=600) as reply:
        raw = base64.b64decode(json.load(reply)["images"][0].split(",")[-1])
    RAW.mkdir(parents=True, exist_ok=True)
    (RAW / f"{name}.png").write_bytes(raw)
    size = (420, 450) if tree else (320, 320)
    picture = Image.open(io.BytesIO(raw)).convert("RGB")
    if name in CROP:
        picture = picture.crop([round(part * side) for part, side in zip(CROP[name], picture.size * 2)])
    picture = ImageOps.fit(picture, size, Image.LANCZOS)
    picture.save(HERE / f"{name}.webp", quality=82, method=6)
    print(f"made {name} in {time.time() - start:.0f} s", flush=True)


if __name__ == "__main__":
    for name in sys.argv[1:] or [n for n in PICTURES if not (HERE / f"{n}.webp").exists()]:
        make(name)
