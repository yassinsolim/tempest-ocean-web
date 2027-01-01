in vec3 vWorld;
in vec2 vStill;
out vec4 oColor;
uniform sampler2D uDisplacement0;
uniform sampler2D uDisplacement1;
uniform sampler2D uDisplacement2;
uniform sampler2D uSurface0;
uniform sampler2D uSurface1;
uniform sampler2D uSurface2;
uniform sampler2D uSky;
uniform sampler2D uNoise;
uniform sampler2D uWakeMap;
uniform sampler2D uMirror;
uniform sampler2DShadow uShadowMap;

// Absorption of clean sea water per meter: red goes first, which leaves teal.
const vec3 ABSORB = vec3(0.46, 0.075, 0.062);

vec3 sky(vec3 dir, float lod) { return unpack(textureLod(uSky, skyUv(dir), lod).rgb); }

// Slopes of the rings that raindrops leave. One drop per cell, at a new place each time.
vec2 rainRings(vec2 p, float time) {
  vec2 sum = vec2(0.0);
  for (int layer = 0; layer < 2; layer++) {
    vec2 q = p * (layer == 0 ? 1.7 : 2.9) + float(layer) * 17.3;
    vec2 id = floor(q);
    float phase = hash(id + 3.1) + time * 1.9;
    float round = floor(phase);
    float age = phase - round;
    vec2 at = 0.3 + 0.4 * vec2(hash(id + round), hash(id + round + 51.7));
    vec2 d = q - id - at;
    float r = length(d);
    float ring = r - age * 0.45;
    sum += d / (r + 1e-3) * sin(ring * 55.0) * exp(-sq(ring * 15.0)) * (1.0 - age);
  }
  return sum;
}

