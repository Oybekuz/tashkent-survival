// Item definitions, loot tables and crafting recipes.
import { K, mulberry32 } from './util.js';

// t: food | drink | melee | gun | ammo | med | wear | tool | mat | book | misc
// wear: warm = °C the item adds to the temperature the body feels (server/game/heat.go; one item per slot, a coat ~16)
export const ITEMS = {
  // ---- food (hunger: points removed; thirst: + adds thirst, - quenches; fresh: days before rotten)
  non: { n: 'Bread', ic: '🫓', t: 'food', w: 0.4, hunger: 26, fresh: 4, d: 'A round loaf from the bakery. Goes stale within days.' },
  somsa: { n: 'Somsa', ic: '🥟', t: 'food', w: 0.25, hunger: 30, fresh: 2, d: 'Meat pastry. Eat it before it turns.' },
  plov: { n: 'Plov', ic: '🍛', t: 'food', w: 0.6, hunger: 58, fresh: 2, mood: 1, d: 'Rice, carrot and mutton. The best meal left in the city.' },
  sausage: { n: 'Smoked sausage', ic: '🌭', t: 'food', w: 0.5, hunger: 40, fresh: 24, d: 'Keeps for weeks.' },
  crackers: { n: 'Salted crackers', ic: '🍘', t: 'food', w: 0.15, hunger: 14, thirst: 6, d: 'Never spoil. Make you thirsty.' },
  turshak: { n: 'Dried apricots', ic: '🍑', t: 'food', w: 0.2, hunger: 18, d: 'Sweet, light and long-lasting.' },
  mayiz: { n: 'Raisins', ic: '🍇', t: 'food', w: 0.2, hunger: 15 },
  walnuts: { n: 'Walnuts', ic: '🌰', t: 'food', w: 0.25, hunger: 22 },
  candybar: { n: 'Candy bar', ic: '🍬', t: 'food', w: 0.1, hunger: 12, endur: 12, d: 'A quick burst of energy.' },
  halva: { n: 'Halva', ic: '🟫', t: 'food', w: 0.3, hunger: 28 },
  stew: { n: 'Canned stew', ic: '🥫', t: 'food', w: 0.45, hunger: 46, opener: 1, d: 'Tushonka. Needs a can opener or a knife.' },
  sprats: { n: 'Canned fish', ic: '🐟', t: 'food', w: 0.3, hunger: 30, opener: 1 },
  peas: { n: 'Canned peas', ic: '🫛', t: 'food', w: 0.4, hunger: 22, opener: 1 },
  condmilk: { n: 'Condensed milk', ic: '🥛', t: 'food', w: 0.4, hunger: 26, thirst: 4, opener: 1 },
  rice: { n: 'Rice (1 kg)', ic: '🍚', t: 'food', w: 1.0, hunger: 8, raw: 1, d: 'Useless raw. Cook it with water in a pot.' },
  boiledrice: { n: 'Boiled rice', ic: '🍚', t: 'food', w: 0.4, hunger: 36, fresh: 3 },
  noodles: { n: 'Instant noodles', ic: '🍜', t: 'food', w: 0.1, hunger: 18, thirst: 8, d: 'Edible dry. Better cooked.' },
  noodlesoup: { n: 'Noodle soup', ic: '🍜', t: 'food', w: 0.5, hunger: 36, thirst: -12, fresh: 1 },
  rawmeat: { n: 'Raw mutton', ic: '🥩', t: 'food', w: 0.6, hunger: 20, fresh: 2, raw: 1, sick: 45, d: 'Cook it first unless you want to be sick.' },
  shashlik: { n: 'Shashlik', ic: '🍢', t: 'food', w: 0.5, hunger: 52, fresh: 2, mood: 1 },
  eggs: { n: 'Eggs', ic: '🥚', t: 'food', w: 0.3, hunger: 14, fresh: 12, sick: 12 },
  potato: { n: 'Potato', ic: '🥔', t: 'food', w: 0.25, hunger: 10, fresh: 30, crop: 'potato', d: 'Eat it, or plant it: a bed of potatoes in about 5 warm days.' },
  bakedpotato: { n: 'Baked potato', ic: '🥔', t: 'food', w: 0.25, hunger: 26, fresh: 3 },
  onion: { n: 'Onion', ic: '🧅', t: 'food', w: 0.15, hunger: 6, fresh: 30 },
  carrot: { n: 'Carrot', ic: '🥕', t: 'food', w: 0.15, hunger: 9, fresh: 14 },
  tomato: { n: 'Tomato', ic: '🍅', t: 'food', w: 0.2, hunger: 9, thirst: -6, fresh: 6 },
  melon: { n: 'Melon', ic: '🍈', t: 'food', w: 3.0, hunger: 40, thirst: -34, fresh: 10, d: 'Heavy, sweet, and it quenches thirst.' },
  watermelon: { n: 'Watermelon', ic: '🍉', t: 'food', w: 5.0, hunger: 30, thirst: -55, fresh: 12 },
  grapes: { n: 'Grapes', ic: '🍇', t: 'food', w: 0.4, hunger: 14, thirst: -10, fresh: 6 },
  apple: { n: 'Apple', ic: '🍎', t: 'food', w: 0.2, hunger: 12, thirst: -5, fresh: 16 },
  pomegranate: { n: 'Pomegranate', ic: '🔴', t: 'food', w: 0.3, hunger: 14, thirst: -9, fresh: 25 },
  chips: { n: 'Crisps', ic: '🍟', t: 'food', w: 0.1, hunger: 14, thirst: 5 },
  chocolate: { n: 'Chocolate', ic: '🍫', t: 'food', w: 0.1, hunger: 18, mood: 1 },
  cookies: { n: 'Biscuits', ic: '🍪', t: 'food', w: 0.2, hunger: 18, thirst: 3 },
  tealeaves: { n: "Green tea leaves", ic: '🍃', t: 'mat', w: 0.1, d: 'Brew with boiled water.' },
  // ---- drinks
  water: { n: 'Water bottle', ic: '💧', t: 'drink', w: 0.25, wu: 0.25, uses: 6, thirst: -19, empty: 'bottle', d: '1.5 litres. Refill at a tap, or boil canal water.' },
  dirtywater: { n: 'Canal water', ic: '🚱', t: 'drink', w: 0.25, wu: 0.25, uses: 6, thirst: -19, sick: 30, empty: 'bottle', d: 'Straight from the Anhor. Boil it first.' },
  bottle: { n: 'Empty bottle', ic: '🍾', t: 'mat', w: 0.1, d: 'Fill it at a sink or in a canal.' },
  tea: { n: 'Hot green tea', ic: '🍵', t: 'drink', w: 0.4, thirst: -30, fatigue: -6, mood: 1, fresh: 1 },
  coldtea: { n: 'Bottled iced tea', ic: '🧋', t: 'drink', w: 0.5, thirst: -26 },
  ayran: { n: 'Ayran', ic: '🥛', t: 'drink', w: 0.5, thirst: -22, hunger: 10, fresh: 5 },
  kompot: { n: 'Jar of kompot', ic: '🫙', t: 'drink', w: 0.9, thirst: -30, hunger: 8, d: "Somebody's grandmother made this." },
  cola: { n: 'Cola', ic: '🥤', t: 'drink', w: 0.5, thirst: -20, fatigue: -4 },
  juice: { n: 'Juice box', ic: '🧃', t: 'drink', w: 0.3, thirst: -18, hunger: 4 },
  energy: { n: 'Energy drink', ic: '⚡', t: 'drink', w: 0.3, thirst: -10, fatigue: -22, endur: 25 },
  vodka: { n: 'Vodka', ic: '🍶', t: 'drink', w: 0.6, wu: 0.1, uses: 5, thirst: 4, calm: 40, painkill: 25, drunk: 20, disinfect: 1, d: 'Calms nerves, dulls pain, cleans wounds.' },
  // ---- melee weapons: dmg [min,max], range m, swing s, arc deg, hits per swing, knock chance, durability
  pichoq: { n: 'Hunting knife', ic: '🔪', t: 'melee', w: 0.3, dmg: [24, 40], range: 1.5, swing: 0.42, arc: 50, hits: 1, knock: 0.08, dur: 70, skill: 'blade', vm: 'knife', stab: 1, opener: 1, d: 'Fast, short, deadly from behind.' },
  kitchenknife: { n: 'Kitchen knife', ic: '🔪', t: 'melee', w: 0.2, dmg: [16, 30], range: 1.4, swing: 0.42, arc: 50, hits: 1, knock: 0.05, dur: 34, skill: 'blade', vm: 'knife', stab: 1, opener: 1 },
  screwdriver: { n: 'Screwdriver', ic: '🪛', t: 'melee', w: 0.2, dmg: [10, 20], range: 1.3, swing: 0.4, arc: 45, hits: 1, knock: 0.04, dur: 40, skill: 'blade', vm: 'knife', stab: 1, tool: 1 },
  hammer: { n: 'Hammer', ic: '🔨', t: 'melee', w: 0.9, dmg: [18, 32], range: 1.5, swing: 0.5, arc: 60, hits: 1, knock: 0.2, dur: 140, skill: 'blunt', vm: 'hammer', tool: 1, d: 'Barricade with it, or crack skulls.' },
  wrench: { n: 'Wrench', ic: '🔧', t: 'melee', w: 1.0, dmg: [18, 30], range: 1.5, swing: 0.52, arc: 60, hits: 1, knock: 0.2, dur: 160, skill: 'blunt', vm: 'hammer', tool: 1 },
  rollingpin: { n: 'Rolling pin', ic: '🥖', t: 'melee', w: 0.5, dmg: [13, 24], range: 1.6, swing: 0.46, arc: 70, hits: 1, knock: 0.18, dur: 44, skill: 'blunt', vm: 'bat' },
  pan: { n: 'Frying pan', ic: '🍳', t: 'melee', w: 1.1, dmg: [16, 28], range: 1.5, swing: 0.52, arc: 70, hits: 1, knock: 0.3, dur: 80, skill: 'blunt', vm: 'pan' },
  plankw: { n: 'Plank', ic: '🪵', t: 'melee', w: 1.4, dmg: [12, 22], range: 1.8, swing: 0.6, arc: 80, hits: 2, knock: 0.25, dur: 24, skill: 'blunt', vm: 'bat', d: 'Barricade material. A poor club.' },
  pipe: { n: 'Metal pipe', ic: '🦯', t: 'melee', w: 1.5, dmg: [26, 42], range: 1.8, swing: 0.6, arc: 80, hits: 2, knock: 0.32, dur: 120, skill: 'blunt', vm: 'pipe' },
  sledgehammer: { n: 'Sledgehammer', ic: '🔨', t: 'melee', w: 4.5, dmg: [40, 70], range: 1.9, swing: 1.0, arc: 70, hits: 2, knock: 0.6, dur: 160, skill: 'blunt', vm: 'long', tool: 1, d: 'Knocks down walls (G on a wall). Heavy and slow as a weapon.' },
  crowbar: { n: 'Crowbar', ic: '🪝', t: 'melee', w: 1.9, dmg: [28, 46], range: 1.8, swing: 0.64, arc: 80, hits: 2, knock: 0.35, dur: 260, skill: 'blunt', vm: 'pipe', pry: 1, d: 'Pries locked doors open quietly. Nearly unbreakable.' },
  bat: { n: 'Wooden bat', ic: '🏏', t: 'melee', w: 1.3, dmg: [30, 48], range: 1.9, swing: 0.58, arc: 90, hits: 2, knock: 0.4, dur: 95, skill: 'blunt', vm: 'bat' },
  spikedbat: { n: 'Nailed bat', ic: '🏏', t: 'melee', w: 1.5, dmg: [40, 62], range: 1.9, swing: 0.6, arc: 90, hits: 2, knock: 0.42, dur: 80, skill: 'blunt', vm: 'bat' },
  shovel: { n: 'Shovel', ic: '⛏️', t: 'melee', w: 2.2, dmg: [30, 50], range: 2.15, swing: 0.8, arc: 95, hits: 3, knock: 0.5, dur: 110, skill: 'blunt', vm: 'long' },
  ketmon: { n: 'Heavy hoe', ic: '⚒️', t: 'melee', w: 2.4, dmg: [42, 66], range: 2.15, swing: 0.9, arc: 80, hits: 2, knock: 0.5, dur: 105, skill: 'axe', vm: 'long', d: 'The heavy Uzbek field hoe. Slow, brutal.' },
  axe: { n: 'Axe (bolta)', ic: '🪓', t: 'melee', w: 2.0, dmg: [48, 80], range: 1.9, swing: 0.82, arc: 80, hits: 2, knock: 0.45, dur: 115, skill: 'axe', vm: 'axe', chop: 1, d: 'Splits doors and heads alike.' },
  fireaxe: { n: 'Fire axe', ic: '🪓', t: 'melee', w: 2.6, dmg: [56, 90], range: 2.0, swing: 0.86, arc: 80, hits: 2, knock: 0.5, dur: 170, skill: 'axe', vm: 'fireaxe', chop: 1, d: 'Red, off a fire board: a heavy blade and a spike. Chops through doors faster than any other axe.' },
  spear: { n: 'Crafted spear', ic: '🔱', t: 'melee', w: 1.2, dmg: [34, 56], range: 2.5, swing: 0.6, arc: 30, hits: 1, knock: 0.15, dur: 26, skill: 'blade', vm: 'long', stab: 1 },
  sabre: { n: 'Timurid sabre', ic: '⚔️', t: 'melee', w: 1.4, dmg: [52, 84], range: 2.0, swing: 0.6, arc: 100, hits: 3, knock: 0.3, dur: 170, skill: 'blade', vm: 'sabre', d: 'A museum piece. Still sharp after six hundred years.' },
  // ---- firearms
  pm: { n: 'PM pistol', ic: '🔫', t: 'gun', w: 0.8, ammo: 'a9', mag: 8, dmg: [50, 85], rof: 0.26, spread: 0.022, noise: 75, reload: 1.7, vm: 'pistol', skill: 'aim', recoil: 0.045 },
  shotgun: { n: 'Double-barrel shotgun', ic: '🔫', t: 'gun', w: 3.2, ammo: 'a12', mag: 2, dmg: [24, 36], pellets: 8, rof: 0.5, spread: 0.07, noise: 115, reload: 2.4, vm: 'shotgun', skill: 'aim', recoil: 0.12 },
  rifle: { n: 'Hunting carbine', ic: '🔫', t: 'gun', w: 3.6, ammo: 'a762', mag: 5, dmg: [95, 150], rof: 1.1, spread: 0.008, noise: 105, reload: 2.6, vm: 'rifle', skill: 'aim', recoil: 0.1, pierce: 2 },
  ak: { n: 'AKM rifle', ic: '🔫', t: 'gun', w: 3.4, ammo: 'a762', mag: 30, dmg: [70, 110], rof: 0.105, auto: 1, spread: 0.02, noise: 105, reload: 2.5, vm: 'rifle', skill: 'aim', recoil: 0.06, pierce: 1 },
  a9: { n: '9mm rounds', ic: '🟡', t: 'ammo', w: 0.012 },
  a12: { n: 'Shotgun shells', ic: '🟥', t: 'ammo', w: 0.045 },
  a762: { n: '7.62 rounds', ic: '🟠', t: 'ammo', w: 0.018 },
  // ---- medical
  bandage: { n: 'Bandage', ic: '🩹', t: 'med', w: 0.05, d: 'Sterile. Stops bleeding.' },
  rag: { n: 'Ripped sheet', ic: '🧻', t: 'med', w: 0.05, d: 'A crude bandage. Gets dirty quickly.' },
  disinfectant: { n: 'Disinfectant', ic: '🧴', t: 'med', w: 0.3, wu: 0.05, uses: 4, d: 'Zelyonka and iodine. Prevents wound infection.' },
  painkillers: { n: 'Painkillers', ic: '💊', t: 'med', w: 0.1, wu: 0.01, uses: 6, painkill: 60 },
  antibiotics: { n: 'Antibiotics', ic: '💊', t: 'med', w: 0.1, wu: 0.01, uses: 4, d: 'Clears infected wounds. Does nothing against the bite.' },
  charcoal: { n: 'Activated charcoal', ic: '⚫', t: 'med', w: 0.05, wu: 0.005, uses: 6, d: 'Soviet cure-all for a bad stomach.' },
  suture: { n: 'Needle and thread', ic: '🪡', t: 'med', w: 0.05, wu: 0.01, uses: 3, d: 'Stitch deep wounds so they heal.' },
  calmers: { n: 'Valerian tablets', ic: '🌿', t: 'med', w: 0.05, wu: 0.005, uses: 6, calm: 55, d: 'Takes the edge off panic.' },
  // ---- clothing: slot, protection % vs scratch / bite, on zones
  doppi: { n: 'Embroidered skullcap', ic: '🧢', t: 'wear', w: 0.1, slot: 'head', warm: 1, zones: ['head'], ps: 12, pb: 4 },
  cap: { n: 'Cap', ic: '🧢', t: 'wear', w: 0.1, slot: 'head', warm: 1, zones: ['head'], ps: 10, pb: 3 },
  headscarf: { n: 'Headscarf', ic: '🧣', t: 'wear', fem: 1, w: 0.1, slot: 'head', warm: 1.5, zones: ['head'], ps: 4, pb: 1, rip: 2 },
  firehelmet: { n: 'Firefighter helmet', ic: '⛑️', t: 'wear', w: 1.2, slot: 'head', warm: 1, zones: ['head'], ps: 60, pb: 50, d: 'A heavy fire helmet with a brim at the back.' },
  hardhat: { n: 'Hard hat', ic: '⛑️', t: 'wear', w: 0.4, slot: 'head', warm: 0.5, zones: ['head'], ps: 45, pb: 40 },
  armyhelmet: { n: 'Army helmet', ic: '🪖', t: 'wear', w: 1.3, slot: 'head', warm: 1, zones: ['head'], ps: 80, pb: 70 },
  respirator: { n: 'Respirator', ic: '😷', t: 'wear', w: 0.5, slot: 'head', warm: 1, zones: ['head', 'neck'], ps: 20, pb: 8, d: 'A full-face rubber mask with a filter.' },
  helmet: { n: 'Motorcycle helmet', ic: '⛑️', t: 'wear', w: 1.2, slot: 'head', warm: 2.5, zones: ['head', 'neck'], ps: 90, pb: 75 },
  beanie: { n: 'Knit hat', ic: '🧶', t: 'wear', w: 0.1, slot: 'head', warm: 3, zones: ['head'], ps: 8, pb: 2, rip: 1 },
  scrubcap: { n: 'Scrub cap', ic: '🩺', t: 'wear', w: 0.05, slot: 'head', warm: 0.5, zones: ['head'], ps: 2, pb: 1, rip: 1 },
  chefcap: { n: "Cook's cap", ic: '🧑‍🍳', t: 'wear', w: 0.05, slot: 'head', warm: 0.5, zones: ['head'], ps: 2, pb: 1, rip: 1 },
  policecap: { n: 'Police cap', ic: '👮', t: 'wear', w: 0.2, slot: 'head', warm: 1, zones: ['head'], ps: 12, pb: 4 },
  tshirt: { n: 'T-shirt', ic: '👕', t: 'wear', w: 0.2, slot: 'torso', warm: 2, zones: ['torso'], ps: 6, pb: 2, rip: 2 },
  hoodie: { n: 'Hoodie', ic: '🧥', t: 'wear', w: 0.6, slot: 'torso', warm: 6, zones: ['torso', 'arms'], ps: 20, pb: 8, rip: 3 },
  shirt: { n: 'Shirt', ic: '👔', t: 'wear', w: 0.25, slot: 'torso', warm: 3, zones: ['torso', 'arms'], ps: 8, pb: 3, rip: 3 },
  tracktop: { n: 'Track jacket', ic: '🧥', t: 'wear', w: 0.4, slot: 'torso', warm: 5, zones: ['torso', 'arms'], ps: 12, pb: 5, rip: 2 },
  sweater: { n: 'Sweater', ic: '🧶', t: 'wear', w: 0.5, slot: 'torso', warm: 7, zones: ['torso', 'arms'], ps: 16, pb: 6, rip: 3 },
  jacket: { n: 'Jacket', ic: '🧥', t: 'wear', w: 0.8, slot: 'torso', warm: 9, zones: ['torso', 'arms'], ps: 28, pb: 12 },
  coat: { n: 'Winter coat', ic: '🧥', t: 'wear', w: 1.6, slot: 'torso', warm: 16, zones: ['torso', 'arms', 'neck'], ps: 50, pb: 22, d: 'Long and heavy. Warm, and hard to bite through.' },
  dress: { n: 'Long dress', ic: '👗', t: 'wear', fem: 1, w: 0.5, slot: 'torso', warm: 4, zones: ['torso', 'arms', 'legs'], ps: 10, pb: 4, rip: 4 },
  labcoat: { n: "Doctor's coat", ic: '🥼', t: 'wear', w: 0.6, slot: 'torso', warm: 4, zones: ['torso', 'arms'], ps: 12, pb: 4, rip: 4, d: 'A long white hospital coat.' },
  scrubs: { n: 'Hospital scrubs', ic: '🩺', t: 'wear', w: 0.4, slot: 'torso', warm: 2.5, zones: ['torso', 'legs'], ps: 6, pb: 2, rip: 3 },
  hazmat: { n: 'Protective suit', ic: '🦺', t: 'wear', w: 1.8, slot: 'torso', warm: 8, zones: ['torso', 'arms', 'legs', 'neck', 'hands', 'feet'], ps: 62, pb: 26, d: 'A sealed chemical suit in one piece: hood, gloves and boot covers. Bites slide off the rubber. Add a respirator for the face.' },
  armyjacket: { n: 'Army jacket', ic: '🪖', t: 'wear', w: 1.0, slot: 'torso', warm: 11, zones: ['torso', 'arms'], ps: 36, pb: 16 },
  hivis: { n: 'Hi-vis vest', ic: '🦺', t: 'wear', w: 0.2, slot: 'torso', warm: 1, zones: ['torso'], ps: 6, pb: 2 },
  uniform: { n: 'Uniform shirt', ic: '👔', t: 'wear', w: 0.3, slot: 'torso', warm: 3, zones: ['torso', 'arms'], ps: 10, pb: 4, rip: 3 },
  apron: { n: 'Apron', ic: '🧑‍🍳', t: 'wear', w: 0.3, slot: 'torso', warm: 1, zones: ['torso'], ps: 8, pb: 3, rip: 2 },
  denim: { n: 'Denim jacket', ic: '🧥', t: 'wear', w: 0.9, slot: 'torso', warm: 7, zones: ['torso', 'arms'], ps: 34, pb: 14 },
  puffer: { n: 'Puffer jacket', ic: '🧥', t: 'wear', w: 1.2, slot: 'torso', warm: 15, zones: ['torso', 'arms', 'neck'], ps: 46, pb: 20, d: 'Thick padding. Teeth struggle to get through.' },
  leather: { n: 'Leather jacket', ic: '🧥', t: 'wear', w: 1.5, slot: 'torso', warm: 10, zones: ['torso', 'arms'], ps: 58, pb: 32 },
  vest: { n: 'Police vest', ic: '🦺', t: 'wear', w: 2.6, slot: 'torso', warm: 4, zones: ['torso'], ps: 85, pb: 70, d: 'Body armour over a police shirt.' },
  polo: { n: 'Polo shirt', ic: '👕', t: 'wear', w: 0.25, slot: 'torso', warm: 2, zones: ['torso'], ps: 7, pb: 2, rip: 2 },
  longtee: { n: 'Long-sleeved T-shirt', ic: '👕', t: 'wear', w: 0.25, slot: 'torso', warm: 3, zones: ['torso', 'arms'], ps: 8, pb: 3, rip: 2 },
  footballshirt: { n: 'Football shirt', ic: '⚽', t: 'wear', w: 0.2, slot: 'torso', warm: 2, zones: ['torso'], ps: 6, pb: 2, rip: 2 },
  flannel: { n: 'Flannel shirt', ic: '👔', t: 'wear', w: 0.35, slot: 'torso', warm: 5, zones: ['torso', 'arms'], ps: 12, pb: 4, rip: 3 },
  officeshirt: { n: 'Office shirt and tie', ic: '👔', t: 'wear', w: 0.3, slot: 'torso', warm: 3, zones: ['torso', 'arms'], ps: 8, pb: 3, rip: 3 },
  blouse: { n: 'Blouse', ic: '👚', t: 'wear', fem: 1, w: 0.2, slot: 'torso', warm: 2.5, zones: ['torso', 'arms'], ps: 6, pb: 2, rip: 2 },
  officeblouse: { n: 'Office blouse', ic: '👚', t: 'wear', fem: 1, w: 0.25, slot: 'torso', warm: 3, zones: ['torso', 'arms'], ps: 7, pb: 2, rip: 2 },
  tunic: { n: 'Long tunic', ic: '👗', t: 'wear', fem: 1, w: 0.35, slot: 'torso', warm: 4, zones: ['torso', 'arms'], ps: 9, pb: 3, rip: 3 },
  cardigan: { n: 'Cardigan', ic: '🧶', t: 'wear', w: 0.5, slot: 'torso', warm: 6, zones: ['torso', 'arms'], ps: 16, pb: 6, rip: 3 },
  trench: { n: 'Trench coat', ic: '🧥', t: 'wear', w: 1.1, slot: 'torso', warm: 11, zones: ['torso', 'arms'], ps: 36, pb: 14 },
  firecoat: { n: 'Turnout coat', ic: '🧥', t: 'wear', w: 2.6, slot: 'torso', warm: 13, zones: ['torso', 'arms'], ps: 55, pb: 30, d: 'A firefighter\'s heavy coat with reflective bands. Warm and hard to bite through, but heavy.' },
  workjacket: { n: 'Work jacket with hi-vis', ic: '🦺', t: 'wear', w: 1.0, slot: 'torso', warm: 9, zones: ['torso', 'arms'], ps: 34, pb: 14 },
  chefjacket: { n: "Cook's jacket", ic: '🧑‍🍳', t: 'wear', w: 0.4, slot: 'torso', warm: 4, zones: ['torso', 'arms'], ps: 10, pb: 4, rip: 3 },
  drivershirt: { n: "Driver's shirt", ic: '👔', t: 'wear', w: 0.25, slot: 'torso', warm: 3, zones: ['torso'], ps: 7, pb: 2, rip: 2 },
  policeshirt: { n: 'Police uniform', ic: '👮', t: 'wear', w: 0.5, slot: 'torso', warm: 4, zones: ['torso', 'arms'], ps: 14, pb: 5, rip: 3 },
  courierjacket: { n: 'Courier jacket', ic: '🧥', t: 'wear', w: 0.7, slot: 'torso', warm: 9, zones: ['torso', 'arms'], ps: 24, pb: 10 },
  overalls: { n: 'Overalls', ic: '👖', t: 'wear', w: 0.9, slot: 'torso', warm: 6, zones: ['torso', 'legs'], ps: 30, pb: 12, d: 'Bib and trousers in one piece. Wear it instead of trousers.' },
  trackpants: { n: 'Track pants', ic: '👖', t: 'wear', w: 0.3, slot: 'legs', warm: 3, zones: ['legs'], ps: 8, pb: 3, rip: 2 },
  trousers: { n: 'Trousers', ic: '👖', t: 'wear', w: 0.45, slot: 'legs', warm: 3, zones: ['legs'], ps: 14, pb: 6, rip: 2 },
  skirt: { n: 'Long skirt', ic: '👗', t: 'wear', fem: 1, w: 0.35, slot: 'legs', warm: 2.5, zones: ['legs'], ps: 8, pb: 3, rip: 3 },
  armypants: { n: 'Army trousers', ic: '👖', t: 'wear', w: 0.8, slot: 'legs', warm: 4.5, zones: ['legs'], ps: 34, pb: 14 },
  jeans: { n: 'Jeans', ic: '👖', t: 'wear', w: 0.6, slot: 'legs', warm: 3.5, zones: ['legs'], ps: 26, pb: 10, rip: 2 },
  firepants: { n: 'Turnout trousers', ic: '👖', t: 'wear', w: 1.8, slot: 'legs', warm: 6, zones: ['legs'], ps: 52, pb: 28, d: 'Heavy firefighter\'s trousers with reflective bands.' },
  workpants: { n: 'Work trousers', ic: '👖', t: 'wear', w: 0.9, slot: 'legs', warm: 4, zones: ['legs'], ps: 40, pb: 18 },
  shoes: { n: 'Shoes', ic: '👞', t: 'wear', w: 0.6, slot: 'feet', warm: 2, zones: ['feet'], ps: 18, pb: 6 },
  kalish: { n: 'Rubber galoshes', ic: '🥿', t: 'wear', w: 0.4, slot: 'feet', warm: 1.5, zones: ['feet'], ps: 20, pb: 8, d: 'Slip-ons for the yard. Better than nothing.' },
  sneakers: { n: 'Trainers', ic: '👟', t: 'wear', w: 0.6, slot: 'feet', warm: 2, zones: ['feet'], ps: 26, pb: 10, speed: 0.03 },
  boots: { n: 'Army boots', ic: '🥾', t: 'wear', w: 1.3, slot: 'feet', warm: 4, zones: ['feet'], ps: 70, pb: 50 },
  workgloves: { n: 'Work gloves', ic: '🧤', t: 'wear', w: 0.15, slot: 'hands', warm: 2, zones: ['hands'], ps: 40, pb: 16 },
  leathergloves: { n: 'Leather gloves', ic: '🧤', t: 'wear', w: 0.15, slot: 'hands', warm: 3, zones: ['hands'], ps: 55, pb: 28 },
  schoolbag: { n: 'School backpack', ic: '🎒', t: 'wear', w: 0.4, slot: 'back', cap: 8 },
  bazaarbag: { n: 'Checkered bag', ic: '👜', t: 'wear', w: 0.3, slot: 'back', cap: 12, d: 'A big woven plastic bag. Holds a lot.' },
  duffel: { n: 'Duffel bag', ic: '🧳', t: 'wear', w: 0.7, slot: 'back', cap: 14 },
  hikingpack: { n: 'Hiking pack', ic: '🎒', t: 'wear', w: 1.1, slot: 'back', cap: 20 },
  // ---- tools and materials
  saw: { n: 'Hand saw', ic: '🪚', t: 'tool', w: 0.6 },
  canopener: { n: 'Can opener', ic: '🥫', t: 'tool', w: 0.1, opener: 1 },
  pot: { n: 'Cooking pot', ic: '🍲', t: 'tool', w: 1.0, d: 'Boil water, cook rice, make plov.' },
  lighter: { n: 'Lighter', ic: '🔥', t: 'tool', w: 0.05, wu: 0, uses: 30, fire: 1 },
  matches: { n: 'Matches', ic: '🔥', t: 'tool', w: 0.03, wu: 0, uses: 10, fire: 1 },
  flashlight: { n: 'Flashlight', ic: '🔦', t: 'tool', w: 0.3, d: 'Press F. Needs batteries.' },
  battery: { n: 'Batteries', ic: '🔋', t: 'mat', w: 0.1 },
  candle: { n: 'Candle', ic: '🕯️', t: 'tool', w: 0.1, d: 'Soft light, no batteries needed.' },
  radio: { n: 'Pocket radio', ic: '📻', t: 'tool', w: 0.4, d: 'Picks up the emergency broadcast while stations still transmit.' },
  door_wood: { n: 'Door (wooden)', ic: '🚪', t: 'mat', w: 12, dur: 100, d: 'Taken off its hinges. Hangs in a broken doorway of the same kind and width (hammer or screwdriver).' },
  door_glass: { n: 'Door (glazed)', ic: '🚪', t: 'mat', w: 14, dur: 100, d: 'A glazed shop or entrance door off its hinges. Hangs in a broken doorway of the same kind and width.' },
  door_metal: { n: 'Door (steel)', ic: '🚪', t: 'mat', w: 26, dur: 100, d: 'A heavy steel door off its hinges. Hangs in a broken steel doorway of the same width.' },
  plank: { n: 'Plank', ic: '🪵', t: 'mat', w: 1.4, d: 'Barricade doors and windows (needs hammer and nails).' },
  brick: { n: 'Bricks', ic: '🧱', t: 'mat', w: 2.0, d: 'Rubble from a knocked-down wall.' },
  nails: { n: 'Nails', ic: '📍', t: 'mat', w: 0.01 },
  sheet: { n: 'Bed sheet', ic: '🛏️', t: 'mat', w: 0.4, d: 'Rip into bandages.' },
  ducttape: { n: 'Duct tape', ic: '🩶', t: 'mat', w: 0.2, wu: 0.03, uses: 4, d: 'Repairs worn weapons.' },
  gascan: { n: 'Jerry can', ic: '⛽', t: 'tool', w: 1.0, wu: 0.75, uses: 0, max: 10, d: 'Fill at a fuel pump or siphon from a car.' },
  spareparts: { n: 'Engine parts', ic: '⚙️', t: 'mat', w: 1.5, d: 'Repair a car engine (needs a wrench).' },
  // ordinary things people order online (parcels at pickup points; owner, 2026-12-02)
  phone: { n: 'Smartphone', ic: '📱', t: 'misc', w: 0.2, d: 'Still in its box. No network to use it on.' },
  phonecase: { n: 'Phone case', ic: '📱', t: 'misc', w: 0.05 },
  earbuds: { n: 'Wireless earbuds', ic: '🎧', t: 'misc', w: 0.05 },
  powerbank: { n: 'Power bank', ic: '🔋', t: 'misc', w: 0.3, d: 'Half charged.' },
  facecream: { n: 'Face cream', ic: '🧴', t: 'misc', w: 0.1 },
  shampoo: { n: 'Shampoo', ic: '🧴', t: 'misc', w: 0.45 },
  perfume: { n: 'Perfume', ic: '🌸', t: 'misc', w: 0.2 },
  toycar: { n: 'Toy car', ic: '🚗', t: 'misc', w: 0.3 },
  kettle: { n: 'Electric kettle', ic: '🫖', t: 'misc', w: 1.0 },
  umbrella: { n: 'Umbrella', ic: '☂️', t: 'misc', w: 0.4 },
  socks: { n: 'Pack of socks', ic: '🧦', t: 'misc', w: 0.1 },
  carkey: { n: 'Car key', ic: '🔑', t: 'misc', w: 0.02 },
  money: { n: "Bundle of so'm", ic: '💵', t: 'misc', w: 0.05, d: 'Worth exactly nothing now.' },
  newspaper: { n: 'Newspaper', ic: '📰', t: 'book', w: 0.1, lore: 1 },
  letter: { n: 'Handwritten note', ic: '✉️', t: 'book', w: 0.01, lore: 2 },
  book_carp: { n: 'Book: Carpentry Basics', ic: '📕', t: 'book', w: 0.4, skill: 'carpentry', xp: 180 },
  book_aid: { n: 'Book: First Aid Manual', ic: '📗', t: 'book', w: 0.4, skill: 'firstaid', xp: 180 },
  book_mech: { n: 'Book: Auto Repair', ic: '📘', t: 'book', w: 0.4, skill: 'mechanics', xp: 180 },
  book_aim: { n: 'Book: Marksmanship', ic: '📙', t: 'book', w: 0.4, skill: 'aim', xp: 180 },
  book_fit: { n: 'Magazine: Strength Training', ic: '📔', t: 'book', w: 0.2, skill: 'fitness', xp: 140 },
  campfirekit: { n: 'Campfire kit', ic: '🏕️', t: 'tool', w: 2.4, d: 'Place it, light it, cook on it.' },
  seeds_carrot: { n: 'Carrot seeds', ic: '🌱', t: 'mat', w: 0.05, wu: 0.01, uses: 5, crop: 'carrot', d: 'A packet for five beds. Sow on soil in the open with a heavy hoe or a shovel; ready in about 4 days if kept warm and wet.' },
  seeds_onion: { n: 'Onion sets', ic: '🌱', t: 'mat', w: 0.1, wu: 0.02, uses: 5, crop: 'onion', d: 'Little onions for five beds. About 4 days in warm, wet soil.' },
  seeds_tomato: { n: 'Tomato seeds', ic: '🌱', t: 'mat', w: 0.05, wu: 0.01, uses: 5, crop: 'tomato', d: 'A packet for five beds. Tomatoes want warmth: about 6 days above +20 °C.' },
  seeds_watermelon: { n: 'Watermelon seeds', ic: '🌱', t: 'mat', w: 0.05, wu: 0.01, uses: 5, crop: 'watermelon', d: 'A packet for five beds. A long, hot summer crop: about 7 days.' },
  // the conical red bucket of a fire board: carries 10 litres (40 sips, twenty beds watered) from a tap, a canal or a rain barrel
  bucket: { n: 'Fire bucket', ic: '🪣', t: 'tool', w: 0.9, d: 'A red conical bucket off a fire board. Fill it at a tap, in a canal or from a rain barrel: 10 litres.' },
  bucketwater: { n: 'Bucket of water', ic: '🪣', t: 'drink', w: 0.9, wu: 0.25, uses: 40, thirst: -19, empty: 'bucket', d: '10 litres of clean water. Drink, fill bottles from it at a rain barrel, or water beds.' },
  bucketdirty: { n: 'Bucket of canal water', ic: '🪣', t: 'drink', w: 0.9, wu: 0.25, uses: 40, thirst: -19, sick: 30, empty: 'bucket', d: '10 litres from a canal. Boil it before drinking; fine for watering beds.' },
  raincollector: { n: 'Rain barrel', ic: '🛢️', t: 'tool', w: 6, d: 'A plank barrel with a sheet funnel. Set it down in the open: rain and snow fill it with clean water (up to 60 litres).' },
};
for (const id in ITEMS) ITEMS[id].id = id;

