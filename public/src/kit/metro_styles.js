// Per-station looks of the Tashkent metro (read by fam_metro.js; the JSON block is also read by server/worldgen/metro.go for
// platform type and size). Sources and confidence: design/research/metro/NOTES.md. Colours are sRGB hex.
// Fields (all optional, defaults in DEFAULT):
//   platform 'island' | 'side'   Lp, Wp platform length / width (m)   access 'stairs' | 'escalators'
//   hall 'columns' | 'pylons' | 'vault' | 'single'   col { shape 'square' | 'round' | 'octagon' | 'fluted' | 'flared', w, step, color, mat }
//   floor { colors: [...], pattern 'stripes' | 'checker' | 'border' | 'stars' | 'plain' }   wall { color, mat, accent, ornament }
//   ceil { shape 'flat' | 'coffered' | 'vault' | 'domes' | 'ribs', color }   lights 'chandeliers' | 'strips' | 'coffers' | 'globes' | 'lanterns'
//   tint 'warm' | 'neutral' | 'cool'
export const STATION_STYLES = /*JSON*/{
  "default": {
    "platform": "island",
    "Lp": 100,
    "Wp": 10,
    "access": "stairs",
    "hall": "columns",
    "col": {
      "shape": "square",
      "w": 0.8,
      "step": 6.0,
      "color": "#d9d4c8",
      "mat": "marble"
    },
    "floor": {
      "colors": [
        "#8d8780",
        "#c9c2b5"
      ],
      "pattern": "stripes"
    },
    "wall": {
      "color": "#e3ddd0",
      "mat": "marble",
      "accent": "#5a7d8c",
      "ornament": "panels"
    },
    "ceil": {
      "shape": "flat",
      "color": "#eeeae2"
    },
    "lights": "strips",
    "tint": "warm"
  },
  "elevated": {
    "platform": "island",
    "Lp": 102,
    "Wp": 10.0,
    "access": "stairs",
    "col": {
      "shape": "round",
      "w": 0.45,
      "step": 9.0,
      "color": "#e8e8e4",
      "mat": "metal"
    },
    "floor": {
      "colors": [
        "#a9abae",
        "#d8d6d2"
      ],
      "pattern": "plain"
    },
    "wall": {
      "color": "#d6c08e",
      "mat": "marble",
      "accent": "#7a2e2a",
      "ornament": "none"
    },
    "ceil": {
      "shape": "vault",
      "color": "#dfe2e4"
    },
    "lights": "strips",
    "tint": "neutral",
    "roof": "A"
  },
  "stations": {
    "Novza": {
      "hall": "vault",
      "col": {
        "shape": "square",
        "w": 0.8,
        "step": 6,
        "color": "#d9d4c8",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#9a9a98",
          "#c98f76",
          "#2b2b2b"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#cdbfa5",
        "mat": "marble",
        "accent": "#5a4430",
        "ornament": "panels",
        "base": "#2b2b2b"
      },
      "ceil": {
        "shape": "vault",
        "color": "#d6d5d0",
        "bands": "#bdbcb6",
        "bandStep": 6
      },
      "lights": "rods",
      "hallH": 8.0,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island"
    },
    "Xalqlar doʻstligi": {
      "hall": "columns",
      "col": {
        "shape": "square",
        "w": 1.0,
        "step": 4.5,
        "color": "#b5b5b3",
        "mat": "marble",
        "capital": "cup",
        "capColor": "#c8c6c0"
      },
      "floor": {
        "colors": [
          "#8a8a8a",
          "#1e1e20"
        ],
        "pattern": "checker"
      },
      "wall": {
        "color": "#a9a9a8",
        "mat": "marble",
        "accent": "#c49a3a",
        "ornament": "medallions",
        "base": "#161615"
      },
      "ceil": {
        "shape": "ribs",
        "color": "#cfc8b4"
      },
      "lights": "strips",
      "hallH": 4.8,
      "access": "stairs",
      "tint": "warm",
      "platform": "island"
    },
    "Mirzo Ulugʻbek": {
      "hall": "columns",
      "col": {
        "shape": "flared",
        "w": 1.1,
        "step": 4.5,
        "color": "#8a3b2a",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#a5a5a2",
          "#3a3a3c"
        ],
        "pattern": "checker"
      },
      "wall": {
        "color": "#e8e3d6",
        "mat": "marble",
        "accent": "#8a3b2a",
        "ornament": "panels",
        "base": "#3a3a3c"
      },
      "ceil": {
        "shape": "ribs",
        "color": "#f2f0ea"
      },
      "lights": "strips",
      "hallH": 4.6,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island"
    },
    "Chilonzor": {
      "hall": "vault",
      "col": {
        "shape": "square",
        "w": 0.8,
        "step": 6,
        "color": "#d9d4c8",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#bdbdbb",
          "#2a2a2a"
        ],
        "pattern": "stripes"
      },
      "wall": {
        "color": "#e8e4da",
        "mat": "marble",
        "accent": "#c9a24a",
        "ornament": "majolica",
        "base": "#1c1816"
      },
      "ceil": {
        "shape": "vault",
        "color": "#f2f1ee"
      },
      "lights": "chandeliers",
      "hallH": 7.8,
      "access": "stairs",
      "tint": "warm",
      "platform": "island"
    },
    "Milliy bogʻ": {
      "hall": "columns",
      "col": {
        "shape": "square",
        "w": 1.1,
        "step": 4.5,
        "color": "#d8c09a",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#2a2a2c",
          "#b0b0ae",
          "#d0d0ce"
        ],
        "pattern": "stripes"
      },
      "wall": {
        "color": "#9a5a4a",
        "mat": "marble",
        "accent": "#e8e6d8",
        "ornament": "panels",
        "base": "#1c1c1c"
      },
      "ceil": {
        "shape": "ribs",
        "color": "#e8e6d8"
      },
      "lights": "strips",
      "hallH": 4.8,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island"
    },
    "G'afur G'ulom": {
      "hall": "columns",
      "col": {
        "shape": "octagon",
        "w": 0.85,
        "step": 6,
        "color": "#1f4f46",
        "mat": "marble",
        "capital": "cup",
        "capColor": "#3f8a78"
      },
      "floor": {
        "colors": [
          "#cdcdc9",
          "#8a6a5a",
          "#3a3a3c"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#bfae8c",
        "mat": "marble",
        "accent": "#2d8a78",
        "ornament": "majolica",
        "base": "#3a3a3c"
      },
      "ceil": {
        "shape": "coffered",
        "color": "#f2f2f0"
      },
      "lights": "globes",
      "hallH": 4.8,
      "access": "escalators",
      "tint": "neutral",
      "platform": "island"
    },
    "Chorsu": {
      "hall": "vault",
      "col": {
        "shape": "square",
        "w": 0.8,
        "step": 6,
        "color": "#d9d4c8",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#c4c4c0",
          "#4a4a4c"
        ],
        "pattern": "checker"
      },
      "wall": {
        "color": "#e8e4da",
        "mat": "marble",
        "accent": "#6a85b0",
        "ornament": "majolica",
        "base": "#8a5a3a"
      },
      "ceil": {
        "shape": "vault",
        "color": "#f2f0ea",
        "bands": "#cdbb92",
        "bandStep": 6,
        "bandMat": "majolica"
      },
      "lights": "strips",
      "hallH": 7.5,
      "access": "escalators",
      "tint": "neutral",
      "platform": "island"
    },
    "Oybek": {
      "hall": "columns",
      "col": {
        "shape": "square",
        "w": 0.9,
        "step": 6,
        "color": "#d9c49b",
        "mat": "marble",
        "band": "#1f2f7a"
      },
      "floor": {
        "colors": [
          "#d8cfb8",
          "#8a8a88",
          "#e6dcc4"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#c2b192",
        "mat": "marble",
        "accent": "#5a7a3a",
        "ornament": "majolica",
        "base": "#1e1e20"
      },
      "ceil": {
        "shape": "vault3",
        "color": "#f6f4ef"
      },
      "lights": "strips",
      "hallH": 6.0,
      "access": "stairs",
      "tint": "warm",
      "platform": "island"
    },
    "Mingoʻrik": {
      "hall": "columns",
      "access": "stairs",
      "hallH": 4.8,
      "col": {
        "shape": "square",
        "w": 0.9,
        "step": 5.0,
        "color": "#d9ad94",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#d9a58b",
          "#bfbcb2"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#8a948a",
        "mat": "marble",
        "accent": "#6b5a4a",
        "ornament": "panels",
        "base": "#4a3a30"
      },
      "ceil": {
        "shape": "ribs",
        "color": "#efe3d6"
      },
      "lights": "rods",
      "tint": "warm"
    },
    "Toshkent": {
      "hall": "columns",
      "col": {
        "shape": "square",
        "w": 1.0,
        "step": 5,
        "color": "#d9a867",
        "mat": "marble",
        "capital": "ceramic",
        "capColor": "#2d5fb0"
      },
      "floor": {
        "colors": [
          "#dcd4b8",
          "#3a4540"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#c9b48c",
        "mat": "marble",
        "accent": "#2f8f78",
        "ornament": "panels",
        "base": "#202022"
      },
      "ceil": {
        "shape": "ribs",
        "color": "#f4f1ea"
      },
      "lights": "strips",
      "hallH": 4.6,
      "access": "stairs",
      "tint": "warm",
      "platform": "island"
    },
    "Beruniy": {
      "hall": "vault",
      "col": {
        "shape": "square",
        "w": 0.8,
        "step": 6,
        "color": "#d9d4c8",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#c9c9c6",
          "#3a3a3c"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#ecebe6",
        "mat": "marble",
        "accent": "#5a5a5c",
        "ornament": "none",
        "base": "#5a5a5c"
      },
      "ceil": {
        "shape": "vault",
        "color": "#f4f4f2",
        "bands": "#dcdcda",
        "bandStep": 1.2,
        "bandW": 0.55
      },
      "lights": "chandeliers",
      "hallH": 7.5,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island",
      "lightStep": 6
    },
    "Shahriston": {
      "hall": "columns2",
      "access": "stairs",
      "hallH": 4.5,
      "col": {
        "shape": "flared",
        "w": 0.8,
        "step": 4.5,
        "color": "#a8685a",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#d5d1c8",
          "#9a9a98"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#e2d6bf",
        "mat": "marble",
        "accent": "#5a3e30",
        "ornament": "panels",
        "base": "#5a3e30"
      },
      "ceil": {
        "shape": "ribs",
        "color": "#f2f0ea"
      },
      "lights": "strips",
      "tint": "neutral"
    },
    "Mashinasozlar": {
      "hall": "pylons",
      "col": {
        "shape": "square",
        "w": 1.0,
        "step": 7,
        "color": "#a85d4b",
        "mat": "marble",
        "pl": 1.6,
        "pd": 1.0
      },
      "floor": {
        "colors": [
          "#d2d0ca",
          "#d2d0ca"
        ],
        "pattern": "plain"
      },
      "wall": {
        "color": "#c8c9c4",
        "mat": "marble",
        "accent": "#a85d4b",
        "ornament": "panels",
        "base": "#3a3a3c"
      },
      "ceil": {
        "shape": "vault3",
        "color": "#f6f5f2"
      },
      "lights": "strips",
      "hallH": 6.5,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island"
    },
    "Tinchlik": {
      "hall": "columns",
      "col": {
        "shape": "square",
        "w": 0.9,
        "step": 6,
        "color": "#cfcfc6",
        "mat": "marble",
        "band": "#b87b5a"
      },
      "floor": {
        "colors": [
          "#cfd0cc",
          "#2e2e30"
        ],
        "pattern": "stripes"
      },
      "wall": {
        "color": "#c9b57a",
        "mat": "marble",
        "accent": "#8a5e3c",
        "ornament": "majolica",
        "base": "#3a3a3c"
      },
      "ceil": {
        "shape": "vault3",
        "color": "#f2f1ec"
      },
      "lights": "strips",
      "hallH": 6.5,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island"
    },
    "Abdulla Qodiriy": {
      "hall": "columns",
      "access": "escalators",
      "hallH": 5.5,
      "col": {
        "shape": "square",
        "w": 1.1,
        "step": 5.0,
        "color": "#d4c6a6",
        "mat": "marble",
        "band": "#5a7a8c"
      },
      "floor": {
        "colors": [
          "#d8cdbd",
          "#c88f78",
          "#4a4a4c"
        ],
        "pattern": "stripes"
      },
      "wall": {
        "color": "#b8b4a4",
        "mat": "marble",
        "accent": "#4a3a30",
        "ornament": "panels",
        "base": "#3a3a3c"
      },
      "ceil": {
        "shape": "vault3",
        "color": "#f4f1ea"
      },
      "lights": "chandeliers",
      "tint": "warm"
    },
    "Minor": {
      "hall": "columns2",
      "access": "stairs",
      "hallH": 4.4,
      "col": {
        "shape": "square",
        "w": 1.0,
        "step": 5.0,
        "color": "#8e3a30",
        "mat": "marble",
        "capital": "brackets"
      },
      "floor": {
        "colors": [
          "#c9c3b8",
          "#a8685a"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#d9cdb5",
        "mat": "marble",
        "accent": "#6a5648",
        "ornament": "panels",
        "base": "#6a5648"
      },
      "ceil": {
        "shape": "ribs",
        "color": "#f4f2ec"
      },
      "lights": "strips",
      "tint": "warm"
    },
    "Bodomzor": {
      "hall": "vault",
      "access": "stairs",
      "hallH": 5.5,
      "col": {
        "shape": "square",
        "w": 0.8,
        "step": 6,
        "color": "#d9d4c8",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#d0d8ea",
          "#4a5262",
          "#dcbcbe"
        ],
        "pattern": "stars"
      },
      "wall": {
        "color": "#e9e6dc",
        "mat": "plaster",
        "accent": "#d8b050",
        "ornament": "majolica",
        "base": "#5a3a30"
      },
      "ceil": {
        "shape": "vault",
        "color": "#eef1f4"
      },
      "lights": "standards",
      "tint": "neutral"
    },
    "Hamid Olimjon": {
      "hall": "vault",
      "col": {
        "shape": "square",
        "w": 0.8,
        "step": 6,
        "color": "#d9d4c8",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#c8c9cb",
          "#c8c9cb"
        ],
        "pattern": "plain"
      },
      "wall": {
        "color": "#cfc2a8",
        "mat": "marble",
        "accent": "#2f9a8a",
        "ornament": "majolica",
        "base": "#4a2a22"
      },
      "ceil": {
        "shape": "vault",
        "color": "#ecece8",
        "bands": "#2f9a8a",
        "bandStep": 6,
        "bandMat": "majolica"
      },
      "lights": "standards",
      "hallH": 7.8,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island"
    },
    "Kosmonavtlar": {
      "hall": "columns",
      "col": {
        "shape": "round",
        "w": 0.85,
        "step": 6,
        "color": "#24423d",
        "mat": "metal"
      },
      "floor": {
        "colors": [
          "#ddd6c0",
          "#2a2a2c",
          "#a8a8a6"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#4a6fb8",
        "mat": "tiles",
        "accent": "#e9f0f7",
        "ornament": "medallions",
        "base": "#1c2a8a"
      },
      "ceil": {
        "shape": "flat",
        "color": "#cfd0cc"
      },
      "lights": "globes",
      "hallH": 4.4,
      "access": "stairs",
      "tint": "cool",
      "platform": "island"
    },
    "Buyuk Ipak Yoʻli": {
      "hall": "vault",
      "col": {
        "shape": "square",
        "w": 0.8,
        "step": 6,
        "color": "#d9d4c8",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#c9a890",
          "#8c8c88"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#d8d2c0",
        "mat": "marble",
        "accent": "#8a2f2a",
        "ornament": "panels",
        "base": "#3a2a2a"
      },
      "ceil": {
        "shape": "vault",
        "color": "#62665f",
        "bands": "#e8e6e0",
        "bandStep": 12
      },
      "lights": "chandeliers",
      "hallH": 7.0,
      "access": "stairs",
      "tint": "warm",
      "platform": "island"
    },
    "Pushkin": {
      "hall": "columns",
      "col": {
        "shape": "square",
        "w": 1.0,
        "step": 5,
        "color": "#9aa9d2",
        "mat": "marble",
        "capital": "candles"
      },
      "floor": {
        "colors": [
          "#a4b2d4",
          "#acb9d8"
        ],
        "pattern": "checker"
      },
      "wall": {
        "color": "#9aa9d2",
        "mat": "marble",
        "accent": "#a8b4d4",
        "ornament": "panels",
        "base": "#2a2a2c"
      },
      "ceil": {
        "shape": "coffered",
        "color": "#e8e8ee"
      },
      "lights": "strips",
      "hallH": 5.0,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island"
    },
    "Amir Temur xiyoboni": {
      "hall": "columns",
      "col": {
        "shape": "square",
        "w": 1.0,
        "step": 4.5,
        "color": "#f1eee6",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#b6b6b3",
          "#2a2a2c"
        ],
        "pattern": "stripes"
      },
      "wall": {
        "color": "#d8b49c",
        "mat": "marble",
        "accent": "#9a6a4a",
        "ornament": "panels",
        "base": "#3a3a3c"
      },
      "ceil": {
        "shape": "flat",
        "color": "#f6f4ee"
      },
      "lights": "strips",
      "hallH": 4.8,
      "access": "stairs",
      "tint": "warm",
      "platform": "island"
    },
    "Yunus Rajabiy": {
      "hall": "columns",
      "access": "escalators",
      "hallH": 8.8,
      "col": {
        "shape": "octagon",
        "w": 1.1,
        "step": 6.0,
        "color": "#9aa59c",
        "mat": "marble",
        "base": "#8a5a2e",
        "capital": "lantern"
      },
      "floor": {
        "colors": [
          "#c8c8c2",
          "#2b2b2d"
        ],
        "pattern": "checker"
      },
      "wall": {
        "color": "#cfd0cd",
        "mat": "marble",
        "accent": "#8a5a2e",
        "ornament": "none",
        "base": "#3a3a3c"
      },
      "ceil": {
        "shape": "vault3",
        "color": "#f2f1ec"
      },
      "lights": "tiered",
      "tint": "warm"
    },
    "Alisher Navoiy": {
      "hall": "pylons",
      "col": {
        "shape": "square",
        "w": 1.2,
        "step": 6,
        "color": "#bdb9b0",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#b3715a",
          "#cfcfca",
          "#3a3a3c"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#b9b5ac",
        "mat": "marble",
        "accent": "#2a7a9a",
        "ornament": "majolica",
        "base": "#4a2a22"
      },
      "ceil": {
        "shape": "domes",
        "color": "#f2efe6"
      },
      "lights": "chandeliers",
      "hallH": 5.5,
      "access": "escalators",
      "tint": "warm",
      "platform": "island"
    },
    "Paxtakor": {
      "hall": "columns",
      "col": {
        "shape": "square",
        "w": 1.0,
        "step": 5,
        "color": "#e6e2da",
        "mat": "marble",
        "capital": "cup",
        "capColor": "#ecebe6"
      },
      "floor": {
        "colors": [
          "#c4c4c0",
          "#2a2a2c"
        ],
        "pattern": "checker"
      },
      "wall": {
        "color": "#d9c49b",
        "mat": "marble",
        "accent": "#1f7a78",
        "ornament": "majolica",
        "base": "#b59a6a"
      },
      "ceil": {
        "shape": "domes",
        "color": "#f4f2ec"
      },
      "lights": "strips",
      "hallH": 5.0,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island"
    },
    "Oʻzbekiston": {
      "hall": "vault",
      "col": {
        "shape": "square",
        "w": 0.8,
        "step": 6,
        "color": "#d9d4c8",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#c2c2bd",
          "#c2c2bd"
        ],
        "pattern": "plain"
      },
      "wall": {
        "color": "#8a8f88",
        "mat": "marble",
        "accent": "#3d5a4d",
        "ornament": "panels",
        "base": "#3d5a4d"
      },
      "ceil": {
        "shape": "vault",
        "color": "#f6f5f2",
        "bands": "#ecebe6",
        "bandStep": 9
      },
      "lights": "none",
      "hallH": 7.5,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island",
      "sconces": "#9a7a48"
    },
    "Olmazor": {
      "hall": "columns",
      "col": {
        "shape": "square",
        "w": 1.0,
        "step": 4.5,
        "color": "#e3cf9d",
        "mat": "marble",
        "capital": "cup",
        "capColor": "#efece4"
      },
      "floor": {
        "colors": [
          "#c5c5c2",
          "#2e2e30"
        ],
        "pattern": "checker"
      },
      "wall": {
        "color": "#e3cf9d",
        "mat": "marble",
        "accent": "#d8b9a3",
        "ornament": "panels",
        "base": "#2f2f31"
      },
      "ceil": {
        "shape": "ribs",
        "color": "#f2f0ea"
      },
      "lights": "strips",
      "hallH": 4.8,
      "access": "stairs",
      "tint": "warm",
      "platform": "island"
    },
    "Do'stlik": {
      "hall": "vault",
      "col": {
        "shape": "square",
        "w": 0.8,
        "step": 6,
        "color": "#d9d4c8",
        "mat": "marble"
      },
      "floor": {
        "colors": [
          "#cfcfcb",
          "#3a3a3c"
        ],
        "pattern": "checker"
      },
      "wall": {
        "color": "#4a4440",
        "mat": "marble",
        "accent": "#6a5a50",
        "ornament": "none",
        "base": "#2a2624"
      },
      "ceil": {
        "shape": "vault",
        "color": "#e9eef0",
        "bands": "#5f8f9a",
        "bandStep": 4,
        "bandW": 1.4,
        "bandMat": "majolica"
      },
      "lights": "strips",
      "hallH": 8.0,
      "access": "stairs",
      "tint": "neutral",
      "platform": "island"
    },
    "Mustaqillik maydoni": {
      "hall": "columns",
      "col": {
        "shape": "round",
        "w": 0.9,
        "step": 5,
        "color": "#f1eee6",
        "mat": "marble",
        "capital": "tulip"
      },
      "floor": {
        "colors": [
          "#c27a62",
          "#bdbdb9",
          "#3a3a3c"
        ],
        "pattern": "checker"
      },
      "wall": {
        "color": "#e1b59f",
        "mat": "marble",
        "accent": "#c9a24a",
        "ornament": "panels",
        "base": "#7a2a26"
      },
      "ceil": {
        "shape": "domes",
        "color": "#f6f4ee"
      },
      "lights": "chandeliers",
      "hallH": 5.5,
      "access": "stairs",
      "tint": "warm",
      "platform": "island"
    },
    "Yunusobod": {
      "hall": "columns2",
      "access": "stairs",
      "hallH": 4.4,
      "col": {
        "shape": "round",
        "w": 0.9,
        "step": 4.8,
        "color": "#f4f2ee",
        "mat": "marble",
        "band": "#c9a06a"
      },
      "floor": {
        "colors": [
          "#c9b8a2",
          "#b9a890"
        ],
        "pattern": "plain"
      },
      "wall": {
        "color": "#d9d2c4",
        "mat": "marble",
        "accent": "#2f3033",
        "ornament": "panels",
        "base": "#2f3033"
      },
      "ceil": {
        "shape": "flat",
        "color": "#1f2226"
      },
      "lights": "coves",
      "tint": "cool"
    },
    "Turkiston": {
      "hall": "columns",
      "access": "stairs",
      "hallH": 5.0,
      "col": {
        "shape": "round",
        "w": 0.9,
        "step": 5.0,
        "color": "#f4f2ee",
        "mat": "marble",
        "band": "#1f2f6a"
      },
      "floor": {
        "colors": [
          "#e3e2de",
          "#9a9a98"
        ],
        "pattern": "border"
      },
      "wall": {
        "color": "#e6dccb",
        "mat": "marble",
        "accent": "#b8862c",
        "ornament": "majolica",
        "base": "#2d2d30"
      },
      "ceil": {
        "shape": "domes",
        "color": "#f6f4ef"
      },
      "lights": "globes",
      "tint": "neutral"
    },
    "Olmos": {
      "floor": {
        "colors": [
          "#8d8f92",
          "#4a4c50"
        ],
        "pattern": "stripes"
      },
      "roof": "A",
      "escEnd": 1,
      "dirs": [
        "Rohat",
        "Tuzel"
      ]
    },
    "Texnopark": {
      "floor": {
        "colors": [
          "#d6d6d4",
          "#c4c4c2"
        ],
        "pattern": "stripes"
      },
      "platform": "side",
      "Wp": 5.0,
      "wall": {
        "color": "#dfe6ea",
        "mat": "glass",
        "accent": "#2f6f9a"
      },
      "ceil": {
        "shape": "flat",
        "color": "#eef0f2"
      }
    },
    "Yashnobod": {
      "floor": {
        "colors": [
          "#8f9195",
          "#bfc2c6"
        ],
        "pattern": "stripes"
      },
      "roof": "A",
      "escEnd": 1,
      "soffit": "#9a2a22",
      "dirs": [
        "Tuzel",
        "Texnopark"
      ]
    },
    "Tuzel": {
      "floor": {
        "colors": [
          "#8d8f92",
          "#4a4c50"
        ],
        "pattern": "stripes"
      },
      "roof": "A",
      "escEnd": -1,
      "wall": {
        "color": "#e7e8e6",
        "mat": "plaster",
        "accent": "#8e98a2"
      },
      "dirs": [
        "Olmos",
        "Yashnobod"
      ]
    },
    "Rohat": {
      "floor": {
        "colors": [
          "#8d8f92",
          "#4a4c50"
        ],
        "pattern": "stripes"
      },
      "roof": "A",
      "escEnd": 1,
      "dirs": [
        "Yangiobod",
        "Olmos"
      ]
    },
    "Yangiobod": {
      "floor": {
        "colors": [
          "#c8cacc",
          "#c8cacc"
        ],
        "pattern": "plain"
      },
      "roof": "A",
      "wall": {
        "color": "#e6e8ea",
        "mat": "plaster",
        "accent": "#8e98a2"
      },
      "soffit": "#cbc7bd",
      "dirs": [
        "Qo‘yliq",
        "Rohat"
      ],
      "soffitMat": "perf"
    },
    "Qo‘yliq": {
      "floor": {
        "colors": [
          "#8d8f92",
          "#4a4c50"
        ],
        "pattern": "stripes"
      },
      "roof": "A",
      "ceil": {
        "shape": "vault",
        "color": "#2a3f7a"
      },
      "dirs": [
        "Matonat",
        "Yangiobod"
      ]
    },
    "Matonat": {
      "floor": {
        "colors": [
          "#d8d8d8",
          "#d8d8d8"
        ],
        "pattern": "plain"
      },
      "roof": "B",
      "wall": {
        "color": "#d2d3d1",
        "mat": "plaster",
        "accent": "#2f3033"
      },
      "ceil": {
        "shape": "vault",
        "color": "#3a3028"
      },
      "dirs": [
        "Qiyot",
        "Qo‘yliq"
      ]
    },
    "Qiyot": {
      "floor": {
        "colors": [
          "#8d8f92",
          "#4a4c50"
        ],
        "pattern": "stripes"
      },
      "roof": "B",
      "wall": {
        "color": "#d2d3d1",
        "mat": "plaster",
        "accent": "#8e9094"
      },
      "dirs": [
        "Tolarik",
        "Matonat"
      ]
    },
    "Choshtepa": {
      "roof": "A",
      "escEnd": 1,
      "wall": {
        "color": "#8e9094",
        "mat": "plaster",
        "accent": "#d2d3d1"
      },
      "dirs": [
        "Olmazor",
        "O‘zgarish"
      ]
    },
    "O‘zgarish": {
      "roof": "A",
      "escEnd": 1,
      "wall": {
        "color": "#d9c49b",
        "mat": "marble",
        "accent": "#d9b04a"
      },
      "floor": {
        "colors": [
          "#a09890",
          "#4a4a48"
        ],
        "pattern": "checker"
      },
      "soffit": "#cbc7bd",
      "dirs": [
        "Choshtepa",
        "Sergeli"
      ],
      "soffitMat": "perf"
    },
    "Yangihayot": {
      "roof": "A",
      "escEnd": 1,
      "wall": {
        "color": "#8e9094",
        "mat": "plaster",
        "accent": "#d2d3d1"
      },
      "dirs": [
        "Sergeli",
        "Chinor"
      ]
    },
    "Chinor": {
      "roof": "A",
      "escEnd": -1,
      "wall": {
        "color": "#8e9094",
        "mat": "plaster",
        "accent": "#d2d3d1"
      },
      "ceil": {
        "shape": "vault",
        "color": "#f2f2f0"
      },
      "floor": {
        "colors": [
          "#2a2c30",
          "#4a4c50"
        ],
        "pattern": "plain"
      },
      "dirs": [
        "Yangihayot",
        ""
      ]
    },
    "Tolarik": {
      "floor": {
        "colors": [
          "#cfcfcf",
          "#cfcfcf"
        ],
        "pattern": "plain"
      },
      "roof": "B",
      "wall": {
        "color": "#d2d3d1",
        "mat": "plaster",
        "accent": "#2f3033"
      },
      "ceil": {
        "shape": "vault",
        "color": "#b8bcc2"
      },
      "roofUnder": "#b8bcc2",
      "dirs": [
        "Xonobod",
        "Qiyot"
      ]
    },
    "Xonobod": {
      "floor": {
        "colors": [
          "#8d8f92",
          "#4a4c50"
        ],
        "pattern": "stripes"
      },
      "roof": "B",
      "wall": {
        "color": "#d2d3d1",
        "mat": "plaster",
        "accent": "#6e2a2a"
      },
      "dirs": [
        "Quruvchilar",
        "Tolarik"
      ]
    },
    "Quruvchilar": {
      "floor": {
        "colors": [
          "#8d8f92",
          "#4a4c50"
        ],
        "pattern": "stripes"
      },
      "roof": "B",
      "wall": {
        "color": "#d2d3d1",
        "mat": "plaster",
        "accent": "#2f3033"
      },
      "dirs": [
        "Turon",
        "Xonobod"
      ]
    },
    "Qipchok": {
      "floor": {
        "colors": [
          "#d0d2d4",
          "#9a9c9e"
        ],
        "pattern": "stripes"
      },
      "roof": "B",
      "wall": {
        "color": "#2f3033",
        "mat": "plaster",
        "accent": "#e6e8ea"
      },
      "dirs": [
        "",
        "Turon"
      ]
    },
    "Turon": {
      "floor": {
        "colors": [
          "#5a6a78",
          "#5a6a78"
        ],
        "pattern": "plain"
      },
      "roof": "B",
      "wall": {
        "color": "#d2d3d1",
        "mat": "plaster",
        "accent": "#2f3033"
      },
      "ceil": {
        "shape": "vault",
        "color": "#2a3038"
      },
      "dirs": [
        "Qipchok",
        "Quruvchilar"
      ]
    },
    "Sergeli": {
      "roof": "A",
      "escEnd": 1,
      "wall": {
        "color": "#8e9094",
        "mat": "plaster",
        "accent": "#d2d3d1"
      },
      "dirs": [
        "O‘zgarish",
        "Yangihayot"
      ]
    }
  }
}/*END*/;

export function stationStyle(name, kind) {
  const S = STATION_STYLES, base = kind === 'e' ? { ...S.default, ...S.elevated } : S.default, own = S.stations[name] || {};
  const merge = (k) => (own[k] && typeof own[k] === 'object' && !Array.isArray(own[k]) ? { ...base[k], ...own[k] } : own[k] ?? base[k]);
  const out = {}; for (const k of new Set([...Object.keys(base), ...Object.keys(own)])) out[k] = merge(k);
  return out;
}
