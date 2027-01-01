in vec2 vUv;
out vec4 oColor;
uniform sampler2D uImage;
uniform float uFirst;
vec3 tap(vec2 uv) {
  vec3 c = texture(uImage, uv).rgb;
  // On the first step single bright pixels are held back, or they would flicker.
  return uFirst > 0.5 ? c * uView.z / (1.0 + max(c.r, max(c.g, c.b)) * uView.z * 0.12) : c;
}
void main() {
  vec2 t = 1.0 / vec2(textureSize(uImage, 0));
  oColor = vec4(0.5 * tap(vUv) + 0.125 * (tap(vUv + t) + tap(vUv - t) + tap(vUv + vec2(t.x, -t.y)) + tap(vUv + vec2(-t.x, t.y))), 1.0);
}
