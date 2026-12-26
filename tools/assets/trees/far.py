"""The pictures for the far cards: the near tree itself, seen level from eight sides, once as bare colour and once as normals.

Runs inside Blender (grow.py calls it). A strip holds the eight views side by side: view i is seen from azimuth i * 45 degrees,
camera at (sin a, 0, cos a) in the tree's frame. Everything only shines by itself, so there is no light in the picture.
Writes float strips (premultiplied, linear) as .npy; far_sheet.py puts them into the atlas.
"""
from pathlib import Path
import math
import bpy
import numpy as np

CELL, VIEWS, OVER = 192, 8, 2


class Studio:
    def __init__(self, textures: Path, out: Path):
        self.tex, self.out, self.mats = textures, out, {}
        out.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        s = self.scene = bpy.context.scene
        s.render.engine = 'BLENDER_EEVEE'; s.eevee.taa_render_samples = 48
        s.render.film_transparent = True; s.view_settings.view_transform = 'Raw'
        s.render.image_settings.file_format = 'OPEN_EXR'; s.render.image_settings.color_depth = '16'; s.render.image_settings.color_mode = 'RGBA'
        s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = CELL * VIEWS * OVER, CELL * OVER, 100
        s.render.filter_size = 1.0
        c = self.cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); c.data.type = 'ORTHO'; c.rotation_euler = (math.pi / 2, 0, 0); c.data.clip_end = 1000
        s.collection.objects.link(c); s.camera = c

    def material(self, picture, crop, cut):
        """crop: share of the picture's width that is the picture itself (the rest are its small levels); cut: alpha test, 0 = blended."""
        key = (picture, crop, cut)
        if key in self.mats: return self.mats[key]
        m = bpy.data.materials.new(picture); m.use_nodes = True; m.surface_render_method = 'DITHERED'; n, l = m.node_tree.nodes, m.node_tree.links; n.clear()
        image = n.new('ShaderNodeTexImage'); image.image = bpy.data.images.load(str(self.tex / f'{picture}.webp'), check_existing=True); image.image.alpha_mode = 'CHANNEL_PACKED'
        uv = n.new('ShaderNodeUVMap'); uv.uv_map = 'uv'; k = n.new('ShaderNodeMapping'); k.inputs['Scale'].default_value = (crop, 1, 1)
        l.new(uv.outputs[0], k.inputs[0]); l.new(k.outputs[0], image.inputs[0])
        col = n.new('ShaderNodeAttribute'); col.attribute_name = 'col'; nor = n.new('ShaderNodeAttribute'); nor.attribute_name = 'nor'
        mul = n.new('ShaderNodeVectorMath'); mul.operation = 'MULTIPLY'; l.new(image.outputs[0], mul.inputs[0]); l.new(col.outputs['Vector'], mul.inputs[1])
        which = n.new('ShaderNodeAttribute'); which.attribute_type = 'VIEW_LAYER'; which.attribute_name = 'normals'
        mix = n.new('ShaderNodeMix'); mix.data_type = 'VECTOR'; l.new(which.outputs['Fac'], mix.inputs[0]); l.new(mul.outputs[0], mix.inputs[4]); l.new(nor.outputs['Vector'], mix.inputs[5])
        e = n.new('ShaderNodeEmission'); l.new(mix.outputs[1], e.inputs[0]); o = n.new('ShaderNodeOutputMaterial')
        if crop < 1:
            t = n.new('ShaderNodeBsdfTransparent'); x = n.new('ShaderNodeMixShader'); a = image.outputs[1]
            if cut: g = n.new('ShaderNodeMath'); g.operation = 'GREATER_THAN'; g.inputs[1].default_value = cut; l.new(a, g.inputs[0]); a = g.outputs[0]
            l.new(a, x.inputs[0]); l.new(t.outputs[0], x.inputs[1]); l.new(e.outputs[0], x.inputs[2]); l.new(x.outputs[0], o.inputs[0])
        else: l.new(e.outputs[0], o.inputs[0])
        self.mats[key] = m
        return m

    def mesh(self, name, a, material):
        m = bpy.data.meshes.new(name); P = a['pos']; I = a['idx']
        m.vertices.add(len(P)); m.vertices.foreach_set('co', np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1).ravel())
        m.loops.add(I.size); m.loops.foreach_set('vertex_index', I.ravel().astype('int32')); m.polygons.add(len(I)); m.polygons.foreach_set('loop_start', np.arange(0, I.size, 3, dtype='int32'))
        uv = m.uv_layers.new(name='uv'); t = a['uv'][I.ravel()]; uv.data.foreach_set('uv', np.stack([t[:, 0], 1 - t[:, 1]], 1).ravel().astype('float32'))
        for key, v in (('col', a['col']), ('nor', a['nor'] * 0.5 + 0.5)):
            m.attributes.new(key, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', v.astype('float32').ravel())
        m.update(calc_edges=True); m.materials.append(material)
        return m

    def picture(self, path):
        s = self.scene; s.render.filepath = str(path); bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(str(path)); im.colorspace_settings.name = 'Non-Color'; a = np.empty(len(im.pixels), 'float32'); im.pixels.foreach_get(a)
        a = a.reshape(im.size[1], im.size[0], 4)[::-1]; bpy.data.images.remove(im); path.unlink()
        return a.reshape(CELL, OVER, CELL * VIEWS, OVER, 4).mean((1, 3))

    def shoot(self, name, vid, twigs, lods, size, level=0):
        """Both seasons of one tree. `size`: metres a square cell shows, foot of the trunk at its lower edge."""
        wood, cards = lods[level]
        for season, sheet, cut in (('bare', f'twig_{twigs}', 0.0), ('leaf', f'leaf_{name}', 0.4)):
            made = []
            for part, mat in ((wood, self.material(f'bark_{name}', 1.0, 0)), (cards, self.material(sheet, 2 / 3, cut))):
                m = self.mesh(vid, part, mat)
                for i in range(VIEWS):
                    o = bpy.data.objects.new(vid, m); o.rotation_euler = (0, 0, -i * math.pi / 4); o.location = ((i + 0.5) * size, 0, 0); self.scene.collection.objects.link(o); made.append(o)
            c = self.cam; c.data.ortho_scale = size * VIEWS; c.location = (size * VIEWS / 2, -200, size / 2)
            for pass_ in ('c', 'n'):
                bpy.context.view_layer['normals'] = float(pass_ == 'n'); self.scene.update_tag(); bpy.context.view_layer.update()
                np.save(self.out / f'{vid}_{season}_{pass_}.npy', self.picture(self.out / f'{name}.exr').astype('float16'))
            meshes = {o.data for o in made}
            for o in made: bpy.data.objects.remove(o)
            for d in meshes: bpy.data.meshes.remove(d)
        return round(size, 3)
