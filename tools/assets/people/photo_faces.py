# /// script
# requires-python = ">=3.10,<3.12"
# dependencies = ["mediapipe<0.10.30", "numpy<2", "pillow", "scipy"]
# ///
"""Lays a front-view picture of an (invented) face onto the head picture of a figure of the people pack.

  uv run tools/assets/people/photo_faces.py <figure> <face.png> <out.webp> [folder for check pictures]

1. The head is drawn from the front, without light, with its own picture. 2. 478 points of the face are found on that
drawing and on the photo. 3. A smooth warp carries every picture point of the head, by where it lies in the front view,
to the photo. 4. Light and tone of the photo are divided out against the pack's picture, so that no shadow is baked in
and neck, ears and hands still match; hair, ears, eyeballs and mouth stay the pack's own.
"""
import io
import json
import struct
import sys
from pathlib import Path

import mediapipe as mp
import numpy as np
from PIL import Image, ImageDraw
from scipy.interpolate import RBFInterpolator
from scipy.ndimage import binary_dilation, distance_transform_edt, gaussian_filter, map_coordinates

PACK = Path(__file__).resolve().parents[3] / 'public/models/people'
N = 1024  # pixels of the head picture and of the front view
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
EYES = [[33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249]]


def head_of(figure):
    b = (PACK / f'{figure}.near.glb').read_bytes()
    n = struct.unpack_from('<I', b, 12)[0]
    j, bin_ = json.loads(b[20:20 + n]), b[28 + n:]
    kinds = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}

    def read(i):
        a = j['accessors'][i]
        v = j['bufferViews'][a['bufferView']]
        w = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        t = np.dtype(kinds[a['componentType']])
        step = v.get('byteStride', t.itemsize * w)
        raw = np.frombuffer(bin_, np.uint8, count=v['byteLength'], offset=v.get('byteOffset', 0))[a.get('byteOffset', 0):]
        return np.stack([np.frombuffer(raw[k * step:k * step + t.itemsize * w].tobytes(), t) for k in range(a['count'])])

    names = [m['name'] for m in j['materials']]
    prim = next(p for m in j['meshes'] for p in m['primitives'] if names[p['material']].endswith('_head'))
    tex = j['materials'][prim['material']]['pbrMetallicRoughness']['baseColorTexture']['index']
    img = j['images'][j['textures'][tex]['extensions']['EXT_texture_webp']['source']]
    v = j['bufferViews'][img['bufferView']]
    pic = Image.open(io.BytesIO(bin_[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']])).convert('RGB')
    a = prim['attributes']
    return read(a['POSITION']), read(a['NORMAL']), read(a['TEXCOORD_0']), read(prim['indices']).reshape(-1, 3).astype(int), np.asarray(pic, np.float32) / 255


def raster(xy, values, tris, size, depth=None):
    """Values at the corners, spread over the triangles; the greatest depth wins."""
    out = np.zeros((size, size, values.shape[1]), np.float32)
    z = np.full((size, size), -np.inf, np.float32)
    for t in tris:
        p = xy[t]
        x0, y0 = np.maximum(np.floor(p.min(0)).astype(int), 0)
        x1, y1 = np.minimum(np.ceil(p.max(0)).astype(int) + 1, size)
        d = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[2, 0] - p[0, 0]) * (p[1, 1] - p[0, 1])
        if x1 <= x0 or y1 <= y0 or abs(d) < 1e-9:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        b = ((gx - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[2, 0] - p[0, 0]) * (gy - p[0, 1])) / d
        c = ((p[1, 0] - p[0, 0]) * (gy - p[0, 1]) - (gx - p[0, 0]) * (p[1, 1] - p[0, 1])) / d
        a = 1 - b - c
        inside = (a >= -1e-3) & (b >= -1e-3) & (c >= -1e-3)
        w = np.stack([a, b, c], -1)
        zz = w @ depth[t] if depth is not None else np.zeros_like(a)
        inside &= zz > z[y0:y1, x0:x1]
        z[y0:y1, x0:x1][inside] = zz[inside]
        out[y0:y1, x0:x1][inside] = (w @ values[t])[inside]
    return out, z


def sample(pic, xy):
    return np.stack([map_coordinates(pic[..., k], [xy[..., 1] - 0.5, xy[..., 0] - 0.5], order=1, mode='nearest') for k in range(pic.shape[2])], -1)


def points(pic):
    with mp.solutions.face_mesh.FaceMesh(static_image_mode=True, refine_landmarks=True, min_detection_confidence=0.2) as f:
        r = f.process((np.clip(pic, 0, 1) * 255).astype(np.uint8))
    if not r.multi_face_landmarks:
        raise SystemExit('no face found')
    h, w = pic.shape[:2]
    return np.array([[p.x * w, p.y * h] for p in r.multi_face_landmarks[0].landmark])


def polygon(pts, size):
    m = Image.new('L', (size, size))
    ImageDraw.Draw(m).polygon([tuple(p) for p in pts], fill=255)
    return np.asarray(m) > 0


def soft(pic, mask, sigma):
    """Blurred, but only from what lies in the mask."""
    w = gaussian_filter(mask.astype(np.float32), sigma) + 1e-4
    return np.stack([gaussian_filter(pic[..., k] * mask, sigma) for k in range(3)], -1) / w[..., None]


def main():
    figure, photo, out = sys.argv[1:4]
    check = Path(sys.argv[4]) if len(sys.argv) > 4 else None
    pos, nor, uv, tris, own = head_of(figure)
    face = np.asarray(Image.open(photo).convert('RGB'), np.float32) / 255

    # front view: the figure looks along −z of its file; the head fills the picture
    pos, nor = pos * [-1, 1, -1], nor * [-1, 1, -1]
    top = pos[:, 1].max()
    scale = N / 0.36
    front = np.stack([N / 2 + pos[:, 0] * scale, (top + 0.03 - pos[:, 1]) * scale], -1)
    seen, z = raster(front, uv * N, tris, N, pos[:, 2])
    drawn = np.where(np.isfinite(z)[..., None], sample(own, seen), 0.4)
    a, b = points(drawn), points(face)

    # where each picture point of the head lies in the front view
    at, _ = raster(uv * N, np.concatenate([front, pos[:, 2:3], nor], 1), tris, N)
    filled = raster(uv * N, np.ones((len(pos), 1), np.float32), tris, N)[0][..., 0] > 0
    fx, fy = at[..., 0], at[..., 1]
    hidden = map_coordinates(np.where(np.isfinite(z), z, -9), [fy, fx], order=0, mode='nearest') - at[..., 2] > 0.006
    n = at[..., 3:6] / np.maximum(np.linalg.norm(at[..., 3:6], axis=-1, keepdims=True), 1e-6)

    # soft mask in the front view: the face without its rim, without the open eyes
    oval = polygon(a[OVAL], N)
    rim = np.clip(distance_transform_edt(oval) / 55, 0, 1)
    eyes = np.zeros((N, N), bool)
    for e in EYES:
        eyes |= polygon(a[e], N)
    rim *= 1 - gaussian_filter(binary_dilation(eyes, iterations=2).astype(np.float32), 2)
    weight = map_coordinates(rim, [fy, fx], order=1, mode='constant') * np.clip((n[..., 2] - 0.15) / 0.35, 0, 1)
    weight[~filled | hidden] = 0
    weight = weight * weight * (3 - 2 * weight)

    used = weight > 0
    warp = RBFInterpolator(a[:468], b[:468], neighbors=60, smoothing=4, kernel='thin_plate_spline')
    to = np.zeros((N, N, 2), np.float32)
    to[used] = warp(np.stack([fx[used], fy[used]], -1))
    # the photo is finer than the head's picture: smooth it to the size it gets, or it flickers
    shrink = np.ptp(b[OVAL][:, 1]) / np.ptp(a[OVAL][:, 1]) * scale * 0.22 / 330
    lain = sample(np.stack([gaussian_filter(face[..., k], max(0.4, 0.4 * shrink)) for k in range(3)], -1), to)

    # tone and broad light come from the pack's picture, everything finer from the photo
    solid = weight > 0.02
    evened = lain * np.clip(soft(own, solid, 34) / np.maximum(soft(lain, solid, 34), 0.02), 0.4, 2.2)
    # the studio light on nose and cheeks is narrower: half of it goes (all of it would take brows and beard along)
    grey = np.array([0.2126, 0.7152, 0.0722], np.float32)
    evened = evened * np.clip((soft(own, solid, 13) @ grey) / np.maximum(soft(evened, solid, 13) @ grey, 0.02), 0.6, 1.5)[..., None] ** 0.5
    result = own + (np.clip(evened, 0, 1) - own) * weight[..., None]
    Image.fromarray((np.clip(result, 0, 1) * 255 + 0.5).astype(np.uint8)).save(out, quality=88, method=6)
    print(f'{figure}: face about {int(np.ptp(np.argwhere(weight > 0.5)[:, 1]))} x {int(np.ptp(np.argwhere(weight > 0.5)[:, 0]))} of {N} pixels, {Path(out).stat().st_size} bytes')
    if check:
        new = np.where(np.isfinite(z)[..., None], sample(result, seen), 0.4)
        lay = Image.fromarray((np.concatenate([drawn, new], 1) * 255).astype(np.uint8))
        lay.save(check / f'{figure}_front.png')
        Image.fromarray((np.concatenate([own, result, np.repeat(weight[..., None], 3, 2)], 1).clip(0, 1) * 255).astype(np.uint8)).save(check / f'{figure}_uv.png')


main()
