// Landmark models of the city: the named places of world/meta.json "landmarks" whose map building carries spec.landmark = <key>
// (tilebuild.js; server/worldgen/s8buildings.go writes the key). Each landmark is one generator with use.landmark = its key:
// pickGenerator (grid.js) asks it first for that record and never offers it to any other building, so no other building changes.
// Reference notes: design/research/landmarks/NOTES.md (private).
//
// How a landmark is made (same rules as every family):
//   - the part a player walks into is grid pieces on the 1.5 m grid (walls, glass, doors, floors, furniture from room programmes):
//     at least an enterable, furnished ground floor inside the record's mask;
//   - the signature elements (sun-screens, colonnades, domes, bowls, upper storeys nobody reaches) are custom geometry drawn by
//     bp.draw, registered as a kit part 'lm_<key>' with player: false (viewer, glTF export), with their own collision
//     (bp.towerPhysics in the blueprint frame, the hook the TV tower uses) where a player can touch them;
//   - shapes follow the real outline (the map polygon, public data, below), inset so that everything stays inside the mask.
// A record whose grid size differs from the one recorded here (another map) is declined: the generic families draw it.
import { def } from './index.js';
import { M, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { Earcut } from '../../vendor/earcut.js';
import { CELL, defStyle, defGenerator, newBlueprint, perimeter } from './grid.js';
import { defProgram } from './furnish.js';

defMaterial('lm_glass', { color: [0.06, 0.09, 0.11], rough: 0.08, metal: 0.9 });                 // dark curtain glass behind screens and colonnades

// ------------------------------------------------------------------------------------------------------------------------------
// Map records: tile, record (x, z tile-local m, a rad, grid nx x nz) and the outline in world metres (world/meta.json landmarks)
// ------------------------------------------------------------------------------------------------------------------------------
export const LM_DATA = {
  forums: { tile: [0, 0], rec: { x: 240.8, z: 177.9, a: -2.493, nx: 76, nz: 58 }, poly: [169.2, 178.0, 259.6, 246.5, 312.3, 177.9, 222.0, 109.4] },
  navoi: { tile: [-3, 0], rec: { x: 84.4, z: 213.5, a: 0.296, nx: 70, nz: 31 }, poly: [-738.7, 212.9, -730.2, 215.5, -732.5, 222.9, -655.4, 246.3, -654.8, 244.2, -641.5, 248.3, -639.6, 242.2, -637.4, 242.8, -629.0, 215.4, -631.2, 214.7, -629.2, 208.4, -642.5, 204.4, -641.8, 202.1, -718.8, 178.6, -721.1, 186.2, -729.6, 183.6] },
  senate: { tile: [-3, 1], rec: { x: 142.6, z: 156.8, a: -2.842, nx: 110, nz: 72 }, poly: [-696.6, 363.7, -630.8, 384.2, -634.9, 397.9, -657.3, 391.0, -665.3, 416.6, -680.3, 411.9, -684.6, 425.0, -669.5, 429.9, -677.0, 453.7, -580.2, 483.6, -573.8, 463.1, -569.6, 464.4, -568.6, 461.3, -555.3, 465.5, -549.9, 448.3, -563.2, 444.2, -562.4, 441.5, -566.4, 440.3, -560.4, 421.0, -627.4, 400.3, -623.0, 386.6, -556.9, 407.1, -552.3, 392.3, -614.5, 373.0, -610.6, 360.7, -624.7, 356.2, -628.7, 368.5, -692.0, 348.9] },
  dustlik: { tile: [-13, 1], rec: { x: 121.9, z: 21.5, a: 1.647, nx: 107, nz: 91 }, poly: [-3279.9, 351.8, -3269.8, 352.6, -3269.3, 345.8, -3261.2, 346.4, -3261.7, 353.3, -3224.7, 356.1, -3224.3, 350.2, -3199.4, 352.1, -3199.8, 358.1, -3162.6, 360.9, -3162.1, 354.2, -3152.7, 354.9, -3153.2, 361.2, -3144.3, 361.8, -3139.5, 298.1, -3151.3, 297.2, -3148.7, 263.8, -3140.3, 264.5, -3135.5, 202.7, -3267.4, 192.8, -3272.1, 253.6, -3261.6, 254.4, -3264.2, 288.4, -3275.0, 287.6] },
  circus: { tile: [-12, -6], rec: { x: 4, z: 34, a: -1.513, nx: 95, nz: 61 }, poly: [-3112.2, -1528.2, -3082.3, -1526.6, -3083.1, -1498.7, -3091.6, -1495.2, -3100.0, -1487.9, -3105.6, -1478.5, -3108.1, -1467.7, -3107.0, -1456.7, -3102.5, -1446.6, -3095.1, -1438.4, -3085.4, -1432.9, -3074.5, -1430.7, -3062.5, -1432.2, -3051.7, -1437.7, -3043.5, -1446.5, -3038.7, -1457.5, -3038.0, -1469.5, -3041.4, -1481.0, -3048.5, -1490.8, -3058.2, -1497.3, -3057.4, -1525.3, -3021.0, -1523.4, -3018.5, -1570.7, -3030.5, -1571.4, -3032.0, -1537.2, -3098.2, -1540.8, -3097.0, -1561.3, -3039.6, -1558.0, -3038.8, -1572.0, -3109.4, -1576.1] },
  humo: { tile: [-10, 1], rec: { x: 234.7, z: 98.4, a: 2.094, nx: 132, nz: 79 }, poly: [-2399.6, 396.9, -2399.6, 406.6, -2392.1, 425.3, -2384.6, 433.5, -2368.0, 443.4, -2359.0, 445.7, -2347.6, 444.7, -2336.2, 441.3, -2309.6, 421.5, -2281.9, 391.6, -2270.2, 375.7, -2249.1, 340.9, -2244.9, 322.6, -2247.2, 305.6, -2253.4, 291.1, -2262.4, 279.3, -2273.4, 270.2, -2286.2, 263.9, -2300.6, 260.6, -2314.4, 260.6, -2328.0, 264.4, -2338.5, 270.5, -2349.9, 281.5, -2359.9, 295.7, -2377.6, 327.6, -2391.6, 364.8] },
  bunyodkor: { tile: [-22, 13], rec: { x: 21.9, z: 143.1, a: 1.608, nx: 144, nz: 120 }, poly: [-5700.2, 3469.5, -5697.8, 3508.6, -5694.0, 3528.9, -5689.6, 3540.8, -5683.9, 3551.4, -5677.6, 3558.7, -5670.2, 3564.6, -5652.7, 3573.7, -5641.7, 3576.5, -5615.5, 3579.1, -5600.2, 3579.3, -5572.4, 3574.8, -5551.3, 3566.4, -5543.1, 3560.2, -5535.6, 3552.4, -5530.2, 3542.5, -5524.1, 3518.3, -5520.6, 3489.8, -5519.9, 3471.3, -5523.2, 3430.2, -5525.9, 3416.0, -5533.8, 3395.7, -5545.0, 3381.9, -5559.4, 3373.0, -5576.9, 3366.7, -5587.7, 3364.9, -5619.1, 3363.0, -5651.8, 3369.8, -5670.5, 3378.4, -5681.8, 3387.8, -5690.4, 3401.4, -5696.7, 3427.3] },
  timurid_museum: { tile: [-1, -2], rec: { x: 196.2, z: 232.4, a: -0.775, nx: 49, nz: 49 }, poly: [-96.4, -276.2, -93.1, -264.2, -85.9, -254, -75.6, -246.8, -63.6, -243.4, -51, -244.2, -39.5, -249.1, -30.8, -257, -25, -267.2, -22.8, -278.7, -24.3, -290.3, -29.4, -300.9, -37.6, -309.3, -48.1, -314.7, -59.8, -316.5, -71.4, -314.6, -81.9, -309.1, -90.5, -300.1, -95.5, -288.7] },
  nest_one: { tile: [-10, -1], rec: { x: 239.6, z: 154.4, a: 0.078, nx: 123, nz: 41 }, poly: [-2414.6, -78.4, -2353, -73.6, -2291.9, -68.8, -2255.8, -65.9, -2231.1, -64, -2230.5, -71.4, -2229.7, -81.9, -2227.6, -107.7, -2226.9, -117.3, -2226.3, -124.8, -2287, -129.5, -2348.2, -134.3, -2389.7, -137.6, -2409.7, -139.2, -2410.6, -127.9, -2413, -98.1] },
  // the Hilton tower (w663102409) is drawn inside its podium (w791039194), which carries the key from the next world build
  hilton: { tile: [-10, -2], id: 'w791039194', rec: { x: 0.2, z: 194.6, a: 0.085, nx: 78, nz: 33 }, poly: [-2620, -299.7, -2619.2, -298.4, -2617.7, -297.5, -2506.6, -288.4, -2504.7, -288.8, -2503.5, -290.3, -2499.8, -333.4, -2500.7, -335.6, -2502.7, -336.6, -2612, -346.7, -2614.5, -346.1, -2616.1, -344.2],
    tower: [-2582.4, -308.6, -2581.3, -305.8, -2578.5, -303.6, -2542.3, -300.1, -2539.2, -301.6, -2537.5, -304.3, -2535.3, -325, -2535.9, -328, -2538.7, -330.5, -2576.5, -333.8, -2579.3, -331.6, -2580.7, -327.8] },
  city_mall: { tile: [-9, -3], rec: { x: 25.7, z: 200.3, a: 1.67, nx: 180, nz: 103 }, poly: [-2368.4, -441.3, -2214.9, -427.6, -2209.9, -475.5, -2210.1, -534, -2205.6, -583.4, -2193.5, -641.4, -2190.8, -672, -2246.6, -675.7, -2245.9, -688.4, -2281.5, -691.5, -2312.4, -698.7, -2340.4, -709.2] },
  station: { tile: [2,8], rec: { x: 72.1, z: 138.8, a: 2.436, nx: 246, nz: 46 }, poly: [449.1, 2312.8, 451.7, 2315.7, 457.1, 2321.9, 485.2, 2298.5, 491.7, 2306.4, 493.6, 2309.4, 550.8, 2260.6, 746.9, 2093.4, 746, 2092.4, 739.4, 2084.7, 716.1, 2104.6, 703.5, 2115.3, 702.3, 2116.3, 698.4, 2119.6, 689.1, 2108.8, 684.1, 2113, 677.9, 2118.3, 650.2, 2141.9, 641.3, 2149.5, 635.4, 2142.6, 617.3, 2121.6, 606.2, 2131.1, 604.8, 2129.5, 585.6, 2145.9, 584.3, 2144.4, 579.6, 2148.5, 578, 2146.6, 568.7, 2154.6, 566.3, 2156.5, 567.7, 2158.1, 562.1, 2162.9, 563.7, 2164.8, 544.8, 2180, 546.4, 2181.7, 544.7, 2183.2, 538.1, 2188.8, 540, 2191.1, 536.6, 2194, 558.7, 2219.5, 533.9, 2240.5, 511.8, 2259.2] },
  south_station: { tile: [-18,22], rec: { x: 135.3, z: 100.3, a: 2.594, nx: 78, nz: 13 }, poly: [-4527.7, 5754.3, -4517.7, 5770.5, -4470.2, 5742.4, -4418.3, 5709.4, -4423.6, 5701.5, -4428.6, 5693.8, -4479.2, 5724.7] },
  tsum: { tile: [-4,1], rec: { x: 144.7, z: 64.3, a: -1.249, nx: 66, nz: 37 }, poly: [-921.1, 357.9, -906.9, 362.6, -896.7, 332.1, -872.6, 340, -883, 371.4, -868.7, 376.1, -837.3, 282, -890, 264.7] },
  chimes: { tile: [0,0], rec: { x: 12.5, z: 172.7, a: 0.167, nx: 14, nz: 13 }, poly: [1, 180.8, 6.3, 181.7, 7.5, 174.5, 22.7, 177.1, 24.8, 164.7, 4.1, 161.2, 3.2, 166.9, 2.6, 166.8, 1.8, 171.1, 2.6, 171.2] },
  romanov: { tile: [-3,-2], rec: { x: 3, z: 160.4, a: 0.374, nx: 27, nz: 17 }, poly: [-786.2, -351, -772, -345.5, -772.4, -344.6, -770.7, -343.9, -771.9, -340.9, -770.1, -340.2, -768.4, -339.6, -767.2, -342.6, -765.4, -341.9, -764.9, -343, -749.6, -337.1, -743.7, -352.1, -743, -351.9, -741.5, -355.8, -745.2, -357.3, -745.5, -356.5, -749.9, -358.2, -751.4, -354.3, -758.8, -357.1, -759.9, -360, -763.5, -361.3, -766.1, -359.9, -773.2, -362.7, -771.6, -366.8, -775.8, -368.5, -775.5, -369.2, -779.4, -370.7, -781, -366.6, -780.2, -366.3] },
  independence: { tile: [-4,-3], rec: { x: 134.1, z: 252.7, a: 1.926, nx: 99, nz: 9 }, poly: [-921.7, -448.2, -919.1, -447.2, -915.6, -456.6, -888.4, -503.9, -887.3, -506, -883.7, -513.6, -882.8, -516.1, -881, -521.2, -880.5, -523.5, -871.3, -575.9, -867.7, -585.9, -870.2, -586.8, -873.9, -577, -883.1, -524.2, -883.6, -521.8, -885.3, -517.1, -886.2, -514.6, -889.8, -507.3, -890.8, -505.2, -918.3, -457.4] },
  mega_planet: { tile: [3,-25], rec: { x: 181.5, z: 197.4, a: 0.24, nx: 52, nz: 41 }, poly: [904.3, -6181.8, 912.5, -6179.8, 918.2, -6178.4, 979.8, -6163.3, 986.5, -6190.2, 994.7, -6223.3, 919.2, -6241.8] },
  next_mall: { tile: [-10,5], rec: { x: 0, z: 218.5, a: -1.862, nx: 130, nz: 63 }, poly: [-2597.9, 1536.7, -2592.8, 1553.7, -2529.4, 1535.1, -2521.4, 1563.5, -2515.7, 1561.9, -2509.3, 1584.8, -2494.6, 1580.7, -2501, 1557.7, -2504.3, 1558.6, -2513.1, 1527, -2503, 1524, -2523.3, 1457.4, -2543.3, 1391.6, -2557.9, 1396, -2572.5, 1400.4, -2569.1, 1411.5, -2563, 1409.7, -2548.6, 1457, -2554.2, 1458.7, -2551.7, 1466.9, -2548.7, 1476.8, -2543.1, 1475.1, -2529.9, 1518.8, -2532.9, 1519.7, -2533.5, 1517.8] },
  compass: { tile: [15,31], rec: { x: 257.3, z: 37.5, a: 2.716, nx: 101, nz: 80 }, poly: [4003.6, 7950.4, 4028.5, 7998.6, 4052.4, 8053.2, 4131, 8023.8, 4134.9, 8021.3, 4138.7, 8018.7, 4142.1, 8016, 4145.3, 8013.2, 4148.6, 8009.9, 4151.5, 8006.5, 4154.4, 8002.8, 4157, 7998.9, 4159.4, 7994.8, 4161.6, 7990.5, 4163.5, 7986.1, 4165.1, 7981.5, 4166.6, 7976.2, 4167.6, 7970.7, 4168.1, 7965.3, 4168.4, 7959.8, 4168, 7954.2, 4167.3, 7948.5, 4166.1, 7943.1, 4164.5, 7937.9, 4140.7, 7888.3] },
  airport: { tile: [-5,21], id: 'r12489357', rec: { x: 217.8, z: 32.7, a: -0.619, nx: 178, nz: 170 }, poly: [-1201.2, 5363.8, -1186, 5386.5, -1179.3, 5382.2, -1168.2, 5398.7, -1177.7, 5405, -1169.4, 5417.5, -1168.4, 5418.9, -1166.2, 5422.3, -1186.7, 5435.8, -1158.2, 5478.5, -1148.1, 5494.9, -1127.9, 5525.9, -1126.4, 5528.2, -1109.5, 5554.1, -1117.2, 5558.9, -1115.2, 5561.9, -1097.3, 5588.9, -1088.5, 5583.2, -1084.8, 5580.8, -1081.3, 5578.5, -1072.4, 5572.7, -1090.6, 5545.2, -1092.2, 5542.7, -1098.6, 5547.1, -1121.6, 5511.9, -1104, 5500.7, -1099.8, 5506.9, -965.9, 5419.1, -970, 5412.9, -936.2, 5388.8, -930.8, 5395.9, -937.8, 5401.9, -935.3, 5404.8, -918, 5424.5, -911.8, 5419, -905.2, 5413.4, -899.1, 5408.1, -916.5, 5388.3, -918.9, 5385.6, -923.9, 5390, -957.4, 5344.5, -960, 5340.7, -963.2, 5335.7, -974.6, 5318.7, -970.2, 5315.8, -981.8, 5298.3, -979.4, 5296.8, -983.1, 5291.2, -990.6, 5279.6, -1019.4, 5298.2, -1027, 5302.9, -1017.7, 5317.2, -1027.9, 5323.7, -1031.7, 5326.1, -1022.3, 5340.8, -1025.7, 5343, -1014.9, 5359.6, -1017.7, 5361.5, -1044.1, 5379.4, -1063.7, 5350, -1064.3, 5349.1, -1073, 5336.1, -1084.7, 5343.8, -1094.8, 5328.4, -1082.9, 5320.8, -1091.6, 5307.6, -1097.8, 5298.1, -1106.9, 5303.9, -1111.6, 5296.7, -1113.9, 5293.1, -1117.6, 5295.4, -1116.2, 5297.5, -1115.2, 5299, -1110.6, 5306.2, -1132.1, 5319.9, -1136.7, 5312.7, -1137.9, 5311, -1139.2, 5308.9, -1142.8, 5311.2, -1141.5, 5313.3, -1140.4, 5315, -1135.8, 5322.2, -1142.4, 5326.4, -1156.5, 5335.4, -1161.1, 5328.2, -1162.2, 5326.5, -1163.5, 5324.4, -1167.2, 5326.7, -1165.8, 5328.8, -1164.7, 5330.5, -1160.1, 5337.7] },
  // the stadium bowl (relation r9094093): outer ring; `inner` its inner ring without the two passages (south gate, west tunnel)
  pakhtakor: { tile: [-7, -2], rec: { x: 168.8, z: 31.4, a: 1.654, nx: 169, nz: 128 }, poly: [-1721.1, -464, -1716.3, -464.2, -1716, -446.3, -1712.9, -431.2, -1709.6, -416, -1702.6, -401.3, -1694.7, -388.8, -1684.3, -375.8, -1674.4, -368.7, -1663, -362, -1652.7, -357.8, -1638.2, -354.8, -1623.8, -353.8, -1611.8, -355.4, -1599.3, -358.7, -1584.6, -365.8, -1571.4, -375.8, -1561, -387.6, -1552.3, -399.1, -1545.1, -410.1, -1537.8, -425.6, -1532.8, -440, -1529.7, -454.7, -1527.5, -469.7, -1526.6, -484.1, -1526.6, -500.7, -1528.4, -515, -1531.8, -530, -1535.8, -544.7, -1542.1, -559.8, -1550.7, -572.8, -1559.4, -583.3, -1571.5, -593.5, -1583.4, -599.8, -1600.4, -605.7, -1613.4, -606.4, -1630.3, -605.5, -1643.7, -602.7, -1658.2, -596.3, -1669.4, -587.4, -1681.5, -574.1, -1690.3, -563.6, -1698.1, -551.8, -1704.9, -534.9, -1711.3, -511.1, -1717.2, -511.6],
    inner: [-1680.6, -487.5, -1678.6, -504, -1673.5, -525.4, -1662.7, -545.8, -1647.6, -562.1, -1631.9, -569.8, -1616.4, -571.1, -1599.8, -567.3, -1585.2, -558.1, -1574.9, -543.3, -1567.6, -525.8, -1563.4, -502.4, -1563.5, -475.8, -1566.1, -453.2, -1574.6, -425.9, -1586.9, -405.8, -1601.4, -393.2, -1621.1, -388.5, -1632.1, -389.5, -1648.3, -395.9, -1662.5, -408.7, -1671.3, -423.4, -1677.2, -442, -1679.9, -460.3, -1681.1, -481.1] },
  // the castle of Magic City (w1156064841, "Magic Castle")
  magic_city: { tile: [-12, 3], rec: { x: 42.2, z: 114.0, a: 1.269, nx: 48, nz: 19 }, poly: [-3046.4, 857.1, -3045.4, 867.2, -3043.2, 874.8, -3046, 876.3, -3042.8, 886.7, -3039.8, 896.8, -3037, 896.5, -3035.2, 901.7, -3030.4, 911.6, -3024.9, 917.8, -3008.1, 905, -3011.7, 900.7, -3014.4, 895.7, -3017.1, 889.4, -3013.7, 888.3, -3016.8, 877.8, -3019.9, 867.2, -3023.3, 868.7, -3024.3, 864.9, -3025.5, 859.1, -3025.3, 850.6, -3046, 849.7] },
  hotel_uz: { tile: [1, -1], rec: { x: -1.1, z: 233.1, a: 1.485, nx: 60, nz: 25 }, poly: [233.2, -60.5, 248.5, -24.1, 248.7, -16.4, 239.9, 17.1, 258.2, 21.8, 268, -14, 273.6, -14.3, 272.5, -33.1, 264.1, -32.6, 248.8, -67.5] },
};

// ------------------------------------------------------------------------------------------------------------------------------
// Geometry helpers (blueprint frame: x along i, z along j, metres; y up from the record's pad)
// ------------------------------------------------------------------------------------------------------------------------------
// world outline -> blueprint frame (same transform as fam_tvtower.js towerToRecord, inverted)
export function toBp(D) {
  const { rec, tile, poly } = D, c = Math.cos(rec.a), s = Math.sin(rec.a), out = [];
  for (let i = 0; i < poly.length; i += 2) { const dx = poly[i] - tile[0] * 256 - rec.x, dz = poly[i + 1] - tile[1] * 256 - rec.z; out.push([c * dx + s * dz + rec.nx * CELL / 2, -s * dx + c * dz + rec.nz * CELL / 2]); }
  return out;
}
const area2 = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a; };
export function inPoly(x, z, P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < xi + (z - zi) * (xj - xi) / (zj - zi)) c = !c; } return c; }
// every edge moved inward by d (mitred corners); vertex i of the result belongs to vertex i of P
export function inset(P, d) {
  const n = P.length, sg = area2(P) > 0 ? 1 : -1, out = [];
  const nrm = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); return [-dz / L * sg, dx / L * sg]; };   // inward normal
  for (let i = 0; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n], n1 = nrm(a, b), n2 = nrm(b, c);
    const m = [n1[0] + n2[0], n1[1] + n2[1]], k = d / Math.max(0.25, (m[0] * n1[0] + m[1] * n1[1]));
    out.push([b[0] + m[0] * k, b[1] + m[1] * k]);
  }
  return out;
}
// edges with their outward normal: { a, b, L, u: unit along, n: unit outward }
export function facets(P) {
  const sg = area2(P) > 0 ? 1 : -1;
  return P.map((a, i) => { const b = P[(i + 1) % P.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); return { a, b, L, u: [dx / L, dz / L], n: [dz / L * sg, -dx / L * sg] }; });
}
// facet frame: local x along the edge from a, y up, local z outward
export const facetM = (f, y = 0) => [f.u[0], 0, f.n[0], f.a[0], 0, 1, 0, y, f.u[1], 0, f.n[1], f.a[1]];
// a wall quad on segment A-B from y0 to y1 facing n (outward unit [x, z])
export function wallQuad(g, mat, A, B, y0, y1, n, o = {}) {
  const cr = -(B[1] - A[1]) * n[0] + (B[0] - A[0]) * n[1] > 0;          // quad (A, B) faces (-dz, dx): flip when that is not n
  const [P, Q] = cr ? [A, B] : [B, A], L = Math.hypot(B[0] - A[0], B[1] - A[1]), u0 = o.u0 || 0;
  g.quad(mat, [P[0], y0, P[1]], [Q[0], y0, Q[1]], [Q[0], y1, Q[1]], [P[0], y1, P[1]], { color: o.color, uv: [[u0, y0], [u0 + L, y0], [u0 + L, y1], [u0, y1]] });
}
// side walls of an outline (outward) and its flat caps (earcut, any simple outline)
export function extrude(g, mat, P, y0, y1, o = {}) { facets(P).forEach((f, i) => { if (!(o.skip && o.skip(f, i))) wallQuad(g, mat, f.a, f.b, y0, y1, f.n, o); }); }
export function cap(g, mat, P, y, up, o = {}) {
  const flat = []; for (const p of P) flat.push(p[0], p[1]); const t = Earcut.triangulate(flat, null, 2), col = o.color || [1, 1, 1];
  for (let k = 0; k < t.length; k += 3) {
    const A = P[t[k]], B = P[t[k + 1]], C = P[t[k + 2]], cr = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    const q = (cr < 0) === up ? [A, B, C] : [A, C, B];                  // +y normal: (B-A) x (C-A) has y = -cr
    g.tri(mat, [q[0][0], y, q[0][1]], [q[1][0], y, q[1][1]], [q[2][0], y, q[2][1]], { color: col, uv: q.map((p) => [p[0], p[1]]) });
  }
}
// collision in the blueprint frame, in the game's format (tilebuild.js towerPhysics): floors [cx, cz, ux, uz, hx, hz, y],
// ramps [cx, cz, ux, uz, hx, hz, ymid, gx, gz], segs [x0, z0, x1, z1, y0, y1, kind] (0 solid, 2 glass, 6 railing / low wall)
export class Phys {
  constructor() { this.floors = []; this.ramps = []; this.segs = []; }
  seg(a, b, y0, y1, kind = 0) { this.segs.push(r3(a[0]), r3(a[1]), r3(b[0]), r3(b[1]), r3(y0), r3(y1), kind); return this; }
  ring(P, y0, y1, kind = 0) { for (let i = 0; i < P.length; i++) this.seg(P[i], P[(i + 1) % P.length], y0, y1, kind); return this; }
  // a column / pier: square outline of half size h at (x, z), turned to the unit axis u
  post(x, z, h, y0, y1, u = [1, 0], hw = h) { const v = [-u[1], u[0]]; const c = (a, b) => [x + u[0] * a + v[0] * b, z + u[1] * a + v[1] * b]; return this.ring([c(-h, -hw), c(h, -hw), c(h, hw), c(-h, hw)], y0, y1); }
  floor(cx, cz, u, hx, hz, y) { this.floors.push(r3(cx), r3(cz), r3(u[0]), r3(u[1]), r3(hx), r3(hz), r3(y)); return this; }
}
const r3 = (v) => Math.round(v * 1000) / 1000;