export const SKILLS = {
  fitness: 'Fitness', strength: 'Strength', sneak: 'Sneaking', blunt: 'Blunt weapons', blade: 'Blades', axe: 'Axes',
  aim: 'Aiming', carpentry: 'Carpentry', firstaid: 'First aid', mechanics: 'Mechanics', cooking: 'Cooking',
};
export const XP_LEVELS = [0, 60, 160, 320, 560, 900, 1400, 2100, 3000, 4200, 6000];

export const OCCUPATIONS = [
  { id: 'unemployed', n: 'Unemployed', d: 'No skills, no obligations. A blank slate.', skills: {}, items: ['water', 'non'] },
  { id: 'police', n: 'Police officer', d: 'You know which end of a pistol to hold.', skills: { aim: 3, fitness: 1 }, items: ['pm', ['a9', 16], 'water'] },
  { id: 'builder', n: 'Construction worker', d: 'Strong hands. Good with a hammer.', skills: { carpentry: 3, blunt: 2, strength: 1 }, items: ['hammer', ['nails', 12], 'water'] },
  { id: 'nurse', n: 'Nurse', d: 'You worked the wards when the first cases came in.', skills: { firstaid: 4 }, items: [['bandage', 3], 'disinfectant', 'painkillers', 'water'] },
  { id: 'oshpaz', n: 'Cook', d: 'Ran the kitchen of a busy café. Quick with a knife.', skills: { cooking: 4, blade: 2 }, items: ['pichoq', 'non', 'non', 'water'] },
  { id: 'driver', n: 'Taxi driver', d: 'You know every street inside the ring road.', skills: { mechanics: 3, sneak: 1 }, items: ['wrench', 'gascan', 'water'], car: true },
  { id: 'dehqon', n: 'Groundskeeper', d: 'Kept the city parks green. A strong back and a heavy hoe.', skills: { axe: 2, strength: 2, fitness: 1 }, items: ['ketmon', 'apple', 'water'] },
  { id: 'kurash', n: 'Wrestler', d: 'Fit, strong and hard to knock down.', skills: { fitness: 3, strength: 3 }, items: ['water', 'candybar'] },
];

