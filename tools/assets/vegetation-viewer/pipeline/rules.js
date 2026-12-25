/**
 * Which model stands for a measured tree. First match wins, top to bottom.
 * h = height in metres [from, below), slim = crown radius / height below this value (optional).
 * models = [species, weight]; the choice is drawn from the tree's id, so it never changes.
 */
export const TREE_RULES = {
  /** Named in the data: match the start of the Latin name. */
  latin: {
    Tilia: 'lime', Fagus: 'beech', Carpinus: 'beech', Platanus: 'plane', Acer: 'plane', Quercus: 'oak', Castanea: 'chestnut', Aesculus: 'chestnut', Betula: 'birch', Ginkgo: 'birch',
    Populus: 'birch', Pinus: 'pine', Cedrus: 'pine', Picea: 'spruce', Abies: 'spruce', Pseudotsuga: 'spruce', Larix: 'spruce', Pseudolarix: 'spruce', Taxus: 'spruce', Chamaecyparis: 'spruce', Thuja: 'spruce',
    Cryptomeria: 'spruce', Prunus: 'fruit', Malus: 'fruit', Pyrus: 'fruit', Sorbus: 'fruit', Crataegus: 'fruit', Fraxinus: 'lime', Robinia: 'lime', Ulmus: 'lime',
  },
  settings: {
    clipped: 'has `row`, lower than 14 m and no road within 7 m: the box-cut limes of the palace park; turn the model so that its x axis follows the row',
    avenue: 'any other tree with `row`', forest: 'ground class 6 (forest floor), or inside an OSM area forest', park: 'inside an OSM area park or garden',
    street: 'within 7 m of the centre line of a residential, tertiary, secondary or unclassified road', garden: 'everything else',
  },
  rules: [
    { setting: ['clipped'], h: [5, 14], models: [['lime_box', 1]] },
    { kind: 'conifer', h: [0, 14], models: [['spruce', 1]] },
    { kind: 'conifer', setting: ['forest', 'park'], h: [14, 60], models: [['pine', 2], ['spruce', 3]] },
    { kind: 'conifer', h: [14, 60], models: [['spruce', 3], ['pine', 1]] },
    { setting: ['avenue'], h: [5, 60], models: [['lime', 1]] },
    { h: [0, 3.2], models: [['shrub_dogwood', 1]] },
    { setting: ['forest'], h: [3.2, 8], models: [['fruit', 2], ['beech', 1], ['lime', 1]] },
    { h: [3.2, 7.5], models: [['fruit', 1]] },
    { slim: 0.15, h: [7.5, 24], models: [['birch', 3], ['lime', 1]] },
    { setting: ['forest'], h: [8, 18], models: [['beech', 4], ['lime', 3], ['birch', 1], ['oak', 1]] },
    { setting: ['forest'], h: [18, 60], models: [['beech', 5], ['oak', 2], ['lime', 2], ['chestnut', 1]] },
    { setting: ['park'], h: [7.5, 20], models: [['chestnut', 2], ['lime', 3], ['birch', 2], ['oak', 1], ['beech', 1]] },
    { setting: ['park'], h: [20, 60], models: [['beech', 4], ['oak', 3], ['lime', 3], ['chestnut', 2], ['plane', 2]] },
    { setting: ['street'], h: [7.5, 14], models: [['lime', 3], ['plane', 2], ['birch', 1]] },
    { setting: ['street'], h: [14, 60], models: [['plane', 3], ['lime', 3], ['chestnut', 1]] },
    { h: [7.5, 14], models: [['birch', 3], ['lime', 2], ['fruit', 1]] },
    { h: [14, 60], models: [['birch', 2], ['oak', 1], ['lime', 1], ['chestnut', 1], ['beech', 1]] },
  ],
  scale: 'y = h / variant.height. x and z = y * spread, spread = clamp(r / (variant.crownRadius * y), 0.8, 1.2). Rotation, variant and a tint of +-10 % also from the id.',
}