// ------------------------------------------------------------------------------------------------------------------------------
// Grid helpers: the enterable part
// ------------------------------------------------------------------------------------------------------------------------------
// cells of the record whose four corners lie inside outline P (and inside the mask)
export function cellsIn(spec, P) {
  const { nx, nz, mask } = spec, m = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (mask[i + j * nx] && inPoly(i * CELL, j * CELL, P) && inPoly((i + 1) * CELL, j * CELL, P) && inPoly(i * CELL, (j + 1) * CELL, P) && inPoly((i + 1) * CELL, (j + 1) * CELL, P)) m[i + j * nx] = 1;
  return keepLargest(m, nx, nz);
}
export function keepLargest(m, nx, nz) {             // the largest 4-connected part of a cell mask (no islands to get lost in)
  const id = new Int32Array(nx * nz).fill(-1); let best = -1, bestN = 0, n = 0;
  for (let s = 0; s < nx * nz; s++) { if (!m[s] || id[s] >= 0) continue; const q = [s]; id[s] = n; let c = 0;
    while (q.length) { const p = q.pop(), i = p % nx, j = (p - i) / nx; c++; for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const t = a + b * nx; if (m[t] && id[t] < 0) { id[t] = n; q.push(t); } } }
    if (c > bestN) { bestN = c; best = n; } n++; }
  const out = new Uint8Array(nx * nz); for (let s = 0; s < nx * nz; s++) out[s] = id[s] === best && best >= 0 ? 1 : 0; return out;
}
// one-storey (or taller) enterable hall on cell mask fm: perimeter of `piece`, doors from o.doors (points [x, z] in metres: the
// outside wall nearest to each point becomes o.door), partitions o.cuts ([axis, index, door every n cells]) and room programmes
// (largest room o.main, the rest by size)
export function hall(spec, fm, o) {
  const { nx, nz } = spec, h = o.h || 4.5, bp = newBlueprint(nx, nz, o.style, 1, h);
  bp.seed = spec.seed; bp.basementTried = true; bp.roof = { type: o.roof || 'none' }; bp.base = o.base ?? 0.15; bp.stairStyle = 2;
  const L = bp.levels[0]; L.floor.set(fm);
  const walls = perimeter(L, nx, nz, fm, (i, j, axis, face, side) => (typeof o.piece === 'function' ? o.piece(i, j, axis, face, side) : o.piece || 'win_tall'));
  const at = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && fm[i + j * nx];
  for (const [ax, k, every] of o.cuts || []) {           // a straight partition across the plan (axis 1: the line x = k cells)
    let run = [];
    const flush = () => { if (run.length > 1) { const d = new Set(); for (let t = Math.floor((every || 6) / 2); t < run.length; t += every || 6) d.add(run[t]); if (!d.size) d.add(run[run.length >> 1]);
      for (const w of run) L.walls.push(ax ? [k, w, 1, 0, d.has(w) ? 'door' : 'wall', null] : [w, k, 0, 0, d.has(w) ? 'door' : 'wall', null]); } run = []; };
    const len = ax ? nz : nx; for (let t = 0; t < len; t++) { const ok = ax ? at(k - 1, t) && at(k, t) : at(t, k - 1) && at(t, k); if (ok) run.push(t); else flush(); } flush();
  }
  const mid = (w) => (w[2] === 0 ? [(w[0] + 0.5) * CELL, w[1] * CELL] : [w[0] * CELL, (w[1] + 0.5) * CELL]);
  for (const p of o.doors || []) {
    let best = null, bd = 1e9; for (const w of walls) { if (w[4] === (o.door || 'door_glass')) continue; const m = mid(w), d = Math.hypot(m[0] - p[0], m[1] - p[1]); if (d < bd) { bd = d; best = w; } }
    if (best) best[4] = o.door || 'door_glass';
  }
  if (o.typeAt) { bp.roomTypes = (k, rm, info) => info.map((r) => { const cs = rm.rooms[r.ri].cells, c = cs[cs.length >> 1], i = c % nx; return r.stair ? null : o.typeAt(i, (c - i) / nx, r.n); }); return bp; }
  const main = o.main || 'lm_lobby', other = o.other || ((n) => (n <= 3 ? 'bath' : n <= 16 ? 'office' : 'storage'));
  bp.roomTypes = (k, rm, info) => { const t = [], big = info.filter((r) => !r.stair).sort((a, b) => b.n - a.n); let wc = 0;
    big.forEach((r, x) => { t[r.ri] = x === 0 ? main : r.n < 2 ? null : r.n <= 3 && wc++ ? 'storage' : other(r.n, r); }); return t; };
  return bp;
}
defProgram('lm_lobby', [['counter', 'free', 1, 2, 1], ['sofa', 'low', 2, 8, 0.95], ['armchair', 'low', 2, 8, 0.85], ['table_set', 'grid', 1, 2, 0.8], ['terrace_planter_black', 'free', 2, 6, 0.8], ['cabinet', 'wall', 0, 2, 0.4], ['retail_atm', 'wall', 0, 1, 0.5]]);
defProgram('lm_foyer', [['sofa', 'low', 1, 6, 0.8], ['mkt_bench', 'free', 2, 8, 0.9], ['counter', 'free', 0, 1, 0.6], ['cabinet', 'wall', 0, 2, 0.3]]);
defProgram('lm_hall', [['mkt_seats', 'grid', 4, 10, 1]]);

// ------------------------------------------------------------------------------------------------------------------------------
// Registration
// ------------------------------------------------------------------------------------------------------------------------------
export const LANDMARKS = {};
// o.model(F) -> { draw(g, lod), phys? } from the outline alone (F = { P: outline in the blueprint frame, W, D }); o.grid(spec, F, model)
// -> the blueprint's grid part. The part 'lm_<key>' draws the custom geometry centred like a building part (viewer, export).
export function defLandmark(key, o) {
  const D = LM_DATA[key], F = { P: toBp(D), W: D.rec.nx * CELL, D: D.rec.nz * CELL, D0: D }; let model = null;
  const get = () => model || (model = o.model(F));
  LANDMARKS[key] = { key, F, get, height: o.height || 30 };
  def('lm_' + key, { kind: 'merge', lods: 3, player: false, size: [F.W, o.height || 30, F.D] }, (g, lod) => { g.push(M.translate(-F.W / 2, 0, -F.D / 2)); get().draw(g, lod); g.pop(); });
  defGenerator('lm_' + key, {
    use: { landmark: key },
    gen(spec) {
      if (spec.nx !== D.rec.nx || spec.nz !== D.rec.nz) return null;
      const m = get(), bp = o.grid(spec, F, m); if (!bp) return null;
      bp.landmark = key; bp.draw = (g, lod) => m.draw(g, lod);
      if (m.phys && m.phys.segs.length + m.phys.floors.length) { bp.towerPhysics = m.phys; bp.towerMatrix = M.translate(0, 0, 0); }
      return bp;
    },
  });
}

// ==============================================================================================================================
// Hotel Uzbekistan (1974): 17-storey slab bent toward Amir Timur Square (+z here), the full-height suspended sun-screen of
// precast frames with pointed arches over every bay of every storey, blind gables, a service block behind; the screen stands on
// pilotis over a recessed glass lobby.
// ==============================================================================================================================
defStyle('lm_hotel', { ext: 'concrete_precast', extTint: [1.08, 1.05, 0.98], int: 'plaster_white', plinth: 'concrete', plinthTint: [0.55, 0.55, 0.54], plinthH: 0.3,
  floor: 'marble', floorTint: [0.92, 0.9, 0.86], frames: [hex(0x2a2c2e)], glassLit: 0.3, window: { w: 1.2, h: 2.4, sill: 0.4 } });
const HOTEL = { y0: 4.65, st: 3.3, n: 16, bay: 3.0, screen: 1.0, top: 1.4, col: [1.3, 1.28, 1.22], gable: [1.18, 1.15, 1.1], soffit: [0.78, 0.77, 0.74] };
HOTEL.yt = HOTEL.y0 + HOTEL.st * HOTEL.n;
defLandmark('hotel_uz', {
  height: HOTEL.yt + 6,
  model(F) {
    const H = HOTEL, P1 = inset(F.P, 1.0), P2 = inset(F.P, 1.0 + H.screen), f1 = facets(P1), f2 = facets(P2);
    // outline indices: 0-1-2-3 the concave front (+z), 3-4 and 9-0 gables, 4-5 and 8-9 the back, 5-6-7-8 the service block
    const SCREEN = [0, 1, 2, 4, 8], GABLE = [3, 9], SLAB = [0, 1, 2, 3, 4, 5, 8, 9].map((i) => P1[i]), ANNEX = [5, 6, 7, 8].map((i) => P1[i]);
    const phys = new Phys(), cols = [];
    // pilotis: every second fin of the screen facets, and the gable corners
    for (const k of SCREEN) { const f = f1[k], nb = Math.max(1, Math.round(f.L / H.bay)); for (let b = 0; b <= nb; b += 2) cols.push([f, b * f.L / nb]); }
    for (const [f, u] of cols) { const x = f.a[0] + f.u[0] * u - f.n[0] * 0.4, z = f.a[1] + f.u[1] * u - f.n[1] * 0.4; phys.post(x, z, 0.2, 0, H.y0, f.u, 0.4); }
    function screen(g, lod, k) {
      const f = f1[k], nb = Math.max(1, Math.round(f.L / H.bay)), bw = f.L / nb, d = H.screen; g.push(facetM(f));
      for (let b = 0; b <= nb; b++) g.box('concrete_precast', b * bw - 0.16, H.y0 - 0.6, -d, b * bw + 0.16, H.yt, 0.02, { skip: 'yz', color: H.col });          // fins
      for (let s = 0; s <= H.n; s++) { const y = H.y0 + s * H.st; g.box('concrete_precast', 0, y - 0.18, -d, f.L, y + 0.22, 0.04, { skip: 'xXz' + (s === H.n ? 'Y' : ''), color: H.col }); }   // storey bands
      if (lod === 0) for (let s = 0; s < H.n; s++) for (let b = 0; b < nb; b++) arch(g, b * bw + 0.16, (b + 1) * bw - 0.16, H.y0 + s * H.st + 0.22, H.y0 + (s + 1) * H.st - 0.18);
      else for (let s = 0; s < H.n; s++) g.box('concrete_precast', 0, H.y0 + (s + 1) * H.st - 0.95, -0.12, f.L, H.y0 + (s + 1) * H.st - 0.18, 0, { only: 'Z', color: H.col.map((v) => v * 0.93) });
      g.box('concrete_precast', -0.1, H.yt, -d, f.L + 0.1, H.yt + H.top, 0.06, { skip: 'xXzy', color: H.col });                                                  // crown band
      g.pop();
      wallQuad(g, 'lm_glass', f2[k].a, f2[k].b, H.y0, H.yt, f2[k].n);                                                                                         // curtain glass behind
      if (lod === 0) for (let s = 0; s < H.n; s++) { const y = H.y0 + s * H.st; wallQuad(g, 'concrete', f2[k].a, f2[k].b, y, y + 0.9, f2[k].n.map((v) => v), { color: [0.62, 0.62, 0.6] }); }   // spandrels
    }
    // one cell's sun-screen: a panel over the cell with a pointed (equilateral) arch cut out of its lower edge, 0.15 m thick
    function arch(g, ua, ub, yb, yt) {
      const r = (ub - ua) / 2, ys = yt - 1.3, ya = yt - 0.28, n = 3, pts = [];
      for (let i = 0; i <= 2 * n; i++) { const u = ua + (ub - ua) * i / (2 * n), du = i <= n ? ub - u : u - ua, y = ys + Math.sqrt(Math.max(0, 4 * r * r - du * du)) / (Math.sqrt(3) * r) * (ya - ys); pts.push([u, Math.min(ya, y)]); }
      for (let i = 0; i < 2 * n; i++) {
        const [u0, c0] = pts[i], [u1, c1] = pts[i + 1];
        g.quad('concrete_precast', [u0, c0, 0], [u1, c1, 0], [u1, yt, 0], [u0, yt, 0], { color: HOTEL.col });
        g.quad('concrete_precast', [u0, c0, -0.15], [u1, c1, -0.15], [u1, c1, 0], [u0, c0, 0], { color: HOTEL.col.map((v) => v * 0.9) });
      }
      g.box('concrete_precast', ua, yb, -0.1, ub, yb + 0.45, 0, { only: 'ZY', color: HOTEL.col });                                                              // low sill panel
    }
    function draw(g, lod) {
      const H = HOTEL;
      if (lod >= 2) {                                                                                                            // far: the volume, its banding
        extrude(g, 'concrete_precast', SLAB, H.y0 - 0.6, H.yt + H.top, { color: H.col.map((v) => v * 0.82) }); cap(g, 'concrete_cracked', SLAB, H.yt + H.top, true, { color: [0.6, 0.6, 0.58] });
        extrude(g, 'concrete_precast', ANNEX, H.y0 - 0.6, H.yt + 4.5, { color: H.gable }); cap(g, 'concrete_cracked', ANNEX, H.yt + 4.5, true, { color: [0.6, 0.6, 0.58] });
        cap(g, 'concrete', SLAB, H.y0 - 0.6, false, { color: H.soffit });
        return;
      }
      for (const k of SCREEN) screen(g, lod, k);
      for (const k of GABLE) { const f = f1[k]; wallQuad(g, 'concrete_precast', f.a, f.b, H.y0 - 0.6, H.yt + H.top, f.n, { color: H.gable });
        if (!lod) { g.push(facetM(f)); for (const t of [0.2, 0.4, 0.6, 0.8]) g.box('concrete_precast', t * f.L - 0.2, H.y0, 0, t * f.L + 0.2, H.yt, 0.25, { skip: 'yz', color: H.gable.map((v) => v * 0.95) }); g.pop(); } }
      // service block: plain concrete with a glazed stair slot, up past the roof (lift machine rooms)
      for (const k of [4, 5, 6, 7]) { const f = f1[k]; if (k === 4) continue; wallQuad(g, 'concrete_precast', f.a, f.b, H.y0 - 0.6, H.yt + 4.5, f.n, { color: H.gable }); }
      { const f = f1[6], m = f.L / 2; g.push(facetM(f)); g.box('lm_glass', m - 1.2, H.y0 + 0.5, 0, m + 1.2, H.yt - 0.5, 0.03, { only: 'Z' }); if (!lod) for (let s = 0; s <= H.n; s++) g.box('concrete_precast', m - 1.3, H.y0 + s * H.st - 0.1, 0, m + 1.3, H.y0 + s * H.st + 0.15, 0.08, { skip: 'yz', color: H.gable }); g.pop(); }
      // soffit over the arcade, fascia, roof, roof plant
      cap(g, 'concrete', [...SLAB.slice(0, 6), ...ANNEX.slice(1, 3), ...SLAB.slice(6)], H.y0 - 0.6, false, { color: H.soffit });
      cap(g, 'concrete_cracked', SLAB, H.yt + H.top - 0.02, true, { color: [0.6, 0.6, 0.58] }); cap(g, 'concrete_cracked', ANNEX, H.yt + 4.5, true, { color: [0.6, 0.6, 0.58] });
      const c = SLAB.reduce((s, p) => [s[0] + p[0] / SLAB.length, s[1] + p[1] / SLAB.length], [0, 0]);
      g.box('concrete_precast', c[0] - 5, H.yt + H.top - 0.02, c[1] - 4, c[0] + 5, H.yt + H.top + 2.6, c[1] + 1, { skip: 'y', color: H.gable });
      // pilotis
      for (const [f, u] of cols) { g.push(M.mul(facetM(f), M.translate(u, 0, 0))); g.box('concrete_precast', -0.2, 0, -0.8, 0.2, H.y0 - 0.6, 0, { skip: 'yY', color: H.col }); g.pop(); }
    }
    return { draw, phys };
  },
  grid(spec, F) {
    const fm = cellsIn(spec, inset(F.P, 3.2)), c = F.P;
    // main door toward the square in the middle of the concave front, side doors at the wing ends, a service door at the back
    const mid = [(c[1][0] + c[2][0]) / 2, (c[1][1] + c[2][1]) / 2 - 3.2], we = [c[0][0] * 0.8 + c[1][0] * 0.2, c[0][1] * 0.8 + c[1][1] * 0.2 - 3], ee = [c[3][0] * 0.8 + c[2][0] * 0.2, c[3][1] * 0.8 + c[2][1] * 0.2 - 3];
    const back = [(c[6][0] + c[7][0]) / 2, c[6][1] + 3];
    const bp = hall(spec, fm, { style: 'lm_hotel', h: 4.5, piece: 'win_tall', doors: [mid, [mid[0] + 1.5, mid[1]], we, ee, back], cuts: [[1, 9, 4], [1, 51, 4], [0, 9, 6]], main: 'lm_lobby' });
    return bp;
  },
});

// ------------------------------------------------------------------------------------------------------------------------------
// Shared pieces of the classical landmarks: columns, stepped stylobates, domes
// ------------------------------------------------------------------------------------------------------------------------------
defMaterial('lm_dome_blue', { color: hex(0x2f6fb4), rough: 0.32, metal: 0.15 });                // glazed blue dome cladding
defMaterial('lm_dome_turq', { color: hex(0x2c9aa6), rough: 0.32, metal: 0.1 });
const WHITE = [1.22, 1.26, 1.32];                                                                    // white marble / limestone (marble texture is grey-veined)
// a column: square plinth, round shaft (slight entasis), plain capital block; lod 2 draws a box
export function column(g, lod, x, z, y0, y1, r, col = WHITE, mat = 'marble') {
  if (lod >= 2) { g.box(mat, x - r, y0, z - r, x + r, y1, z + r, { skip: 'y', color: col }); return; }
  g.box(mat, x - r * 1.35, y0, z - r * 1.35, x + r * 1.35, y0 + 0.6, z + r * 1.35, { skip: 'y', color: col });
  g.cyl(mat, x, z, y0 + 0.6, y1 - 0.9, r, r * 0.88, { seg: lod ? 8 : 16, color: col });
  g.cyl(mat, x, z, y1 - 0.9, y1 - 0.5, r * 0.88, r * 1.15, { seg: lod ? 8 : 16, color: col });
  g.box(mat, x - r * 1.3, y1 - 0.5, z - r * 1.3, x + r * 1.3, y1, z + r * 1.3, { skip: 'Y', color: col });
}
// steps along the outer edge of a raised platform: n risers up to height h, treads t deep, on the facet frame of edge A-B (outward n)
export function steps(g, lod, A, B, nrm, h, n, t, col = WHITE, phys = null, mat = 'marble') {
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]), u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], f = { a: A, u, n: nrm }; g.push(facetM(f));
  for (let k = 0; k < n; k++) g.box(mat, 0, 0, -(k + 1) * t - (lod ? 0 : 0), L, (k + 1) * h / n, -k * t, { skip: 'y' + (k < n - 1 ? 'z' : '') + 'xX', color: col.map((v) => v * (lod ? 0.95 : 1)) });
  g.pop();
  if (phys) { const d = n * t, c = [(A[0] + B[0]) / 2 - nrm[0] * d / 2, (A[1] + B[1]) / 2 - nrm[1] * d / 2], k = h / d;      // one ramp: rises inward
    phys.ramps.push(r3(c[0]), r3(c[1]), r3(nrm[0]), r3(nrm[1]), r3(d / 2), r3(L / 2), r3(h / 2), r3(-nrm[0] * k), r3(-nrm[1] * k)); }
}
// a dome on the lathe: profile points [r, y] from the springing up; ribs (lod 0) follow the profile
export function dome(g, lod, x, z, prof, mat, col, ribs = 0, ribCol = WHITE) {
  const P = lod ? prof.filter((_, i) => i % 2 === 0 || i === prof.length - 1) : prof, R0 = prof[0][0];
  g.lathe(mat, x, z, P, { seg: lod >= 2 ? 16 : lod ? 24 : 48, color: col, ur: R0 });
  if (!lod && ribs) for (let k = 0; k < ribs; k++) { const a = k / ribs * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    for (let i = 0; i < prof.length - 2; i++) { const [r0, y0] = prof[i], [r1, y1] = prof[i + 1]; g.bar('marble', [x + c * (r0 + 0.12), y0, z + s * (r0 + 0.12)], [x + c * (r1 + 0.12), y1, z + s * (r1 + 0.12)], 0.22, 0.22, { seg: 4, color: ribCol }); } }
}

// ==============================================================================================================================
// Palace of International Forums (2009): white block on a stepped stylobate, a giant white colonnade on the front toward Amir Timur
// Square (+x here) and along both sides, a heavy entablature, the blue dome over the great hall in the middle.
// ==============================================================================================================================
defStyle('lm_forums', { ext: 'marble', extTint: WHITE, int: 'plaster_white', plinth: 'marble', plinthTint: [1.1, 1.08, 1.04], plinthH: 0.3, floor: 'marble', floorTint: [0.95, 0.93, 0.9],
  frames: [hex(0xd9d6cf)], glassLit: 0.35, window: { w: 1.1, h: 3.2, sill: 0.6 } });
const FOR = { fi: 70, sj: 5, base: 0.75, gh: 6.0, colTop: 22.0, ent: 3.2, attic: 2.2, colR: 0.8 };
defLandmark('forums', {
  height: 50,
  model(F) {
    const W = F.W, D = F.D, X1 = FOR.fi * CELL, Z0 = FOR.sj * CELL, Z1 = D - FOR.sj * CELL, top = FOR.colTop + FOR.ent, phys = new Phys();
    const e = 0.45, cx = X1 / 2 + 3, cz = D / 2, R = 19.5;                                         // outer edge inset; dome centre and radius
    // the colonnade zone: platform at base height, steps on its outer edges
    const zones = [[X1, e, W - e, D - e], [6, e, X1, Z0], [6, Z1, X1, D - e]];                     // [x0, z0, x1, z1]
    for (const [x0, z0, x1, z1] of zones) phys.floor((x0 + x1) / 2, (z0 + z1) / 2, [1, 0], (x1 - x0) / 2, (z1 - z0) / 2, FOR.base);
    const cols = [];
    const nF = 13; for (let k = 0; k < nF; k++) cols.push([W - e - 3.2, Z0 - 1.5 + (Z1 - Z0 + 3) * k / (nF - 1)]);
    const nS = 16; for (let k = 0; k < nS - 1; k++) { const x = 9 + (W - e - 3.2 - 9) * k / (nS - 1); cols.push([x, e + 3.2], [x, D - e - 3.2]); }
    for (const [x, z] of cols) phys.post(x, z, FOR.colR * 1.05, FOR.base, FOR.colTop);
    const stepEdges = [[[W - e, e], [W - e, D - e], [1, 0]], [[6, e], [W - e, e], [0, -1]], [[W - e, D - e], [6, D - e], [0, 1]]];
    for (const [A, B, n] of stepEdges) { const rp = new Phys(); steps({ push() {}, pop() {}, box() {} }, 0, A, B, n, FOR.base, 5, 0.38, WHITE, phys); void rp; }
    function draw(g, lod) {
      const mat = 'marble';
      // stylobate and steps
      for (const [x0, z0, x1, z1] of zones) g.box(mat, x0, -0.6, z0, x1, FOR.base, z1, { skip: 'y', color: [1.15, 1.13, 1.08] });
      if (lod < 2) for (const [A, B, n] of stepEdges) steps(g, lod, A, B, n, FOR.base, 5, 0.38, [1.15, 1.13, 1.08]);
      // columns, entablature over the colonnade, the block above the grid storey
      for (const [x, z] of cols) column(g, lod, x, z, FOR.base, FOR.colTop, FOR.colR);
      const ent = (x0, z0, x1, z1) => { g.box(mat, x0, FOR.colTop, z0, x1, top, z1, { color: WHITE });
        if (!lod) { g.box(mat, x0 - 0.35, top - 0.6, z0 - 0.35, x1 + 0.35, top, z1 + 0.35, { color: WHITE }); g.box(mat, x0 - 0.1, FOR.colTop + 1.1, z0 - 0.1, x1 + 0.1, FOR.colTop + 1.3, z1 + 0.1, { skip: 'yY', color: WHITE.map((v) => v * 0.92) }); } };
      ent(X1 - 0.2, e, W - e, D - e); ent(6, e, X1, Z0); ent(6, Z1, X1, D - e);
      const yb = FOR.base + FOR.gh;
      g.box(mat, 0, yb, Z0, X1, top, Z1, { skip: 'y', color: WHITE });                                   // block over the ground storey
      if (lod < 2) {                                                                                     // glazing behind the colonnade, pilasters on the back
        g.push(M.translate(X1, 0, 0)); for (let z = Z0 + 1.5; z < Z1 - 1; z += 3) { g.box('lm_glass', 0, yb + 0.6, z - 1.2, 0.06, FOR.colTop - 0.6, z + 1.2, { only: 'X' }); if (!lod) g.box(mat, 0, yb, z + 1.2, 0.2, FOR.colTop, z + 1.8, { skip: 'yYx', color: WHITE }); } g.pop();
        for (const zz of [Z0, Z1]) for (let x = 9; x < X1 - 1; x += 3) g.box('lm_glass', x - 1.0, yb + 1.2, zz + (zz === Z0 ? -0.06 : 0), x + 1.0, FOR.colTop - 1.5, zz + (zz === Z0 ? 0 : 0.06), { only: zz === Z0 ? 'z' : 'Z' });
        if (!lod) for (let z = Z0 + 3; z < Z1 - 2; z += 6) g.box(mat, -0.25, yb, z - 0.4, 0, top, z + 0.4, { skip: 'yYX', color: WHITE.map((v) => v * 0.95) });
      }
      // soffit of the colonnade, roof, attic
      cap(g, 'marble', [[X1, e], [W - e, e], [W - e, D - e], [X1, D - e]], FOR.colTop, false, { color: [1.0, 0.98, 0.95] });
      cap(g, 'marble', [[6, e], [X1, e], [X1, Z0], [6, Z0]], FOR.colTop, false, { color: [1.0, 0.98, 0.95] }); cap(g, 'marble', [[6, Z1], [X1, Z1], [X1, D - e], [6, D - e]], FOR.colTop, false, { color: [1.0, 0.98, 0.95] });
      cap(g, 'marble', [[0, e], [W - e, e], [W - e, D - e], [0, D - e]], top, true, { color: [0.95, 0.96, 0.98] });
      g.box(mat, 8, top, 4, W - 6, top + FOR.attic, D - 4, { skip: 'y', color: WHITE });
      // drum and dome over the great hall
      const y0 = top + FOR.attic;
      g.cyl(mat, cx, cz, y0, y0 + 4.2, R + 0.6, R + 0.6, { seg: lod >= 2 ? 16 : lod ? 32 : 64, color: WHITE });
      if (!lod) { for (let k = 0; k < 32; k++) { const a = (k + 0.5) / 32 * Math.PI * 2; g.push(M.mul(M.translate(cx + Math.cos(a) * (R + 0.62), y0 + 1.0, cz + Math.sin(a) * (R + 0.62)), M.rotY(-a + Math.PI / 2))); g.box('lm_glass', -0.9, 0, 0, 0.9, 2.4, 0.03, { only: 'Z' }); g.pop(); }
        g.cyl(mat, cx, cz, y0 + 4.2, y0 + 4.8, R + 1.4, R + 1.4, { seg: 64, color: WHITE, caps: 'b' }); }
      const prof = []; for (let i = 0; i <= 10; i++) { const t = i / 10 * Math.PI / 2; prof.push([Math.max(0.4, R * Math.cos(t)), y0 + 4.8 + 14.5 * Math.sin(t)]); }
      dome(g, lod, cx, cz, prof, 'lm_dome_blue', [1, 1, 1], 24);
      g.cyl(mat, cx, cz, y0 + 19.2, y0 + 21.0, 1.6, 1.2, { seg: lod ? 8 : 16, color: WHITE, caps: 't' });
      if (lod < 2) g.cyl('gold', cx, cz, y0 + 21.0, y0 + 23.5, 0.35, 0.05, { seg: 8 });
    }
    return { draw, phys };
  },
  grid(spec) {
    const { nx, nz } = spec, fm = new Uint8Array(nx * nz);
    for (let j = FOR.sj; j < nz - FOR.sj; j++) for (let i = 0; i < FOR.fi; i++) fm[i + j * nx] = spec.mask[i + j * nx];
    const X1 = FOR.fi * CELL, cz = nz * CELL / 2;
    const piece = (i, j, axis, face, side) => (side === 'right' ? 'win_tall' : side === 'left' ? 'win' : 'win_tall');
    const doors = [[X1, cz], [X1, cz - 1.5], [X1, cz - 13.5], [X1, cz + 13.5], [0, cz], [30, FOR.sj * CELL], [30, nz * CELL - FOR.sj * CELL], [80, FOR.sj * CELL], [80, nz * CELL - FOR.sj * CELL]];
    const typeAt = (i, j, n) => (i >= 58 ? 'lm_foyer' : i >= 14 && j >= 12 && j < nz - 12 ? 'lm_hall' : n <= 3 ? 'bath' : n <= 24 ? 'office' : 'lm_foyer');
    const bp = hall(spec, fm, { style: 'lm_forums', h: FOR.gh, base: FOR.base, piece, doors, door: 'door_glass', cuts: [[1, 58, 6], [1, 14, 6], [0, 12, 5], [0, nz - 12, 5]], typeAt });
    return bp;
  },
});