// ------------------------------------------------------------------------------------------ loot
// entry: [item, weight, min, max]
export const T = {          // loot tables (also exported for the server: tools/export_items.mjs)
  fridge: { rolls: [2, 5], it: [['eggs', 5], ['ayran', 5], ['rawmeat', 4], ['tomato', 5], ['carrot', 4], ['onion', 3], ['sausage', 2], ['water', 4], ['kompot', 3], ['cola', 3], ['somsa', 2], ['plov', 1], ['grapes', 2], ['apple', 3], ['juice', 2]] },
  counter: { rolls: [1, 4], it: [['non', 6], ['rice', 4], ['noodles', 4], ['tealeaves', 4], ['stew', 3], ['peas', 2], ['sprats', 2], ['potato', 4], ['onion', 3], ['turshak', 2], ['kitchenknife', 3], ['pichoq', 1], ['pan', 2], ['pot', 3], ['rollingpin', 2], ['canopener', 3], ['matches', 3], ['candle', 2], ['bottle', 3], ['condmilk', 2], ['walnuts', 2], ['mayiz', 2]] },
  stove: { rolls: [0, 2], it: [['pot', 4], ['pan', 4], ['plov', 1], ['matches', 2], ['boiledrice', 1]] },
  wardrobe: { rolls: [1, 4], it: [['tshirt', 6], ['polo', 3], ['longtee', 3], ['flannel', 2], ['cardigan', 2], ['beanie', 2], ['officeshirt', 1], ['hoodie', 4], ['jeans', 5], ['trackpants', 5], ['denim', 3], ['puffer', 3], ['leather', 1], ['doppi', 0.5], ['cap', 3], ['sneakers', 3], ['kalish', 1.5], ['sheet', 5], ['schoolbag', 2], ['bazaarbag', 2], ['duffel', 1], ['workgloves', 2], ['boots', 1]] },
  bookshelf: { rolls: [1, 3], it: [['newspaper', 6], ['letter', 2], ['book_carp', 2], ['book_aid', 2], ['book_mech', 2], ['book_aim', 1], ['book_fit', 2], ['candle', 2], ['money', 2]] },
  dresser: { rolls: [1, 3], it: [['sheet', 5], ['tshirt', 4], ['trackpants', 3], ['money', 3], ['letter', 3], ['battery', 3], ['flashlight', 2], ['lighter', 2], ['candle', 3], ['suture', 2], ['painkillers', 2], ['radio', 1], ['calmers', 2], ['ducttape', 2]] },
  chest: { rolls: [1, 4], it: [['sheet', 6], ['puffer', 3], ['doppi', 0.5], ['money', 4], ['pichoq', 2], ['kompot', 3], ['turshak', 3], ['walnuts', 3], ['mayiz', 3], ['candle', 2], ['letter', 2]] },
  medcab: { rolls: [1, 3], it: [['bandage', 6], ['disinfectant', 4], ['painkillers', 5], ['charcoal', 4], ['antibiotics', 2], ['calmers', 3], ['suture', 2]] },
  shelf_food: { rolls: [2, 6], it: [['non', 3], ['rice', 4], ['noodles', 6], ['stew', 5], ['sprats', 4], ['peas', 4], ['condmilk', 3], ['chips', 5], ['cookies', 5], ['chocolate', 4], ['halva', 3], ['crackers', 3], ['turshak', 3], ['mayiz', 3], ['walnuts', 3], ['candybar', 2], ['tealeaves', 3], ['potato', 3], ['onion', 3], ['carrot', 2], ['apple', 2], ['melon', 1], ['watermelon', 1], ['pomegranate', 2]] },
  shelf_drink: { rolls: [2, 5], it: [['water', 8], ['cola', 5], ['juice', 5], ['coldtea', 4], ['energy', 2], ['vodka', 2], ['kompot', 2], ['ayran', 2]] },
  shelf_med: { rolls: [2, 5], it: [['bandage', 7], ['disinfectant', 5], ['painkillers', 6], ['antibiotics', 3], ['charcoal', 4], ['calmers', 3], ['suture', 3]] },
  shelf_tools: { rolls: [2, 5], it: [['seeds_carrot', 2], ['seeds_tomato', 2], ['seeds_onion', 2], ['hammer', 4], ['nails', 6, 6, 20], ['saw', 3], ['screwdriver', 4], ['wrench', 3], ['crowbar', 1], ['sledgehammer', 1], ['plank', 4, 1, 3], ['ducttape', 4], ['shovel', 2], ['ketmon', 2], ['axe', 1], ['workgloves', 3], ['flashlight', 2], ['battery', 4], ['gascan', 2], ['lighter', 2], ['pipe', 2], ['spareparts', 2]] },
  shelf_clothes: { rolls: [2, 5], it: [['tshirt', 5], ['polo', 3], ['longtee', 3], ['footballshirt', 2], ['flannel', 2], ['trench', 1], ['beanie', 2], ['officeshirt', 2], ['cardigan', 2], ['hoodie', 4], ['jeans', 5], ['denim', 3], ['leather', 2], ['trackpants', 4], ['sneakers', 4], ['boots', 2], ['cap', 3], ['puffer', 2], ['schoolbag', 3], ['duffel', 2], ['hikingpack', 1], ['leathergloves', 2], ['workpants', 2], ['bazaarbag', 2]] },
  shelf_misc: { rolls: [1, 4], it: [['seeds_carrot', 1], ['seeds_tomato', 1], ['seeds_watermelon', 1], ['battery', 5], ['flashlight', 3], ['candle', 4], ['lighter', 4], ['matches', 4], ['radio', 2], ['bottle', 3], ['pot', 2], ['pan', 2], ['kitchenknife', 2], ['sheet', 3], ['newspaper', 3], ['canopener', 3], ['ducttape', 2], ['schoolbag', 2], ['bazaarbag', 3]] },
  freezer: { rolls: [1, 4], it: [['rawmeat', 6], ['somsa', 4], ['ayran', 3], ['sausage', 3], ['water', 2]] },
  register: { rolls: [1, 3], it: [['money', 8, 1, 4], ['lighter', 2], ['chocolate', 2], ['battery', 2], ['newspaper', 2]] },
  crate: { rolls: [1, 4], it: [['seeds_onion', 2], ['seeds_watermelon', 1], ['plank', 5, 1, 3], ['nails', 5, 4, 14], ['potato', 3, 1, 4], ['onion', 3, 1, 3], ['stew', 2], ['water', 3], ['bottle', 2], ['sheet', 2], ['pipe', 2], ['ducttape', 2], ['spareparts', 1]] },
  metalshelf: { rolls: [1, 4], it: [['plank', 5, 1, 4], ['nails', 6, 6, 20], ['pipe', 3], ['spareparts', 3], ['gascan', 2], ['ducttape', 3], ['wrench', 2], ['saw', 2], ['workgloves', 2], ['battery', 2], ['shovel', 1], ['sledgehammer', 1]] },
  toolcab: { rolls: [2, 4], it: [['hammer', 5], ['wrench', 5], ['screwdriver', 5], ['saw', 3], ['nails', 6, 8, 24], ['crowbar', 2], ['ducttape', 4], ['flashlight', 2], ['spareparts', 2], ['workgloves', 3], ['axe', 1], ['sledgehammer', 1]] },
  locker: { rolls: [0, 3], it: [['schoolbag', 3], ['sneakers', 3], ['tshirt', 3], ['water', 4], ['cookies', 3], ['chocolate', 2], ['cap', 2], ['newspaper', 2], ['bandage', 2], ['flashlight', 1], ['hoodie', 2], ['bat', 1]] },
  gunlocker: { rolls: [1, 3], it: [['pm', 4], ['a9', 8, 6, 20], ['shotgun', 2], ['a12', 5, 4, 12], ['vest', 2], ['rifle', 1], ['a762', 4, 5, 20], ['ak', 0.6], ['boots', 2], ['flashlight', 2]] },
  desk: { rolls: [0, 3], it: [['newspaper', 4], ['letter', 3], ['water', 3], ['candybar', 3], ['cookies', 2], ['bandage', 1], ['flashlight', 1], ['money', 3], ['battery', 3], ['lighter', 2], ['painkillers', 2], ['chocolate', 2], ['screwdriver', 1], ['radio', 1], ['ducttape', 1], ['cookies', 2]] },
  filing: { rolls: [0, 2], it: [['newspaper', 5], ['letter', 4], ['battery', 2], ['candle', 2], ['painkillers', 1], ['money', 2], ['book_aid', 1], ['book_mech', 1]] },
  vending: { rolls: [2, 6], it: [['cola', 6], ['water', 5], ['juice', 4], ['chips', 5], ['chocolate', 5], ['cookies', 4], ['energy', 2], ['coldtea', 3]] },
  tandoor: { rolls: [1, 4], it: [['non', 8], ['somsa', 5]] },
  kazan: { rolls: [1, 3], it: [['plov', 8], ['boiledrice', 2]] },
  dumpster: { rolls: [0, 3], it: [['bottle', 6], ['newspaper', 4], ['sheet', 2], ['plank', 3], ['pipe', 2], ['rag', 3], ['peas', 1], ['kalish', 2], ['nails', 2, 2, 8]] },
  trunk: { rolls: [0, 3], it: [['wrench', 3], ['gascan', 3], ['spareparts', 2], ['water', 3], ['duffel', 1], ['bazaarbag', 2], ['melon', 1], ['watermelon', 1], ['ducttape', 2], ['screwdriver', 2], ['flashlight', 1], ['sheet', 2], ['crowbar', 1], ['bat', 1], ['bandage', 2]] },
  glovebox: { rolls: [0, 2], it: [['newspaper', 3], ['lighter', 3], ['money', 3], ['painkillers', 2], ['battery', 2], ['chocolate', 2], ['flashlight', 1], ['pichoq', 1]] },
  corpse: { rolls: [0, 2], it: [['money', 5], ['lighter', 4], ['matches', 2], ['cookies', 2], ['candybar', 2], ['crackers', 2], ['bandage', 2], ['doppi', 0.5], ['cap', 3], ['letter', 2], ['battery', 1], ['painkillers', 1], ['pichoq', 0.8], ['water', 2], ['kalish', 0.5], ['tshirt', 2], ['calmers', 1]] },
  // soldiers who sheltered in the metro (ZOMBIE_VARIANTS military: a gun besides, by its `gun` chance)
  corpse_military: { rolls: [1, 2], it: [['a9', 6, 4, 12], ['a762', 5, 5, 20], ['a12', 2, 2, 8], ['bandage', 5], ['water', 4], ['stew', 4], ['crackers', 3], ['sprats', 2], ['flashlight', 3], ['battery', 3], ['radio', 1.5], ['painkillers', 2], ['disinfectant', 1.5], ['matches', 2], ['lighter', 2], ['pichoq', 1.5], ['canopener', 1], ['letter', 1]] },
  corpse_police: { rolls: [1, 3], it: [['a9', 6, 3, 10], ['pm', 1.5], ['vest', 1], ['flashlight', 2], ['boots', 2], ['bandage', 2], ['money', 2]] },
  // pickup points: parcels hold ordinary things people order online; the worker's desk
  parcels: { rolls: [2, 4], it: [['tshirt', 5], ['hoodie', 4], ['jeans', 4], ['trackpants', 3], ['sneakers', 4], ['cap', 2], ['puffer', 2], ['socks', 4], ['schoolbag', 2], ['duffel', 1], ['hikingpack', 0.6],
    ['phonecase', 5], ['earbuds', 4], ['powerbank', 4], ['phone', 1.5], ['facecream', 4], ['shampoo', 3], ['perfume', 2], ['toycar', 3], ['kettle', 1.5], ['umbrella', 2],
    ['pan', 1.5], ['pot', 1], ['kitchenknife', 1], ['flashlight', 2], ['battery', 2], ['radio', 0.6], ['sheet', 2], ['book_fit', 1], ['book_aid', 0.5], ['book_carp', 0.5],
    ['workgloves', 1], ['screwdriver', 1], ['ducttape', 1], ['chocolate', 1], ['cookies', 1]] },
  parcel_desk: { rolls: [1, 3], it: [['money', 5, 1, 3], ['ducttape', 4], ['phone', 1], ['water', 3], ['candybar', 2], ['cookies', 2], ['newspaper', 2], ['letter', 2], ['pichoq', 1], ['battery', 2], ['lighter', 1], ['painkillers', 1]] },
  // the fire board (pozharniy shchit) of warehouses, workshops, garages, schools, markets: what is still hanging on it
  // kit: [item, chance, min, max] each rolled on its own (a board holds one of each, some taken); no weighted rolls
  fireboard: { rolls: [0, 0], it: [], kit: [['fireaxe', 0.8], ['bucket', 0.85, 1, 2], ['crowbar', 0.55], ['shovel', 0.5]] },
  // abandoned survivor camps (public/src/w/camps.js): a crate and a bag by the bedding, and a dead survivor
  camp_crate: { rolls: [1, 3], it: [['stew', 5], ['sprats', 3], ['peas', 3], ['crackers', 3], ['noodles', 3], ['condmilk', 2], ['water', 5], ['bottle', 3], ['bandage', 3], ['painkillers', 2], ['disinfectant', 1], ['antibiotics', 0.5], ['candle', 3], ['matches', 3], ['lighter', 2], ['battery', 2], ['flashlight', 1.5], ['canopener', 2], ['pot', 1], ['hammer', 1], ['nails', 1, 4, 12], ['ducttape', 1.5], ['plank', 1], ['a9', 0.6, 3, 8], ['a12', 0.4, 2, 5], ['newspaper', 1], ['letter', 2]] },
  camp_bag: { rolls: [1, 2], it: [['water', 4], ['crackers', 3], ['candybar', 3], ['turshak', 2], ['walnuts', 2], ['bandage', 3], ['rag', 2], ['painkillers', 2], ['calmers', 1.5], ['lighter', 2], ['matches', 2], ['flashlight', 1], ['battery', 2], ['sheet', 2], ['socks', 1], ['hoodie', 1], ['pichoq', 1], ['screwdriver', 1], ['radio', 0.6], ['a9', 0.5, 2, 6], ['letter', 2]] },
  corpse_survivor: { rolls: [1, 3], it: [['water', 4], ['crackers', 3], ['stew', 2], ['bandage', 4], ['rag', 2], ['painkillers', 2], ['lighter', 2], ['flashlight', 2], ['battery', 2], ['pichoq', 1.5], ['bat', 1], ['pipe', 1], ['hikingpack', 1], ['schoolbag', 1], ['hoodie', 1], ['jeans', 1], ['sneakers', 1], ['pm', 0.4], ['a9', 0.8, 2, 8], ['letter', 3]] },
  // shop furniture that had only a generic table (2026-12-16, loot balance): phone and electronics shops, the rack by the till,
  // cake counters, fast-food counters, bazaar stalls, car-parts shelves, building materials, safes and cash machines
  shelf_tech: { rolls: [1, 4], it: [['phonecase', 6], ['earbuds', 5], ['powerbank', 5], ['phone', 2], ['battery', 5], ['flashlight', 2], ['radio', 1.5], ['ducttape', 1]] },
  till: { rolls: [2, 4], it: [['chocolate', 6], ['candybar', 6], ['chips', 4], ['cookies', 3], ['lighter', 4], ['matches', 2], ['battery', 4], ['energy', 2], ['water', 2]] },
  cake_case: { rolls: [1, 3], it: [['cookies', 6], ['chocolate', 4], ['halva', 4], ['candybar', 3], ['condmilk', 2], ['non', 1]] },
  fastfood: { rolls: [1, 3], it: [['somsa', 4], ['non', 3], ['shashlik', 2], ['chips', 4], ['cola', 5], ['juice', 3], ['water', 3], ['coldtea', 3], ['pot', 0.5], ['kitchenknife', 0.5]] },
  bazaar_stall: { rolls: [2, 4], it: [['mayiz', 5], ['walnuts', 5], ['turshak', 3], ['halva', 3], ['apple', 4], ['pomegranate', 3], ['grapes', 3], ['melon', 2], ['tomato', 3], ['onion', 3], ['carrot', 3], ['potato', 3, 1, 3], ['tealeaves', 2], ['bazaarbag', 1]] },
  carparts: { rolls: [1, 4], it: [['spareparts', 6], ['wrench', 3], ['screwdriver', 3], ['ducttape', 3], ['gascan', 2], ['workgloves', 2], ['battery', 2], ['flashlight', 1]] },
  buildmat: { rolls: [1, 3], it: [['brick', 8, 2, 6], ['plank', 4, 1, 3], ['nails', 3, 6, 16], ['pipe', 2], ['shovel', 1], ['workgloves', 1.5], ['bucket', 1]] },
  safe: { rolls: [1, 3], it: [['money', 8, 2, 8], ['letter', 2], ['pm', 0.2], ['a9', 0.3, 3, 8], ['carkey', 1]] },
  atm: { rolls: [0, 2], it: [['money', 10, 2, 6]] },
  // kind-specific overrides
  // homes (owner, 2026-12-16: "increase chances of spawning axe at homes"): cellar and storage shelves of houses (0) and flats (1)
  // hold the household's tools, often a bolta for firewood
  'shelf_misc@0': { rolls: [1, 4], it: [['axe', 3], ['hammer', 2], ['saw', 1.5], ['nails', 2, 6, 18], ['ketmon', 1], ['shovel', 1], ['workgloves', 1], ['seeds_carrot', 1], ['seeds_tomato', 1], ['seeds_watermelon', 1], ['battery', 5], ['flashlight', 3], ['candle', 4], ['lighter', 3], ['matches', 4], ['radio', 2], ['bottle', 3], ['pot', 2], ['pan', 2], ['sheet', 3], ['newspaper', 3], ['canopener', 3], ['ducttape', 2], ['bazaarbag', 3]] },
  'shelf_misc@1': { rolls: [1, 4], it: [['axe', 2], ['hammer', 2], ['saw', 1], ['nails', 2, 6, 18], ['workgloves', 1], ['seeds_tomato', 1], ['battery', 5], ['flashlight', 3], ['candle', 4], ['lighter', 4], ['matches', 4], ['radio', 2], ['bottle', 3], ['pot', 2], ['pan', 2], ['kitchenknife', 2], ['sheet', 3], ['newspaper', 3], ['canopener', 3], ['ducttape', 2], ['schoolbag', 2], ['bazaarbag', 3]] },
  'crate@2': { rolls: [2, 5], it: [['seeds_carrot', 2], ['seeds_tomato', 2], ['seeds_onion', 2], ['seeds_watermelon', 2], ['potato', 5, 2, 5], ['onion', 4, 1, 4], ['carrot', 4, 1, 4], ['melon', 3], ['watermelon', 2], ['apple', 4, 1, 4], ['pomegranate', 3, 1, 3], ['grapes', 3], ['rice', 3], ['walnuts', 3], ['turshak', 3], ['mayiz', 3], ['tomato', 4, 1, 4]] },
  'crate@7': { rolls: [1, 4], it: [['plank', 6, 1, 4], ['nails', 6, 8, 24], ['pipe', 4], ['spareparts', 3], ['gascan', 2], ['ducttape', 3], ['workgloves', 2], ['workpants', 2], ['crowbar', 1], ['sledgehammer', 1]] },
  'crate@19': { rolls: [1, 4], it: [['plank', 8, 1, 4], ['nails', 7, 8, 24], ['hammer', 3], ['pipe', 4], ['shovel', 2], ['saw', 2], ['workgloves', 3], ['helmet', 1], ['sledgehammer', 2]] },
  'locker@5': { rolls: [1, 3], it: [['vest', 3], ['boots', 4], ['a9', 5, 4, 12], ['flashlight', 3], ['bandage', 3], ['water', 2], ['bat', 2], ['leathergloves', 2], ['radio', 2]] },
  'locker@14': { rolls: [1, 3], it: [['axe', 6], ['helmet', 4], ['boots', 4], ['workgloves', 4], ['flashlight', 3], ['bandage', 3], ['crowbar', 3], ['workpants', 3]] },
  'desk@5': { rolls: [1, 3], it: [['a9', 5, 3, 10], ['pm', 1], ['flashlight', 3], ['radio', 2], ['newspaper', 2], ['battery', 3], ['painkillers', 2]] },
  'chest@12': { rolls: [1, 3], it: [['doppi', 1.5], ['book_aid', 1], ['candle', 5, 1, 3], ['matches', 3], ['tealeaves', 3], ['candybar', 3], ['sheet', 3]] },
  // service vehicles' boots and gloveboxes (cartypes.js lk): National Guard (5), ambulance (4), fire engine (14)
  'trunk@5': { rolls: [0, 3], it: [['vest', 3], ['armyhelmet', 3], ['a762', 4, 10, 30], ['a9', 3, 6, 16], ['radio', 4], ['flashlight', 3], ['bandage', 4], ['water', 3], ['boots', 2], ['armyjacket', 2], ['armypants', 2], ['ak', 0.5]] },
  'glovebox@5': { rolls: [0, 2], it: [['radio', 3], ['a9', 3, 4, 10], ['flashlight', 3], ['bandage', 2], ['painkillers', 2], ['battery', 2]] },
  'trunk@4': { rolls: [1, 3], it: [['bandage', 6], ['disinfectant', 4], ['painkillers', 4], ['suture', 3], ['antibiotics', 1.5], ['calmers', 2], ['water', 3], ['sheet', 2]] },
  'glovebox@4': { rolls: [0, 2], it: [['bandage', 3], ['painkillers', 3], ['disinfectant', 2], ['radio', 1], ['flashlight', 1]] },
  'trunk@14': { rolls: [1, 3], it: [['axe', 5], ['crowbar', 4], ['sledgehammer', 2], ['helmet', 4], ['workgloves', 4], ['boots', 3], ['flashlight', 3], ['bandage', 3], ['water', 3], ['radio', 1]] },
  'register@21': { rolls: [1, 3], it: [['a9', 5, 4, 12], ['a12', 5, 4, 10], ['a762', 3, 5, 12], ['money', 3]] },
};

