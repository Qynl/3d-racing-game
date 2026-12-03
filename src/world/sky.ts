/**
 * Sky: one enormous back-side dome, one hand-written shader, no textures.
 *
 * Everything is HDR-linear so the composite pass tone-maps exactly once: the sun core
 * sits well above 1.0, the gradient never clips, and the horizon colour equals the
 * scene fog colour so the terrain's far edge dissolves into the sky.
 *
 * Clouds are projected onto two virtual decks (a cumulus layer and a high cirrus
 * sheet) from the view direction. That keeps them parallax-correct with no billboard
 * popping and no texture seams — just perspective.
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

  /* Rotated fbm, five octaves. Static rotation breaks the axis-aligned grid look. */
  float fbm(vec2 p) {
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

  /* Project the view ray onto a horizontal deck and sample a cloud field there. */
  float deck(vec3 dir, float height, float scale, vec2 wind, float cover, float soft) {
    float dy = max(dir.y, 0.06);
    vec2 p = dir.xz * (height / dy);
    vec2 uv = p * scale + wind;

    float mask = fbm(uv * 0.21 + vec2(3.1, -1.7));
    float base = fbm(uv * 0.85);
    float billow = fbm(uv * 2.15 + vec2(11.0, 5.0));

    float d = base * 0.60 + billow * 0.40;
    // large-scale clumping so the sky has clear patches and banks, not uniform mottle
    d += (mask - 0.5) * 0.30;
    d = smoothstep(cover, cover + soft, d);

    // soften at the horizon (projection blow-up) and at the zenith (point singularity)
    d *= smoothstep(0.014, 0.085, dir.y);
    d *= 1.0 - smoothstep(0.68, 0.98, dir.y);
    return clamp(d, 0.0, 1.0);
  }

  float cirrus(vec3 dir, vec2 wind) {
    float dy = max(dir.y, 0.075);
    vec2 p = dir.xz * (3600.0 / dy);
    vec2 uv = p * vec2(1.0 / 2100.0, 1.0 / 720.0) + wind;

    float streak = fbm(uv * vec2(0.55, 2.3));
    float fine = fbm(uv * vec2(1.8, 5.0) + 9.0);
    float d = smoothstep(0.50, 0.82, streak * 0.72 + fine * 0.28);

    d *= smoothstep(0.04, 0.16, dir.y);
    d *= 1.0 - smoothstep(0.74, 1.0, dir.y);
    return clamp(d, 0.0, 1.0);
  }

  void main() {
    vec3 dir = normalize(vDir);
    float y = dir.y;
    float h = max(y, 0.0);

    float sunCos = clamp(dot(dir, uSunDir), 0.0, 1.0);
    float sunAngle = acos(clamp(dot(dir, uSunDir), -1.0, 1.0));
    float az = 0.0;
    if (length(dir.xz) > 0.001) {
      vec2 a = normalize(dir.xz);
      vec2 b = normalize(uSunDir.xz + vec2(1e-4, 0.0));
      az = clamp(dot(a, b) * 0.5 + 0.5, 0.0, 1.0);
    }

    /* ---------------------------------------------------------------- gradient */
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.21, h));
    sky = mix(sky, uZenith, smoothstep(0.15, 0.78, h));

    // cool wash through the high sky keeps the blue from going flat
    sky = mix(sky, uSkyFill, smoothstep(0.40, 1.0, h) * 0.20);

    // the sun's quarter is warmer and hazier, as it is on a real trade-wind afternoon
    float warmth = pow(az, 2.6) * (1.0 - smoothstep(0.02, 0.5, h));
    sky = mix(sky, uHaze, warmth * 0.45);

    // below the horizon: pure haze, so the dome never shows a hard edge under the sea
    float below = 1.0 - smoothstep(-0.16, 0.02, y);
    sky = mix(sky, uHaze * 0.96, below);

    /* -------------------------------------------------------------------- sun */
    float disc = 1.0 - smoothstep(0.0082, 0.0118, sunAngle);
    float core = pow(sunCos, 900.0) * 1.4;
    float innerGlow = pow(sunCos, 24.0) * 0.22;
    float outerGlow = pow(sunCos, 5.0) * 0.06;

    vec3 sun = uSunColor * (disc * 20.0 + core * 3.0 + innerGlow * 1.6 + outerGlow);

    // long horizontal glare lying along the horizon on the sun's side
    float glareBand = exp(-abs(y) * 20.0) * pow(az, 16.0);
    float glareWide = exp(-abs(y) * 5.0) * pow(az, 3.5) * 0.30;
    sun += uSunColor * (glareBand * 0.75 + glareWide);

    sky += sun;

    /* ----------------------------------------------------------------- clouds */
    float cumulusDensity = deck(
      dir, 1150.0, 1.0 / 280.0, vec2(uTime * 0.0040, uTime * 0.0016), 0.545, 0.24
    );
    float altoDensity = deck(
      dir, 2450.0, 1.0 / 600.0, vec2(uTime * 0.0021, uTime * 0.0009), 0.60, 0.28
    ) * 0.45;
    float cirrusDensity = cirrus(dir, vec2(uTime * 0.0016, uTime * 0.00055));

    // Light the decks: hot cream where they face the sun, cool violet-grey away from it.
    float lit = pow(sunCos, 1.4);
    vec3 cumulusColor = mix(uCloudShade, uCloudLight, clamp(0.30 + lit * 0.80, 0.0, 1.0));
    cumulusColor = mix(cumulusColor, uSunColor * 1.06, pow(sunCos, 9.0) * 0.55);
    cumulusColor *= 0.95;

    vec3 altoColor = mix(uCloudShade * 1.06, uCloudLight * 0.99, lit * 0.75);

    float cloudAlpha = clamp(cumulusDensity * 0.94 + altoDensity * 0.55, 0.0, 0.97);
    sky = mix(sky, cumulusColor, cloudAlpha);
    sky = mix(sky, altoColor, altoDensity * 0.45);

    // thin, warm cirrus
    vec3 cirrusColor = mix(uHaze * 1.03, uSunColor, lit * 0.55);
    sky = mix(sky, cirrusColor, cirrusDensity * 0.32);

    /* --------------------------------------------------------------- finishing */
    // silver lining: a little extra light bleeds around the sun through thin cloud
    sky += uSunColor * pow(sunCos, 7.0) * 0.04 * (1.0 - cloudAlpha * 0.6);

    // dither the big gradients — 8-bit displays band on a sky this smooth
    float dither = (hash21(gl_FragCoord.xy * 1.37) - 0.5) * (1.6 / 255.0);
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
    uCloudLight: { value: new THREE.Color(0xfff0d8) },
    uCloudShade: { value: new THREE.Color(0x93a6ba) },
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
