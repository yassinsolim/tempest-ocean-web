// Slope x and z, foam, smoothing.
in vec4 vShape;
in vec2 vSlope;
in vec2 vWorld;
out vec4 oColor;
void main() {
  float x = vShape.x;
  float strength = vShape.z;
  if (vShape.y < 0.5) {
    // Churned water behind the stern, with brighter edges.
    float body = 1.0 - smoothstep(0.55, 1.0, abs(x));
    float foam = body * (0.62 + 0.5 * smoothstep(0.3, 0.75, abs(x)));
    oColor = vec4(0.0, 0.0, foam * strength, body * min(1.0, strength * 2.0));
  } else if (vShape.y < 1.5) {
    // One arm of the Kelvin wake: short crests side by side.
    float body = sq(1.0 - x * x);
    float wave = sin(vShape.w) + 0.35 * sin(vShape.w * 3.0 + 1.0);
    oColor = vec4(vSlope * wave * body * strength * 0.3, body * strength * smoothstep(0.1, 1.2, wave + strength) * 0.75, 0.0);
  } else if (vShape.y < 2.5) {
    // Around the hull. Here x and phase are coordinates across an ellipse.
    float r = length(vec2(x, vShape.w));
    oColor = vec4(0.0, 0.0, strength * smoothstep(1.0, 0.78, r), 0.0);
  } else {
    // Rotor wash: rings that run outward.
    vec2 d = vec2(x, vShape.w);
    float r = length(d);
    float ring = sin(r * 42.0 - uCamera.w * 13.0);
    float body = smoothstep(1.0, 0.45, r) * smoothstep(0.06, 0.3, r);
    oColor = vec4(d / (r + 0.01) * ring * 0.34 * body * strength, 0.4 * strength * body * smoothstep(0.35, 1.0, ring + 0.3 * r), 0.0);
  }
}