// Furniture that had no table of its own fell back to the warehouse crate (planks and nails in a bedroom).
T.bed = { rolls: [1, 2], it: [['money', 5, 1, 3], ['sheet', 4], ['letter', 2], ['flashlight', 2], ['pichoq', 1], ['book_aid', 1], ['candle', 2], ['battery', 2], ['tshirt', 2], ['painkillers', 1]] };
T.sofa = { rolls: [1, 2], it: [['money', 6, 1, 2], ['lighter', 4], ['candybar', 3], ['battery', 3], ['cookies', 2], ['matches', 2], ['newspaper', 2]] };
T.hbed = { rolls: [1, 3], it: [['bandage', 6], ['painkillers', 5], ['disinfectant', 3], ['water', 4], ['antibiotics', 1], ['calmers', 2], ['crackers', 2]] };
// More loot (2026-11-30, owner: "there was almost no loot"): every container rolls more, and furniture in homes, shops and
// offices is never empty. Bins, bodies, car boots and gloveboxes may still be.
for (const [k, t] of Object.entries(T)) {
  if (t.kit) continue;                      // fixed kits (fire boards) roll what they hold, nothing more
  const mayBeEmpty = /^(dumpster|corpse|glovebox|trunk|atm)/.test(k);
  t.rolls = [mayBeEmpty ? t.rolls[0] : Math.max(1, t.rolls[0]) + (t.rolls[0] >= 1 ? 1 : 0), Math.ceil(t.rolls[1] * 1.6)];
}