// an arch curve over [ua, ub] from the springing ys to the crown ya: pointed (two arcs, equilateral) or round
export function archPts(ua, ub, ys, ya, pointed, n) {
  const r = (ub - ua) / 2, um = (ua + ub) / 2, out = [];
  for (let i = 0; i <= 2 * n; i++) { const u = ua + (ub - ua) * i / (2 * n);
    const y = pointed ? ys + Math.sqrt(Math.max(0, 4 * r * r - (i <= n ? ub - u : u - ua) ** 2)) / (Math.sqrt(3) * r) * (ya - ys) : ys + Math.sqrt(Math.max(0, 1 - ((u - um) / r) ** 2)) * (ya - ys);
    out.push([u, Math.min(ya, y)]); }
  return out;
}
// An arcade on a facet frame (x along the facade, z outward): n bays between u0 and u1, piers pw wide, arches springing at ys with the
// crown at ya, solid above to yt; depth d (from z = -d to 0). back: glass at z = -d (a blind arcade / glazed loggia) or nothing
// (an open loggia). Returns the pier rectangles [u0, u1] for collision.
export function arcade(g, lod, o) {
  const { u0, u1, n, y0 = 0, ys, ya, yt, d, pw, mat, col, pointed = false, back = null } = o, bw = (u1 - u0 - (n + 1) * pw) / n, piers = [];
  const dark = col.map((v) => v * 0.85);
  for (let k = 0; k <= n; k++) { const a = u0 + k * (bw + pw); piers.push([a, a + pw]); g.box(mat, a, y0, -d, a + pw, yt, 0, { skip: 'y' + (k === 0 ? '' : '') + (back ? 'z' : ''), color: col }); }
  for (let k = 0; k < n; k++) {
    const ua = u0 + pw + k * (bw + pw), ub = ua + bw;
    if (lod >= 2) { g.box(mat, ua, ys + (ya - ys) * 0.6, -0.05, ub, yt, 0, { only: 'Z', color: col }); continue; }
    const P = archPts(ua, ub, ys, ya, pointed, lod ? 2 : 4);
    for (let i = 0; i < P.length - 1; i++) { const [a0, c0] = P[i], [a1, c1] = P[i + 1];
      g.quad(mat, [a0, c0, 0], [a1, c1, 0], [a1, yt, 0], [a0, yt, 0], { color: col });
      g.quad(mat, [a0, c0, -d], [a1, c1, -d], [a1, c1, 0], [a0, c0, 0], { color: dark });
      if (!back && !lod) g.quad(mat, [a1, c1, -d], [a0, c0, -d], [a0, yt, -d], [a1, yt, -d], { color: col }); }
    if (back) g.box(back, ua, y0, -d - 0.02, ub, ya, -d, { only: 'Z' });
  }
  if (!back && lod < 2) g.box(mat, u0, yt - 0.01, -d, u1, yt, 0, { only: 'y', color: dark });
  return piers;
}
// a cornice band round an outline
export function cornice(g, P, y, h, out, mat, col) { for (const f of facets(P)) { g.push(facetM(f)); g.box(mat, -out, y, -0.2, f.L + out, y + h, out, { skip: 'z', color: col }); g.pop(); } }

// ==============================================================================================================================
// Navoi Theater (1947, A. Shchusev): symmetric buff-stone theatre; the main front toward Theatre Square (+x here) with an open
// loggia of five tall arches, side fronts of blind arcades over the ground storey, the stage tower rising behind the auditorium.
// ==============================================================================================================================
const NAV_COL = hex(0xe8d2b0).map((v) => v * 1.32), NAV_TRIM = hex(0xf0e6d6).map((v) => v * 1.3);
defStyle('lm_navoi', { ext: 'plaster', extTint: NAV_COL, int: 'plaster_white', plinth: 'marble', plinthTint: [0.75, 0.68, 0.6], plinthH: 0.5, trim: 'marble', trimTint: NAV_TRIM,
  floor: 'marble', floorTint: [0.85, 0.75, 0.62], frames: [hex(0x5a4030)], glassLit: 0.3, window: { w: 1.0, h: 2.6, sill: 0.9 } });
const NAV = { gh: 6.0, base: 0.6, body: 19.5, front: 16.5, back: 13.5, tower: 29, pi: 64 };
defLandmark('navoi', {
  height: 32,
  model(F) {
    const phys = new Phys(), W = F.W, X0 = 9.3, X1 = 89, XF = NAV.pi * CELL, XE = 103, e = 0.4;
    const body = [[X0, e], [X1, e], [X1, F.D - e], [X0, F.D - e]], front = [[X1 - 0.5, 3.0], [XE - e, 3.0], [XE - e, F.D - 2.7], [X1 - 0.5, F.D - 2.7]], back = [[e, 8.5], [X0 + 0.5, 8.5], [X0 + 0.5, 38.4], [e, 38.4]];
    const tower = [[30, 8.5], [52, 8.5], [52, 38], [30, 38]], yb = NAV.base + NAV.gh;
    // loggia: piers on the front edge (open), its floor at base height, steps to the square
    const lf = { a: [XE - e, 3.0], u: [0, 1], n: [1, 0], L: F.D - 5.7 }, depth = XE - e - XF;
    const piersL = []; { const pw = 2.2, n = 5, bw = (lf.L - 8 - (n + 1) * pw) / n; for (let k = 0; k <= n; k++) piersL.push([4 + k * (bw + pw), 4 + k * (bw + pw) + pw]); }
    for (const [a, b] of piersL) phys.post(XE - e - 1.0, 3.0 + (a + b) / 2, 1.0, NAV.base, 13, [1, 0], (b - a) / 2);
    phys.post(XE - e - depth / 2, 3.0 + 2, depth / 2, NAV.base, 13); phys.post(XE - e - depth / 2, F.D - 2.7 - 2, depth / 2, NAV.base, 13);   // the loggia's end walls
    phys.floor((XF + XE - e) / 2, F.D / 2, [1, 0], (XE - e - XF) / 2, (F.D - 5.7) / 2, NAV.base);
    steps({ push() {}, pop() {}, box() {} }, 0, [W - e, 9.3], [W - e, 37.6], [1, 0], NAV.base, 4, 0.5, NAV_TRIM, phys);
    function draw(g, lod) {
      const m = 'plaster', C = NAV_COL, T = NAV_TRIM;
      // main body over the grid storey (its walls from the ground at lod 2), roofs, cornices
      extrude(g, m, body, lod >= 2 ? 0 : yb, NAV.body, { color: C, skip: (f) => lod < 2 && Math.abs(f.n[1]) > 0.5 }); cap(g, 'concrete_cracked', body, NAV.body + 1.2, true, { color: [0.62, 0.6, 0.56] });
      extrude(g, m, back, lod >= 2 ? 0 : yb, NAV.back, { color: C }); cap(g, 'concrete_cracked', back, NAV.back + 0.8, true, { color: [0.62, 0.6, 0.56] });
      extrude(g, m, tower, NAV.body, NAV.tower, { color: C }); cap(g, 'concrete_cracked', tower, NAV.tower + 0.6, true, { color: [0.6, 0.6, 0.58] });
      if (lod < 2) { cornice(g, body, NAV.body, 1.2, 0.5, 'marble', T); cornice(g, back, NAV.back, 0.8, 0.3, 'marble', T); cornice(g, tower, NAV.tower, 0.6, 0.3, 'marble', T); cornice(g, body, yb - 0.3, 0.5, 0.25, 'marble', T); }
      // blind arcades along the long fronts and the back block (glass behind: the upper foyers and galleries)
      for (const f of facets(body)) { if (Math.abs(f.n[1]) < 0.5) continue; g.push(facetM(f)); arcade(g, lod, { u0: 1.5, u1: f.L - 1.5, n: 13, y0: yb, ys: yb + 7.5, ya: yb + 10.0, yt: NAV.body, d: 0.7, pw: 1.4, mat: m, col: C, back: 'lm_glass' }); g.pop(); }
      // the main front: block with the five-arch loggia (open), an attic band with a relief panel
      extrude(g, m, front, lod >= 2 ? 0 : NAV.base, NAV.front, { color: C, skip: (f) => lod < 2 && f.n[0] > 0.5 }); cap(g, 'concrete_cracked', front, NAV.front + 1.0, true, { color: [0.62, 0.6, 0.56] });
      if (lod < 2) cornice(g, front, NAV.front, 1.0, 0.45, 'marble', T);
      g.push(M.mul(facetM(lf), M.translate(0, 0, -0.02))); arcade(g, lod, { u0: 4, u1: lf.L - 4, n: 5, y0: NAV.base, ys: 9.0, ya: 12.6, yt: NAV.front, d: 1.6, pw: 2.2, mat: m, col: C });
      if (!lod) { g.box('marble', 4, 13.4, 0, lf.L - 4, 13.7, 0.25, { skip: 'z', color: T }); for (let k = 0; k < 9; k++) g.box('marble', 6 + k * (lf.L - 12) / 8 - 0.5, 14.1, 0, 6 + k * (lf.L - 12) / 8 + 0.5, 15.9, 0.15, { skip: 'yz', color: T }); }
      g.pop();
      if (lod < 2) { cap(g, m, [[XF, 3.0], [XE - e - 1.6, 3.0], [XE - e - 1.6, F.D - 2.7], [XF, F.D - 2.7]], 13.0, false, { color: C.map((v) => v * 0.8) });       // loggia ceiling
        g.box('marble', XF, -0.4, 3.0, XE - e, NAV.base, F.D - 2.7, { only: 'Y', color: [0.95, 0.9, 0.82] });
        steps(g, lod, [W - e, 9.3], [W - e, 37.6], [1, 0], NAV.base, 4, 0.5, T); }
      // the loggia's end walls
      for (const z of [3.0, F.D - 2.7]) g.box(m, XF, NAV.base, Math.min(z, z + (z < 10 ? 4 : -4)), XE - e, 13, Math.max(z, z + (z < 10 ? 4 : -4)), { skip: 'y', color: C });
    }
    return { draw, phys };
  },
  grid(spec) {
    const { nx, nz } = spec, fm = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < NAV.pi; i++) { const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; const inn = x < 8.5 ? z > 9.5 && z < 37.5 : x < 89 ? z > 1.0 && z < 45.5 : z > 3.5 && z < 43.5; if (inn) fm[i + j * nx] = spec.mask[i + j * nx]; }
    const piece = (i, j, axis, face, side) => (side === 'right' ? 'win_tall' : axis === 0 ? 'relig_arch_win' : 'win');
    const zc = nz * CELL / 2, X = NAV.pi * CELL;
    const doors = [[X, zc], [X, zc - 7.5], [X, zc + 7.5], [X, zc - 13.5], [X, zc + 13.5], [0, zc], [40, 0], [40, nz * CELL], [75, 0], [75, nz * CELL]];
    const typeAt = (i, j, n) => (i >= 50 ? 'lm_foyer' : i >= 20 && j >= 6 && j < 25 ? 'lm_hall' : n <= 3 ? 'bath' : n <= 30 ? 'office' : 'storage');
    return hall(spec, cellsKeep(fm, nx, nz), { style: 'lm_navoi', h: NAV.gh, base: NAV.base, piece, doors, door: 'relig_arch_door', cuts: [[1, 50, 6], [1, 20, 6], [0, 6, 6], [0, 25, 6]], typeAt });
  },
});
function cellsKeep(m, nx, nz) { return keepLargest(m, nx, nz); }

// A windowed front on a facet frame: wall from y0 to y1, bays of window strips (one pane per storey, spandrel between), pilasters
// between bays (o.pil depth) and a plinth. o: { bay, win (window width), st (storey), y0, y1, mat, col, glass, pil, u0, u1, sill, head }
export function facade(g, lod, f, o) {
  const { y0, y1, mat, col, st = 3.6, bay = 3.0, win = 1.6, pil = 0.3, glass = 'lm_glass', sill = 0.9, head = 0.5 } = o, u0 = o.u0 ?? 0, u1 = o.u1 ?? f.L;
  g.push(facetM(f)); const n = Math.max(1, Math.round((u1 - u0) / bay)), bw = (u1 - u0) / n;
  g.box(mat, u0, y0, -0.3, u1, y1, 0, { only: 'Z', color: col });
  if (lod < 2) for (let b = 0; b < n; b++) { const c = u0 + (b + 0.5) * bw;
    for (let y = y0; y + st <= y1 + 0.01; y += st) g.box(glass, c - win / 2, y + sill, 0, c + win / 2, y + st - head, 0.02, { only: 'Z' });
    if (!lod && pil) g.box(mat, u0 + b * bw - 0.3, y0, 0, u0 + b * bw + 0.3, y1, pil, { skip: 'yz', color: col }); }
  g.pop();
}

// ==============================================================================================================================
// Senate (2005): white marble government building on the west side of Independence Square; a columned portico on the projection
// toward the square (-x here), four storeys of tall windows between pilasters, a heavy cornice; a lower office bar behind.
// ==============================================================================================================================
defStyle('lm_senate', { ext: 'marble', extTint: WHITE, int: 'plaster_white', plinth: 'marble', plinthTint: [0.82, 0.82, 0.8], plinthH: 0.6, trim: 'marble', trimTint: WHITE,
  floor: 'marble', floorTint: [0.9, 0.88, 0.85], frames: [hex(0xcfd2d4)], glassLit: 0.3, window: { w: 1.2, h: 2.8, sill: 0.8 } });
const SEN = { base: 0.6, gh: 4.5, top: 19.2, bar: 13.8, colTop: 16.8 };
const SEN_BLK = { main: [18.8, 0.4, 119.2, 64.9], porch: [0.4, 24.8, 18.8, 41.9], back: [119.2, 25.2, 134.8, 38.2], link: [88.5, 64.9, 95.6, 79.9], bar: [19.2, 79.9, 164.5, 94.9], tail: [84.3, 94.9, 98.1, 107.7] };
const rectP = ([x0, z0, x1, z1]) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
defLandmark('senate', {
  height: 25,
  model(F) {
    const B = SEN_BLK, phys = new Phys(), P = B.porch, yb = SEN.base + SEN.gh;
    const cols = []; for (let k = 0; k < 6; k++) cols.push([P[0] + 2.0, P[1] + 1.4 + (P[3] - P[1] - 2.8) * k / 5]); cols.push([P[0] + 7.5, P[1] + 1.4], [P[0] + 7.5, P[3] - 1.4]);
    for (const [x, z] of cols) phys.post(x, z, 0.75, SEN.base, SEN.colTop);
    phys.floor((P[0] + 13) / 2, (P[1] + P[3]) / 2, [1, 0], (13 - P[0]) / 2, (P[3] - P[1]) / 2, SEN.base);
    steps({ push() {}, pop() {}, box() {} }, 0, [P[0], P[3]], [P[0], P[1]], [-1, 0], SEN.base, 4, 0.4, WHITE, phys);
    function block(g, lod, r, top, skipFront) {
      const Pp = rectP(r);
      for (const f of facets(Pp)) { if (skipFront && skipFront(f)) continue; if (lod >= 2) { wallQuad(g, 'marble', f.a, f.b, 0, top, f.n, { color: WHITE }); continue; }
        facade(g, lod, f, { y0: yb, y1: top - 1.6, mat: 'marble', col: WHITE, st: 3.6, bay: 3.0, win: 1.4, pil: 0.35 }); wallQuad(g, 'marble', f.a, f.b, top - 1.6, top, f.n, { color: WHITE }); }
      cap(g, 'concrete_cracked', Pp, top + (lod < 2 ? 0.9 : 0), true, { color: [0.7, 0.7, 0.68] });
      if (lod < 2) cornice(g, Pp, top, 0.9, 0.55, 'marble', WHITE);
    }
    function draw(g, lod) {
      block(g, lod, B.main, SEN.top, (f) => f.n[0] < -0.5 && false); block(g, lod, B.back, SEN.top, null); block(g, lod, B.bar, SEN.bar, null); block(g, lod, B.link, SEN.bar, null); block(g, lod, B.tail, SEN.bar, null);
      // the portico: stylobate, steps, columns, entablature and attic over it
      const top = SEN.colTop;
      g.box('marble', P[0], -0.5, P[1], P[2], SEN.base, P[3], { skip: 'y', color: [1.1, 1.1, 1.08] });
      if (lod < 2) steps(g, lod, [P[0], P[3]], [P[0], P[1]], [-1, 0], SEN.base, 4, 0.4, [1.1, 1.1, 1.08]);
      for (const [x, z] of cols) column(g, lod, x, z, SEN.base, top, 0.75);
      g.box('marble', P[0] + 0.6, top, P[1] + 0.2, P[2], SEN.top - 0.2, P[3] - 0.2, { skip: 'yX', color: WHITE });
      g.box('marble', P[0] + 0.3, SEN.top - 0.2, P[1], P[2], SEN.top + 0.9, P[3], { skip: 'yX', color: WHITE });
      if (lod < 2) { cap(g, 'marble', rectP([P[0] + 0.6, P[1] + 0.2, P[2], P[3] - 0.2]), top, false, { color: [0.95, 0.95, 0.94] });
        g.box('marble', P[0] + 0.3, SEN.top + 0.9, (P[1] + P[3]) / 2 - 4, P[0] + 1.3, SEN.top + 2.4, (P[1] + P[3]) / 2 + 4, { skip: 'y', color: WHITE });              // attic panel with the state emblem's place
        g.box('gold', P[0] + 0.2, SEN.top + 1.1, (P[1] + P[3]) / 2 - 0.7, P[0] + 0.3, SEN.top + 2.2, (P[1] + P[3]) / 2 + 0.7, { only: 'x' }); }
      // the porch's back wall above the grid storey (glass between pilasters)
      if (lod < 2) { const f = { a: [13, P[3]], u: [0, -1], n: [-1, 0], L: P[3] - P[1] }; facade(g, lod, f, { y0: yb, y1: top, mat: 'marble', col: WHITE, st: 3.0, bay: 3.0, win: 2.2, pil: 0.25, sill: 0.2, head: 0.2 }); }
      else wallQuad(g, 'marble', [13, P[1]], [13, P[3]], 0, top, [-1, 0], { color: WHITE });
      cap(g, 'concrete_cracked', rectP([13, P[1], P[2], P[3]]), top, true, { color: [0.7, 0.7, 0.68] });
    }
    return { draw, phys };
  },
  grid(spec) {
    const { nx, nz } = spec, fm = new Uint8Array(nx * nz), B = SEN_BLK;
    const inR = (x, z, r) => x > r[0] && x < r[2] && z > r[1] && z < r[3];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      if (spec.mask[i + j * nx] && (inR(x, z, B.main) || inR(x, z, B.back) || inR(x, z, B.link) || inR(x, z, B.bar) || inR(x, z, B.tail) || inR(x, z, [13, B.porch[1], 19, B.porch[3]]))) fm[i + j * nx] = 1; }
    const zc = (B.porch[1] + B.porch[3]) / 2;
    const doors = [[13, zc], [13, zc - 4.5], [13, zc + 4.5], [60, 0], [60, 65], [100, 95], [30, 95], [91, 108], [135, 31]];
    const typeAt = (i, j, n) => (n > 150 && i < 30 ? 'lm_lobby' : n > 150 ? 'lm_foyer' : n <= 3 ? 'bath' : 'office');
    return hall(spec, keepLargest(fm, nx, nz), { style: 'lm_senate', h: SEN.gh, base: SEN.base, piece: 'win_tall', doors, door: 'door_glass', cuts: [[1, 20, 5], [1, 40, 5], [1, 60, 5], [0, 14, 6], [0, 30, 6], [1, 30, 4], [1, 80, 4]], typeAt });
  },
});

// ==============================================================================================================================
// Palace of Peoples' Friendship (1981): a vast white box under a heavy crown band, ringed by tall slender pylons in front of dark
// glass, the entrances in deep recesses; the stage and hall volume rises over the middle of the roof.
// ==============================================================================================================================
const DUS_COL = [1.2, 1.2, 1.18];
defStyle('lm_dustlik', { ext: 'concrete_precast', extTint: DUS_COL, int: 'plaster_white', plinth: 'marble', plinthTint: [0.7, 0.68, 0.66], plinthH: 0.4, floor: 'marble', floorTint: [0.8, 0.76, 0.72],
  frames: [hex(0x3a3c3e)], glassLit: 0.3, window: { w: 1.2, h: 3.0, sill: 0.3 } });
const DUS = { crown0: 21.5, crown1: 27.0, hall: 33.0, pit: 3.2 };
defLandmark('dustlik', {
  height: 35,
  model(F) {
    const P1 = inset(F.P, 0.6), P2 = inset(F.P, 2.4), phys = new Phys(), fins = [];
    for (const f of facets(P1)) { if (f.L < 2.5) continue; const n = Math.max(1, Math.round(f.L / DUS.pit)); for (let k = 0; k <= n; k++) fins.push([f, k * f.L / n]); }
    for (const [f, u] of fins) { const x = f.a[0] + f.u[0] * u - f.n[0] * 0.75, z = f.a[1] + f.u[1] * u - f.n[1] * 0.75; phys.post(x, z, 0.32, 0, DUS.crown0, f.u, 0.75); }
    const xs = P2.map((p) => p[0]), zs = P2.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const hall = rectP([cx - 42, cz - 36, cx + 42, cz + 36]);
    function draw(g, lod) {
      const m = 'concrete_precast', C = DUS_COL;
      extrude(g, 'lm_glass', P2, lod >= 2 ? 0 : 4.65, DUS.crown0);                                             // glass behind the pylons
      for (const [f, u] of fins) { g.push(M.mul(facetM(f), M.translate(u, 0, 0))); if (lod >= 2) g.box(m, -0.3, 0, -1.5, 0.3, DUS.crown0, 0, { only: 'Z', color: C });
        else g.box(m, -0.3, 0, -1.5, 0.3, DUS.crown0, 0, { skip: 'yYz', color: C }); g.pop(); }
      // the crown band: deep, with a row of square coffers and a thin top edge
      extrude(g, m, P1, DUS.crown0, DUS.crown1, { color: C }); cap(g, 'concrete', P1, DUS.crown0, false, { color: [0.75, 0.75, 0.73] });
      cap(g, 'concrete_cracked', P1, DUS.crown1, true, { color: [0.66, 0.66, 0.64] });
      if (!lod) for (const f of facets(P1)) { if (f.L < 6) continue; g.push(facetM(f)); const n = Math.round(f.L / 3.2);
        for (let k = 0; k < n; k++) { const a = (k + 0.5) * f.L / n; g.box(m, a - 0.9, DUS.crown0 + 1.4, 0, a + 0.9, DUS.crown0 + 3.6, 0.22, { skip: 'z', color: C.map((v) => v * 0.94) }); }
        g.box(m, 0, DUS.crown1 - 0.35, 0, f.L, DUS.crown1, 0.4, { skip: 'zxX', color: C }); g.pop(); }
      // the raised hall volume over the middle
      extrude(g, m, hall, DUS.crown1, DUS.hall, { color: C.map((v) => v * 0.97) }); cap(g, 'concrete_cracked', hall, DUS.hall, true, { color: [0.66, 0.66, 0.64] });
      if (lod < 2) cornice(g, hall, DUS.hall - 0.6, 0.6, 0.3, m, C);
    }
    return { draw, phys };
  },
  grid(spec, F) {
    const fm = cellsIn(spec, inset(F.P, 4.2)), { nx, nz } = spec;
    const P = F.P, doors = [];
    for (const f of facets(inset(P, 4.2))) { if (f.L < 20) continue; for (const t of [0.5, 0.5 + 1.5 / f.L, 0.5 - 1.5 / f.L, 0.2, 0.8]) doors.push([f.a[0] + f.u[0] * f.L * t, f.a[1] + f.u[1] * f.L * t]); }
    const typeAt = (i, j, n) => (i >= 26 && i < 81 && j >= 22 && j < 69 ? 'lm_hall' : n > 200 ? 'lm_foyer' : n <= 3 ? 'bath' : n <= 30 ? 'office' : 'storage');
    return hall(spec, fm, { style: 'lm_dustlik', h: 4.5, piece: 'win_tall', doors, door: 'door_glass', cuts: [[1, 26, 6], [1, 81, 6], [0, 22, 6], [0, 69, 6], [1, 13, 5], [1, 94, 5]], typeAt });
  },
});

// Walls along the outside edges of a cell mask (collinear edges merged), optional window bands, and its flat roof
export function maskBody(g, lod, m, nx, nz, y0, y1, o) {
  const at = (i, j) => !!(i >= 0 && j >= 0 && i < nx && j < nz && m[i + j * nx]), runs = [];
  for (let j = 0; j <= nz; j++) { let s = -1, sg = 0; for (let i = 0; i <= nx; i++) { const a = at(i, j - 1), b = at(i, j), e = i < nx && a !== b ? (a ? 1 : -1) : 0;
    if (e !== sg) { if (sg) runs.push([[s * CELL, j * CELL], [i * CELL, j * CELL], [0, sg]]); s = i; sg = e; } } }
  for (let i = 0; i <= nx; i++) { let s = -1, sg = 0; for (let j = 0; j <= nz; j++) { const a = at(i - 1, j), b = at(i, j), e = j < nz && a !== b ? (a ? 1 : -1) : 0;
    if (e !== sg) { if (sg) runs.push([[i * CELL, s * CELL], [i * CELL, j * CELL], [sg, 0]]); s = j; sg = e; } } }
  for (const [A, B, n] of runs) {
    const a = [A[0] + n[0] * o.out, A[1] + n[1] * o.out], b = [B[0] + n[0] * o.out, B[1] + n[1] * o.out];
    wallQuad(g, o.mat, a, b, y0, y1, n, { color: o.col });
    if (lod < 2 && o.band) for (let y = y0 + o.band[0]; y + o.band[1] <= y1; y += o.band[2]) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 2.4) continue; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      wallQuad(g, 'lm_glass', [a[0] + u[0] * 0.6 + n[0] * 0.02, a[1] + u[1] * 0.6 + n[1] * 0.02], [b[0] - u[0] * 0.6 + n[0] * 0.02, b[1] - u[1] * 0.6 + n[1] * 0.02], y, y + o.band[1], n); }
  }
  for (const [i0, j0, i1, j1] of rectsOf(m, nx, nz)) g.box(o.roof || 'concrete_cracked', i0 * CELL - o.out, y1 - 0.02, j0 * CELL - o.out, i1 * CELL + o.out, y1, j1 * CELL + o.out, { only: 'Y', color: [0.66, 0.66, 0.64] });
}
function rectsOf(m, nx, nz) { const r = m.slice(), out = []; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { if (!r[i + j * nx]) continue; let i1 = i; while (i1 < nx && r[i1 + j * nx]) i1++; let j1 = j + 1;
  for (; j1 < nz; j1++) { let ok = true; for (let k = i; k < i1; k++) if (!r[k + j1 * nx]) { ok = false; break; } if (!ok) break; } for (let jj = j; jj < j1; jj++) for (let k = i; k < i1; k++) r[k + jj * nx] = 0; out.push([i, j, i1, j1]); } return out; }

