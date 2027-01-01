#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;

// Filled once a frame by frame.ts in this order.
layout(std140) uniform Frame {
  mat4 uViewProj;
  mat4 uInvViewProj;
  mat4 uShadow;
  vec4 uCamera;      // position, time
  vec4 uLight;       // toward the sun or moon, share of it that gets through the clouds
  vec4 uLightColor;  // irradiance at the sea, unused
  vec4 uCloudLight;  // irradiance on the clouds, night 0..1
  vec4 uSun;         // toward the sun, unused
  vec4 uFlash;       // toward the lightning, brightness
  vec4 uWind;        // direction x and z, speed, rain 0..1
  vec4 uCloud;       // cover, storm 0..1, drift x and z
  vec4 uSpot;        // searchlight position, intensity
  vec4 uSpotDir;     // direction, cosine of the half angle
  vec4 uSea;         // significant height, scatter glow, foam, slope variance below the grid
  vec4 uView;        // width, height, exposure, fog per meter
  vec4 uWake;        // center x and z, 1 / size, height of the mirror plane
  vec4 uPatch;       // 1 / patch length, half a texel
};

const float PI = 3.14159265;
const vec3 FLASH_COLOR = vec3(0.68, 0.78, 1.0);

float sq(float x) { return x * x; }

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Sky maps hold the upper half of the sky, with more rows near the horizon.
vec2 skyUv(vec3 dir) {
  return vec2(atan(dir.z, dir.x) / (2.0 * PI) + 0.5, sqrt(clamp(dir.y, 0.0, 1.0)));
}
vec3 skyDir(vec2 uv) {
  float y = uv.y * uv.y;
  float a = (uv.x - 0.5) * 2.0 * PI;
  float r = sqrt(max(0.0, 1.0 - y * y));
  return vec3(cos(a) * r, y, sin(a) * r);
}
// Keeps bright light within 0..1, so that the maps also work in 8 bits.
vec3 pack(vec3 c) { return c / (1.0 + c); }
vec3 unpack(vec3 c) { c = min(c, 0.995); return c / (1.0 - c); }

/** Light of the searchlight at a point, before the surface's own angle. */
float searchlight(vec3 p) {
  if (uSpot.w <= 0.0) return 0.0;
  vec3 d = p - uSpot.xyz;
  float r2 = dot(d, d);
  float c = dot(d / sqrt(r2), uSpotDir.xyz);
  float cone = smoothstep(uSpotDir.w, mix(uSpotDir.w, 1.0, 0.55), c);
  return uSpot.w * cone / (r2 + 20.0);
}