export function lootTable(type, kind) { return T[type + '@' + kind] || T[type] || T.crate; }

let UID = 1;
export function setUid(n) { UID = Math.max(UID, n); }
export function getUid() { return UID; }

export function makeItem(id, q = 1, day = 0) {
  const d = ITEMS[id];
  if (!d) return null;
  const it = { id, q, uid: UID++ };
  if (d.uses !== undefined) { it.u = d.uses; it.q = 1; }
  if (d.dur) { it.c = d.dur; it.q = 1; }
  if (d.t === 'gun') { it.c = 100; it.m = 0; it.q = 1; }
  if (d.fresh) it.b = day;
  return it;
}

export function rollLoot(type, kind, seed, day, opts = {}) {
  const tab = lootTable(type, kind), rnd = mulberry32(seed);
  const out = [];
  let tot = 0;
  for (const e of tab.it) tot += e[1];
  let rolls = tab.rolls[0] + Math.floor(rnd() * (tab.rolls[1] - tab.rolls[0] + 1));
  rolls = Math.max(0, Math.round(rolls * (opts.mult || 1)));
  const kit = tab.kit ? tab.kit.filter((c) => rnd() < c[1]) : [];          // a kit: each entry by its own chance, then as one roll
  for (let r = 0; r < rolls + kit.length; r++) {
    let e = kit[r - rolls];
    if (r < rolls) { let x = rnd() * tot; e = tab.it[0]; for (const c of tab.it) { x -= c[1]; if (x <= 0) { e = c; break; } } }
    const d = ITEMS[e[0]];
    const q = e[2] ? e[2] + Math.floor(rnd() * (e[3] - e[2] + 1)) : 1;
    const stackable = d.uses === undefined && !d.dur && d.t !== 'gun';
    const prev = stackable && out.find((o) => o.id === e[0]);
    if (prev) { prev.q += q; continue; }
    for (let k = 0; k < (stackable ? 1 : q); k++) {
      const it = makeItem(e[0], stackable ? q : 1, opts.cold ? Math.max(day, opts.powerOff || 0) : 0);
      if (d.dur) it.c = Math.round(d.dur * (0.35 + rnd() * 0.65));
      if (d.t === 'gun') { it.c = Math.round(50 + rnd() * 50); it.m = Math.floor(rnd() * (d.mag + 1)); }
      if (d.uses !== undefined && d.uses > 1) it.u = Math.max(1, Math.round(d.uses * (0.4 + rnd() * 0.6)));
      if (e[0] === 'gascan') it.u = rnd() < 0.4 ? Math.round(rnd() * 8) : 0;
      out.push(it);
    }
  }
  return out;
}

