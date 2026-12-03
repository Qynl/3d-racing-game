/**
 * Sky: one enormous back-side dome, one hand-written shader, no textures.
 *
 * Everything is HDR-linear so the composite pass tone-maps exactly once: the sun core
 * sits well above 1.0, the gradient never clips, and the horizon colour equals the
 * scene fog colour so the terrain's far edge dissolves into the sky.
 *
 * Clouds are projected onto virtual decks from the view direction, which keeps them
 * parallax-correct with no billboard popping. The cumulus deck is shaded by sampling
 * its own density offset toward the sun — where the field thickens sunward the cloud
 * is in shadow, where it thins the rim is lit — which is what gives the puffs a
 * believable flat base and a bright crown instead of a flat painted blob.
 */
import * as THREE from 'three';
import { PALETTE, SUN_DIR } from '../config';
import type { WorldContext, WorldModule } from './types';

export const SKY_RADIUS = 5200;

/** Scene fog must use this exact colour for the world edge to disappear. */
export const SKY_HAZE_COLOR = new THREE.Color(PALETTE.skyHorizon);
export const SKY_HORIZON = SKY_HAZE_COLOR;
export const SKY_SUN_DIR = SUN_DIR.clone();

const vertexShader = /* glsl */ `
  varying vec3 vDir;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vDir = world.xyz - cameraPosition;
    vec4 clip = projectionMatrix * viewMatrix * world;
    gl_Position = clip;
    // force onto the far plane
    gl_Position.z = gl_Position.w;
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  varying vec3 vDir;

  uniform vec3 uSunDir;
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uHaze;
  uniform vec3 uSkyFill;
  uniform vec3 uSunColor;
  uniform vec3 uCloudLight;
  uniform vec3 uCloudShade;
  uniform float uTime;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  /* Rotated fbm. Static rotation breaks the axis-aligned grid look. */
  float fbm5(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.03 + vec2(11.7, -6.3);
      a *= 0.5;
    }
    return v / 0.96875;
  }

  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.11 + vec2(3.3, 8.1);
      a *= 0.5;
    }
    return v / 0.875;
  }

  /* Cloud plane projection. The distance is capped so a deck never stretches into
     an infinite smear right at the horizon. */
  vec2 cloudPlane(vec3 dir, float height) {
    float dy = max(dir.y, 0.055);
    return dir.xz * (height / dy);
  }

  /*
   * Cumulus painted in angular space. A flat cloud deck seen from ground level is
   * squashed by 1/sin(elevation) and reads as horizontal streaks, so the field is
   * evaluated on the celestial sphere instead: azimuth rides a closed ring (which
   * wraps with no seam) and elevation is a linear axis. The puffs therefore keep a
   * believable round silhouette at every height in the sky.
   */
  float cumulus(vec3 dir, float sunCos, out float shade, out float thickness) {
    // A plane projection with the denominator softened: it stays continuous all the
    // way to the sea line (no seam, no infinite stretch) and keeps puffs round.
    float elev = clamp(dir.y, 0.0, 1.0);
    vec2 base = dir.xz / (elev + 0.30);
    vec2 drift = vec2(uTime * 0.0055, uTime * 0.0022);
    vec2 uvA = base * 2.55 + drift;
    vec2 uvB = base * 5.2 - drift * 0.6 + vec2(3.7, -2.1);

    // domain warp for cauliflower edges
    vec2 warp = vec2(fbm3(uvA * 0.72 + 3.0), fbm3(uvA * 0.72 - 4.0)) - 0.5;
    float big = fbm5((uvA + warp * 0.32) * 0.60);
    float mid = fbm5(uvB * 0.52 + 7.0);
    float fine = fbm3(uvB * 1.9 - 2.0);

    float d = big * 0.52 + mid * 0.33 + fine * 0.15;
    // broad banks between the towers, plus a denser marine layer near the horizon
    d += (fbm3(uvA * 0.27 + 1.5) - 0.5) * 0.40;
    d += (1.0 - smoothstep(0.0, 0.5, elev)) * 0.06;

    // A light term from the cloud's own silhouette: thin edges catch the sun, thick
    // cores stay in shadow, and higher cloud sits brighter than low cloud.
    float topLight = mix(0.42, 1.0, smoothstep(0.01, 0.30, elev));
    thickness = smoothstep(0.40, 0.90, d);
    shade = clamp(topLight * (0.62 + 0.62 * (1.0 - thickness)), 0.0, 1.0);
    shade = clamp(shade + pow(sunCos, 12.0) * 0.30, 0.0, 1.0);

    float cover = smoothstep(0.492, 0.610, d);
    // fade the last couple of degrees into the horizon haze
    cover *= smoothstep(0.006, 0.055, dir.y);
    return cover;
  }

  float altocumulus(vec3 dir) {
    vec2 p = cloudPlane(dir, 3000.0);
    vec2 uv = p * (1.0 / 4200.0) + vec2(uTime * 0.0013, uTime * 0.0005);
    float d = fbm5(uv * 1.15) * 0.78 + fbm3(uv * 4.0 + 3.0) * 0.22;
    return smoothstep(0.62, 0.80, d);
  }

  float cirrus(vec3 dir) {
    vec2 p = cloudPlane(dir, 4200.0);
    vec2 uv = p * vec2(1.0 / 2600.0, 1.0 / 2400.0) + vec2(uTime * 0.0012, uTime * 0.0004);
    float streak = fbm3(uv * vec2(0.52, 2.1));
    float fine = fbm3(uv * vec2(1.7, 4.6) + 7.0);
    return smoothstep(0.56, 0.84, streak * 0.75 + fine * 0.25);
  }

  void main() {
    vec3 dir = normalize(vDir);
    float y = dir.y;
    float h = max(y, 0.0);

    float sunCos = clamp(dot(dir, uSunDir), 0.0, 1.0);
    float sunAngle = acos(clamp(dot(dir, uSunDir), -1.0, 1.0));

    float sunSide = 0.0;
    if (length(dir.xz) > 0.001) {
      vec2 a = normalize(dir.xz);
      vec2 b = normalize(uSunDir.xz + vec2(1e-4, 0.0));
      sunSide = clamp(dot(a, b) * 0.5 + 0.5, 0.0, 1.0);
    }

    /* ---------------------------------------------------------------- gradient */
    // Warm cream at the sea line, azure overhead, with a fast then slow ramp so the
    // lower sky keeps a wide luminous band rather than a thin strip.
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.095, h));
    sky = mix(sky, uZenith, smoothstep(0.07, 0.52, h));
    sky = mix(sky, uSkyFill, smoothstep(0.42, 1.0, h) * 0.12);

    // the sun's quarter is warmer and hazier, as it is on a real trade-wind afternoon
    float warmth = pow(sunSide, 2.4) * (1.0 - smoothstep(0.02, 0.28, h));
    sky = mix(sky, uHaze, warmth * 0.40);

    // below the horizon: exactly the fog colour, so the dome never shows a hard edge
    float below = 1.0 - smoothstep(-0.04, 0.006, y);
    sky = mix(sky, uHaze, below);

    /* -------------------------------------------------------------------- sun */
    float disc = 1.0 - smoothstep(0.0072, 0.0100, sunAngle);
    float core = pow(sunCos, 1400.0);
    float innerGlow = pow(sunCos, 30.0) * 0.42;
    float outerGlow = pow(sunCos, 7.0) * 0.12;
    float wideGlow = pow(sunCos, 2.2) * 0.05;

    vec3 sun = uSunColor * (disc * 26.0 + core * 4.0 + innerGlow + outerGlow + wideGlow);

    // long horizontal glare lying along the sea line on the sun's side
    float glareBand = exp(-abs(y) * 18.0) * pow(sunSide, 14.0);
    float glareWide = exp(-abs(y) * 4.5) * pow(sunSide, 3.0) * 0.26;
    sun += uSunColor * (glareBand * 0.55 + glareWide);

    sky += sun;

    /* ----------------------------------------------------------------- clouds */
    // fade everything out in the last few degrees above the sea
    float horizonFade = smoothstep(0.05, 0.17, y);

    // high, thin cirrus first — subordinate and very soft
    float ci = cirrus(dir) * horizonFade;
    vec3 cirrusColor = mix(uHaze * 1.02, uSunColor, pow(sunCos, 2.0) * 0.55);
    sky = mix(sky, cirrusColor, ci * 0.11);

    // a small high deck for depth
    float alto = altocumulus(dir) * horizonFade;
    float altoLit = clamp(0.45 + sunCos * 0.9, 0.0, 1.0);
    vec3 altoColor = mix(uCloudShade * 1.05, uCloudLight * 0.96, altoLit);
    sky = mix(sky, altoColor, alto * 0.20);

    // the cumulus deck: the hero
    float shade;
    float thickness;
    float cum = cumulus(dir, sunCos, shade, thickness) * horizonFade;

    vec3 cloud = mix(uCloudShade, uCloudLight, pow(clamp(shade, 0.0, 1.0), 1.25));
    // sunward rims pick up direct warm light
    cloud = mix(cloud, uSunColor * 1.02, pow(sunCos, 8.0) * 0.45 * shade);
    // slightly cooler in the shaded belly of a big tower
    cloud = mix(cloud, uCloudShade * 0.92, (1.0 - shade) * 0.35);
    // flat, darker base where the mass is thickest
    cloud *= mix(1.0, 0.78, thickness * 0.85);

    sky = mix(sky, cloud, cum * 0.97);

    /* --------------------------------------------------------------- finishing */
    // silver lining: light bleeding around the sun through thin cloud
    sky += uSunColor * pow(sunCos, 9.0) * 0.05 * (1.0 - cum);

    // dither the big gradients — 8-bit displays band on a sky this smooth
    float dither = (hash21(gl_FragCoord.xy * 1.37) - 0.5) * (1.7 / 255.0);
    sky += dither;

    gl_FragColor = vec4(max(sky, 0.0), 1.0);
  }
`;

