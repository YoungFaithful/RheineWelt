/** Turns one entry of trees.json into a model, following the rule table in the manifest. */
export type Setting = 'clipped' | 'avenue' | 'forest' | 'park' | 'street' | 'garden'
export interface RealTree { id: string; x: number; y: number; z: number; h: number; r: number; kind: string; species?: string; row?: string }

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296 }

export function pickTree(manifest: any, t: RealTree, setting: Setting) {
  const T = manifest.treeRules, slim = t.r / t.h
  let id: string | undefined
  if (t.species) id = T.latin[t.species.split(' ')[0]!]
  if (!id) {
    const kind = t.kind === 'conifer' ? 'conifer' : 'broadleaf'
    const rule = T.rules.find((r: any) => (r.kind ?? 'broadleaf') === kind && (!r.setting || r.setting.includes(setting)) && t.h >= r.h[0] && t.h < r.h[1] && (!r.slim || slim < r.slim))
    const sum = rule.models.reduce((s: number, m: [string, number]) => s + m[1], 0)
    let d = hash(t.id) * sum
    id = rule.models.find((m: [string, number]) => (d -= m[1]) <= 0)?.[0] ?? rule.models[0][0]
  }
  const vs = manifest.species[id!].variants, variant = Math.floor(hash(t.id + 'v') * vs.length), v = vs[variant]
  const scale = t.h / v.height, spread = Math.min(1.2, Math.max(0.8, t.r / (v.crownRadius * scale)))
  const k = 0.9 + 0.2 * hash(t.id + 'k'), w = 0.12 * (hash(t.id + 'w') - 0.5)
  return { species: id!, variant, x: t.x, y: t.y, z: t.z, rotation: hash(t.id + 'a') * 6.283, scale, spread, tint: [k * (1 + w), k, k * (1 - w)] as [number, number, number] }
}