void main() {
  vec3 toEye = uCamera.xyz - vWorld;
  float distance = length(toEye);
  vec3 V = toEye / distance;
  float time = uCamera.w;

  vec2 uv0 = vStill * uPatch.x + uPatch.w;
  vec2 uv1 = vStill * uPatch.y + uPatch.w;
  vec2 uv2 = vStill * uPatch.z + uPatch.w;
  vec4 s0 = texture(uSurface0, uv0);
  vec4 s1 = texture(uSurface1, uv1);
  vec4 s2 = texture(uSurface2, uv2);
  vec2 slope = s0.xy + s1.xy + s2.xy;
  // What mipmaps average away comes back as roughness: E[s²] − E[s]².
  float variance = uSea.w + max(0.0, s0.w - dot(s0.xy, s0.xy)) + max(0.0, s1.w - dot(s1.xy, s1.xy)) + max(0.0, s2.w - dot(s2.xy, s2.xy));
  float folding = s0.z + s1.z + s2.z - 2.0;
  vec3 foams = vec3(texture(uDisplacement0, uv0).a, texture(uDisplacement1, uv1).a, texture(uDisplacement2, uv2).a);

  // Ripples shorter than the grid, drifting downwind.
  float close = exp(-distance / 45.0);
  vec2 along = uWind.xy;
  vec2 across = vec2(-along.y, along.x);
  if (close > 0.02) {
    vec2 q = vec2(dot(vStill, along), dot(vStill, across));
    float a = texture(uNoise, q * vec2(0.34, 0.2) - vec2(time * 0.11, 0.0)).a;
    float b = texture(uNoise, q.yx * vec2(0.27, 0.43) + vec2(time * 0.05, -time * 0.13)).r;
    slope += close * min(0.28, 0.012 * uWind.z + 0.012) * (along * (a - 0.5) + across * (b - 0.5)) * 2.0;
  }

  // The wake, kept in a map around the vessel.
  vec2 wakeUv = (vWorld.xz - uWake.xy) * uWake.z + 0.5;
  vec4 wake = vec4(0.0);
  if (all(lessThan(abs(wakeUv - 0.5), vec2(0.5)))) {
    vec2 rim = smoothstep(vec2(0.5), vec2(0.42), abs(wakeUv - 0.5));
    wake = texture(uWakeMap, wakeUv) * rim.x * rim.y;
  }
  slope = slope * (1.0 - 0.5 * min(1.0, wake.a)) + wake.xy;

  if (uWind.w > 0.0 && distance < 70.0) slope += rainRings(vWorld.xz, time) * 0.5 * uWind.w * (1.0 - distance / 70.0);

  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  float nv = dot(N, V);
  // A mean normal can face away at a shallow angle. Those facets are hidden, so lean toward the viewer.
  if (nv < 0.04) { N = normalize(N + V * (0.05 - nv)); nv = max(dot(N, V), 0.02); }

  vec3 L = uLight.xyz;
  float shadow = 1.0;
  vec3 sp = (uShadow * vec4(vWorld, 1.0)).xyz;
  if (all(lessThan(abs(sp - 0.5), vec3(0.5)))) shadow = texture(uShadowMap, vec3(sp.xy, sp.z - 0.002));
  vec3 light = uLightColor.rgb * shadow;
  vec3 ambient = sky(vec3(0.0, 1.0, 0.0), 6.0) * PI;
  float flash = uFlash.w * 2.2;
  float lamp = searchlight(vWorld);

  // Reflection. Rough water shows a wider and higher part of the sky, and reflects less at grazing angles.
  float sigma = sqrt(variance);
  float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));
  vec3 R = reflect(-V, N);
  R.y = abs(R.y) + 0.35 * sigma;
  R = normalize(R);
  vec3 reflected = sky(R, clamp(1.0 + log2(1.0 + variance * 90.0), 0.0, 5.0));
  vec2 screen = gl_FragCoord.xy / uView.xy;
  vec4 mirror = texture(uMirror, screen + vec2(slope.x * V.z - slope.y * V.x, -0.6 * length(slope)) * 0.07);
  mirror *= exp(-sq(vWorld.y - uWake.w) * 0.35) * exp(-variance * 18.0);
  reflected = reflected * (1.0 - mirror.a) + mirror.rgb;

  // Sunlight on facets tilted just right, after Ross and Cox-Munk.
  vec3 H = normalize(L + V);
  vec2 off = -H.xz / H.y - slope;
  float spread = variance + 0.00012;
  float facets = exp(-dot(off, off) / spread) / (PI * spread);
  float shine = (0.02 + 0.98 * pow(1.0 - max(dot(L, H), 0.0), 5.0)) * facets / (4.0 * max(nv, 0.12) * sq(sq(H.y)));
  vec3 glitter = light * min(shine, 60.0) * smoothstep(-0.02, 0.06, L.y);
  if (uFlash.w > 0.0) {
    vec3 F = normalize(vec3(uFlash.x, 0.22, uFlash.z));
    H = normalize(F + V);
    off = -H.xz / H.y - slope;
    spread = variance + 0.02;
    glitter += FLASH_COLOR * uFlash.w * 0.5 * exp(-dot(off, off) / spread) / (PI * spread) / (4.0 * max(nv, 0.15));
  }

  // Light scattered back out of the water. It tints with the distance it travelled (Beer-Lambert).
  float crest = clamp(vWorld.y / (0.5 * uSea.x + 0.25) * 0.5 + 0.5, 0.0, 1.4);
  float squeeze = clamp(1.0 - folding, 0.0, 1.0);
  vec3 irradiance = light * max(L.y, 0.0) + ambient + FLASH_COLOR * flash;
  vec3 color = irradiance * exp(-ABSORB * 24.0) * 0.032 + irradiance * vec3(0.0005, 0.0062, 0.0078);
  // A crest is thin, so light from behind comes through it after a short path.
  float path = mix(15.0, 1.8, clamp(crest * 0.75 + squeeze * 0.5, 0.0, 1.0));
  vec3 through = exp(-ABSORB * path);
  vec3 behind = normalize(vec3(-L.x, 0.0, -L.z));
  float backlit = pow(max(dot(V, normalize(mix(-L, behind, 0.4))), 0.0), 3.0);
  float facing = clamp(0.5 - 0.5 * dot(normalize(vec3(N.x, 0.35, N.z)), L), 0.0, 1.0);
  float tall = smoothstep(0.35, 1.15, crest) * smoothstep(0.1, 1.6, uSea.x + 0.1);
  color += uSea.y * through * light * (0.3 * backlit * facing * tall + 0.034 * tall * nv);
  color += uSea.y * through * ambient * 0.1 * tall * (0.35 + 0.65 * nv);
  color += uSea.y * through * FLASH_COLOR * flash * 0.06 * tall;
  color += uSea.y * exp(-ABSORB * 4.0) * lamp * 0.05 * (0.3 + 0.7 * tall);

  color = mix(color, reflected, fresnel) + glitter;

  // Foam breaks up into cells as it thins.
  // Squared, so that old foam soon thins to lace and only fresh breakers are dense.
  foams *= foams;
  float cover = foams.x * 0.62 + foams.y * 0.62 + foams.z * 0.16 * smoothstep(6.0, 16.0, uWind.z);
  cover += 0.55 * smoothstep(0.2, -0.2, folding) * smoothstep(4.0, 10.0, uWind.z);
  vec2 q = vec2(dot(vStill, along), dot(vStill, across));
  float streaks = texture(uNoise, q * vec2(0.0045, 0.045)).r * 0.6 + texture(uNoise, q * vec2(0.012, 0.13) + 0.37).a * 0.4;
  cover += smoothstep(15.0, 32.0, uWind.z) * 0.42 * smoothstep(0.5, 0.72, streaks);
  cover = cover * uSea.z + wake.z;
  if (cover > 0.01) {
    vec2 drift = slope * 0.06;
    float cells = texture(uNoise, vStill * 0.083 + drift).g * 0.6 + texture(uNoise, vStill * 0.31 - drift).b * 0.4;
    // Rafts tear open at two larger scales, so no patch is solid white.
    float rafts = texture(uNoise, vStill * 0.019 + drift).g * 0.55 + texture(uNoise, vStill * 0.047).r * 0.75;
    float fine = texture(uNoise, vStill * 0.9).b;
    float body = mix(cells, cells * 0.6 + fine * 0.4, exp(-distance / 90.0));
    float thick = min(cover, 1.1) * (0.45 + 0.7 * rafts);
    float foam = smoothstep(0.0, 0.55, thick - (1.0 - body) * 0.9);
    foam = clamp(foam + 0.1 * min(thick, 1.0), 0.0, 0.95);
    vec3 F = normalize(vec3(-slope.x * 0.9 + (body - 0.5) * 0.35, 1.0, -slope.y * 0.9 + (fine - 0.5) * 0.35));
    float wrap = max(0.0, (dot(F, L) + 0.25) / 1.25);
    // Troughs see less of the sky than crests do.
    float open = mix(0.42, 1.15, clamp(crest, 0.0, 1.0)) * (0.75 + 0.5 * clamp(0.5 + dot(slope, along), 0.0, 1.0));
    vec3 lit = light * wrap / PI + ambient * open / PI + FLASH_COLOR * flash * 0.22 + lamp * vec3(1.0, 0.95, 0.85) * 0.34;
    color = mix(color, lit * vec3(0.78, 0.83, 0.84) * (0.55 + 0.45 * body), foam);
  }
  color += lamp * 0.006 * vec3(0.9, 0.95, 1.0);

  // Haze takes on the color of the sky behind it.
  vec3 haze = sky(normalize(vec3(-V.x, 0.035, -V.z)), 3.0);
  color = mix(haze, color, exp(-distance * uView.w));
  oColor = vec4(min(color, 200.0), 1.0);
}