// ==============================================================================================================================
// Tashkent Circus (1976): the round arena hall under a wide shallow dome, its drum ringed by tall pointed arches in front of glass,
// a lantern on top; the stables and service wings behind (+x here) as plain two-storey blocks.
// ==============================================================================================================================
const CIR = { cx: 34.1, cz: 42.7, r: 33.4, n: 28, arch: 12.5, drum: 15.0, rise: 9.5, wing: 8.4 };
const CIR_COL = [1.22, 1.22, 1.2];
defStyle('lm_circus', { ext: 'concrete_precast', extTint: CIR_COL, int: 'plaster_white', plinth: 'marble', plinthTint: [0.7, 0.68, 0.66], plinthH: 0.4, floor: 'tiles_floor', floorTint: [0.8, 0.78, 0.74],
  frames: [hex(0x3a3c3e)], glassLit: 0.3, window: { w: 1.1, h: 1.6, sill: 0.9 } });
const circusWings = (spec) => { const { nx, nz } = spec, m = new Uint8Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (spec.mask[i + j * nx] && (i + 0.5) * CELL > 63 && Math.hypot((i + 0.5) * CELL - CIR.cx, (j + 0.5) * CELL - CIR.cz) > CIR.r + 1) m[i + j * nx] = 1; return m; };
defLandmark('circus', {
  height: 32,
  model(F) {
    const { cx, cz, r, n } = CIR, phys = new Phys(), pier = [];
    for (let k = 0; k < n; k++) { const a = (k + 0.5) / n * Math.PI * 2; if (Math.cos(a) > 0.86) continue; pier.push(a); phys.post(cx + Math.cos(a) * (r - 0.9), cz + Math.sin(a) * (r - 0.9), 0.6, 0, CIR.arch, [Math.cos(a), Math.sin(a)], 0.7); }
    // the wings' outline as a mask in a fixed grid (the record's own)
    const nx = F.D0.rec.nx, nz = F.D0.rec.nz;
    let wings = null;
    function draw(g, lod) {
      const m = 'concrete_precast', C = CIR_COL;
      // ring of arches: each bay a facet (chord) between two piers, the arcade open, glass of the foyer ring behind (grid walls inside)
      const P = []; for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; P.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
      facets(P).forEach((f, k) => { const am = (k + 0.5) / n * Math.PI * 2; if (Math.cos(am) > 0.86) { wallQuad(g, m, f.a, f.b, 0, CIR.drum, f.n, { color: C }); return; }
        g.push(facetM(f)); arcade(g, lod, { u0: -0.7, u1: f.L + 0.7, n: 1, y0: 0, ys: CIR.arch - 4.2, ya: CIR.arch, yt: CIR.drum, d: 1.8, pw: 1.4, mat: m, col: C, pointed: true }); g.pop(); });
      const Pi = P.map(([x, z]) => [cx + (x - cx) * (r - 3.5) / r, cz + (z - cz) * (r - 3.5) / r]);
      if (lod < 2) { extrude(g, 'lm_glass', Pi, 4.65, CIR.arch + 1); g.lathe(m, cx, cz, [[r - 3.5, CIR.arch + 1], [r - 1.8, CIR.arch + 1]], { seg: n, color: C.map((v) => v * 0.8) }); }
      g.cyl(m, cx, cz, CIR.drum, CIR.drum + 1.0, r + 0.3, r + 0.3, { seg: n * 2, color: C });
      // the dome: shallow, ribbed, a glazed lantern
      const prof = []; for (let i = 0; i <= 8; i++) { const t = i / 8; prof.push([Math.max(4.2, (r + 0.2) * Math.cos(t * Math.PI / 2 * 0.86)), CIR.drum + 1.0 + CIR.rise * Math.sin(t * Math.PI / 2)]); }
      dome(g, lod, cx, cz, prof, 'concrete', [1.12, 1.12, 1.12], 28, [1.25, 1.25, 1.24]);
      const yt = CIR.drum + 1.0 + CIR.rise; cap(g, 'concrete', prof.slice(-1).flatMap(([rr]) => Array.from({ length: 12 }, (_, k) => [cx + Math.cos(-k / 12 * Math.PI * 2) * rr, cz + Math.sin(-k / 12 * Math.PI * 2) * rr])), yt, true, { color: [1, 1, 1] });
      g.cyl('lm_glass', cx, cz, yt, yt + 2.4, 3.6, 3.6, { seg: 12 }); g.cyl(m, cx, cz, yt + 2.4, yt + 3.2, 4.2, 0.8, { seg: 12, color: C });
      if (lod < 2) g.cyl('steel', cx, cz, yt + 3.2, yt + 6.0, 0.12, 0.05, { seg: 6 });
      // service wings: two storeys, ribbon windows
      if (!wings) { const sp = { nx, nz, mask: maskOf(F, nx, nz) }; wings = circusWings(sp); }
      maskBody(g, lod, wings, nx, nz, lod >= 2 ? 0 : 4.65, CIR.wing, { mat: m, col: C, out: 0.125, band: [0.9, 1.6, 3.6] });
    }
    return { draw, phys };
  },
  grid(spec) {
    const { nx, nz } = spec, fm = circusWings(spec);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { let ok = true; for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) if (Math.hypot(a * CELL - CIR.cx, b * CELL - CIR.cz) > CIR.r - 3.6) ok = false; if (ok) fm[i + j * nx] = 1; }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; if (spec.mask[i + j * nx] && x > 55 && x < 70 && z > 32 && z < 53) fm[i + j * nx] = 1; }   // the link to the wings
    const doors = []; for (const a of [Math.PI, Math.PI * 0.75, Math.PI * 1.25, Math.PI / 2, Math.PI * 1.5]) doors.push([CIR.cx + Math.cos(a) * (CIR.r - 3.6), CIR.cz + Math.sin(a) * (CIR.r - 3.6)]);
    doors.push([100, 0], [100, nz * CELL], [142, 40], [118, 13], [118, 72]);
    const typeAt = (i, j, n) => (Math.hypot((i + 0.5) * CELL - CIR.cx, (j + 0.5) * CELL - CIR.cz) < 21 ? 'lm_hall' : (i + 0.5) * CELL < 60 ? 'lm_foyer' : n <= 3 ? 'bath' : n <= 30 ? 'office' : 'storage');
    const bp = hall(spec, keepLargest(fm, nx, nz), { style: 'lm_circus', h: 4.5, piece: (i, j, ax, face, side) => ((i + 0.5) * CELL < 60 ? 'win_tall' : 'win'), doors, door: 'door_glass', cuts: [], typeAt });
    // the ring: a round arena wall (partition) with four doors
    const L = bp.levels[0], ar = 21, inA = (i, j) => i >= 0 && j >= 0 && Math.hypot((i + 0.5) * CELL - CIR.cx, (j + 0.5) * CELL - CIR.cz) < ar, f = L.floor, at = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && f[i + j * nx];
    let k = 0; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { if (!at(i, j)) continue;
      if (at(i + 1, j) && inA(i, j) !== inA(i + 1, j)) L.walls.push([i + 1, j, 1, 0, k++ % 9 === 0 ? 'door' : 'wall', null]);
      if (at(i, j + 1) && inA(i, j) !== inA(i, j + 1)) L.walls.push([i, j + 1, 0, 0, k++ % 9 === 0 ? 'door' : 'wall', null]); }
    // the wings: a wall between them and the hall's link with doors
    for (let j = 0; j < nz; j++) { const i = Math.round(70 / CELL); if (at(i - 1, j) && at(i, j)) L.walls.push([i, j, 1, 0, j % 6 === 3 ? 'door' : 'wall', null]); }
    return bp;
  },
});
// the record's mask rebuilt from the outline (for the parts drawn without a spec: viewer and export); cells whose centre is inside
function maskOf(F, nx, nz) { const m = new Uint8Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (inPoly((i + 0.5) * CELL, (j + 0.5) * CELL, F.P)) m[i + j * nx] = 1; return m; }

// an outline resampled to points about `step` metres apart (corners kept)
export function resample(P, step) { const out = []; for (const f of facets(P)) { const n = Math.max(1, Math.round(f.L / step)); for (let k = 0; k < n; k++) out.push([f.a[0] + f.u[0] * f.L * k / n, f.a[1] + f.u[1] * f.L * k / n]); } return out; }
const centroid = (P) => { let x = 0, z = 0, A = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], c = p[0] * q[1] - q[0] * p[1]; A += c; x += (p[0] + q[0]) * c; z += (p[1] + q[1]) * c; } return [x / (3 * A), z / (3 * A)]; };

// ==============================================================================================================================
// Humo Arena (2019): the ice arena under a long cushion roof of silver panels with dark glazed grooves running down to its edge
// (the wings of the Humo bird), the edge overhanging a glass hall all round.
// ==============================================================================================================================
defMaterial('lm_alu', { color: [0.78, 0.8, 0.82], rough: 0.32, metal: 0.55 });                        // aluminium roof and fascia panels
defStyle('lm_humo', { ext: 'concrete_panel', extTint: [1.1, 1.12, 1.15], int: 'plaster_white', plinth: 'concrete', plinthTint: [0.6, 0.6, 0.6], plinthH: 0.3, floor: 'tiles_floor', floorTint: [0.85, 0.85, 0.85],
  frames: [hex(0x9a9ea2)], glassLit: 0.3, window: { w: 1.3, h: 3.6, sill: 0.2 } });
const HUMO = { edge: 15.5, top: 31, under: 12.5, glassIn: 3.6, rows: 9 };
defLandmark('humo', {
  height: 33,
  model(F) {
    const P1 = resample(inset(F.P, 0.8), 6.5), P3 = inset(F.P, HUMO.glassIn), c = centroid(P1), K = HUMO.rows, phys = new Phys();
    const ring = (s) => P1.map(([x, z]) => [c[0] + (x - c[0]) * s, c[1] + (z - c[1]) * s]);
    const rowS = (k) => 1 - 0.93 * k / K, rowY = (k) => HUMO.edge + (HUMO.top - HUMO.edge) * Math.sqrt(1 - (rowS(k) - 0.07) ** 2 / 0.93 ** 2 * 0.98);
    function draw(g, lod) {
      // the glass hall under the edge, an aluminium band at the top of the grid storey, mullions
      extrude(g, 'lm_glass', P3, lod >= 2 ? 0 : 5.4, HUMO.under);
      if (lod < 2) { extrude(g, 'lm_alu', P3, 4.65, 5.4, { color: [1.1, 1.1, 1.1] });
        if (!lod) for (const f of facets(P3)) { const n = Math.max(1, Math.round(f.L / 3)); g.push(facetM(f)); for (let k = 0; k < n; k++) g.box('lm_alu', k * f.L / n - 0.08, 5.4, 0, k * f.L / n + 0.08, HUMO.under, 0.25, { skip: 'yYz' }); g.pop(); } }
      // the roof edge: fascia, soffit back to the glass
      const R0 = ring(1); extrude(g, 'lm_alu', R0, HUMO.under, HUMO.edge, { color: [1.15, 1.15, 1.15] });
      if (lod < 2) cap(g, 'lm_alu', R0, HUMO.under, false, { color: [0.85, 0.86, 0.88] });
      // the cushion roof: rows from the edge to the crown; every third strip a dark glazed groove down to the edge
      const step = lod >= 2 ? 3 : lod ? 2 : 1, rows = []; for (let k = 0; k <= K; k += step) rows.push(k); if (rows[rows.length - 1] !== K) rows.push(K);
      const n = P1.length;
      for (let r = 0; r < rows.length - 1; r++) { const A = ring(rowS(rows[r])), B = ring(rowS(rows[r + 1])), ya = rowY(rows[r]), yb = rowY(rows[r + 1]);
        for (let i = 0; i < n; i++) { const j = (i + 1) % n, groove = lod < 2 && i % 3 === 0 && rows[r] < K * 0.7;
          const e1 = [B[i][0] - A[i][0], B[i][1] - A[i][1]], e2 = [A[j][0] - A[i][0], A[j][1] - A[i][1]], up = e1[1] * e2[0] - e1[0] * e2[1] > 0;
          const q = up ? [[A[i], ya], [B[i], yb], [B[j], yb], [A[j], ya]] : [[A[j], ya], [B[j], yb], [B[i], yb], [A[i], ya]];
          g.quad(groove ? 'lm_glass' : 'lm_alu', ...q.map(([p, y]) => [p[0], y, p[1]]), { color: groove ? [1, 1, 1] : [1.12, 1.13, 1.15] }); } }
      const T = ring(rowS(K)); cap(g, 'lm_alu', T, rowY(K), true, { color: [1.12, 1.13, 1.15] });
      if (!lod) for (let i = 0; i < n; i += 3) g.bar('lm_alu', [P1[i][0], HUMO.edge + 0.1, P1[i][1]], [c[0] + (P1[i][0] - c[0]) * rowS(K * 0.7), rowY(K * 0.7) + 0.1, c[1] + (P1[i][1] - c[1]) * rowS(K * 0.7)], 0.12, 0.12, { seg: 4, color: [1.2, 1.2, 1.2] });
    }
    return { draw, phys };
  },
  grid(spec, F) {
    const fm = cellsIn(spec, inset(F.P, HUMO.glassIn + 0.4)), { nx, nz } = spec, P = inset(F.P, HUMO.glassIn + 0.4), c = centroid(P), doors = [];
    for (let k = 0; k < 10; k++) { const t = k / 10; const f = facets(P); let L = f.reduce((s, q) => s + q.L, 0) * t; for (const q of f) { if (L <= q.L) { doors.push([q.a[0] + q.u[0] * L, q.a[1] + q.u[1] * L]); break; } L -= q.L; } }
    const typeAt = (i, j, n) => (Math.hypot(((i + 0.5) * CELL - c[0]) / 62, ((j + 0.5) * CELL - c[1]) / 34) < 1 ? 'lm_hall' : n > 120 ? 'lm_foyer' : n <= 3 ? 'bath' : n <= 30 ? 'office' : 'storage');
    const bp = hall(spec, fm, { style: 'lm_humo', h: 4.5, piece: 'win_tall', doors, door: 'door_glass', cuts: [], typeAt });
    // the rink hall: an oval partition with doors (the foyer ring outside it)
    const L = bp.levels[0], inA = (i, j) => Math.hypot(((i + 0.5) * CELL - c[0]) / 62, ((j + 0.5) * CELL - c[1]) / 34) < 1, f = L.floor, at = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && f[i + j * nx];
    let k = 0; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { if (!at(i, j)) continue;
      if (at(i + 1, j) && inA(i, j) !== inA(i + 1, j)) L.walls.push([i + 1, j, 1, 0, k++ % 8 === 0 ? 'door' : 'wall', null]);
      if (at(i, j + 1) && inA(i, j) !== inA(i, j + 1)) L.walls.push([i, j + 1, 0, 0, k++ % 8 === 0 ? 'door' : 'wall', null]); }
    return bp;
  },
});

// ==============================================================================================================================
// Milliy (Bunyodkor) Stadium (2012): football bowl under a white ring roof, a facade of white fins over glass, the pitch inside.
// The concourse under the stands is the grid storey; four tunnels lead from it to the pitch; the space under the stands is closed.
// ==============================================================================================================================
defMaterial('lm_pitch', { color: [0.11, 0.3, 0.08], rough: 0.95, metal: 0 });
defMaterial('lm_seat', { color: [1, 1, 1], rough: 0.5, metal: 0 });
defStyle('lm_stadium', { ext: 'concrete_panel', extTint: [1.15, 1.15, 1.15], int: 'plaster_white', plinth: 'concrete', plinthTint: [0.6, 0.6, 0.6], plinthH: 0.3, floor: 'concrete', floorTint: [0.8, 0.8, 0.78],
  frames: [hex(0x9a9ea2)], glassLit: 0.25, window: { w: 1.3, h: 3.6, sill: 0.2 } });
const STAD = { sIn: 0.64, sConc: 0.8, sTop: 0.95, roof0: 1.0, roof1: 0.73, yRoof: 33, yTop: 27, fin: 34, glassIn: 2.6 };
// the bowl's geometry from the outline alone (model and grid agree): rings, centre, the four tunnels (cell bands)
function stadGeo(F) {
  const P1 = resample(inset(F.P, 0.8), 5.5), c = centroid(P1), ring = (s) => P1.map(([x, z]) => [c[0] + (x - c[0]) * s, c[1] + (z - c[1]) * s]);
  const bj = Math.round(c[1] / CELL - 1.5), bi = Math.round(c[0] / CELL - 1.5);
  const tunnels = [{ axis: 'x', sg: 1, lo: bj * CELL, hi: (bj + 3) * CELL }, { axis: 'x', sg: -1, lo: bj * CELL, hi: (bj + 3) * CELL }, { axis: 'z', sg: 1, lo: bi * CELL, hi: (bi + 3) * CELL }, { axis: 'z', sg: -1, lo: bi * CELL, hi: (bi + 3) * CELL }];
  const inBand = (x, z, t) => (t.axis === 'x' ? z > t.lo && z < t.hi && (x - c[0]) * t.sg > 0 : x > t.lo && x < t.hi && (z - c[1]) * t.sg > 0);
  const Q = ring(STAD.sIn), Qc = ring(STAD.sConc), wall = [];
  // the pitch wall: the inner ring minus the tunnel mouths
  for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length], n = 24; let run = null;
    for (let k = 0; k <= n; k++) { const t = k / n, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], open = tunnels.some((T) => inBand(p[0], p[1], T));
      if (!open && !run) run = [p, p]; else if (!open) run[1] = p; else if (run) { wall.push(run); run = null; } }
    if (run) wall.push(run); }
  // tunnel cells: centres in a band, between the pitch ring and the concourse ring
  const tcell = (i, j) => { const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; return tunnels.some((T) => inBand(x, z, T)) && inPoly(x, z, Qc) && !inPoly(x, z, Q); };
  return { P1, c, ring, tunnels, Q, Qc, wall, tcell };
}
defLandmark('bunyodkor', {
  height: 36,
  model(F) {
    const S = stadGeo(F), { P1, c, ring } = S, phys = new Phys(), nx = F.D0.rec.nx, nz = F.D0.rec.nz;
    for (const [a, b] of S.wall) phys.seg(a, b, 0, 4.65, 0);
    // the band edges between the tunnels' last cells and the pitch ring (no way into the space under the stands)
    for (const T of S.tunnels) for (const e of [T.lo, T.hi]) { let pin = null, pout = null;
      for (let t = 0; t <= 400; t++) { const d = t * 0.25, p = T.axis === 'x' ? [c[0] + T.sg * d, e] : [e, c[1] + T.sg * d]; if (!pin && !inPoly(p[0], p[1], S.Q)) pin = p; if (!pout && !inPoly(p[0], p[1], S.Qc)) { pout = p; break; } }
      if (pin && pout) phys.seg([pin[0] - (T.axis === 'x' ? T.sg * 1.6 : 0), pin[1] - (T.axis === 'z' ? T.sg * 1.6 : 0)], pout, 0, 4.65, 0); }
    // pitch markings (the pitch 105 x 68 along x)
    const pl = 52.5, pw = 34;
    function draw(g, lod) {
      const W = [1.25, 1.25, 1.25];
      // facade: fins on every outline point, glass behind, a crown band; the ring roof (both faces)
      const P2 = inset(F.P, 2.2);
      extrude(g, 'lm_glass', P2, lod >= 2 ? 0 : 4.65, STAD.fin - 3);
      for (let i = 0; i < P1.length; i++) { const p = P1[i], q = P1[(i + 1) % P1.length], d = [q[0] - p[0], q[1] - p[1]], L = Math.hypot(...d), u = [d[0] / L, d[1] / L], nn = [u[1], -u[0]];
        const out = inPoly(p[0] + nn[0] * 0.5, p[1] + nn[1] * 0.5, P1) ? [-nn[0], -nn[1]] : nn, f = { a: p, u, n: out, L };
        if (lod < 2) { g.push(facetM(f)); g.box('concrete_panel', -0.35, 0, -1.4, 0.35, STAD.fin, 0, { skip: 'yz', color: W }); g.pop(); } }
      extrude(g, 'concrete_panel', P1, STAD.fin - 3, STAD.fin, { color: W });
      const R0 = ring(STAD.roof0), R1 = ring(STAD.roof1);
      for (let i = 0; i < R0.length; i++) { const j = (i + 1) % R0.length;
        g.quad('lm_alu', [R0[i][0], STAD.fin, R0[i][1]], [R1[i][0], STAD.yRoof, R1[i][1]], [R1[j][0], STAD.yRoof, R1[j][1]], [R0[j][0], STAD.fin, R0[j][1]], { color: [1.2, 1.2, 1.2], double: true });
        if (lod < 2) g.quad('lm_alu', [R1[i][0], STAD.yRoof, R1[i][1]], [R1[i][0], STAD.yRoof - 1.2, R1[i][1]], [R1[j][0], STAD.yRoof - 1.2, R1[j][1]], [R1[j][0], STAD.yRoof, R1[j][1]], { color: [1.1, 1.1, 1.1], double: true }); }
      // stands: risers and treads from the pitch wall up to the back row; two tiers of colour
      const K = lod >= 2 ? 3 : lod ? 6 : 26, yA = 4.65, yB = STAD.yTop;
      for (let k = 0; k < K; k++) { const s0 = STAD.sIn + (STAD.sTop - STAD.sIn) * k / K, s1 = STAD.sIn + (STAD.sTop - STAD.sIn) * (k + 1) / K, A = ring(s0), B = ring(s1), y = yA + (yB - yA) * k / K, y1 = yA + (yB - yA) * (k + 1) / K;
        const col = k < K * 0.45 ? [0.12, 0.3, 0.75] : k < K * 0.5 ? [0.9, 0.9, 0.9] : [0.1, 0.24, 0.62];
        for (let i = 0; i < A.length; i++) { const j = (i + 1) % A.length;
          if (lod < 2) g.quad('concrete', [A[j][0], y, A[j][1]], [A[i][0], y, A[i][1]], [A[i][0], y1, A[i][1]], [A[j][0], y1, A[j][1]], { color: [0.75, 0.75, 0.74], double: true });
          g.quad(lod < 2 ? 'lm_seat' : 'lm_seat', [A[i][0], lod < 2 ? y1 : y, A[i][1]], [B[i][0], y1, B[i][1]], [B[j][0], y1, B[j][1]], [A[j][0], lod < 2 ? y1 : y, A[j][1]], { color: col, double: true }); } }
      // pitch wall (with the tunnel mouths), pitch, markings, goals
      for (const [a, b] of S.wall) { const d = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...d); if (L < 0.05) continue; const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n = [m[0] - c[0], m[1] - c[1]], nl = Math.hypot(...n);
        wallQuad(g, 'concrete', a, b, 0, yA + 0.9, [-n[0] / nl, -n[1] / nl], { color: [0.8, 0.8, 0.78] }); }
      cap(g, 'lm_pitch', S.Q, 0.15, true, { color: [0.95, 1.0, 0.95] });
      if (lod < 2) { for (let k = 0; k < 14; k++) if (k % 2) g.box('lm_pitch', c[0] - pl + k * 2 * pl / 14, 0.155, c[1] - pw, c[0] - pl + (k + 1) * 2 * pl / 14, 0.16, c[1] + pw, { only: 'Y', color: [1.25, 1.3, 1.2] });
        const line = (x0, z0, x1, z1) => g.box('plaster_white', Math.min(x0, x1) - 0.06, 0.165, Math.min(z0, z1) - 0.06, Math.max(x0, x1) + 0.06, 0.17, Math.max(z0, z1) + 0.06, { only: 'Y', color: [1.3, 1.3, 1.3] });
        line(c[0] - pl, c[1] - pw, c[0] + pl, c[1] - pw); line(c[0] - pl, c[1] + pw, c[0] + pl, c[1] + pw); line(c[0] - pl, c[1] - pw, c[0] - pl, c[1] + pw); line(c[0] + pl, c[1] - pw, c[0] + pl, c[1] + pw); line(c[0], c[1] - pw, c[0], c[1] + pw);
        for (const sg of [-1, 1]) { const x = c[0] + sg * pl, x1 = x - sg * 16.5; line(x1, c[1] - 20.15, x1, c[1] + 20.15); line(x, c[1] - 20.15, x1, c[1] - 20.15); line(x, c[1] + 20.15, x1, c[1] + 20.15);
          for (const z of [-3.66, 3.66]) g.bar('plaster_white', [x, 0, c[1] + z], [x, 2.44, c[1] + z], 0.06, 0.06, { seg: 6, color: [1.4, 1.4, 1.4] });
          g.bar('plaster_white', [x, 2.44, c[1] - 3.66], [x, 2.44, c[1] + 3.66], 0.06, 0.06, { seg: 6, color: [1.4, 1.4, 1.4] }); }
        if (!lod) for (let k = 0; k < 24; k++) { const a0 = k / 24 * Math.PI * 2, a1 = (k + 1) / 24 * Math.PI * 2; g.bar('plaster_white', [c[0] + Math.cos(a0) * 9.15, 0.17, c[1] + Math.sin(a0) * 9.15], [c[0] + Math.cos(a1) * 9.15, 0.17, c[1] + Math.sin(a1) * 9.15], 0.06, 0.06, { seg: 3, color: [1.3, 1.3, 1.3] }); } }
    }
    return { draw, phys };
  },
  grid(spec, F) {
    const S = stadGeo(F), { nx, nz } = spec, out = cellsIn(spec, inset(F.P, STAD.glassIn)), fm = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; if ((out[i + j * nx] && !inPoly(x, z, S.Qc)) || (spec.mask[i + j * nx] && S.tcell(i, j))) fm[i + j * nx] = 1; }
    const inner = (i, j) => inPoly((i + 0.5) * CELL, (j + 0.5) * CELL, S.Qc);
    const piece = (i, j, axis, face, side) => { const oi = axis === 1 ? (face > 0 ? i : i - 1) : i, oj = axis === 0 ? (face > 0 ? j : j - 1) : j; return inner(oi, oj) ? 'wall' : 'win_tall'; };
    const doors = []; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2 + 0.13; let p = null; for (let d = 40; d < 140; d += 0.5) { const q = [S.c[0] + Math.cos(a) * d, S.c[1] + Math.sin(a) * d]; if (!inPoly(q[0], q[1], inset(F.P, STAD.glassIn))) { p = q; break; } } if (p) doors.push(p); }
    for (const T of S.tunnels) { const m = (T.lo + T.hi) / 2; let p = null; for (let d = 30; d < 120; d += 0.25) { const q = T.axis === 'x' ? [S.c[0] + T.sg * d, m] : [m, S.c[1] + T.sg * d]; if (!inPoly(q[0], q[1], S.Q)) { p = q; break; } } if (p) doors.push(p); }
    const cuts = []; for (let i = 12; i < nx - 6; i += 14) cuts.push([1, i, 4]); for (let j = 12; j < nz - 6; j += 14) cuts.push([0, j, 4]);
    const typeAt = (i, j, n) => (S.tcell(i, j) ? 'corridor' : n <= 3 ? 'bath' : n <= 24 ? 'office' : n <= 80 ? 'shop' : 'lm_foyer');
    const bp = hall(spec, keepLargest(fm, nx, nz), { style: 'lm_stadium', h: 4.5, piece, doors, door: 'door_glass', cuts, typeAt });
    // the tunnels stay open through the partitions
    const L = bp.levels[0]; L.walls = L.walls.filter((w) => w[3] !== 0 || !(w[2] === 1 ? S.tcell(w[0] - 1, w[1]) && S.tcell(w[0], w[1]) : S.tcell(w[0], w[1] - 1) && S.tcell(w[0], w[1])));
    return bp;
  },
});