export function itemWeight(it) {
  const d = ITEMS[it.id];
  if (d.uses !== undefined) return d.w + (d.wu || 0) * (it.u || 0);
  return d.w * it.q;
}

export function freshness(it, day) {
  const d = ITEMS[it.id];
  if (!d.fresh || it.b === undefined) return 0;      // 0 fresh, 1 stale, 2 rotten
  const age = day - it.b;
  return age >= d.fresh ? 2 : age >= d.fresh * 0.6 ? 1 : 0;
}

export function itemName(it, day) {
  const d = ITEMS[it.id];
  let n = d.n;
  const f = freshness(it, day);
  if (f === 1) n = 'Stale ' + n; else if (f === 2) n = 'Rotten ' + n;
  if (d.uses !== undefined && d.t !== 'ammo') n += it.id === 'gascan' ? ` (${it.u || 0}/${d.max} L)` : ` (${it.u}/${d.uses})`;
  if (d.t === 'gun') n += ` [${it.m}/${d.mag}]`;
  return n;
}

// ------------------------------------------------------------------------------------------ the infected: what they wear
// The server picks each zombie's variant (server/game/zombievar.go: sex first, then by weight among that sex's variants; police
// zombies always 'police') and sends it with the zombie; the browser dresses the body as `outfit` (public/src/bodies.js
// makeLook), and the corpse carries `drops` ([item, chance]) besides the usual corpse loot. sex: 'm', 'f' or '' (either).
// dress: a woman's long dress; sub: 'coat' / 'scrubs' for the hospital staff.
// what the infected wear. Every item in drops is drawn on the body (src/bodies.js variantLook): the first top, trousers and shoes
// always (the chance is whether it is still whole enough to take off a corpse); a hat, gloves, a bag or a vest only when the
// roll (server/game/zombievar.go VariantDrops, from the zombie's look number) gives it, so what you see is what you can loot.
// A third field 'f' or 'm': only on a woman or a man (a headscarf never on a man, a doppi never on a woman).
export const ZOMBIE_VARIANTS = [
  { id: 'tee', outfit: 'tee', sex: 'm', w: 12, drops: [['tshirt', 0.8], ['jeans', 0.5], ['sneakers', 0.4], ['cap', 0.18], ['schoolbag', 0.08]] },
  { id: 'shirt', outfit: 'shirt', sex: 'm', w: 10, drops: [['shirt', 0.8], ['trousers', 0.6], ['shoes', 0.4], ['doppi', 0.08], ['cap', 0.1]] },
  { id: 'polo', outfit: 'polo', sex: '', w: 6, drops: [['polo', 0.7], ['trousers', 0.5], ['shoes', 0.4], ['cap', 0.12, 'm'], ['headscarf', 0.25, 'f']] },
  { id: 'smart', outfit: 'smart', sex: 'm', w: 5, drops: [['officeshirt', 0.8], ['trousers', 0.7], ['shoes', 0.5], ['bazaarbag', 0.05]] },
  { id: 'jacket', outfit: 'jacket', sex: '', w: 9, drops: [['jacket', 0.7], ['jeans', 0.5], ['shoes', 0.4], ['cap', 0.12, 'm'], ['headscarf', 0.25, 'f'], ['bazaarbag', 0.08]] },
  { id: 'track', outfit: 'track', sex: '', w: 8, drops: [['tracktop', 0.8], ['trackpants', 0.7], ['sneakers', 0.5], ['cap', 0.15, 'm'], ['headscarf', 0.2, 'f'], ['duffel', 0.1]] },
  { id: 'hoodie', outfit: 'hoodie', sex: '', w: 7, drops: [['hoodie', 0.8], ['jeans', 0.5], ['sneakers', 0.5], ['beanie', 0.12], ['headscarf', 0.15, 'f'], ['schoolbag', 0.15]] },
  { id: 'sweater', outfit: 'sweater', sex: '', w: 5, drops: [['sweater', 0.8], ['trousers', 0.5], ['shoes', 0.4], ['beanie', 0.2], ['headscarf', 0.2, 'f']] },
  { id: 'puffer', outfit: 'puffer', sex: '', w: 4, drops: [['puffer', 0.7], ['jeans', 0.5], ['boots', 0.4], ['beanie', 0.25], ['headscarf', 0.2, 'f'], ['hikingpack', 0.06], ['leathergloves', 0.1]] },
  { id: 'leather', outfit: 'leather', sex: '', w: 3, drops: [['leather', 0.6], ['jeans', 0.6], ['boots', 0.5], ['cap', 0.1, 'm'], ['headscarf', 0.15, 'f'], ['leathergloves', 0.25]] },
  { id: 'denim', outfit: 'denim', sex: '', w: 3, drops: [['denim', 0.7], ['jeans', 0.6], ['sneakers', 0.4], ['cap', 0.12, 'm'], ['headscarf', 0.2, 'f'], ['schoolbag', 0.08]] },
  { id: 'flannel', outfit: 'flannel', sex: 'm', w: 4, drops: [['flannel', 0.8], ['jeans', 0.6], ['boots', 0.4], ['cap', 0.15], ['workgloves', 0.1]] },
  { id: 'coat', outfit: 'wintercoat', sex: '', w: 4, drops: [['coat', 0.7], ['trousers', 0.5], ['boots', 0.3], ['beanie', 0.25], ['headscarf', 0.3, 'f'], ['doppi', 0.08, 'm'], ['leathergloves', 0.12]] },
  { id: 'longtee', outfit: 'longtee', sex: '', w: 4, drops: [['longtee', 0.8], ['jeans', 0.5], ['sneakers', 0.5], ['beanie', 0.12], ['headscarf', 0.2, 'f'], ['schoolbag', 0.1]] },
  { id: 'football', outfit: 'football', sex: 'm', w: 3, drops: [['footballshirt', 0.8], ['trackpants', 0.6], ['sneakers', 0.6], ['duffel', 0.12]] },
  { id: 'work', outfit: 'work', sex: 'm', w: 5, drops: [['workjacket', 0.8], ['workpants', 0.7], ['boots', 0.5], ['workgloves', 0.4], ['cap', 0.15]] },
  { id: 'builder', outfit: 'builder', sex: 'm', w: 4, drops: [['hivis', 0.8], ['workpants', 0.7], ['boots', 0.6], ['hardhat', 0.7], ['workgloves', 0.3]] },
  { id: 'overalls', outfit: 'overalls', sex: '', w: 2, drops: [['overalls', 0.7], ['kalish', 0.5], ['cap', 0.15, 'm'], ['headscarf', 0.3, 'f'], ['workgloves', 0.25]] },
  { id: 'courier', outfit: 'courier', sex: 'm', w: 2, drops: [['courierjacket', 0.7], ['jeans', 0.5], ['sneakers', 0.5], ['hikingpack', 0.8], ['helmet', 0.3], ['cap', 0.25]] },
  { id: 'guard', outfit: 'guard', sex: 'm', w: 2, drops: [['uniform', 0.8], ['trousers', 0.6], ['boots', 0.5], ['policecap', 0.2]] },
  { id: 'cook', outfit: 'cook', sex: '', w: 2, drops: [['chefjacket', 0.7], ['trousers', 0.5], ['kalish', 0.4], ['chefcap', 0.35]] },
  { id: 'apron', outfit: 'apron', sex: '', w: 2, drops: [['apron', 0.6], ['trousers', 0.5], ['kalish', 0.5], ['headscarf', 0.4, 'f'], ['doppi', 0.1, 'm']] },
  { id: 'driver', outfit: 'driver', sex: 'm', w: 3, drops: [['drivershirt', 0.7], ['trousers', 0.6], ['shoes', 0.5], ['cap', 0.15]] },
  { id: 'dress', outfit: 'dress', sex: 'f', w: 16, dress: true, drops: [['dress', 0.85], ['shoes', 0.4], ['headscarf', 0.4, 'f'], ['bazaarbag', 0.08]] },
  { id: 'tunic', outfit: 'tunic', sex: 'f', w: 10, drops: [['tunic', 0.6], ['trousers', 0.6], ['shoes', 0.4], ['headscarf', 0.35, 'f']] },
  { id: 'blouse', outfit: 'blouse', sex: 'f', w: 9, drops: [['blouse', 0.8], ['skirt', 0.5], ['shoes', 0.4], ['headscarf', 0.3, 'f']] },
  { id: 'smartF', outfit: 'smartF', sex: 'f', w: 5, drops: [['officeblouse', 0.8], ['skirt', 0.7], ['shoes', 0.5], ['headscarf', 0.15, 'f']] },
  { id: 'cardigan', outfit: 'cardigan', sex: '', w: 5, drops: [['cardigan', 0.7], ['trousers', 0.5], ['shoes', 0.4], ['headscarf', 0.35, 'f'], ['beanie', 0.1, 'm']] },
  { id: 'trench', outfit: 'trench', sex: '', w: 3, drops: [['trench', 0.7], ['trousers', 0.5], ['shoes', 0.4], ['headscarf', 0.2, 'f'], ['leathergloves', 0.15]] },
  { id: 'doctor', outfit: 'doctor', sex: '', w: 2, sub: 'coat', drops: [['labcoat', 0.9], ['trousers', 0.5], ['shoes', 0.4], ['bandage', 0.5], ['headscarf', 0.2, 'f']] },
  { id: 'scrubs', outfit: 'doctor', sex: '', w: 1.5, sub: 'scrubs', drops: [['scrubs', 0.9], ['sneakers', 0.4], ['scrubcap', 0.6], ['bandage', 0.5], ['disinfectant', 0.3]] },
  { id: 'hazmat', outfit: 'hazmat', sex: '', w: 1.2, drops: [['hazmat', 1], ['boots', 0.6], ['respirator', 0.8]] },
  // soldiers: a few anywhere, many in the metro (server/game/zombievar.go MetroVariant); the body carries kit (corpse_military) and,
  // gun[0] of the time, a gun by weight (VariantGun: mostly pistols and AKs)
  { id: 'military', outfit: 'military', sex: 'm', w: 2, corpse: 'corpse_military', gun: [0.4, [['pm', 50], ['ak', 32], ['shotgun', 10], ['rifle', 8]]], drops: [['armyjacket', 0.9], ['armypants', 0.9], ['boots', 0.8], ['armyhelmet', 0.45], ['vest', 0.35], ['hikingpack', 0.2], ['leathergloves', 0.2]] },
  { id: 'police', outfit: 'police', sex: '', w: 0, drops: [['policeshirt', 0.7], ['trousers', 0.5], ['boots', 0.5], ['policecap', 0.6], ['vest', 0.25]] },  // only by place (server/game/zombievar.go placeVariants) and event scenes: weight 0 in the ordinary roll
  { id: 'firefighter', outfit: 'fire', sex: '', w: 0, drops: [['firecoat', 0.8], ['firepants', 0.8], ['boots', 0.8], ['firehelmet', 0.6], ['workgloves', 0.4]] },
];
// a variant's drops as the server rolls them for a zombie with this look number (server/game/zombievar.go VariantDrops: one
// number per drop in order, drops for the other sex skipped): [{ id, got }]
export function variantRoll(V, lookNo, fem) {
  const r = mulberry32(((lookNo >>> 0) ^ 0x51ed2701) >>> 0), out = [];
  for (const [id, ch, sex] of V.drops) { const got = r() < ch; if (!sex || sex === (fem ? 'f' : 'm')) out.push({ id, got }); }
  return out;
}

