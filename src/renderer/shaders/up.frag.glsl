in vec2 vUv;
out vec4 oColor;
uniform sampler2D uImage;
uniform float uStrength;
void main() {
  vec2 t = 1.0 / vec2(textureSize(uImage, 0));
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    c += texture(uImage, vUv + vec2(x, y) * t).rgb * float((2 - abs(x)) * (2 - abs(y)));
  }
  oColor = vec4(c / 16.0 * uStrength, 1.0);
}