// ==============================================================================================================================
// Amir Timur Museum (1996): a round white hall ringed by slender columns under a deep cornice band, a second, set-back storey,
// and on top the ribbed blue dome with a gilded finial.
// ==============================================================================================================================
defStyle('lm_museum', { ext: 'marble', extTint: WHITE, int: 'plaster_white', plinth: 'marble', plinthTint: [0.8, 0.78, 0.76], plinthH: 0.4, floor: 'marble', floorTint: [0.85, 0.82, 0.78],
  frames: [hex(0x8a7a52)], glassLit: 0.35, window: { w: 1.2, h: 3.2, sill: 0.3 } });
const MUS = { c: [36.75, 36.75], rG: 32.2, rC: 34.4, nC: 32, colTop: 13.5, band: 16.5, r2: 27, top2: 22.5, rD: 17.5, drum: 25, rise: 13.5 };
defLandmark('timurid_museum', {
  height: 45,
  model() {
    const { c, rC, nC } = MUS, phys = new Phys(), ringP = (r, n) => Array.from({ length: n }, (_, k) => [c[0] + Math.cos(-k / n * Math.PI * 2) * r, c[1] + Math.sin(-k / n * Math.PI * 2) * r]);
    for (let k = 0; k < nC; k++) { const a = (k + 0.5) / nC * Math.PI * 2; phys.post(c[0] + Math.cos(a) * rC, c[1] + Math.sin(a) * rC, 0.75, 0, MUS.colTop, [1, 0], 0.75); }
    function draw(g, lod) {
      const W = WHITE, n = lod >= 2 ? 24 : 64;
      // glass wall of the ground hall (grid walls inside), columns, the deep band with a frieze line
      if (lod >= 2) extrude(g, 'lm_glass', ringP(MUS.rG, n), 0, MUS.colTop);
      else g.cyl('lm_glass', c[0], c[1], 4.65, MUS.colTop, MUS.rG + 0.1, MUS.rG + 0.1, { seg: n });
      for (let k = 0; k < nC; k++) { const a = (k + 0.5) / nC * Math.PI * 2; column(g, lod, c[0] + Math.cos(a) * rC, c[1] + Math.sin(a) * rC, 0.15, MUS.colTop, 0.62, W); }
      g.cyl('marble', c[0], c[1], MUS.colTop, MUS.band, rC + 0.9, rC + 0.9, { seg: n, color: W });
      g.lathe('marble', c[0], c[1], [[MUS.rG, MUS.colTop], [rC + 0.9, MUS.colTop]], { seg: n, color: W.map((v) => v * 0.85) });
      if (lod < 2) { g.cyl('marble', c[0], c[1], MUS.band - 0.5, MUS.band, rC + 1.25, rC + 1.25, { seg: n, color: W }); g.lathe('marble', c[0], c[1], [[rC + 0.9, MUS.band - 0.5], [rC + 1.25, MUS.band - 0.5]], { seg: n, color: W });
        g.cyl('lm_dome_blue', c[0], c[1], MUS.colTop + 1.2, MUS.colTop + 1.8, rC + 0.95, rC + 0.95, { seg: n }); }
      g.lathe('marble', c[0], c[1], [[rC + 1.25, MUS.band], [MUS.r2, MUS.band]], { seg: n, color: [0.95, 0.95, 0.95] });
      // the set-back upper storey: tall windows between pilasters
      g.cyl('marble', c[0], c[1], MUS.band, MUS.top2, MUS.r2, MUS.r2, { seg: n, color: W });
      if (lod < 2) for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; g.push(M.mul(M.translate(c[0] + Math.cos(a) * (MUS.r2 + 0.03), 0, c[1] + Math.sin(a) * (MUS.r2 + 0.03)), M.rotY(Math.PI / 2 - a)));
        g.box('lm_glass', -1.1, MUS.band + 1.2, 0, 1.1, MUS.top2 - 1.2, 0.02, { only: 'Z' }); g.pop(); }
      g.cyl('marble', c[0], c[1], MUS.top2, MUS.top2 + 0.7, MUS.r2 + 0.6, MUS.r2 + 0.6, { seg: n, color: W });
      g.lathe('marble', c[0], c[1], [[MUS.r2 + 0.6, MUS.top2 + 0.7], [MUS.rD + 0.5, MUS.top2 + 0.7]], { seg: n, color: [0.95, 0.95, 0.95] });
      // drum, blue ribbed dome, finial
      g.cyl('marble', c[0], c[1], MUS.top2 + 0.7, MUS.drum, MUS.rD + 0.5, MUS.rD + 0.5, { seg: n, color: W });
      if (lod < 2) g.cyl('lm_dome_blue', c[0], c[1], MUS.drum - 1.0, MUS.drum - 0.4, MUS.rD + 0.55, MUS.rD + 0.55, { seg: n });
      const prof = []; for (let i = 0; i <= 10; i++) { const t = i / 10; prof.push([Math.max(0.6, MUS.rD * Math.cos(t * Math.PI / 2)), MUS.drum + MUS.rise * Math.sin(t * Math.PI / 2)]); }
      dome(g, lod, c[0], c[1], prof, 'lm_dome_blue', [1, 1, 1], 32, WHITE);
      const yt = MUS.drum + MUS.rise; g.cyl('gold', c[0], c[1], yt - 0.4, yt + 1.2, 1.0, 0.25, { seg: 12 });
      if (lod < 2) { g.cyl('gold', c[0], c[1], yt + 1.2, yt + 3.5, 0.12, 0.05, { seg: 6 }); g.cyl('gold', c[0], c[1], yt + 1.6, yt + 2.3, 0.5, 0.5, { seg: 10 }); }
    }
    return { draw, phys };
  },
  grid(spec) {
    const { nx, nz } = spec, fm = new Uint8Array(nx * nz), c = MUS.c;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { let ok = true; for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) if (Math.hypot(a * CELL - c[0], b * CELL - c[1]) > MUS.rG - 0.4) ok = false; if (ok) fm[i + j * nx] = 1; }
    const doors = []; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; doors.push([c[0] + Math.cos(a) * MUS.rG, c[1] + Math.sin(a) * MUS.rG]); }
    const inner = (i, j) => Math.hypot((i + 0.5) * CELL - c[0], (j + 0.5) * CELL - c[1]) < 13;
    const typeAt = (i, j, n) => (inner(i, j) ? 'lm_hall' : n > 60 ? 'lm_foyer' : n <= 3 ? 'bath' : n <= 30 ? 'office' : 'storage');
    const bp = hall(spec, fm, { style: 'lm_museum', h: 4.5, piece: 'win_tall', doors, door: 'door_glass', cuts: [], typeAt });
    // the central round exhibition hall, four wide openings
    const L = bp.levels[0], f = L.floor, at = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && f[i + j * nx];
    const ax = (i, j) => Math.abs((i + 0.5) * CELL - c[0]) < 2.3 || Math.abs((j + 0.5) * CELL - c[1]) < 2.3;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { if (!at(i, j)) continue;
      if (at(i + 1, j) && inner(i, j) !== inner(i + 1, j)) L.walls.push([i + 1, j, 1, 0, ax(i, j) ? 'door' : 'wall', null]);
      if (at(i, j + 1) && inner(i, j) !== inner(i, j + 1)) L.walls.push([i, j + 1, 0, 0, ax(i, j) ? 'door' : 'wall', null]); }
    return bp;
  },
});

// ==============================================================================================================================
// Shared pieces for the modern landmarks: curtain walls, rounded plans, a ground hall with shops
// ==============================================================================================================================
defMaterial('lm_glass_blue', { color: [0.1, 0.17, 0.24], rough: 0.06, metal: 0.9 });                // blue-green tower glass
defMaterial('lm_panel', { color: [0.86, 0.86, 0.84], rough: 0.4, metal: 0.25 });                   // light metal / stone cladding
// a rectangle with rounded corners (n segments per corner), counter-clockwise like the map outlines
export function roundRect(x0, z0, x1, z1, r, n = 4) {
  const P = [], C = [[x1 - r, z1 - r, 0], [x0 + r, z1 - r, 1], [x0 + r, z0 + r, 2], [x1 - r, z0 + r, 3]];
  for (const [cx, cz, q] of C) for (let k = 0; k <= n; k++) { const a = (q + k / n) * Math.PI / 2; P.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return P;
}
// curtain wall on outline P from y0 to y1: glass, floor bands every st, mullions every bay (white fins of depth fin when o.fin)
export function curtain(g, lod, P, y0, y1, o = {}) {
  const { glass = 'lm_glass_blue', mat = 'lm_panel', col = [1.15, 1.15, 1.15], st = 4.2, bay = 1.5, band = 0.35, fin = 0.12, finW = 0.12 } = o;
  extrude(g, glass, P, y0, y1, { color: o.glassCol });
  if (lod >= 2) return;
  for (const f of facets(P)) { g.push(facetM(f));
    if (!lod || o.bandsLod1) for (let y = y0 + st; y < y1 - 0.5; y += st) g.box(mat, 0, y - band / 2, 0, f.L, y + band / 2, 0.08, { skip: 'z', color: col });
    const n = Math.max(1, Math.round(f.L / bay)), step = lod ? Math.max(1, o.lod1Every || 3) : 1;
    for (let k = 0; k < n; k += step) { const u = k * f.L / n; g.box(mat, u - finW, y0, 0, u + finW, o.finTop ?? y1, fin, { skip: 'yz', color: col }); }
    g.pop(); }
}
// the ground storey of a large modern building: perimeter of glass (o.piece), doors spaced along the long facets, a grid of
// partitions; the largest room is o.main, the others shops / offices / baths by size and a stable mix
export function shopHall(spec, F, o = {}) {
  const P = inset(F.P, o.in ?? 1.2), fm = keepLargest(cellsIn(spec, P), spec.nx, spec.nz), doors = [];
  for (const f of facets(P)) { if (f.L < 10) continue; const n = Math.max(1, Math.round(f.L / (o.doorEvery || 30))); for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; doors.push([f.a[0] + f.u[0] * f.L * t - f.n[0] * 0.5, f.a[1] + f.u[1] * f.L * t - f.n[1] * 0.5]); } }
  const cuts = []; const ev = o.cutEvery || 16; for (let i = ev; i < spec.nx - 4; i += ev) cuts.push([1, i, 5]); for (let j = ev; j < spec.nz - 4; j += ev) cuts.push([0, j, 5]);
  const mix = o.mix || ['mkt_clothes', 'mkt_phones', 'mkt_shoes', 'mkt_home', 'mkt_pharm', 'mkt_clothes'];
  const typeAt = o.typeAt || ((i, j, n) => (n <= 3 ? 'bath' : n <= 12 ? 'office' : n > 160 ? (o.main || 'lm_lobby') : mix[((i * 7 + j * 13) >> 2) % mix.length]));
  return hall(spec, fm, { style: o.style, h: o.h || 4.5, piece: o.piece || 'win_tall', doors, door: o.door || 'door_glass', cuts: o.cuts || cuts, typeAt });
}

// ==============================================================================================================================
// Nest One (2023): the tallest tower of the country, 266.5 m, a slim glass shaft with rounded corners and white vertical fins
// running past its roof as an open crown, a 36 m antenna mast on top; a five-storey glass podium, the tower at its west end.
// ==============================================================================================================================
defStyle('lm_nest', { ext: 'concrete_panel', extTint: [1.12, 1.12, 1.12], int: 'plaster_white', plinth: 'marble', plinthTint: [0.5, 0.5, 0.5], plinthH: 0.3, floor: 'marble', floorTint: [0.85, 0.84, 0.82],
  frames: [hex(0xc8cacc)], glassLit: 0.35, window: { w: 1.3, h: 3.6, sill: 0.2 } });
const NEST = { pod: 21.5, top: 230.5, spire: 266.5, glassTop: 220, tower: [5, 9.5, 50, 52], r: 7 };
defLandmark('nest_one', {
  height: NEST.spire,
  model(F) {
    const Pp = inset(F.P, 0.6), [x0, z0, x1, z1] = NEST.tower, T = roundRect(x0, z0, x1, z1, NEST.r, 4), Tc = roundRect(x0 + 3, z0 + 3, x1 - 3, z1 - 3, NEST.r - 2, 3);
    function draw(g, lod) {
      // podium: glass with white mullions and a deep roof edge
      curtain(g, lod, Pp, lod >= 2 ? 0 : 4.65, NEST.pod, { st: 4.2, bay: 3, fin: 0.3, finW: 0.15, glass: 'lm_glass' });
      extrude(g, 'lm_panel', Pp, NEST.pod, NEST.pod + 1.4, { color: [1.2, 1.2, 1.2] }); cap(g, 'concrete_cracked', Pp, NEST.pod + 1.4, true, { color: [0.7, 0.7, 0.68] });
      if (lod < 2) cap(g, 'lm_panel', Pp, 4.65, false, { color: [0.9, 0.9, 0.9] });
      // tower: glass shaft, fins full height past the glass (the crown), a set-back roof box inside the crown
      curtain(g, lod, T, NEST.pod + 1.4, NEST.glassTop, { st: 13.2, band: 0.25, bay: 1.6, fin: 0.55, finW: 0.14, finTop: NEST.top, lod1Every: 2 });
      cap(g, 'concrete_cracked', T, NEST.glassTop, true, { color: [0.6, 0.6, 0.6] });
      extrude(g, 'lm_glass_blue', Tc, NEST.glassTop, NEST.top - 6); cap(g, 'lm_panel', Tc, NEST.top - 6, true);
      if (lod >= 2) extrude(g, 'lm_panel', T, NEST.glassTop, NEST.top, { color: [1.2, 1.2, 1.2] });
      else for (const f of facets(T)) { g.push(facetM(f)); g.box('lm_panel', 0, NEST.top - 1.2, 0, f.L, NEST.top, 0.55, { skip: 'z', color: [1.2, 1.2, 1.2] }); g.pop(); }
      { const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; g.cyl('lm_panel', cx, cz, NEST.top - 6, NEST.top + 3, 2.2, 1.6, { seg: lod ? 6 : 10, color: [1.2, 1.2, 1.2] });
        g.cyl('lm_panel', cx, cz, NEST.top + 3, NEST.spire, 1.0, 0.15, { seg: lod ? 4 : 8, color: [1.2, 1.2, 1.2] }); }
    }
    return { draw, phys: new Phys() };
  },
  grid(spec, F) {
    const [x0, z0, x1, z1] = NEST.tower;
    return shopHall(spec, F, { style: 'lm_nest', main: 'lm_lobby', typeAt: (i, j, n) => { const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; return x > x0 && x < x1 && z > z0 && z < z1 ? 'lm_lobby' : n <= 3 ? 'bath' : n <= 12 ? 'office' : ['mkt_clothes', 'mkt_phones', 'mkt_shoes', 'mkt_home'][((i * 7 + j * 13) >> 2) % 4]; } });
  },
});

// ==============================================================================================================================
// Hilton Tashkent City (2022): a 90 m glass tower with rounded ends and white storey bands, on a three-storey podium.
// ==============================================================================================================================
defStyle('lm_hilton', { ext: 'concrete_panel', extTint: [1.05, 1.03, 1.0], int: 'plaster_white', plinth: 'marble', plinthTint: [0.45, 0.45, 0.45], plinthH: 0.3, floor: 'marble', floorTint: [0.8, 0.78, 0.75],
  frames: [hex(0x55585a)], glassLit: 0.35, window: { w: 1.3, h: 3.6, sill: 0.2 } });
const HIL = { pod: 14, top: 90 };
defLandmark('hilton', {
  height: HIL.top + 2,
  model(F) {
    const D = F.D0, Pp = inset(F.P, 0.6), T = toBp({ rec: D.rec, tile: D.tile, poly: D.tower }), Ti = inset(T, 1.2);
    function draw(g, lod) {
      // podium: stone piers between tall glass, a flat roof terrace
      for (const f of facets(Pp)) { if (f.L < 3) { wallQuad(g, 'lm_panel', f.a, f.b, 0, HIL.pod, f.n, { color: [1.0, 0.98, 0.94] }); continue; }
        facade(g, lod, f, { y0: lod >= 2 ? 0 : 4.65, y1: HIL.pod, mat: 'lm_panel', col: [1.0, 0.98, 0.94], st: HIL.pod - 4.65, bay: 4.5, win: 3.4, sill: 0.3, head: 0.6, pil: 0.4, glass: 'lm_glass' }); }
      if (lod < 2) cap(g, 'lm_panel', Pp, 4.65, false, { color: [0.9, 0.9, 0.9] });
      cap(g, 'concrete_cracked', Pp, HIL.pod, true, { color: [0.7, 0.7, 0.68] });
      // tower: glass with white storey bands and a lighter crown band
      curtain(g, lod, T, HIL.pod, HIL.top - 3, { st: 3.4, bay: 3.0, fin: 0.1, band: 0.7, bandsLod1: true, glass: 'lm_glass_blue' });
      extrude(g, 'lm_panel', T, HIL.top - 3, HIL.top, { color: [1.2, 1.2, 1.2] }); cap(g, 'concrete_cracked', T, HIL.top, true, { color: [0.6, 0.6, 0.6] });
      if (lod < 2) { extrude(g, 'lm_panel', Ti, HIL.top, HIL.top + 2.5, { color: [0.9, 0.9, 0.9] }); cap(g, 'lm_panel', Ti, HIL.top + 2.5, true); }
    }
    return { draw, phys: new Phys() };
  },
  grid(spec, F) { return shopHall(spec, F, { style: 'lm_hilton', main: 'lm_lobby', mix: ['office', 'lm_foyer', 'mkt_clothes'] }); },
});

// ==============================================================================================================================
// Tashkent City Mall (2021): a long low mall, its fronts of vertical light lamellas over glass, double-height glazed entrance
// portals in the middle of the long sides, a dark fascia band on top.
// ==============================================================================================================================
defStyle('lm_mall', { ext: 'concrete_panel', extTint: [1.08, 1.06, 1.02], int: 'plaster_white', plinth: 'concrete', plinthTint: [0.5, 0.5, 0.5], plinthH: 0.3, floor: 'tiles_floor', floorTint: [0.9, 0.88, 0.85],
  frames: [hex(0x3c3e40)], glassLit: 0.4, window: { w: 1.3, h: 3.6, sill: 0.2 } });
const CMALL = { top: 17.5, fascia: 3.2, col: [1.1, 0.86, 0.58] };
defLandmark('city_mall', {
  height: CMALL.top + 4,
  model(F) {
    const P = inset(F.P, 1.9), longest = facets(P).map((f) => f.L).sort((a, b) => b - a).slice(0, 2);
    function draw(g, lod) {
      extrude(g, 'lm_glass_blue', P, lod >= 2 ? 0 : 4.65, CMALL.top - CMALL.fascia);
      if (lod < 2) for (const f of facets(P)) { if (f.L < 4) continue; g.push(facetM(f));
        const portal = f.L >= longest[1] && f.L > 34, pm = f.L / 2, n = Math.round(f.L / 1.2);
        for (let k = 0; k <= n; k++) { const u = k * f.L / n; if (portal && Math.abs(u - pm) < 9) continue; if (lod && k % 2) continue;
          g.box('lm_panel', u - 0.18, 4.65, 0, u + 0.18, CMALL.top - CMALL.fascia, 0.7, { skip: 'yz', color: CMALL.col }); }
        g.box('lm_panel', 0, 4.65, 0, f.L, 5.2, 0.7, { skip: 'z', color: CMALL.col });
        if (portal) { g.box('lm_panel', pm - 9.6, 0, 0, pm - 9, CMALL.top + 1.5, 1.6, { skip: 'yz', color: [0.3, 0.3, 0.32] }); g.box('lm_panel', pm + 9, 0, 0, pm + 9.6, CMALL.top + 1.5, 1.6, { skip: 'yz', color: [0.3, 0.3, 0.32] });
          g.box('lm_panel', pm - 9.6, CMALL.top - 0.5, 0, pm + 9.6, CMALL.top + 1.5, 1.6, { skip: 'z', color: [0.3, 0.3, 0.32] }); }
        g.pop(); }
      extrude(g, 'lm_panel', P, CMALL.top - CMALL.fascia, CMALL.top, { color: [0.32, 0.32, 0.34] });
      if (lod < 2) cap(g, 'lm_panel', P, 4.65, false, { color: [0.9, 0.9, 0.9] });
      cap(g, 'concrete_cracked', P, CMALL.top, true, { color: [0.7, 0.7, 0.68] });
      if (lod < 2) { const c = centroid(P); g.box('lm_glass', c[0] - 30, CMALL.top, c[1] - 12, c[0] + 30, CMALL.top + 2.2, c[1] + 12, { skip: 'y', color: [1, 1, 1] }); }   // atrium skylight
    }
    return { draw, phys: new Phys() };
  },
  grid(spec, F) { return shopHall(spec, F, { style: 'lm_mall', main: 'mkt_hall', doorEvery: 40, in: 2.4 }); },
});

// ------------------------------------------------------------------------------------------------------------------------------
// More helpers: an outline clipped to a box (Sutherland-Hodgman; convex box, any simple outline), the bounding box of an outline
// ------------------------------------------------------------------------------------------------------------------------------
export function clipBox(P, x0, z0, x1, z1) {
  let out = P;
  for (const [ax, v, keep] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) {
    const inp = out; out = []; if (!inp.length) break;
    const ins = (p) => (p[ax] - v) * keep >= 0;
    for (let i = 0; i < inp.length; i++) { const a = inp[i], b = inp[(i + 1) % inp.length];
      if (ins(a)) out.push(a);
      if (ins(a) !== ins(b)) { const t = (v - a[ax]) / (b[ax] - a[ax]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }
  }
  return out;
}
export const bbox = (P) => P.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [1e9, 1e9, -1e9, -1e9]);
// a clock face on a facet frame (local x along, z out): stone ring, light dial, twelve marks, two hands (fixed at ten past ten)
function clockFace(g, lod, u, y, r, col = [1.3, 1.25, 1.1]) {
  g.push(M.mul(M.translate(u, y, 0), M.rotX(Math.PI / 2))); g.cyl('marble', 0, 0, -0.1, 0.04, r * 1.12, r * 1.12, { seg: lod ? 12 : 32, color: [0.75, 0.7, 0.6] });
  if (!lod) g.cyl('marble', 0, 0, 0.04, 0.06, r, r, { seg: 32, color: col }); g.pop();
  if (lod) return;
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; g.box('lm_gilt', u + Math.sin(a) * r * 0.85 - 0.05, y + Math.cos(a) * r * 0.85 - 0.12, 0.06, u + Math.sin(a) * r * 0.85 + 0.05, y + Math.cos(a) * r * 0.85 + 0.12, 0.1, { only: 'Z' }); }
  g.bar('lm_gilt', [u, y, 0.12], [u + r * 0.45, y + r * 0.35, 0.12], 0.05, 0.05, { seg: 4 }); g.bar('lm_gilt', [u, y, 0.14], [u - r * 0.6, y + r * 0.45, 0.14], 0.035, 0.035, { seg: 4 });
}

// ==============================================================================================================================
// Tashkent (North) railway station: the long modernist station of 1957-61 rebuilt after 1966 and re-clad since independence:
// two tall storeys of stone piers and tall windows under a turquoise tiled frieze and a white cornice, the central concourse a
// higher glass hall with a clock on its fronts. Notes: design/research/landmarks/NOTES.md.
// ==============================================================================================================================
defStyle('lm_station', { ext: 'marble', extTint: [1.02, 1.0, 0.95], int: 'plaster_white', plinth: 'marble', plinthTint: [0.55, 0.55, 0.55], plinthH: 0.5, floor: 'marble', floorTint: [0.86, 0.84, 0.8],
  frames: [hex(0x3a4a52)], glassLit: 0.35, window: { w: 1.3, h: 3.6, sill: 0.2 } });
const STN = { body: 12.5, frieze: 2.6, hall: [150, 225], hallTop: 21 };
function stationBody(g, lod, P, o) {
  const { top, frieze, bay = 4.5 } = o;
  for (const f of facets(P)) {
    if (f.L < 3 || lod >= 2) { wallQuad(g, 'marble', f.a, f.b, 0, top, f.n, { color: [1.02, 1.0, 0.95] }); continue; }
    facade(g, lod, f, { y0: lod ? 0 : 4.65, y1: top - frieze, mat: 'marble', col: [1.02, 1.0, 0.95], st: (top - frieze - 4.65) / 1, bay, win: bay * 0.62, sill: 0.4, head: 0.9, pil: 0.45, glass: 'lm_glass' });
    if (!lod) facade(g, lod, f, { y0: 0, y1: 4.65, mat: 'marble', col: [1.02, 1.0, 0.95], st: 4.65, bay, win: bay * 0.7, sill: 0.15, head: 0.6, pil: 0, glass: 'lm_glass' });
    g.push(facetM(f)); g.box('lm_dome_turq', 0, top - frieze, -0.2, f.L, top - 0.5, 0.12, { skip: 'z', color: [1, 1, 1] });
    if (!lod) for (let u = 0.9; u < f.L - 0.5; u += 1.8) g.box('marble', u - 0.05, top - frieze + 0.3, 0.12, u + 0.05, top - 0.8, 0.16, { only: 'Z', color: [1.1, 1.08, 1.0] });   // tile joints / lattice ribs
    g.box('marble', -0.1, top - 0.5, -0.2, f.L + 0.1, top, 0.35, { skip: 'z', color: [1.1, 1.08, 1.02] }); g.pop();
  }
  cap(g, 'concrete_cracked', P, top, true, { color: [0.7, 0.7, 0.68] });
  if (lod < 2) cap(g, 'lm_panel', P, 4.65, false, { color: [0.9, 0.9, 0.9] });
}
defLandmark('station', {
  height: STN.hallTop + 2,
  model(F) {
    const P = inset(F.P, 0.6), H = clipBox(inset(F.P, 2.2), STN.hall[0], -10, STN.hall[1], 100);
    function draw(g, lod) {
      stationBody(g, lod, P, { top: STN.body, frieze: STN.frieze });
      curtain(g, lod, H, STN.body, STN.hallTop - 1.5, { st: 4.4, bay: 2.2, fin: 0.25, finW: 0.12, glass: 'lm_glass_blue', lod1Every: 3 });
      extrude(g, 'marble', H, STN.hallTop - 1.5, STN.hallTop, { color: [1.1, 1.08, 1.02] }); cap(g, 'concrete_cracked', H, STN.hallTop, true, { color: [0.7, 0.7, 0.68] });
      if (lod < 2) for (const f of facets(H)) { if (f.L < 30) continue; g.push(facetM(f)); clockFace(g, lod, f.L / 2, STN.hallTop - 5, 2.2); g.pop(); }
    }
    return { draw, phys: new Phys() };
  },
  grid(spec, F) { return shopHall(spec, F, { style: 'lm_station', main: 'lm_foyer', doorEvery: 36, mix: ['mkt_clothes', 'mkt_phones', 'office', 'lm_foyer'] }); },
});