// ------------------------------------------------------------------------------------------ recipes
// needs: consumed items [id, qty]; tools: required but kept; heat: needs stove/campfire nearby
export const RECIPES = [
  { id: 'rip', n: 'Rip sheet into bandages', needs: [['sheet', 1]], out: [['rag', 4]], time: 3, skill: 'firstaid', xp: 4 },
  // clothes carried in the bag (not worn) rip into rags: thin cloth only (see `rip` on the item)
  { id: 'ripcloth', n: 'Rip clothes into rags', needs: [[Object.keys(ITEMS).filter((k) => ITEMS[k].rip >= 2).join('|'), 1, 'any thin clothes']], out: [['rag', 3]], time: 3, skill: 'firstaid', xp: 3 },
  { id: 'spear', n: 'Craft spear', needs: [['plank', 1]], tools: ['pichoq|kitchenknife'], out: [['spear', 1]], time: 8, skill: 'carpentry', xp: 12 },
  { id: 'spiked', n: 'Nail a bat', needs: [['bat', 1], ['nails', 6]], tools: ['hammer'], out: [['spikedbat', 1]], time: 6, skill: 'carpentry', xp: 15 },
  { id: 'campfire', n: 'Build campfire kit', needs: [['plank', 2]], out: [['campfirekit', 1]], time: 6, skill: 'carpentry', xp: 8 },
  { id: 'raincollector', n: 'Build rain barrel', needs: [['plank', 4], ['nails', 6], ['sheet', 1]], tools: ['hammer'], out: [['raincollector', 1]], time: 12, skill: 'carpentry', xp: 15 },
  { id: 'boil', n: 'Boil canal water', needs: [['dirtywater', 1]], tools: ['pot'], heat: 1, out: [['water', 1]], time: 6, keepUses: 1, skill: 'cooking', xp: 5 },
  { id: 'tea', n: "Brew green tea", needs: [['tealeaves', 1], ['water|bucketwater:u', 1, 'Clean water (sips)']], tools: ['pot'], heat: 1, out: [['tea', 2]], time: 5, skill: 'cooking', xp: 6 },
  { id: 'rice', n: 'Boil rice', needs: [['rice', 1], ['water|bucketwater:u', 2, 'Clean water (sips)']], tools: ['pot'], heat: 1, out: [['boiledrice', 3]], time: 9, skill: 'cooking', xp: 10 },
  { id: 'plov', n: 'Cook plov', needs: [['rice', 1], ['rawmeat', 1], ['carrot', 1], ['onion', 1], ['water|bucketwater:u', 2, 'Clean water (sips)']], tools: ['pot'], heat: 1, out: [['plov', 4]], time: 16, skill: 'cooking', xp: 40 },
  { id: 'shashlik', n: 'Grill shashlik', needs: [['rawmeat', 1]], heat: 1, out: [['shashlik', 1]], time: 7, skill: 'cooking', xp: 12 },
  { id: 'potato', n: 'Bake potato', needs: [['potato', 1]], heat: 1, out: [['bakedpotato', 1]], time: 5, skill: 'cooking', xp: 5 },
  { id: 'soup', n: 'Cook noodle soup', needs: [['noodles', 1], ['water|bucketwater:u', 1, 'Clean water (sips)']], tools: ['pot'], heat: 1, out: [['noodlesoup', 1]], time: 5, skill: 'cooking', xp: 6 },
  { id: 'planks', n: 'Saw plank into stakes', needs: [['plank', 1]], tools: ['saw'], out: [['plankw', 2]], time: 5, skill: 'carpentry', xp: 5 },
];

