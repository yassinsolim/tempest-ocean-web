// A tileable texture. R and A: cloud noise. G: foam cells. B: fine foam cells.
in vec2 vUv;
out vec4 oColor;

vec2 corner(vec2 p, float period, float seed) {
  p = mod(p, period);
  float a = 2.0 * PI * hash(p + seed);
  return vec2(cos(a), sin(a));
}
float gradient(vec2 p, float period, float seed) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(corner(i, period, seed), f);
  float b = dot(corner(i + vec2(1, 0), period, seed), f - vec2(1, 0));
  float c = dot(corner(i + vec2(0, 1), period, seed), f - vec2(0, 1));
  float d = dot(corner(i + 1.0, period, seed), f - 1.0);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float layered(vec2 uv, float period, float seed) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * gradient(uv * period, period, seed);
    period *= 2.0;
    a *= 0.5;
  }
  return clamp(0.5 + s, 0.0, 1.0);
}
// Distance to the nearest wall between cells: 0 on a wall.
float walls(vec2 uv, float period, float seed) {
  vec2 p = uv * period;
  vec2 i = floor(p);
  float d1 = 9.0;
  float d2 = 9.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = i + vec2(x, y);
      vec2 m = mod(c, period);
      vec2 q = c + vec2(hash(m + seed), hash(m + seed + 41.0)) - p;
      float d = length(q);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
  }
  return d2 - d1;
}
void main() {
  vec2 bend = 0.02 * vec2(layered(vUv, 8.0, 3.0), layered(vUv, 8.0, 9.0));
  float coarse = 1.0 - smoothstep(0.0, 0.5, walls(vUv + bend, 14.0, 5.0));
  float middle = 1.0 - smoothstep(0.0, 0.55, walls(vUv + bend * 0.5, 31.0, 17.0));
  float fine = 1.0 - smoothstep(0.0, 0.7, walls(vUv, 64.0, 29.0));
  oColor = vec4(layered(vUv, 4.0, 1.0), max(coarse, middle * 0.75), max(middle, fine * 0.8), layered(vUv, 8.0, 7.0));
}