// ==============================================================================================================================
// South railway station (Janubiy vokzal, rebuilt 2011): a light stone front of tall windows between piers, the central concourse
// a glass hall under a barrel vault of glass ribs standing above the roof.
// ==============================================================================================================================
const SST = { body: 14, frieze: 2.2, hall: [44, 74], hallTop: 18.5, rise: 5 };
defLandmark('south_station', {
  height: SST.hallTop + SST.rise + 1,
  model(F) {
    const P = inset(F.P, 0.6), H = clipBox(inset(F.P, 1.2), SST.hall[0], -10, SST.hall[1], 100), [hx0, hz0, hx1, hz1] = bbox(H);
    function draw(g, lod) {
      stationBody(g, lod, P, { top: SST.body, frieze: SST.frieze, bay: 4 });
      curtain(g, lod, H, lod >= 2 ? SST.body : 0, SST.hallTop, { st: 4.6, bay: 2.5, fin: 0.25, finW: 0.12, glass: 'lm_glass_blue', lod1Every: 2 });
      cap(g, 'concrete_cracked', H, SST.hallTop, true, { color: [0.7, 0.7, 0.68] });
      // the vault: its axis across the hall (z), the arch seen on both fronts
      const n = lod >= 2 ? 4 : lod ? 8 : 16, cx = (hx0 + hx1) / 2, R = (hx1 - hx0) / 2, arc = (k) => { const a = Math.PI * k / n; return [cx - Math.cos(a) * R, SST.hallTop + Math.sin(a) * SST.rise]; };
      for (let k = 0; k < n; k++) { const [x0, y0] = arc(k), [x1, y1] = arc(k + 1);
        g.quad('lm_glass_blue', [x0, y0, hz1], [x1, y1, hz1], [x1, y1, hz0], [x0, y0, hz0]);
        for (const z of [hz0, hz1]) { const s = z === hz0 ? -1 : 1; g.tri('lm_glass_blue', s > 0 ? [cx, SST.hallTop, z] : [cx, SST.hallTop, z], s > 0 ? [x1, y1, z] : [x0, y0, z], s > 0 ? [x0, y0, z] : [x1, y1, z]); }
        if (lod < 2) g.bar('lm_panel', [x0, y0, hz0], [x0, y0, hz1], 0.12, 0.12, { seg: 4, color: [1.2, 1.2, 1.2] }); }
      if (lod < 2) for (const z of [hz0, hz1]) for (let k = 0; k < n; k++) { const [x0, y0] = arc(k), [x1, y1] = arc(k + 1); g.bar('lm_panel', [x0, y0, z], [x1, y1, z], 0.3, 0.3, { seg: 4, color: [1.2, 1.2, 1.2] }); }
      if (lod < 2) for (const f of facets(H)) { if (f.L < 20) continue; g.push(facetM(f)); clockFace(g, lod, f.L / 2, SST.hallTop - 2.6, 1.6); g.pop(); }
    }
    return { draw, phys: new Phys() };
  },
  grid(spec, F) { return shopHall(spec, F, { style: 'lm_station', main: 'lm_foyer', doorEvery: 24, mix: ['mkt_phones', 'office', 'lm_foyer'] }); },
});

// ==============================================================================================================================
// TsUM (1974): the central department store, four storeys; a glazed ground storey under a deep white sun-screen of close
// vertical fins and storey ledges wrapping the upper floors, a dark band with the name at the top.
// ==============================================================================================================================
defStyle('lm_tsum', { ext: 'concrete_precast', extTint: [1.1, 1.08, 1.02], int: 'plaster_white', plinth: 'marble', plinthTint: [0.5, 0.5, 0.5], plinthH: 0.3, floor: 'tiles_floor', floorTint: [0.9, 0.88, 0.85],
  frames: [hex(0x3a3c3e)], glassLit: 0.4, window: { w: 1.3, h: 3.6, sill: 0.2 } });
const TSUM = { g: 5.2, top: 18.5, band: 1.6, st: 4.4, fin: 0.9 };
defLandmark('tsum', {
  height: TSUM.top + 1,
  model(F) {
    const P = inset(F.P, 0.6), Pi = inset(F.P, 1.6);
    function draw(g, lod) {
      extrude(g, 'lm_glass', Pi, lod >= 2 ? 0 : 4.65, TSUM.g); if (lod < 2) cap(g, 'lm_panel', Pi, 4.65, false, { color: [0.9, 0.9, 0.9] });
      g.push(M.translate(0, 0, 0)); cap(g, 'lm_panel', P, TSUM.g, false, { color: [0.85, 0.85, 0.85] }); g.pop();
      extrude(g, 'lm_glass', Pi, TSUM.g, TSUM.top - TSUM.band);
      for (const f of facets(P)) { g.push(facetM(f));
        g.box('concrete_precast', 0, TSUM.g, -0.1, f.L, TSUM.g + 0.6, 0.1, { skip: 'z', color: [1.15, 1.12, 1.05] });
        if (lod < 2) { for (let y = TSUM.g + TSUM.st; y < TSUM.top - TSUM.band - 1; y += TSUM.st) if (!lod) g.box('concrete_precast', 0, y - 0.15, -1.0, f.L, y + 0.15, 0, { skip: 'z', color: [1.1, 1.08, 1.02] });
          const n = Math.max(1, Math.round(f.L / TSUM.fin)); for (let k = 0; k <= n; k += lod ? 2 : 1) { const u = Math.min(f.L - 0.1, Math.max(0.1, k * f.L / n)); g.box('concrete_precast', u - 0.09, TSUM.g + 0.6, -1.0, u + 0.09, TSUM.top - TSUM.band, 0, { skip: 'yz', color: [1.15, 1.12, 1.05] }); } }
        else g.box('concrete_precast', 0, TSUM.g, -0.1, f.L, TSUM.top - TSUM.band, 0, { only: 'Z', color: [1.0, 0.98, 0.94] });
        g.box('lm_panel', 0, TSUM.top - TSUM.band, -1.0, f.L, TSUM.top, 0, { skip: 'z', color: [0.3, 0.3, 0.32] });
        g.pop(); }
      cap(g, 'concrete_cracked', P, TSUM.top, true, { color: [0.7, 0.7, 0.68] });
    }
    return { draw, phys: new Phys() };
  },
  grid(spec, F) { return shopHall(spec, F, { style: 'lm_tsum', main: 'mkt_hall', doorEvery: 30, in: 1.6, mix: ['mkt_clothes', 'mkt_shoes', 'mkt_home', 'mkt_phones'] }); },
});

// ==============================================================================================================================
// Tashkent Chimes (1947): the white clock tower by the square, about 30 m: a square shaft clad in carved ganch lattice over a
// low arcaded base, a clock on each face, an open lantern of pointed arches, a small ribbed dome and a gilt spire.
// ==============================================================================================================================
defStyle('lm_chimes', { ext: 'marble', extTint: [1.15, 1.13, 1.08], int: 'plaster_white', plinth: 'marble', plinthTint: [0.7, 0.7, 0.68], plinthH: 0.4, floor: 'marble', floorTint: [0.9, 0.88, 0.85],
  frames: [hex(0x6a5a40)], glassLit: 0.3, window: { w: 1.2, h: 2.8, sill: 0.8 } });
const CHM = { base: 5.5, shaft: 21, clock: 24.5, lantern: 27.5, dome: 30, spire: 33.5, w: 3.0 };
defLandmark('chimes', {
  height: CHM.spire,
  model(F) {
    const P = inset(F.P, 0.6), c = centroid(P), T = [[c[0] - CHM.w, c[1] - CHM.w], [c[0] + CHM.w, c[1] - CHM.w], [c[0] + CHM.w, c[1] + CHM.w], [c[0] - CHM.w, c[1] + CHM.w]];
    const Tc = inset(T, -0.35), Tl = inset(T, 0.3), phys = new Phys();
    function draw(g, lod) {
      const W = [1.15, 1.13, 1.08];
      for (const f of facets(P)) { if (lod >= 2 || f.L < 4) { wallQuad(g, 'lm_white', f.a, f.b, 0, CHM.base, f.n, { color: W }); continue; }
        g.push(facetM(f)); const n = Math.max(1, Math.round(f.L / 3.2)), bw = f.L / n;
        g.box('lm_white', 0, 0, -0.4, f.L, CHM.base, 0, { only: 'Z', color: W });
        for (let k = 0; k < n; k++) { const u = (k + 0.5) * bw; g.box('lm_glass', u - bw * 0.3, 0.4, 0.01, u + bw * 0.3, 3.4, 0.02, { only: 'Z' });
          if (!lod) for (let s = 0; s < 4; s++) g.box('lm_white', u - bw * 0.3 + s * 0.12 * bw * 0.3 / 0.3 * 0.3, 3.4 + s * 0.22, 0, u + bw * 0.3 - s * 0.12 * bw, 3.62 + s * 0.22, 0.1, { only: 'Z', color: [1.2, 1.18, 1.12] }); }
        g.box('lm_white', -0.1, CHM.base - 0.5, 0, f.L + 0.1, CHM.base, 0.3, { skip: 'z', color: W }); g.pop(); }
      cap(g, 'lm_white', P, CHM.base, true, { color: [0.9, 0.88, 0.84] });
      // shaft with ganch lattice panels
      extrude(g, 'lm_white', T, CHM.base, CHM.shaft, { color: W });
      if (lod < 2) for (const f of facets(T)) { g.push(facetM(f));
        g.box('lm_white', 0.5, CHM.base + 1.5, 0, f.L - 0.5, CHM.shaft - 1, 0.04, { only: 'Z', color: [1.0, 0.98, 0.93] });
        if (!lod) { for (let y = CHM.base + 1.9; y < CHM.shaft - 1.2; y += 0.8) g.box('lm_white', 0.5, y, 0.04, f.L - 0.5, y + 0.08, 0.12, { skip: 'z', color: [1.25, 1.23, 1.18] });
          for (let u = 0.9; u < f.L - 0.5; u += 0.8) g.box('lm_white', u, CHM.base + 1.5, 0.04, u + 0.08, CHM.shaft - 1, 0.12, { skip: 'yz', color: [1.25, 1.23, 1.18] }); }
        g.pop(); }
      // clock stage, a little wider, a clock on every face
      extrude(g, 'lm_white', Tc, CHM.shaft, CHM.clock, { color: W }); cap(g, 'lm_white', Tc, CHM.shaft, false, { color: W }); cap(g, 'lm_white', Tc, CHM.clock, true, { color: W });
      if (lod < 2) for (const f of facets(Tc)) { g.push(facetM(f)); clockFace(g, lod, f.L / 2, (CHM.shaft + CHM.clock) / 2, 1.25); g.pop(); }
      // open lantern: four corner piers with pointed arches between, then the dome and spire
      for (const p of Tl) g.box('lm_white', p[0] - 0.45, CHM.clock, p[1] - 0.45, p[0] + 0.45, CHM.lantern, p[1] + 0.45, { skip: 'y', color: W });
      if (lod < 2) for (const f of facets(Tl)) { g.push(facetM(f)); for (let s = 0; s < 5; s++) { const t = s / 5, w = (f.L / 2 - 0.45) * (1 - t * t); g.box('lm_white', 0, CHM.lantern - 1.4 + s * 0.28, -0.3, f.L / 2 - w, CHM.lantern - 1.12 + s * 0.28, 0.3, { skip: 'x', color: W }); g.box('lm_white', f.L / 2 + w, CHM.lantern - 1.4 + s * 0.28, -0.3, f.L, CHM.lantern - 1.12 + s * 0.28, 0.3, { skip: 'X', color: W }); } g.pop(); }
      extrude(g, 'lm_white', Tc, CHM.lantern, CHM.lantern + 0.6, { color: W }); cap(g, 'lm_white', Tc, CHM.lantern, false, { color: W }); cap(g, 'lm_white', Tc, CHM.lantern + 0.6, true, { color: W });
      dome(g, lod, c[0], c[1], [[2.3, CHM.lantern + 0.6], [2.25, CHM.lantern + 1.3], [2.0, CHM.dome - 1.2], [1.4, CHM.dome - 0.3], [0.6, CHM.dome], [0.0, CHM.dome + 0.2]], 'lm_white', W, 12, [1.3, 1.28, 1.22]);
      g.cyl('lm_gilt', c[0], c[1], CHM.dome, CHM.spire, 0.18, 0.02, { seg: lod ? 4 : 8 }); if (!lod) g.cyl('lm_gilt', c[0], c[1], CHM.dome + 1.0, CHM.dome + 1.5, 0.35, 0.35, { seg: 10 });
    }
    return { draw, phys };
  },
  grid(spec, F) { return shopHall(spec, F, { style: 'lm_chimes', main: 'lm_foyer', in: 0.9, doorEvery: 12, mix: ['lm_foyer'] }); },
});

// ==============================================================================================================================
// Romanov Palace (1891, Heinzelman and Benois): a one-storey palace of grey-yellow fired brick, white stone trim, tall windows
// with arched heads, a crenellated parapet, small round turrets with ornate tops at the corners and a two-storey domed hall
// in the middle.
// ==============================================================================================================================
defMaterial('lm_brick_rom', { tex: 'yellow_brick', tile: 2.2, color: [0.5, 0.36, 0.22] });   // grey-yellow fired brick, warmer than the houses' brick
defMaterial('lm_white', { color: [0.9, 0.9, 0.88], rough: 0.45, metal: 0 });                              // white marble / ganch, untextured
defStyle('lm_romanov', { ext: 'house_brick_y', extTint: [1, 1, 1], int: 'plaster_white', plinth: 'marble', plinthTint: [0.75, 0.73, 0.7], plinthH: 0.6, floor: 'marble', floorTint: [0.75, 0.6, 0.45],
  frames: [hex(0x5a4030)], glassLit: 0.3, window: { w: 1.1, h: 2.6, sill: 0.8 } });
const ROM = { body: 7.2, par: 1.1, hall: 11.5, dome: 15.5, tur: 1.5, turTop: 10.5 };
defLandmark('romanov', {
  height: ROM.dome + 3,
  model(F) {
    const P = inset(F.P, 0.6), [x0, z0, x1, z1] = bbox(P), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2 + 2;
    const tur = [[x0 + 1.7, z0 + 1.7], [x1 - 1.7, z0 + 1.7], [x0 + 1.7, z1 - 5.3], [x1 - 1.7, z1 - 5.3]].filter((p) => inPoly(p[0], p[1], P));
    const Hb = [[cx - 5, cz - 5], [cx + 5, cz - 5], [cx + 5, cz + 5], [cx - 5, cz + 5]], phys = new Phys();
    function draw(g, lod) {
      const S = [1.25, 1.22, 1.12];
      for (const f of facets(P)) {
        if (lod >= 2 || f.L < 2.5) { wallQuad(g, 'lm_brick_rom', f.a, f.b, 0, ROM.body, f.n); continue; }
        g.push(facetM(f)); g.box('lm_brick_rom', 0, 0, -0.3, f.L, ROM.body, 0, { only: 'Z' });
        g.box('marble', -0.05, 0, 0, f.L + 0.05, 0.7, 0.15, { skip: 'yz', color: S });
        const n = Math.floor(f.L / 3.4); for (let k = 0; k < n; k++) { const u = (k + 0.5) * f.L / n;
          g.box('lm_glass', u - 0.6, 1.4, 0.01, u + 0.6, 4.5, 0.02, { only: 'Z' });
          if (!lod) { for (let s = 0; s < 4; s++) { const t = (s + 0.5) / 4, w = 0.6 * Math.sqrt(1 - t * t); g.box('lm_glass', u - w, 4.5 + s * 0.16, 0.01, u + w, 4.66 + s * 0.16, 0.02, { only: 'Z' }); }
            g.box('marble', u - 0.85, 1.25, 0, u + 0.85, 1.4, 0.15, { skip: 'y', color: S }); g.box('marble', u - 0.12, 5.05, 0, u + 0.12, 5.4, 0.15, { color: S }); } }
        g.box('marble', -0.1, ROM.body - 0.7, 0, f.L + 0.1, ROM.body - 0.4, 0.3, { skip: 'z', color: S });
        g.box('lm_brick_rom', 0, ROM.body, -0.35, f.L, ROM.body + ROM.par * 0.55, 0, { skip: 'z' });
        if (!lod) for (let u = 0.3; u < f.L - 0.5; u += 1.2) g.box('lm_brick_rom', u, ROM.body + ROM.par * 0.55, -0.35, u + 0.6, ROM.body + ROM.par, 0, { skip: 'y' });
        g.pop(); }
      cap(g, 'concrete_cracked', P, ROM.body, true, { color: [0.55, 0.52, 0.5] });
      // the domed hall over the middle
      extrude(g, 'lm_brick_rom', Hb, ROM.body, ROM.hall); cap(g, 'lm_brick_rom', Hb, ROM.hall, true);
      if (lod < 2) for (const f of facets(Hb)) { g.push(facetM(f)); for (const u of [2.5, 5, 7.5]) g.box('lm_glass', u - 0.5, ROM.body + 1.2, 0.01, u + 0.5, ROM.hall - 1.2, 0.02, { only: 'Z' }); g.box('marble', -0.1, ROM.hall - 0.5, 0, f.L + 0.1, ROM.hall, 0.3, { skip: 'z', color: S }); g.pop(); }
      dome(g, lod, cx, cz, [[4.2, ROM.hall], [4.1, ROM.hall + 1.2], [3.5, ROM.hall + 2.6], [2.2, ROM.dome - 0.6], [0.6, ROM.dome], [0, ROM.dome + 0.1]], 'lm_alu', [0.7, 0.75, 0.72], 8, [0.9, 0.9, 0.85]);
      g.cyl('lm_alu', cx, cz, ROM.dome, ROM.dome + 2.2, 0.12, 0.02, { seg: 6, color: [0.6, 0.6, 0.6] });
      // corner turrets
      for (const [tx, tz] of tur) { g.cyl('lm_brick_rom', tx, tz, 0, ROM.turTop, ROM.tur, ROM.tur, { seg: lod >= 2 ? 6 : lod ? 10 : 16 });
        g.cyl('marble', tx, tz, ROM.turTop, ROM.turTop + 0.4, ROM.tur + 0.15, ROM.tur + 0.15, { seg: lod ? 10 : 16, color: S });
        dome(g, lod, tx, tz, [[1.2, ROM.turTop + 0.4], [1.25, ROM.turTop + 1.0], [0.8, ROM.turTop + 2.0], [0.2, ROM.turTop + 2.8], [0, ROM.turTop + 2.9]], 'lm_alu', [0.7, 0.75, 0.72]);
        g.cyl('lm_alu', tx, tz, ROM.turTop + 2.8, ROM.turTop + 4.0, 0.07, 0.01, { seg: 4, color: [0.6, 0.6, 0.6] }); }
    }
    return { draw, phys };
  },
  grid(spec, F) { return shopHall(spec, F, { style: 'lm_romanov', main: 'lm_foyer', in: 0.9, doorEvery: 20, mix: ['lm_foyer', 'office'] }); },
});

// ==============================================================================================================================
// Ezgulik arch (Arch of Good and Noble Aspirations, Independence Square): sixteen slim white marble columns with stalactite
// (muqarnas) capitals along a gentle curve of about 150 m, spanned by a silvery metal roof beam; over the middle the roof rises
// higher, crowned by a group of flying storks.
// ==============================================================================================================================
const ARC = { n: 16, col: 11.5, r: 0.55, beam: 1.4, mid: 5.2, rise: 4.0 };
function spineOf(P, x0, x1, n) {   // the middle line of a long curved strip: for each x the middle of the strip's z-range
  const out = [];
  for (let k = 0; k <= n; k++) { const x = x0 + (x1 - x0) * k / n; let lo = 1e9, hi = -1e9;
    for (const f of facets(P)) { const [a, b] = [f.a, f.b]; if ((a[0] - x) * (b[0] - x) > 0 || a[0] === b[0]) continue; const z = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); lo = Math.min(lo, z); hi = Math.max(hi, z); }
    if (hi > lo) out.push([x, (lo + hi) / 2, hi - lo]); }
  return out;
}
function stork(g, lod, x, y, z, yaw, s) {
  g.push(M.mul(M.translate(x, y, z), M.mul(M.rotY(yaw), M.scale(s)))); const W = [1.35, 1.35, 1.32];
  g.bar('lm_white', [-0.9, 0, 0], [0.5, 0.1, 0], 0.22, 0.14, { seg: lod ? 5 : 8, color: W });              // body
  g.bar('lm_white', [0.5, 0.1, 0], [1.2, 0.35, 0], 0.08, 0.06, { seg: lod ? 4 : 6, color: W });             // neck
  g.bar('lm_gilt', [1.2, 0.35, 0], [1.8, 0.3, 0], 0.04, 0.01, { seg: 4 });                                // beak
  g.bar('lm_white', [-0.9, 0, 0], [-1.7, -0.25, 0], 0.03, 0.03, { seg: 4, color: [0.9, 0.5, 0.4] });        // legs trailing
  for (const sd of [1, -1]) { const tip = [-0.2, 0.9, 2.6 * sd], mid = [0.1, 0.35, 1.2 * sd];
    for (const [a, b, c] of [[[0.3, 0.12, 0.1 * sd], mid, [-0.5, 0.05, 0.1 * sd]], [[-0.5, 0.05, 0.1 * sd], mid, [-0.7, 0.4, 1.4 * sd]], [mid, tip, [-0.7, 0.4, 1.4 * sd]]]) {
      g.tri('lm_white', a, sd > 0 ? b : c, sd > 0 ? c : b, { color: W }); g.tri('lm_white', a, sd > 0 ? c : b, sd > 0 ? b : c, { color: W }); } }
  g.pop();
}
defLandmark('independence', {
  height: ARC.col + ARC.beam + ARC.rise + 5,
  model(F) {
    const S = spineOf(F.P, 1.5, F.W - 1.5, 48), L = (k) => S[Math.max(0, Math.min(S.length - 1, k))], phys = new Phys();
    const sx0 = S[0][0], sx1 = S[S.length - 1][0], at = (x) => { const t = (x - sx0) / (sx1 - sx0) * (S.length - 1), k = Math.min(S.length - 2, Math.floor(t)), f = t - k; return [x, L(k)[1] * (1 - f) + L(k + 1)[1] * f, L(k)[2] * (1 - f) + L(k + 1)[2] * f]; };
    const cols = []; for (let k = 0; k < ARC.n; k++) cols.push(at(sx0 + 2 + (sx1 - sx0 - 4) * k / (ARC.n - 1)));
    const xm = (sx0 + sx1) / 2, top = (x) => ARC.col + ARC.beam + (Math.abs(x - xm) < ARC.mid * 2 ? ARC.rise * Math.cos(Math.min(1, Math.abs(x - xm) / (ARC.mid * 2)) * Math.PI / 2) : 0);
    for (const [x, z] of cols) phys.post(x, z, ARC.r, 0, ARC.col);
    function draw(g, lod) {
      const W = [1.3, 1.3, 1.27];
      for (const [x, z] of cols) { column(g, lod, x, z, 0, ARC.col - 1.2, ARC.r, W, 'lm_white');
        const nt = lod ? 2 : 8; for (let s = 0; s < nt; s++) { const t = s / nt, r = ARC.r * (1.05 + t * 1.1), y = ARC.col - 1.2 + t * 1.2; g.cyl('lm_white', x, z, y, y + 1.2 / nt, r, r + 0.5 / nt, { seg: lod >= 2 ? 6 : lod ? 8 : 16, color: W });
          if (!lod) for (let q = 0; q < 8; q++) { const a = (q + (s & 1) * 0.5) / 8 * Math.PI * 2; g.box('lm_white', x + Math.cos(a) * r - 0.06, y, z + Math.sin(a) * r - 0.06, x + Math.cos(a) * r + 0.06, y + 1.2 / nt, z + Math.sin(a) * r + 0.06, { skip: 'y', color: [1.15, 1.15, 1.12] }); } }   // muqarnas tiers
        if (!lod) { g.cyl('lm_gilt', x, z, ARC.col - 1.35, ARC.col - 1.2, ARC.r * 1.02, ARC.r * 1.02, { seg: 16 }); for (let q = 0; q < 12; q++) { const a = q / 12 * Math.PI * 2; g.box('lm_white', x + Math.cos(a) * ARC.r * 0.9 - 0.04, 1.0, z + Math.sin(a) * ARC.r * 0.9 - 0.04, x + Math.cos(a) * ARC.r * 0.9 + 0.04, ARC.col - 1.4, z + Math.sin(a) * ARC.r * 0.9 + 0.04, { skip: 'y', color: [1.2, 1.2, 1.17] }); } } }
      // the roof beam: a silvery box swept along the spine, rising over the middle
      const n = lod >= 2 ? 12 : lod ? 24 : 48;
      for (let k = 0; k < n; k++) { const a = at(sx0 + (sx1 - sx0) * k / n), b = at(sx0 + (sx1 - sx0) * (k + 1) / n), hw = 1.25;
        const ya = top(a[0]), yb = top(b[0]), y0 = ARC.col;
        g.quad('lm_alu', [a[0], ya, a[1] - hw], [a[0], ya, a[1] + hw], [b[0], yb, b[1] + hw], [b[0], yb, b[1] - hw], { color: [1.1, 1.1, 1.12] });
        g.quad('lm_alu', [a[0], y0, a[1] - hw], [b[0], y0, b[1] - hw], [b[0], y0, b[1] + hw], [a[0], y0, a[1] + hw], { color: [0.8, 0.8, 0.82] });
        g.quad('lm_alu', [a[0], y0, a[1] + hw], [b[0], y0, b[1] + hw], [b[0], yb, b[1] + hw], [a[0], ya, a[1] + hw], { color: [1.0, 1.0, 1.02] });
        g.quad('lm_alu', [b[0], y0, b[1] - hw], [a[0], y0, a[1] - hw], [a[0], ya, a[1] - hw], [b[0], yb, b[1] - hw], { color: [1.0, 1.0, 1.02] });
        if (!lod) for (const sd of [1, -1]) g.quad('lm_gilt', [a[0], y0 + 0.25, a[1] + hw * sd + 0.02 * sd], sd > 0 ? [b[0], y0 + 0.25, b[1] + hw + 0.02] : [a[0], y0 + 0.4, a[1] - hw - 0.02], [b[0], y0 + 0.4, b[1] + hw * sd + 0.02 * sd], sd > 0 ? [a[0], y0 + 0.4, a[1] + hw + 0.02] : [b[0], y0 + 0.25, b[1] - hw - 0.02]); }
      for (const [x, sd] of [[sx0, -1], [sx1, 1]]) { const a = at(x); g.quad('lm_alu', [x, ARC.col, a[1] + 1.25 * sd], [x, ARC.col, a[1] - 1.25 * sd], [x, top(x), a[1] - 1.25 * sd], [x, top(x), a[1] + 1.25 * sd], { color: [1.0, 1.0, 1.02] }); }
      // the storks over the middle, flying up from the crest
      const m = at(xm), yT = top(xm);
      g.bar('lm_alu', [xm, yT, m[1]], [xm, yT + 1.6, m[1]], 0.08, 0.06, { seg: 6, color: [0.9, 0.9, 0.9] });
      stork(g, lod, xm, yT + 2.2, m[1], Math.PI / 2, 0.85); stork(g, lod, xm - 4.2, yT + 1.0, m[1], Math.PI / 2 + 0.15, 0.7); stork(g, lod, xm + 4.2, yT + 1.4, m[1], Math.PI / 2 - 0.15, 0.7);   // wings along the arch, flying out of the square
    }
    return { draw, phys, cols };
  },
  grid(spec, F, model) {   // an open paved strip: the floor of the arch without walls (walkable, no rooms to enter)
    const c0 = cellsIn(spec, F.P); for (const [x, z] of model.cols) for (let j = 0; j < spec.nz; j++) for (let i = 0; i < spec.nx; i++) if (Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z) < 1.6) c0[i + j * spec.nx] = 0;
    const fm = keepLargest(c0, spec.nx, spec.nz), bp = hall(spec, fm, { style: 'lm_chimes', piece: 'wall', h: 4.5 });
    bp.levels[0].walls = []; bp.roomTypes = () => []; bp.openLandmark = true; return bp;
  },
});

