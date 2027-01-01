in vec3 vColor;
out vec4 oColor;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  float glow = exp(-r * r * 90.0) * 4.0 + 0.012 * sq(max(0.0, 1.0 - r)) / (0.15 + r);
  oColor = vec4(vColor * glow, 0.0);
}