export const LORE = {
  1: [
    ['Xalq So\'zi — 28 August', 'HEALTH MINISTRY: "SEASONAL FEVER" UNDER CONTROL. Hospitals in Chilonzor and Yunusobod report a surge of patients with high fever and aggression. Citizens are asked to remain calm and avoid bazaars.'],
    ['Toshkent Oqshomi — 30 August', 'METRO CLOSED UNTIL FURTHER NOTICE. All stations sealed after "incidents" on the Chilonzor line. Bus routes 51 and 67 suspended. Independence Day celebrations postponed.'],
    ['Emergency bulletin — 31 August', 'CITY SEALED AT THE RING ROAD. By order of the emergency commission, no person may cross the Toshkent halqa yo\'li in either direction. Checkpoints are authorised to fire.'],
    ['Pravda Vostoka — 29 August', 'AIRPORT SUSPENDS ALL FLIGHTS. The last aircraft left Tashkent International at 04:10. Passengers still inside the terminal are advised to shelter in place.'],
    ['Leaflet', 'BOIL ALL WATER. Do not drink from the Anhor, Bozsu or Salar canals. Bodies have been seen in the water upstream of Chorsu.'],
    ['Leaflet', 'IF BITTEN: there is no treatment. Isolate yourself. Tell your mahalla committee. May God be merciful.'],
  ],
  2: [
    ['Note on a door', 'Dilnoza — we waited until Friday. We have gone to Uncle Rustam in Sergeli. The key is where it always is. Do not open for anyone who knocks slowly.'],
    ['Torn page', 'Day 4. The neighbours stopped answering yesterday. I can hear them walking in their yard all night, round and round the mulberry tree.'],
    ['Shopping list', 'Rice 5kg, carrots (yellow!), oil, mutton. For Saturday. — crossed out. Underneath, in a different pen: nails, planks, water, water, water.'],
    ['Note', 'The militsiya post on Shota Rustaveli still has the gun locker. Nobody came back for it. The door is steel; bring a crowbar.'],
    ['Child\'s drawing', 'A crayon drawing of the TV tower with a helicopter above it. "They said the soldiers will come from the tower. Oyijon says wait."'],
    ['Scrawled note', 'They hear everything. Glass, engines, shouting. Walk, do not run. Close every door behind you.'],
  ],
};

export const KIND_LOOT_MULT = { [K.MALL]: 1.3, [K.GUNSHOP]: 1.4, [K.POLICE]: 1.1 };
