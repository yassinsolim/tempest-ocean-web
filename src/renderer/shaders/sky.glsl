uniform sampler2D uAtmosphere;
uniform sampler2D uNoise;

vec3 skyColor(vec3 dir, bool detailed) {
  float y = max(dir.y, 0.0);
  dir = normalize(vec3(dir.x, y, dir.z));
  float night = uCloudLight.w;
  vec3 color = unpack(textureLod(uAtmosphere, skyUv(dir), 0.0).rgb);
  color += night * mix(vec3(0.016, 0.022, 0.034), vec3(0.006, 0.01, 0.02), sqrt(y));
  float toLight = dot(dir, uLight.xyz);
  if (detailed) {
    // Stars, and the disc of the moon.
    vec2 cell = vec2(atan(dir.z, dir.x) * 90.0, asin(dir.y) * 90.0);
    vec2 id = floor(cell);
    float star = hash(id);
    vec2 offset = cell - id - 0.5 - 0.3 * (vec2(hash(id + 7.0), hash(id + 13.0)) * 2.0 - 1.0);
    float clear = 1.0 - smoothstep(0.45, 0.8, uCloud.x);
    color += clear * night * smoothstep(0.985, 1.0, star) * 0.5 * exp(-dot(offset, offset) * 90.0) * smoothstep(0.02, 0.2, y);
    color += clear * night * smoothstep(0.99994, 0.99996, toLight) * vec3(2.2, 2.3, 2.5);
  }

  float cover = uCloud.x;
  float storm = uCloud.y;
  // A flat layer of cloud, seen at a slant.
  float slant = 1.0 / (y + 0.07);
  vec2 p = dir.xz * slant * 0.11 + uCloud.zw;
  float lod = clamp(log2(slant) - 1.5, 0.0, 5.0) + (detailed ? 0.0 : 1.5);
  float big = textureLod(uNoise, p * 0.45, max(0.0, lod - 1.0)).r;
  float body = textureLod(uNoise, p + 0.13 * big, lod).r;
  float wisps = detailed ? textureLod(uNoise, p * 3.3 + uCloud.wz * 0.6, lod).a : 0.5;
  float n = big * 0.5 + body * 0.38 + wisps * 0.12;
  float edge = mix(0.66, 0.2, cover);
  float density = smoothstep(edge, edge + mix(0.2, 0.3, cover), n);
  // Thickness toward the light decides how much of it arrives.
  vec2 towards = uLight.xz * 0.03 / (abs(uLight.y) + 0.25);
  float shade = textureLod(uNoise, p + 0.13 * big + towards, lod + 0.5).r * 0.45 + big * 0.55;
  float lit = exp(-3.2 * max(0.0, shade - edge + 0.04) * mix(1.0, 2.2, storm));
  float halo = 0.6 + 2.2 * pow(max(0.0, toLight), 8.0) * (1.0 - 0.8 * storm);
  vec3 up = unpack(textureLod(uAtmosphere, vec2(0.25, 0.75), 0.0).rgb) + night * vec3(0.006, 0.009, 0.016);
  vec3 cloud = uCloudLight.rgb * lit * halo * 0.075 + up * mix(0.9, 0.55, storm) * (0.55 + 0.45 * body);
  // Heavy cloud hangs in dark and light folds.
  cloud *= mix(1.0, 0.35 + 1.1 * smoothstep(0.3, 0.72, body * 0.6 + big * 0.4), storm);
  float alpha = density * mix(smoothstep(0.0, 0.14, y), 1.0, smoothstep(0.7, 1.0, cover));
  color = mix(color, cloud, alpha);

  // Lightning lights the cloud from inside, brightest around the strike.
  if (uFlash.w > 0.0) {
    float near = exp(-7.0 * (1.0 - dot(normalize(dir.xz + 1e-4), uFlash.xz)) - 2.2 * y);
    color += FLASH_COLOR * uFlash.w * (0.05 + 1.5 * near * (0.15 + sq(body) * 2.0 * (0.4 + wisps)));
  }
  // Rain under the cloud hides the horizon in slanted curtains.
  float curtain = textureLod(uNoise, vec2(atan(dir.z, dir.x) * 0.95 + y * 0.5 + uCamera.w * 0.004, y * 0.25), 2.0).r;
  color *= 1.0 - uWind.w * 0.55 * smoothstep(0.42, 0.62, curtain) * exp(-y * 5.0) * smoothstep(0.0, 0.12, y);
  return color;
}