// ==============================================================================================================================
// Shopping malls of the 2010s-2020s and the airport's international departure terminal: large boxes of glass and aluminium
// panels; each has its own front (see the notes per key).
// ==============================================================================================================================
// panel walls with ribbon windows (o.ribbon: window height per storey), glass on facets that o.glassOn(f, i) picks, a fascia
function mallBody(g, lod, P, o) {
  const { top, fascia = 2.2, st = 4.6, col = [1.05, 1.05, 1.05], fcol = [0.32, 0.32, 0.34], ribbon = 1.4 } = o;
  facets(P).forEach((f, i) => {
    if (o.glassOn && o.glassOn(f, i)) { g.push(facetM(f)); g.box('lm_glass_blue', 0, lod >= 2 ? 0 : 4.65, -0.1, f.L, top - fascia, 0, { only: 'Z' });
      if (lod < 2) { const n = Math.max(1, Math.round(f.L / 1.8)); for (let k = 0; k <= n; k += lod ? 3 : 1) g.box('lm_panel', k * f.L / n - 0.07, 4.65, 0, k * f.L / n + 0.07, top - fascia, 0.15, { skip: 'yz', color: [1.1, 1.1, 1.1] });
        if (!lod) for (let y = 4.65 + st; y < top - fascia - 0.5; y += st) g.box('lm_panel', 0, y - 0.12, 0, f.L, y + 0.12, 0.12, { skip: 'z', color: [1.1, 1.1, 1.1] }); }
      g.pop(); return; }
    g.push(facetM(f)); g.box('lm_panel', 0, lod >= 2 ? 0 : 4.65, -0.1, f.L, top - fascia, 0, { only: 'Z', color: col });
    if (lod < 2 && f.L > 3) for (let y = 4.65 + st * 0.5; y < top - fascia - 0.5; y += st) g.box('lm_glass', 0.4, y - ribbon / 2, 0, f.L - 0.4, y + ribbon / 2, 0.03, { only: 'Z' });
    if (!lod && o.stripe) g.box('lm_panel', 0, o.stripe[0], 0, f.L, o.stripe[1], 0.06, { skip: 'z', color: o.stripe[2] });
    g.pop(); });
  if (lod < 2) { extrude(g, 'lm_glass', inset(P, 0.5), 0, 4.65); cap(g, 'lm_panel', P, 4.65, false, { color: [0.9, 0.9, 0.9] });
    for (const f of facets(P)) { g.push(facetM(f)); g.box('lm_panel', 0, 4.65, -0.5, f.L, 5.3, 0, { skip: 'z', color: fcol }); g.pop(); } }
  extrude(g, 'lm_panel', P, top - fascia, top, { color: fcol });
  cap(g, 'concrete_cracked', P, top, true, { color: [0.7, 0.7, 0.68] });
}
defStyle('lm_mall2', { ext: 'concrete_panel', extTint: [1.05, 1.05, 1.05], int: 'plaster_white', plinth: 'concrete', plinthTint: [0.5, 0.5, 0.5], plinthH: 0.3, floor: 'tiles_floor', floorTint: [0.92, 0.9, 0.88],
  frames: [hex(0x3c3e40)], glassLit: 0.4, window: { w: 1.3, h: 3.6, sill: 0.2 } });
const mallGrid = (spec, F) => shopHall(spec, F, { style: 'lm_mall2', main: 'mkt_hall', doorEvery: 40, in: 1.4 });
// Mega Planet (Yunusobod): the big glass front to the avenue (the longest side), the rest light panels with a red band
defLandmark('mega_planet', {
  height: 26,
  model(F) { const P = inset(F.P, 0.6), Lmax = Math.max(...facets(P).map((f) => f.L));
    return { draw: (g, lod) => mallBody(g, lod, P, { top: 24, fascia: 3, glassOn: (f) => f.L === Lmax, stripe: [17.5, 18.5, [0.75, 0.12, 0.12]], fcol: [0.2, 0.22, 0.26] }), phys: new Phys() }; },
  grid: mallGrid,
});
// Next (Chilonzor): a long grey box of six storeys with ribbon windows, glass fronts on its short ends
defLandmark('next_mall', {
  height: 28,
  model(F) { const P = inset(F.P, 0.6);
    return { draw: (g, lod) => mallBody(g, lod, P, { top: 26, fascia: 2.4, glassOn: (f) => Math.abs(f.u[1]) > 0.9 && f.L > 8, col: [0.78, 0.8, 0.82], fcol: [0.15, 0.16, 0.18] }), phys: new Phys() }; },
  grid: mallGrid,
});
// Compass (Sergeli ring road): a glass drum on the rounded corner, white panels elsewhere with a blue band
defLandmark('compass', {
  height: 25,
  model(F) { const P = inset(F.P, 0.6);
    return { draw: (g, lod) => mallBody(g, lod, P, { top: 22.5, fascia: 2.5, glassOn: (f) => f.L < 7, col: [1.15, 1.15, 1.15], stripe: [15, 16, [0.15, 0.3, 0.6]], fcol: [0.15, 0.3, 0.6] }), phys: new Phys() }; },
  grid: mallGrid,
});
// Tashkent-2 international departures: glass walls all round under a deep aluminium roof edge, skylight ridges on the roof
defLandmark('airport', {
  height: 20,
  model(F) { const P = inset(F.P, 0.6), [x0, z0, x1, z1] = bbox(P);
    function draw(g, lod) {
      mallBody(g, lod, P, { top: 17, fascia: 2.6, glassOn: (f) => f.L > 6, col: [0.9, 0.92, 0.95], fcol: [0.82, 0.84, 0.86] });
      if (lod < 2) for (let x = x0 + 12; x < x1 - 12; x += 16) {          // skylight ridges: runs of 3 m steps whose margin of 4 m lies inside the outline
        const ok = (z) => [[-6, -4], [6, -4], [-6, 7], [6, 7]].every(([dx, dz]) => inPoly(x + dx, z + dz, P)); let z = z0, s0 = null;
        for (; z <= z1; z += 3) { if (ok(z)) { if (s0 === null) s0 = z; continue; } if (s0 !== null && z - s0 >= 6) { g.box('lm_glass_blue', x - 2, 17, s0, x + 2, 18.4, z, { skip: 'y' }); g.box('lm_alu', x - 2.1, 18.4, s0, x + 2.1, 18.6, z, { color: [1, 1, 1] }); } s0 = null; } }
    }
    return { draw, phys: new Phys() }; },
  grid(spec, F) { return shopHall(spec, F, { style: 'lm_mall2', main: 'lm_foyer', doorEvery: 30, in: 1.4, mix: ['lm_foyer', 'mkt_phones', 'office', 'lm_foyer'] }); },
});

// ==============================================================================================================================
// Pakhtakor Central Stadium (1956, rebuilt 2008 and 2012): a single-tier oval bowl of about 35 000 blue and yellow seats round a
// running track and the pitch, a cantilevered roof over the main (west) stand, four floodlight masts at the corners, the video
// screen at the north end; a light stone facade of piers over a glazed ground storey; the marathon gate opens the south end to
// the park, the players' tunnel runs under the west stand. Playable: the concourse ring under the stands is the grid storey,
// the stands are one walkable rake per sector (aisle steps up from the track), the gate and the tunnel lead to the track.
// Geometry: polar about the bowl's centre. For a direction th, the front of the stands is the inner ring (OSM inner outline),
// the back is the outer outline less 1.2 m; t in [0, 1] runs from front to back.
// ==============================================================================================================================
defMaterial('lm_track', { color: [0.42, 0.15, 0.09], rough: 0.92, metal: 0 });                   // terracotta running track
defStyle('lm_pakhtakor', { ext: 'concrete_precast', extTint: [1.2, 1.12, 0.96], int: 'plaster_white', plinth: 'concrete', plinthTint: [0.55, 0.53, 0.5], plinthH: 0.4, floor: 'concrete', floorTint: [0.82, 0.8, 0.76],
  frames: [hex(0x55585a)], glassLit: 0.25, window: { w: 1.3, h: 3.6, sill: 0.2 } });
const PAK = { yF: 1.8, yB: 14.0, K: 36, tC: 0.3, par: 1.15, back: 1.2, face: 0.8, top: 16.2, canopy: [24.5, 22.8, 0.24], mast: 50, aisles: 14,
  stone: [1.2, 1.12, 0.96], blue: [0.05, 0.15, 0.52], yellow: [1.05, 0.82, 0.12], grey: [0.72, 0.72, 0.7] };
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// distance from c along direction th to the outline P (the nearest crossing)
function rayTo(P, c, th) {
  const dx = Math.cos(th), dz = Math.sin(th); let best = 1e9;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], ex = b[0] - a[0], ez = b[1] - a[1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-12) continue;
    const ax = a[0] - c[0], az = a[1] - c[1], t = (ax * ez - az * ex) / den, s = (ax * dz - az * dx) / den; if (t > 0 && s >= 0 && s <= 1 && t < best) best = t; }
  return best;
}
function pakGeo(F) {
  const D = F.D0, Q = toBp({ ...D, poly: D.inner }), P = F.P, bb = bbox(Q), c = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
  const rIn = (th) => rayTo(Q, c, th), rOut = (th) => rayTo(P, c, th), rB = (th) => rOut(th) - PAK.back;
  const at = (th, r) => [c[0] + Math.cos(th) * r, c[1] + Math.sin(th) * r];
  const ring = (th, t) => { const a = rIn(th); return at(th, a + (rB(th) - a) * t); };
  const tOf = (x, z) => { const th = Math.atan2(z - c[1], x - c[0]), r = Math.hypot(x - c[0], z - c[1]), a = rIn(th); return (r - a) / (rB(th) - a); };
  // the south gate (the passage of the inner outline at bp z 86.2 .. 97.4) and the west tunnel (bp x 124.5 .. 130.4)
  const gh = Math.atan2(5.6, rIn(0)), thT = Math.atan2(rIn(Math.PI / 2), 127.45 - c[0]), th2 = Math.atan2(3.0, rIn(thT));
  const GAP = [-gh, gh], TUN = [thT - th2, thT + th2];
  const inR = (th, R) => { const d = wrapA(th - (R[0] + R[1]) / 2); return Math.abs(d) < (R[1] - R[0]) / 2; };
  const kind = (th) => (inR(th, GAP) ? 'gap' : inR(th, TUN) ? 'tun' : 'std');
  const yAt = (t) => PAK.yF + (PAK.yB - PAK.yF) * (t * PAK.K - 0.5) / (PAK.K - 1);
  // sector angles for a level of detail: n uniform, the outline's corners (lod < 2), the edges of the gate and the tunnel
  const angles = (n, corners) => {
    let A = []; for (let k = 0; k < n; k++) A.push(wrapA(k / n * Math.PI * 2 + 0.013));
    if (corners) for (const p of P) A.push(Math.atan2(p[1] - c[1], p[0] - c[0]));
    A = A.filter((a) => kind(a) === 'std' && !GAP.concat(TUN).some((e) => Math.abs(wrapA(a - e)) < 0.012)); A.push(...GAP, ...TUN);
    A.sort((a, b) => a - b); const out = []; for (const a of A) if (!out.length || a - out[out.length - 1] > 0.004) out.push(a); return out;
  };
  const sectors = (n, corners) => { const A = angles(n, corners); return A.map((a, i) => { const b = i + 1 < A.length ? A[i + 1] : A[0] + Math.PI * 2; return { a, b, k: kind((a + b) / 2) }; }); };
  // aisles: steps up from the track to the first row, away from the gate and the tunnel
  const aisles = []; for (let k = 0; k < PAK.aisles; k++) { const th = wrapA((k + 0.5) / PAK.aisles * Math.PI * 2); if (kind(th) === 'std' && !GAP.concat(TUN).some((e) => Math.abs(wrapA(th - e)) < 0.1)) aisles.push(th); }
  return { Q, P, c, rIn, rOut, rB, at, ring, tOf, GAP, TUN, thT, kind, yAt, sectors, aisles };
}
// a quad facing `want` (the winding is fixed to it)
function face(g, mat, a, b, c, d, want, col, dbl) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] >= 0) g.quad(mat, a, b, c, d, { color: col, double: dbl }); else g.quad(mat, a, d, c, b, { color: col, double: dbl });
}
const v3 = (p, y) => [p[0], y, p[1]];
defLandmark('pakhtakor', {
  height: PAK.mast + 4,
  model(F) {
    const S = pakGeo(F), { c } = S, phys = new Phys(), K = PAK.K;
    const inw = (p) => [c[0] - p[0], 0, c[1] - p[1]], outw = (p) => [p[0] - c[0], 0, p[1] - c[1]];
    const canopyOn = (th) => Math.abs(wrapA(th - Math.PI / 2)) < 0.5, mastAt = [0.62, Math.PI - 0.62, -0.62, -Math.PI + 0.62];
    // ---- collision (lod 0 sectors): a rake per sector, the front wall (aisle openings), the back parapet, the gate's and the tunnel's cheeks
    const S0 = S.sectors(128, true);
    for (const s of S0) {
      if (s.k === 'gap') continue;
      const t0 = s.k === 'tun' ? PAK.tC : 0, A0 = S.ring(s.a, t0), A1 = S.ring(s.b, t0), B0 = S.ring(s.a, 1), B1 = S.ring(s.b, 1);
      const ma = [(A0[0] + A1[0]) / 2, (A0[1] + A1[1]) / 2], mb = [(B0[0] + B1[0]) / 2, (B0[1] + B1[1]) / 2], L = Math.hypot(mb[0] - ma[0], mb[1] - ma[1]), u = [(mb[0] - ma[0]) / L, (mb[1] - ma[1]) / L];
      const y0 = S.yAt(t0), y1 = S.yAt(1), k = (y1 - y0) / L, hz = Math.max(Math.hypot(A1[0] - A0[0], A1[1] - A0[1]), Math.hypot(B1[0] - B0[0], B1[1] - B0[1])) / 2 + 0.15;
      phys.ramps.push(r3((ma[0] + mb[0]) / 2), r3((ma[1] + mb[1]) / 2), r3(u[0]), r3(u[1]), r3(L / 2), r3(hz), r3((y0 + y1) / 2), r3(u[0] * k), r3(u[1] * k));
      phys.seg(B0, B1, PAK.yB - 1, PAK.yB + PAK.par, 6);                                       // the back parapet
      if (s.k === 'tun') continue;
      // the front wall with an opening at each aisle (solid up to the first row there)
      let cuts = [0, 1]; const chord = Math.hypot(A1[0] - A0[0], A1[1] - A0[1]);
      for (const th of S.aisles) { const d = wrapA(th - s.a), w = s.b - s.a; if (d >= 0 && d <= w) { const m = d / w, h = 0.85 / chord; cuts = [0, Math.max(0, m - h), Math.min(1, m + h), 1]; } }
      const P = (t) => [A0[0] + (A1[0] - A0[0]) * t, A0[1] + (A1[1] - A0[1]) * t];
      for (let i = 0; i + 1 < cuts.length; i++) if (cuts[i + 1] - cuts[i] > 1e-4) phys.seg(P(cuts[i]), P(cuts[i + 1]), 0, i === 1 ? PAK.yF : PAK.yF + PAK.par, i === 1 ? 0 : 0);
    }
    for (const th of [...S.GAP, ...S.TUN]) { const t1 = S.kind(th - 0.001) === 'gap' || S.kind(th + 0.001) === 'gap' ? PAK.tC + 0.08 : PAK.tC + 0.04;
      phys.seg(S.ring(th, -0.02), S.ring(th, t1), 0, S.yAt(Math.max(t1, 0.1)) + PAK.par, 0); }
    // aisle steps: five treads from the track up to the first row
    for (const th of S.aisles) { const f = S.ring(th, 0), n = [(c[0] - f[0]), (c[1] - f[1])], nl = Math.hypot(...n), u = [n[0] / nl, n[1] / nl];
      for (let k = 1; k <= 5; k++) { const d = (5 - k + 0.5) * 0.45; phys.floor(f[0] + u[0] * d, f[1] + u[1] * d, u, 0.225, 0.8, k * PAK.yF / 5); } }
    // facade piers (lod 0 sectors' uniform angles), canopy columns, mast feet, screen legs
    const piers = S.sectors(64, false).filter((s) => s.k === 'std').map((s) => s.a);
    for (const th of piers) { const p = S.at(th, S.rOut(th) - PAK.face - 0.3); phys.post(p[0], p[1], 0.3, 0, 4.65, [-Math.sin(th), Math.cos(th)], 0.5); }
    const cols = S0.filter((s, i) => s.k === 'std' && canopyOn(s.a) && i % 3 === 0).map((s) => s.a);
    for (const th of cols) { const p = S.ring(th, 1); phys.post(p[0], p[1], 0.35, PAK.yB - 0.5, PAK.canopy[0], [1, 0], 0.35); }
    for (const th of mastAt) { const p = S.at(th, S.rB(th) - 4.5); phys.post(p[0], p[1], 0.9, PAK.yB - 1, PAK.mast, [1, 0], 0.9); }
    const scr = Math.PI, sp = S.at(scr, S.rB(scr) - 2.2), su = [0, 1];
    for (const d of [-9, 9]) phys.post(sp[0] + su[0] * d, sp[1] + su[1] * d, 0.3, PAK.yB - 0.5, PAK.yB + 4, [1, 0], 0.3);

    function draw(g, lod) {
      const N = lod >= 2 ? 32 : lod ? 64 : 128, KK = lod >= 2 ? 4 : lod ? 12 : K, SS = S.sectors(N, lod < 2), st = PAK.stone;
      // ---- the stands: treads (seat colours), risers, seat backs (lod 0); the front wall and its parapet
      for (const s of SS) {
        if (s.k === 'gap') continue;
        const k0 = s.k === 'tun' ? Math.ceil(PAK.tC * KK) : 0, mid = (s.a + s.b) / 2;
        for (let k = k0; k < KK; k++) {
          const t0 = k / KK, t1 = (k + 1) / KK, y = PAK.yF + (PAK.yB - PAK.yF) * k / (KK - 1), A0 = S.ring(s.a, t0), A1 = S.ring(s.b, t0), B0 = S.ring(s.a, t1), B1 = S.ring(s.b, t1);
          const band = t0 >= 0.48 && t0 < 0.53, aisle = !lod && S.aisles.some((th) => Math.abs(wrapA(th - mid)) < (s.b - s.a) * 0.55);
          const sector = Math.floor(((mid + Math.PI) / (Math.PI * 2)) * 24), col = aisle ? PAK.grey : band ? PAK.yellow : (sector % 6 === 0 && t0 < 0.48 ? PAK.yellow : PAK.blue);
          face(g, lod < 2 ? 'lm_seat' : 'lm_seat', v3(A0, y), v3(A1, y), v3(B1, y), v3(B0, y), [0, 1, 0], lod ? col.map((v) => v * 0.9) : PAK.grey);
          if (!lod) { const s0 = [A0[0] + (B0[0] - A0[0]) * 0.45, A0[1] + (B0[1] - A0[1]) * 0.45], s1 = [A1[0] + (B1[0] - A1[0]) * 0.45, A1[1] + (B1[1] - A1[1]) * 0.45];   // seat block
            if (!aisle) { face(g, 'lm_seat', v3(s0, y + 0.42), v3(s1, y + 0.42), v3(B1, y + 0.42), v3(B0, y + 0.42), [0, 1, 0], col); face(g, 'lm_seat', v3(s0, y), v3(s1, y), v3(s1, y + 0.42), v3(s0, y + 0.42), inw(s0), col.map((v) => v * 0.8)); } }
          if (k > k0) { const yp = PAK.yF + (PAK.yB - PAK.yF) * (k - 1) / (KK - 1); face(g, 'concrete', v3(A0, yp), v3(A1, yp), v3(A1, y), v3(A0, y), inw(A0), [0.78, 0.77, 0.74]); }
        }
        const A0 = S.ring(s.a, 0), A1 = S.ring(s.b, 0);
        if (s.k === 'std') { face(g, 'concrete', v3(A0, 0), v3(A1, 0), v3(A1, PAK.yF + PAK.par), v3(A0, PAK.yF + PAK.par), inw(A0), [0.85, 0.84, 0.8], true);
          if (lod < 2) g.quad('concrete', v3(A0, PAK.yF + PAK.par), v3(A1, PAK.yF + PAK.par), v3(A1, PAK.yF + PAK.par + 0.01), v3(A0, PAK.yF + PAK.par + 0.01), { color: [0.9, 0.9, 0.88], double: true }); }
        else {                                                                                       // the tunnel: a portal under the stand
          const yt = PAK.yF + (PAK.yB - PAK.yF) * Math.ceil(PAK.tC * KK) / (KK - 1), T0 = S.ring(s.a, PAK.tC), T1 = S.ring(s.b, PAK.tC);
          face(g, 'concrete', v3(A0, 4.65), v3(A1, 4.65), v3(A1, yt), v3(A0, yt), inw(A0), [0.85, 0.84, 0.8], true);
          face(g, 'concrete', v3(A0, 4.65), v3(A1, 4.65), v3(T1, 4.65), v3(T0, 4.65), [0, -1, 0], [0.6, 0.6, 0.58]);
          for (const [p, q] of [[A0, T0], [A1, T1]]) face(g, 'concrete', v3(p, 0), v3(q, 0), v3(q, yt), v3(p, yt), [1, 0, 0], [0.8, 0.8, 0.78], true);
        }
      }
      // the gate's cheeks: walls from the track to the facade on both sides of the passage, a bridge for the top walkway
      for (const th of S.GAP) { const a = S.ring(th, 0), b = S.at(th, S.rOut(th) - PAK.face); face(g, 'concrete_precast', v3(a, 0), v3(b, 0), v3(b, PAK.yB + PAK.par), v3(a, PAK.yB + PAK.par), [0, 0, 1], st.map((v) => v * 0.9), true); }
      { const a0 = S.ring(S.GAP[0], 1), a1 = S.ring(S.GAP[1], 1), b0 = S.at(S.GAP[0], S.rOut(S.GAP[0]) - PAK.face), b1 = S.at(S.GAP[1], S.rOut(S.GAP[1]) - PAK.face);
        g.quad('concrete_precast', v3(a0, PAK.yB - 1.2), v3(a1, PAK.yB - 1.2), v3(b1, PAK.yB - 1.2), v3(b0, PAK.yB - 1.2), { color: st.map((v) => v * 0.8), double: true });
        face(g, 'concrete_precast', v3(a0, PAK.yB - 1.2), v3(a1, PAK.yB - 1.2), v3(a1, PAK.yB + PAK.par), v3(a0, PAK.yB + PAK.par), [-1, 0, 0], st, true); }
      // aisle steps
      if (lod < 2) for (const th of S.aisles) { const f = S.ring(th, 0), n = [c[0] - f[0], c[1] - f[1]], nl = Math.hypot(...n), u = [n[0] / nl, n[1] / nl], v = [-u[1], u[0]];
        for (let k = 1; k <= 5; k++) { const d0 = (5 - k) * 0.45, d1 = d0 + 0.45, y = k * PAK.yF / 5, Pt = (d, w) => [f[0] + u[0] * d + v[0] * w, f[1] + u[1] * d + v[1] * w];
          face(g, 'concrete', v3(Pt(d0, -0.8), y), v3(Pt(d0, 0.8), y), v3(Pt(d1, 0.8), y), v3(Pt(d1, -0.8), y), [0, 1, 0], [0.82, 0.81, 0.78]);
          face(g, 'concrete', v3(Pt(d1, -0.8), y - PAK.yF / 5), v3(Pt(d1, 0.8), y - PAK.yF / 5), v3(Pt(d1, 0.8), y), v3(Pt(d1, -0.8), y), [u[0], 0, u[1]], [0.74, 0.73, 0.7]); } }
      // ---- the back: the top walkway to the facade, the facade's parapet, the facade (piers, glazed slots, cornice), soffit over the ground storey
      const SF = S.sectors(lod >= 2 ? 32 : 64, lod < 2);
      for (const s of SF) {
        const fa = S.at(s.a, S.rOut(s.a) - PAK.face), fb = S.at(s.b, S.rOut(s.b) - PAK.face), Ba = S.ring(s.a, 1), Bb = S.ring(s.b, 1), gap = s.k === 'gap';
        if (!gap) face(g, 'concrete', v3(Ba, PAK.yB), v3(Bb, PAK.yB), v3(fb, PAK.yB), v3(fa, PAK.yB), [0, 1, 0], [0.7, 0.7, 0.68]);
        const y0 = gap ? 6.5 : lod >= 2 ? 0 : 4.65;
        face(g, 'concrete_precast', v3(fa, y0), v3(fb, y0), v3(fb, PAK.top), v3(fa, PAK.top), outw(fa), st);
        if (lod < 2) { face(g, 'concrete_precast', v3(fa, PAK.yB), v3(fb, PAK.yB), v3(fb, PAK.top), v3(fa, PAK.top), inw(fa), st.map((v) => v * 0.85));
          g.quad('concrete_precast', v3(fa, PAK.top), v3(fb, PAK.top), v3(fb, PAK.top + 0.01), v3(fa, PAK.top + 0.01), { color: st, double: true });
          const ia = S.at(s.a, S.rOut(s.a) - 2.6), ib = S.at(s.b, S.rOut(s.b) - 2.6);
          face(g, 'concrete', v3(fa, y0), v3(fb, y0), v3(ib, y0), v3(ia, y0), [0, -1, 0], [0.75, 0.74, 0.7]);
          if (gap) face(g, 'concrete', v3(Ba, 6.5), v3(Bb, 6.5), v3(fb, 6.5), v3(fa, 6.5), [0, -1, 0], [0.7, 0.7, 0.68]); }
        if (lod >= 2) continue;
        // glazed slots between the piers in the upper band, a cornice, a darker plinth band
        const L = Math.hypot(fb[0] - fa[0], fb[1] - fa[1]); if (L < 2) continue; const u = [(fb[0] - fa[0]) / L, (fb[1] - fa[1]) / L];
        const om = [Math.cos((s.a + s.b) / 2), Math.sin((s.a + s.b) / 2)], ff = { a: fa, u, n: u[1] * om[0] - u[0] * om[1] > 0 ? [u[1], -u[0]] : [-u[1], u[0]], L };
        g.push(facetM(ff));
        const nb = Math.max(1, Math.round(L / 3.2));
        for (let b = 0; b < nb; b++) { const u0 = (b + 0.2) * L / nb, u1 = (b + 0.8) * L / nb; g.box('lm_glass', u0, gap ? 8.5 : 6.2, 0.01, u1, PAK.top - 2.4, 0.02, { only: 'Z' }); }
        g.box('concrete_precast', -0.05, PAK.top - 1.0, 0, L + 0.05, PAK.top, 0.45, { skip: 'z', color: st.map((v) => v * 1.05) });
        if (!lod) g.box('concrete_precast', -0.05, PAK.top - 1.6, 0, L + 0.05, PAK.top - 1.45, 0.25, { skip: 'z', color: st.map((v) => v * 0.9) });
        g.pop();
      }
      // piers: from the ground to the cornice, standing proud of the facade (the arcade of the ground storey between them)
      for (const s of S.sectors(64, false)) { if (s.k !== 'std') continue; const th = s.a, p = S.at(th, S.rOut(th) - PAK.face), q = S.at(th + 0.01, S.rOut(th + 0.01) - PAK.face), L = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], o = [Math.cos(th), Math.sin(th)], n = (u[1] * o[0] - u[0] * o[1]) > 0 ? [u[1], -u[0]] : [-u[1], u[0]];
        g.push(facetM({ a: p, u, n })); g.box('concrete_precast', -0.55, 0, -0.6, 0.55, PAK.top - 1.0, 0.35, { skip: lod ? 'yz' : 'y', color: st.map((v) => v * 1.04) }); g.pop(); }
      // ---- the pitch: the apron, the running track (lanes), the grass with stripes and markings, goals
      const QR = SS.map((s) => S.ring(s.a, 0)); cap(g, 'lm_pitch', QR, 0.08, true, { color: [0.75, 0.85, 0.75] });
      const R0 = 36.5, Ls = 42.2, lane = 1.22, NL = 8, oval = (r, n) => { const P = []; for (let k = 0; k <= n; k++) { const a = -Math.PI / 2 + k / n * Math.PI; P.push([c[0] + Ls + Math.cos(a) * r, c[1] + Math.sin(a) * r]); } for (let k = 0; k <= n; k++) { const a = Math.PI / 2 + k / n * Math.PI; P.push([c[0] - Ls + Math.cos(a) * r, c[1] + Math.sin(a) * r]); } return P; };
      const segN = lod >= 2 ? 6 : lod ? 12 : 24, Oi = oval(R0, segN), Oo = oval(R0 + lane * NL, segN);
      for (let i = 0; i < Oi.length; i++) { const j = (i + 1) % Oi.length; face(g, 'lm_track', v3(Oi[i], 0.12), v3(Oi[j], 0.12), v3(Oo[j], 0.12), v3(Oo[i], 0.12), [0, 1, 0], [1, 1, 1]); }
      if (!lod) for (let l = 1; l < NL; l++) { const O = oval(R0 + l * lane, segN); for (let i = 0; i < O.length; i++) { const a = O[i], b = O[(i + 1) % O.length]; g.bar('plaster_white', [a[0], 0.125, a[1]], [b[0], 0.125, b[1]], 0.03, 0.03, { seg: 3, color: [1.2, 1.2, 1.2] }); } }
      cap(g, 'lm_pitch', Oi, 0.14, true, { color: [0.95, 1.0, 0.95] });
      const pl = 52.5, pw = 34;
      if (lod < 2) { for (let k = 0; k < 14; k++) if (k % 2) g.box('lm_pitch', c[0] - pl + k * 2 * pl / 14, 0.145, c[1] - pw, c[0] - pl + (k + 1) * 2 * pl / 14, 0.15, c[1] + pw, { only: 'Y', color: [1.25, 1.3, 1.2] });
        const line = (x0, z0, x1, z1) => g.box('plaster_white', Math.min(x0, x1) - 0.06, 0.155, Math.min(z0, z1) - 0.06, Math.max(x0, x1) + 0.06, 0.16, Math.max(z0, z1) + 0.06, { only: 'Y', color: [1.3, 1.3, 1.3] });
        line(c[0] - pl, c[1] - pw, c[0] + pl, c[1] - pw); line(c[0] - pl, c[1] + pw, c[0] + pl, c[1] + pw); line(c[0] - pl, c[1] - pw, c[0] - pl, c[1] + pw); line(c[0] + pl, c[1] - pw, c[0] + pl, c[1] + pw); line(c[0], c[1] - pw, c[0], c[1] + pw);
        for (const sg of [-1, 1]) { const x = c[0] + sg * pl, x1 = x - sg * 16.5, x2 = x - sg * 5.5; line(x1, c[1] - 20.15, x1, c[1] + 20.15); line(x, c[1] - 20.15, x1, c[1] - 20.15); line(x, c[1] + 20.15, x1, c[1] + 20.15);
          if (!lod) { line(x2, c[1] - 9.16, x2, c[1] + 9.16); line(x, c[1] - 9.16, x2, c[1] - 9.16); line(x, c[1] + 9.16, x2, c[1] + 9.16); }
          for (const z of [-3.66, 3.66]) g.bar('plaster_white', [x, 0.15, c[1] + z], [x, 2.59, c[1] + z], 0.06, 0.06, { seg: 6, color: [1.4, 1.4, 1.4] });
          g.bar('plaster_white', [x, 2.59, c[1] - 3.66], [x, 2.59, c[1] + 3.66], 0.06, 0.06, { seg: 6, color: [1.4, 1.4, 1.4] }); }
        if (!lod) for (let k = 0; k < 24; k++) { const a0 = k / 24 * Math.PI * 2, a1 = (k + 1) / 24 * Math.PI * 2; g.bar('plaster_white', [c[0] + Math.cos(a0) * 9.15, 0.16, c[1] + Math.sin(a0) * 9.15], [c[0] + Math.cos(a1) * 9.15, 0.16, c[1] + Math.sin(a1) * 9.15], 0.06, 0.06, { seg: 3, color: [1.3, 1.3, 1.3] }); } }
      // ---- the roof over the main (west) stand: a cantilevered sheet from the back to a quarter of the rake, columns and stays
      const SC = SS.filter((s) => s.k !== 'gap' && canopyOn((s.a + s.b) / 2)), [yc0, yc1, tc] = PAK.canopy;
      for (const s of SC) { const a0 = S.ring(s.a, 1.0), a1 = S.ring(s.b, 1.0), b0 = S.ring(s.a, tc), b1 = S.ring(s.b, tc);
        face(g, 'lm_alu', v3(a0, yc0), v3(a1, yc0), v3(b1, yc1), v3(b0, yc1), [0, 1, 0], [1.15, 1.15, 1.15]); face(g, 'lm_alu', v3(a0, yc0), v3(a1, yc0), v3(b1, yc1), v3(b0, yc1), [0, -1, 0], [0.72, 0.73, 0.75]);
        if (lod < 2) face(g, 'lm_alu', v3(b0, yc1 - 1.3), v3(b1, yc1 - 1.3), v3(b1, yc1), v3(b0, yc1), inw(b0), [1.05, 1.05, 1.05], true); }
      if (lod < 2) for (const th of cols) { const p = S.ring(th, 1), f = S.ring(th, tc);
        g.cyl('steel', p[0], p[1], PAK.yB, yc0 + 5, 0.35, 0.25, { seg: lod ? 6 : 10, color: [0.85, 0.86, 0.88] });
        if (!lod) { g.bar('steel', [p[0], yc0 + 5, p[1]], [f[0], yc1 + 0.1, f[1]], 0.07, 0.07, { seg: 4, color: [0.85, 0.86, 0.88] }); const m = S.ring(th, (1 + tc) / 2); g.bar('steel', [p[0], yc0 + 5, p[1]], [m[0], (yc0 + yc1) / 2 + 0.1, m[1]], 0.07, 0.07, { seg: 4, color: [0.85, 0.86, 0.88] }); } }
      // ---- floodlight masts: a tapered shaft from the back of the stands, a head of lamps tilted toward the pitch
      for (const th of mastAt) { const p = S.at(th, S.rB(th) - 4.5), u = [c[0] - p[0], c[1] - p[1]], ul = Math.hypot(...u), n = [u[0] / ul, u[1] / ul], v = [-n[1], n[0]];
        g.cyl('steel', p[0], p[1], PAK.yB - 1, PAK.mast - 2, 0.9, 0.45, { seg: lod >= 2 ? 6 : lod ? 8 : 12, color: [0.8, 0.81, 0.83] });
        g.push([v[0], 0, n[0], p[0], 0, 1, 0, PAK.mast, v[1], 0, n[1], p[1]]); g.push(M.rotX(-0.35));
        g.box('steel', -5.5, -3, -0.6, 5.5, 3, 0, { color: [0.6, 0.62, 0.64] });
        if (lod < 2) for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) g.box('lm_white', -5 + i * 1.8, -2.6 + j * 1.45, 0, -3.6 + i * 1.8, -1.6 + j * 1.45, lod ? 0.15 : 0.3, { skip: 'z', color: [1.4, 1.38, 1.3] });
        g.pop(); g.pop(); }
      // ---- the video screen at the north end
      { const p = S.at(scr, S.rB(scr) - 2.2), y0 = PAK.yB + 4;
        g.box('steel', p[0] - 0.4, y0 - 0.4, p[1] - 12.4, p[0] + 0.4, y0 + 8.4, p[1] + 12.4, { color: [0.3, 0.31, 0.33] });
        g.box('lm_glass', p[0] + 0.4, y0, p[1] - 12, p[0] + 0.42, y0 + 8, p[1] + 12, { only: 'X' });
        for (const d of [-9, 9]) g.box('steel', p[0] - 0.3, PAK.yB - 0.5, p[1] + d - 0.3, p[0] + 0.3, y0 - 0.4, p[1] + d + 0.3, { skip: 'y', color: [0.6, 0.62, 0.64] }); }
    }
    return { draw, phys };
  },
  grid(spec, F) {
    const S = pakGeo(F), { nx, nz } = spec, out = cellsIn(spec, inset(F.P, 2.6)), fm = new Uint8Array(nx * nz);
    const info = (i, j) => { const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL, th = Math.atan2(z - S.c[1], x - S.c[0]); return { th, t: S.tOf(x, z), k: S.kind(th), r: Math.hypot(x - S.c[0], z - S.c[1]) }; };
    const tun = (i, j) => { const q = info(i, j); return q.k === 'tun' && q.t > 0.01 && q.t < PAK.tC + 0.06; };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const q = info(i, j); if ((out[i + j * nx] && q.k !== 'gap' && q.t >= PAK.tC) || (spec.mask[i + j * nx] && tun(i, j))) fm[i + j * nx] = 1; }
    // outside walls: glazed toward the street, blank toward the stands and the gate
    const piece = (i, j, axis, face, side) => { const oi = axis === 1 ? (face > 0 ? i : i - 1) : i, oj = axis === 0 ? (face > 0 ? j : j - 1) : j, q = info(oi, oj);
      return q.k !== 'gap' && q.r > S.rOut(q.th) - 4.2 ? 'win_tall' : 'wall'; };
    const doors = [];
    for (let k = 0; k < 18; k++) { const th = wrapA(k / 18 * Math.PI * 2 + 0.17); if (S.kind(th) !== 'std' || Math.abs(wrapA(th - S.GAP[0])) < 0.12 || Math.abs(wrapA(th - S.GAP[1])) < 0.12) continue; doors.push(S.at(th, S.rOut(th) - 2.4)); }
    for (const d of [-0.06, 0, 0.06]) doors.push(S.at(Math.PI / 2 + d, S.rOut(Math.PI / 2 + d) - 2.4));          // the main entrance (west)
    doors.push(S.ring(S.thT, 0));                                                                              // the tunnel's mouth on the track
    for (const th of S.GAP) doors.push(S.ring(th + Math.sign(th) * 0.01, 0.62));                                // from the concourse into the gate
    const cuts = []; for (let i = 12; i < nx - 6; i += 14) cuts.push([1, i, 4]); for (let j = 12; j < nz - 6; j += 14) cuts.push([0, j, 4]);
    const typeAt = (i, j, n) => (tun(i, j) ? 'corridor' : n <= 3 ? 'bath' : n <= 24 ? 'office' : n <= 80 ? 'shop' : 'lm_foyer');
    const bp = hall(spec, keepLargest(fm, nx, nz), { style: 'lm_pakhtakor', h: 4.5, piece, doors, door: 'door_glass', cuts, typeAt });
    const L = bp.levels[0]; L.walls = L.walls.filter((w) => w[3] !== 0 || !(w[2] === 1 ? tun(w[0] - 1, w[1]) && tun(w[0], w[1]) : tun(w[0], w[1] - 1) && tun(w[0], w[1])));
    return bp;
  },
});

