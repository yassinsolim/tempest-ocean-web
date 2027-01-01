// Clear sky: one bounce of sunlight through air, haze and ozone.
in vec2 vUv;
out vec4 oColor;
uniform vec3 uSunDir;
uniform float uSunPower;

const float GROUND = 6371e3;
const float TOP = 6451e3;
const vec3 AIR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
const vec3 HAZE = vec3(5.5e-6);
const vec3 OZONE = vec3(0.65e-6, 1.88e-6, 0.085e-6);

float exitDistance(vec3 p, vec3 d, float radius) {
  float b = dot(p, d);
  return -b + sqrt(max(0.0, b * b - dot(p, p) + radius * radius));
}
vec3 density(float h) {
  return vec3(exp(-h / 8000.0), exp(-h / 1200.0), max(0.0, 1.0 - abs(h - 25e3) / 15e3));
}
vec3 loss(vec3 depth) { return AIR * depth.x + HAZE * 1.1 * depth.y + OZONE * depth.z; }

void main() {
  vec3 dir = skyDir(vUv);
  vec3 origin = vec3(0.0, GROUND + 20.0, 0.0);
  float far = exitDistance(origin, dir, TOP);
  vec3 depth = vec3(0.0);
  vec3 air = vec3(0.0);
  vec3 haze = vec3(0.0);
  float before = 0.0;
  for (int i = 1; i <= 20; i++) {
    // Short steps near the ground, where the air is thick.
    float t = far * sq(float(i) / 20.0);
    float step = t - before;
    vec3 p = origin + dir * (before + step * 0.5);
    before = t;
    vec3 d = density(length(p) - GROUND) * step;
    depth += d;
    float b = dot(p, uSunDir);
    float low = sqrt(max(0.0, dot(p, p) - b * b));
    // The planet's shadow, with a soft edge.
    float lit = b > 0.0 ? 1.0 : smoothstep(GROUND - 9000.0, GROUND + 3000.0, low);
    if (lit <= 0.0) continue;
    float sunFar = exitDistance(p, uSunDir, TOP);
    vec3 sunDepth = vec3(0.0);
    for (int j = 0; j < 6; j++) {
      vec3 q = p + uSunDir * sunFar * (float(j) + 0.5) / 6.0;
      sunDepth += density(max(0.0, length(q) - GROUND)) * sunFar / 6.0;
    }
    vec3 through = lit * exp(-loss(depth - d * 0.5 + sunDepth));
    air += through * d.x;
    haze += through * d.y;
  }
  float c = dot(dir, uSunDir);
  float rayleigh = 3.0 / (16.0 * PI) * (1.0 + c * c);
  const float G = 0.78;
  float mie = 3.0 / (8.0 * PI) * (1.0 - G * G) * (1.0 + c * c) / ((2.0 + G * G) * pow(1.0 + G * G - 2.0 * G * c, 1.5));
  // Light bounced more than once is missing above, and is nearly even in all directions.
  vec3 sky = uSunPower * (air * AIR * (rayleigh + 0.035) + haze * HAZE * (mie + 0.03));
  oColor = vec4(pack(sky), 1.0);
}
