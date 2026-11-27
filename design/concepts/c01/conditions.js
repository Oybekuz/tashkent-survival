// The five looks. The street runs towards compass bearing 60° (east-north-east); sun and moon positions below follow the
// real summer sky of Tashkent (41°N), expressed as degrees clockwise from the camera's forward axis.
import * as THREE from 'three';

export function dirAzEl(az, el) {
  const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
}

export const CONDITIONS = {
  // 13:00, clear. Hard white sun high behind the right shoulder; cobalt zenith; loess haze at the horizon.
  day: {
    name: 'day',
    light: { az: 147, el: 59, color: [1.0, 0.955, 0.88], intensity: 10.5, radius: 1.8 },
    sky: { uZenith: [0.03, 0.125, 0.6], uHorizon: [0.50, 0.62, 0.8], uHorizonSun: [0.72, 0.76, 0.80], uGround: [0.34, 0.29, 0.22], uSunColor: [60, 55, 48], uGlowColor: [1.0, 0.9, 0.75], uHorPow: 0.42, uGlow: 0.8, uCloud: 0.9, uCloudCover: 0.5, uCloudColor: [1.25, 1.22, 1.18], uCloudShade: [0.62, 0.68, 0.8] },
    env: 1.0, leafTrans: [0.66, 0.76, 0.14], bounce: [0.85, 0.82, 0.7], leafAmb: [0.12, 0.17, 0.05],
    fog: { d: 0.004, k: 0.035, amb: [0.3, 0.4, 0.58], sun: [1.3, 1.12, 0.84], phase: [0.5, 1.4, 6], sky: 0.25, shaft: 1.0 },
    post: { exposure: 0.6, gamma: 0.9, ao: 1.0, bloom: [0.14, 0.55, 0.92], wb: [1.0, 1.0, 1.0], shadowTint: [0.95, 0.99, 1.07], highTint: [1.03, 1.0, 0.95], lift: [0.006, 0.008, 0.014], contrast: 0.42, sat: 1.18, vignette: 0.3, grain: 0.022, ca: 0.006 },
    windows: 0, lampsOn: [],
  },
  // 01:00, clear, waning moon low in the south-south-east (over the right shoulder); two sodium lamps and a handful of windows still burn.
  night: {
    name: 'night',
    light: { az: 108, el: 26, color: [0.56, 0.70, 1.0], intensity: 0.66, radius: 1.6 },
    moonDir: [108, 26],
    sky: { uZenith: [0.0035, 0.007, 0.02], uHorizon: [0.012, 0.02, 0.04], uHorizonSun: [0.016, 0.026, 0.05], uGround: [0.004, 0.005, 0.007], uSunColor: [0, 0, 0], uGlowColor: [0.2, 0.3, 0.5], uHorPow: 0.5, uGlow: 0.0, uCloud: 0.5, uCloudCover: 0.3, uCloudColor: [0.035, 0.045, 0.07], uCloudShade: [0.008, 0.012, 0.022], uStars: 1.6, uMoonDisc: 1.0, uMoonColor: [0.8, 0.88, 1.0] },
    env: 1.7, leafTrans: [0.2, 0.3, 0.2], bounce: [0.016, 0.022, 0.036], leafAmb: [0.006, 0.009, 0.014],
    fog: { d: 0.0048, k: 0.045, amb: [0.004, 0.007, 0.015], sun: [0.02, 0.03, 0.055], phase: [0.5, 1.5, 5], sky: 0.3, shaft: 0.0 },
    post: { exposure: 3.0, gamma: 0.95, ao: 1.0, bloom: [0.45, 0.7, 0.85], wb: [0.96, 1.0, 1.08], shadowTint: [0.84, 0.97, 1.18], highTint: [1.06, 1.0, 0.9], lift: [0.003, 0.006, 0.012], contrast: 0.26, sat: 0.82, vignette: 0.5, grain: 0.04, ca: 0.008 },
    windows: 4.2, lampsOn: [2, 4], lampIntensity: 150, lampEmissive: 40, lampGlow: 0.9, lampCone: 0.05, windowLights: 2.2,
    flash: 130, flashAim: [-0.2, 0.0, -9.0], eyes: 0.9, playerFill: 0.9, flashBeam: 0.009,
  },
  // sunset: the sun sits on the horizon behind the left shoulder and rakes the panel block; the eastern sky ahead is rose over blue.
  dusk: {
    name: 'dusk',
    light: { az: 236, el: 3.2, color: [1.0, 0.47, 0.17], intensity: 7.5, radius: 2.5 },
    sky: { uZenith: [0.07, 0.11, 0.3], uHorizon: [0.42, 0.3, 0.42], uHorizonSun: [1.5, 0.62, 0.2], uGround: [0.07, 0.055, 0.05], uSunColor: [30, 12, 3], uGlowColor: [1.2, 0.5, 0.18], uHorPow: 0.55, uGlow: 1.2, uCloud: 0.9, uCloudCover: 0.42, uCloudColor: [0.9, 0.48, 0.36], uCloudShade: [0.2, 0.17, 0.3] },
    env: 1.25, leafTrans: [0.7, 0.42, 0.1], bounce: [0.2, 0.15, 0.14], leafAmb: [0.1, 0.09, 0.06],
    fog: { d: 0.005, k: 0.035, amb: [0.16, 0.14, 0.24], sun: [0.9, 0.38, 0.14], phase: [0.5, 1.6, 4], sky: 0.3, shaft: 1.0 },
    post: { exposure: 1.05, gamma: 0.92, ao: 0.9, bloom: [0.3, 0.65, 0.9], wb: [1.0, 0.99, 1.0], shadowTint: [0.9, 0.95, 1.12], highTint: [1.06, 1.0, 0.92], lift: [0.012, 0.012, 0.022], contrast: 0.2, sat: 1.1, vignette: 0.36, grain: 0.026, ca: 0.006 },
    windows: 3.5, lampsOn: [2, 4], lampIntensity: 26, lampEmissive: 14, lampGlow: 0.6, lampCone: 0.012, windowLights: 0.5,
  },
  // overcast daytime rain: no key light to speak of, everything dark-wet and mirror-like, colours deepen instead of fading.
  rain: {
    name: 'rain',
    light: { az: 147, el: 62, color: [0.82, 0.88, 1.0], intensity: 1.1, radius: 6, map: 2048 },
    sky: { uZenith: [0.42, 0.46, 0.52], uHorizon: [0.56, 0.6, 0.64], uHorizonSun: [0.6, 0.63, 0.66], uGround: [0.07, 0.07, 0.07], uSunColor: [0, 0, 0], uGlowColor: [0.5, 0.52, 0.55], uHorPow: 0.6, uGlow: 0.3, uOvercast: 1.0, uCloudColor: [0.72, 0.76, 0.82], uCloudShade: [0.26, 0.29, 0.34] },
    env: 1.45, leafTrans: [0.3, 0.4, 0.12], wet: 1, rain: true, bounce: [0.1, 0.1, 0.09], leafAmb: [0.14, 0.18, 0.08],
    fog: { d: 0.0085, k: 0.02, amb: [0.5, 0.55, 0.6], sun: [0.1, 0.1, 0.1], phase: [1, 0, 1], sky: 0.9, shaft: 0.0, skyDist: 500 },
    post: { exposure: 0.66, gamma: 0.95, ao: 1.0, bloom: [0.16, 0.6, 0.9], wb: [0.97, 1.0, 1.04], shadowTint: [0.92, 1.0, 1.08], highTint: [1.0, 1.0, 1.0], lift: [0.01, 0.014, 0.018], contrast: 0.34, sat: 1.2, vignette: 0.36, grain: 0.03, ca: 0.006 },
    windows: 0, lampsOn: [],
  },
  // early-morning fog: the midsummer sun rises almost exactly down the street; the scene is back-lit milk with long shafts.
  fog: {
    name: 'fog',
    light: { az: 5, el: 9, color: [1.0, 0.78, 0.5], intensity: 3.0, radius: 3 },
    sky: { uZenith: [0.5, 0.56, 0.62], uHorizon: [0.8, 0.76, 0.68], uHorizonSun: [1.6, 1.2, 0.8], uGround: [0.12, 0.11, 0.1], uSunColor: [14, 10, 6], uGlowColor: [1.3, 1.0, 0.7], uHorPow: 0.6, uGlow: 1.6, uCloud: 0.0 },
    env: 1.2, leafTrans: [0.6, 0.6, 0.2], bounce: [0.2, 0.19, 0.17], leafAmb: [0.16, 0.18, 0.1],
    fog: { d: 0.026, k: 0.07, amb: [0.46, 0.48, 0.5], sun: [1.05, 0.82, 0.56], phase: [0.35, 2.0, 3.5], sky: 1.0, shaft: 1.0, skyDist: 400 },
    post: { exposure: 0.72, ao: 0.9, bloom: [0.25, 0.75, 0.9], wb: [1.0, 1.0, 1.0], shadowTint: [0.94, 0.98, 1.06], highTint: [1.04, 1.0, 0.94], lift: [0.014, 0.016, 0.02], contrast: 0.22, sat: 0.95, vignette: 0.34, grain: 0.03, ca: 0.006 },
    windows: 1.0, lampsOn: [2, 4], lampIntensity: 0, lampEmissive: 6,
  },
};