// ==============================================================================================================================
// Magic City (2021): the fairy-tale castle at the head of the park, in the manner of the Romantic castles of the 19th century:
// light stone walls, steep slate-blue roofs, a tall keep over the middle block with an octagonal belfry and a needle spire,
// round towers with candle-snuffer roofs at the ends and either side of the gate (east, toward the park and the fountain); gilt
// finials. The ground storey is a hall of shops and cafes (grid pieces); the towers stand on the ground with their own walls.
// ==============================================================================================================================
defMaterial('lm_slate_blue', { color: [0.07, 0.11, 0.2], rough: 0.75, metal: 0 });
const MC = { wing: 12.5, mid: 15, ridgeW: 7, ridgeM: 9.5, keep: [31, 9, 41, 19], keepTop: 34, belfry: 42, spire: 58, wall: [1.24, 1.19, 1.08], trim: [1.05, 0.98, 0.86] };
defStyle('lm_castle', { ext: 'house_lime', extTint: [1.24, 1.19, 1.08], int: 'plaster_white', plinth: 'concrete', plinthTint: [0.7, 0.66, 0.6], plinthH: 0.8, floor: 'marble', floorTint: [0.86, 0.8, 0.72],
  frames: [hex(0x3a3430)], glassLit: 0.35, window: { w: 1.1, h: 2.6, sill: 0.8 } });
// towers [x, z, r wanted, wall top, cone height]; the radius is shrunk until the tower stands inside the outline
const MC_TOW = [[8.2, 12.2, 4.3, 26, 13], [63.8, 12.2, 4.3, 26, 13], [27.3, 2.9, 2.1, 22, 8.5], [44.6, 2.9, 2.1, 22, 8.5], [27.8, 25.6, 2.1, 20, 7.5], [45.2, 25.6, 2.1, 20, 7.5]];
function castleTowers(F) {
  const P = inset(F.P, 0.3);
  return MC_TOW.map(([x, z, r, top, cone]) => { while (r > 1.2 && !Array.from({ length: 16 }, (_, k) => [x + Math.cos(k / 16 * Math.PI * 2) * (r + 0.45), z + Math.sin(k / 16 * Math.PI * 2) * (r + 0.45)]).every((p) => inPoly(p[0], p[1], P))) r -= 0.1; return { x, z, r, top, cone }; });
}
// a candle-snuffer roof: flared eaves, concave sides, a gilt finial
function snuffer(g, lod, x, z, r, y0, h) {
  const prof = lod >= 2 ? [[r + 0.5, y0], [0.05, y0 + h]] : [[r + 0.55, y0], [r * 0.92, y0 + h * 0.1], [r * 0.62, y0 + h * 0.35], [r * 0.3, y0 + h * 0.68], [0.05, y0 + h]];
  g.lathe('lm_slate_blue', x, z, prof, { seg: lod >= 2 ? 8 : lod ? 12 : 20, color: [1, 1, 1] });
  if (lod < 2) { g.cyl('lm_gilt', x, z, y0 + h - 0.2, y0 + h + 1.6, 0.1, 0.02, { seg: 6 }); if (!lod) g.lathe('lm_gilt', x, z, [[0.01, y0 + h + 0.3], [0.22, y0 + h + 0.5], [0.01, y0 + h + 0.7]], { seg: 8 }); }
}
// a gable roof over the box x0..x1, z0..z1 from the eave y0 to the ridge y1 (ridge along x when alongX), with stone gable ends
function gableRoof(g, lod, x0, z0, x1, z1, y0, y1, alongX) {
  const e = 0.4, R = 'lm_slate_blue', W = MC.wall;
  if (alongX) { const zm = (z0 + z1) / 2;
    face(g, R, [x0 - e, y0, z0 - e], [x1 + e, y0, z0 - e], [x1 + e, y1, zm], [x0 - e, y1, zm], [0, 1, -1], [1, 1, 1]); face(g, R, [x0 - e, y0, z1 + e], [x1 + e, y0, z1 + e], [x1 + e, y1, zm], [x0 - e, y1, zm], [0, 1, 1], [1, 1, 1]);
    for (const x of [x0, x1]) g.tri('house_lime', [x, y0, z0], [x, y0, z1], [x, y1, zm], { color: W, double: true });
  } else { const xm = (x0 + x1) / 2;
    face(g, R, [x0 - e, y0, z0 - e], [x0 - e, y0, z1 + e], [xm, y1, z1 + e], [xm, y1, z0 - e], [-1, 1, 0], [1, 1, 1]); face(g, R, [x1 + e, y0, z0 - e], [x1 + e, y0, z1 + e], [xm, y1, z1 + e], [xm, y1, z0 - e], [1, 1, 0], [1, 1, 1]);
    for (const z of [z0, z1]) g.tri('house_lime', [x0, y0, z], [x1, y0, z], [xm, y1, z], { color: W, double: true });
  }
}
defLandmark('magic_city', {
  height: 62,
  model(F) {
    const P = inset(F.P, 0.5), T = castleTowers(F), phys = new Phys();
    for (const t of T) phys.ring(Array.from({ length: 12 }, (_, k) => [t.x + Math.cos(k / 12 * Math.PI * 2) * t.r, t.z + Math.sin(k / 12 * Math.PI * 2) * t.r]), 0, t.top);
    const [kx0, kz0, kx1, kz1] = MC.keep, kc = [(kx0 + kx1) / 2, (kz0 + kz1) / 2];
    const midBlock = (f) => { const m = [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2]; return m[0] > 24.6 && m[0] < 47.9; };
    function draw(g, lod) {
      const W = MC.wall, Tr = MC.trim;
      // the body: walls from the top of the ground storey (from the ground at lod 2), arched windows on two storeys, a corbel band
      for (const f of facets(P)) {
        const top = midBlock(f) ? MC.mid : MC.wing;
        wallQuad(g, 'house_lime', f.a, f.b, lod >= 2 ? 0 : 4.65, top, f.n, { color: W });
        if (lod >= 2 || f.L < 2.5) continue;
        g.push(facetM(f));
        g.box('house_lime', -0.05, 4.65, 0, f.L + 0.05, 5.0, 0.4, { skip: 'z', color: Tr });                                  // string course over the ground storey
        g.box('house_lime', -0.05, top - 0.7, 0, f.L + 0.05, top - 0.35, 0.35, { skip: 'z', color: Tr });                       // corbel band under the eaves
        const n = Math.floor(f.L / 3.3);
        for (let k = 0; k < n; k++) { const u = (k + 0.5) * f.L / n;
          for (const [y0, y1] of top > 13 ? [[5.8, 8.6], [9.6, 12.6]] : [[5.8, 8.2], [9.0, 11.0]]) {
            g.box('lm_glass', u - 0.55, y0, 0.01, u + 0.55, y1, 0.02, { only: 'Z' });
            if (!lod) { for (let s = 0; s < 4; s++) { const t = (s + 0.5) / 4, w = 0.55 * Math.sqrt(1 - t * t); g.box('lm_glass', u - w, y1 + s * 0.14, 0.01, u + w, y1 + 0.14 + s * 0.14, 0.02, { only: 'Z' }); }
              g.box('house_lime', u - 0.75, y0 - 0.15, 0, u + 0.75, y0, 0.15, { skip: 'y', color: Tr }); } } }
        g.pop();
      }
      cap(g, 'concrete_cracked', P, MC.wing, true, { color: [0.6, 0.58, 0.56] });
      // roofs: the wings (ridge along the castle), the middle block (ridge across, gables to the park and to the back)
      gableRoof(g, lod, 10.5, 4.4, 25.2, 23.8, MC.wing, MC.wing + MC.ridgeW, true);
      gableRoof(g, lod, 47.3, 4.8, 61.5, 24.0, MC.wing, MC.wing + MC.ridgeW, true);
      extrude(g, 'house_lime', [[25.6, 1.4], [46.4, 1.4], [46.4, 27.4], [25.6, 27.4]], MC.wing, MC.mid, { color: W });
      gableRoof(g, lod, 25.6, 1.4, 46.4, 27.4, MC.mid, MC.mid + MC.ridgeM, false);
      if (lod < 2) for (const z of [1.38, 27.42]) { const s = z < 10 ? -1 : 1;                                                  // rose windows in the gables
        g.push(M.mul(M.translate(36.0, MC.mid + 3.2, z), M.rotX(Math.PI / 2))); g.cyl('lm_glass', 0, 0, -0.02 * s, 0.02 * s, 1.6, 1.6, { seg: lod ? 10 : 20, caps: s < 0 ? 'b' : 't' }); g.pop(); }
      // dormers on the wings (lod 0)
      if (!lod) for (const [x0, x1] of [[10.5, 25.2], [47.3, 61.5]]) for (let k = 0; k < 3; k++) { const x = x0 + (k + 0.5) * (x1 - x0) / 3;
        for (const [z, s] of [[6.6, -1], [21.8, 1]]) { const y = MC.wing + 1.4; g.box('house_lime', x - 0.8, y, z - 1.0, x + 0.8, y + 2.2, z + 1.0, { color: W });
          g.box('lm_glass', x - 0.45, y + 0.3, s < 0 ? z - 1.02 : z + 1.0, x + 0.45, y + 1.8, s < 0 ? z - 1.0 : z + 1.02, { only: s < 0 ? 'z' : 'Z' });
          g.tri('lm_slate_blue', [x - 1.0, y + 2.2, z - 1.1], [x + 1.0, y + 2.2, z - 1.1], [x, y + 3.3, z - 1.1], { double: true }); g.tri('lm_slate_blue', [x - 1.0, y + 2.2, z + 1.1], [x + 1.0, y + 2.2, z + 1.1], [x, y + 3.3, z + 1.1], { double: true });
          g.quad('lm_slate_blue', [x - 1.0, y + 2.2, z - 1.1], [x, y + 3.3, z - 1.1], [x, y + 3.3, z + 1.1], [x - 1.0, y + 2.2, z + 1.1], { double: true }); g.quad('lm_slate_blue', [x + 1.0, y + 2.2, z - 1.1], [x, y + 3.3, z - 1.1], [x, y + 3.3, z + 1.1], [x + 1.0, y + 2.2, z + 1.1], { double: true }); } }
      // the keep: a square tower out of the middle roof, an octagonal belfry, the needle spire
      g.box('house_lime', kx0, MC.mid, kz0, kx1, MC.keepTop, kz1, { skip: 'y', color: W });
      if (lod < 2) { g.box('house_lime', kx0 - 0.35, MC.keepTop - 1.0, kz0 - 0.35, kx1 + 0.35, MC.keepTop, kz1 + 0.35, { skip: 'y', color: Tr });
        for (const [ax, sg] of [[0, -1], [0, 1], [1, -1], [1, 1]]) for (const yy of [MC.mid + 10.2, MC.keepTop - 5]) for (const d of [-2.4, 0, 2.4]) {                 // tall paired windows
          const xs = ax ? (sg < 0 ? kx0 - 0.02 : kx1 + 0.02) : kc[0] + d, zs = ax ? kc[1] + d : sg < 0 ? kz0 - 0.02 : kz1 + 0.02;
          g.box('lm_glass', ax ? xs - 0.01 : xs - 0.5, yy, ax ? zs - 0.5 : zs - 0.01, ax ? xs + 0.01 : xs + 0.5, yy + 3.0, ax ? zs + 0.5 : zs + 0.01, { only: ax ? (sg < 0 ? 'x' : 'X') : (sg < 0 ? 'z' : 'Z') }); }
        if (!lod) for (let u = kx0; u < kx1 - 0.1; u += 1.25) for (const z of [kz0 - 0.35, kz1 + 0.05]) g.box('house_lime', u, MC.keepTop, z, u + 0.6, MC.keepTop + 0.9, z + 0.3, { color: Tr });
        if (!lod) for (let u = kz0; u < kz1 - 0.1; u += 1.25) for (const x of [kx0 - 0.35, kx1 + 0.05]) g.box('house_lime', x, MC.keepTop, u, x + 0.3, MC.keepTop + 0.9, u + 0.6, { color: Tr }); }
      g.box('concrete_cracked', kx0, MC.keepTop - 0.01, kz0, kx1, MC.keepTop, kz1, { only: 'Y', color: [0.6, 0.58, 0.56] });
      g.cyl('house_lime', kc[0], kc[1], MC.keepTop, MC.belfry, 3.6, 3.6, { seg: 8, color: W });
      if (lod < 2) { for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2, x = kc[0] + Math.cos(a) * 3.36, z = kc[1] + Math.sin(a) * 3.36;
          g.at(x, 0, z, (gg) => gg.box('lm_glass', -0.06, MC.keepTop + 2.2, -0.6, 0.06, MC.belfry - 1.6, 0.6, { only: 'X' }), -a); }
        g.cyl('house_lime', kc[0], kc[1], MC.belfry - 0.6, MC.belfry, 3.6, 4.0, { seg: 8, color: Tr }); }
      snuffer(g, lod, kc[0], kc[1], 3.5, MC.belfry, MC.spire - MC.belfry);
      // round towers: shaft, corbelled crown with merlons (lod 0), narrow windows, the snuffer roof
      for (const t of T) {
        g.cyl('house_lime', t.x, t.z, 0, t.top, t.r, t.r, { seg: lod >= 2 ? 8 : lod ? 12 : 20, color: W });
        if (lod < 2) { g.cyl('house_lime', t.x, t.z, t.top - 1.0, t.top, t.r, t.r + 0.4, { seg: lod ? 12 : 20, color: Tr }); g.cyl('concrete', t.x, t.z, 0, 0.9, t.r + 0.06, t.r + 0.06, { seg: lod ? 12 : 20, color: [0.72, 0.68, 0.62] });
          const nw = t.r > 3 ? 6 : 3; for (let k = 0; k < nw; k++) { const a = (k + 0.3) / nw * Math.PI * 2; for (let y = 6; y < t.top - 3; y += 4.2) g.at(t.x + Math.cos(a) * (t.r + 0.01), 0, t.z + Math.sin(a) * (t.r + 0.01), (gg) => gg.box('lm_glass', 0, y, -0.35, 0.02, y + 2.0, 0.35, { only: 'X' }), -a); } }
        snuffer(g, lod, t.x, t.z, t.r + 0.4, t.top, t.cone);
      }
      // the gate: a pointed arch hood round the main door over the middle of the east front, a balcony over it
      if (lod < 2) { const z = 0.6, x = 36.0;
        g.box('house_lime', x - 3.2, 0, z - 0.5, x - 2.4, 8.5, z + 0.2, { skip: 'y', color: Tr }); g.box('house_lime', x + 2.4, 0, z - 0.5, x + 3.2, 8.5, z + 0.2, { skip: 'y', color: Tr });
        const A = archPts(x - 2.4, x + 2.4, 4.9, 7.9, true, lod ? 4 : 8); for (let i = 0; i + 1 < A.length; i++) g.quad('house_lime', [A[i][0], A[i][1], z - 0.5], [A[i + 1][0], A[i + 1][1], z - 0.5], [A[i + 1][0], 8.5, z - 0.5], [A[i][0], 8.5, z - 0.5], { color: Tr, double: true });
        g.box('house_lime', x - 3.6, 8.5, z - 0.5, x + 3.6, 9.0, z + 0.2, { color: Tr }); }
    }
    return { draw, phys };
  },
  grid(spec, F) {
    const { nx, nz } = spec, T = castleTowers(F), fm = cellsIn(spec, inset(F.P, 0.9));
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) for (const t of T) { let hit = false; for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) if (Math.hypot(a * CELL - t.x, b * CELL - t.z) < t.r + 0.15) hit = true; if (hit) fm[i + j * nx] = 0; }
    const doors = [[36.3, 0], [36.3, 28.5], [17, 3], [55, 3.5], [17, 25], [55, 25]];
    const mix = ['mkt_clothes', 'mkt_home', 'lm_foyer', 'mkt_phones'];
    const typeAt = (i, j, n) => (n <= 3 ? 'bath' : n <= 10 ? 'office' : (i + 0.5) * CELL > 24.6 && (i + 0.5) * CELL < 48 ? 'lm_lobby' : mix[(i > nx / 2 ? 1 : 0) + ((j * 3) >> 4) % 2 * 2]);
    return hall(spec, keepLargest(fm, nx, nz), { style: 'lm_castle', h: 4.5, piece: 'win', doors, door: 'door_glass', cuts: [[1, 16, 5], [1, 32, 5], [0, 9, 4]], typeAt });
  },
});