export function buildSky(ctx: WorldContext): WorldModule {
  const geometry = new THREE.SphereGeometry(SKY_RADIUS, 64, 40);
  const uniforms = {
    uSunDir: { value: ctx.sunDir.clone().normalize() },
    uZenith: { value: new THREE.Color(PALETTE.skyZenith) },
    uMid: { value: new THREE.Color(PALETTE.skyMid) },
    uHorizon: { value: new THREE.Color(PALETTE.skyHorizon) },
    uHaze: { value: new THREE.Color(PALETTE.haze) },
    uSkyFill: { value: new THREE.Color(PALETTE.skyFill) },
    uSunColor: { value: new THREE.Color(PALETTE.sunDisc) },
    uCloudLight: { value: new THREE.Color(0xfff7e6) },
    uCloudShade: { value: new THREE.Color(0x76899f) },
    uTime: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    toneMapped: false,
  });

  const dome = new THREE.Mesh(geometry, material);
  dome.name = 'sky-dome';
  dome.renderOrder = -1000;
  dome.frustumCulled = false;

  const group = new THREE.Group();
  group.name = 'sky';
  group.add(dome);

  return {
    group,
    update(_dt: number, elapsed: number, camera?: THREE.Camera) {
      uniforms.uTime.value = elapsed;
      // Keep the dome centred on the eye so the horizon never shifts with the player.
      if (camera) {
        group.position.set(camera.position.x, 0, camera.position.z);
      }
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
