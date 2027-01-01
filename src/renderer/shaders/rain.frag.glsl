in vec2 vStreak;
out vec4 oColor;
uniform sampler2D uSky;
void main() {
  vec3 above = unpack(textureLod(uSky, vec2(0.5, 1.0), 6.0).rgb);
  float alpha = (1.0 - abs(vStreak.x)) * max(0.0, vStreak.y) * 0.42;
  vec3 color = above * 2.4 + uLightColor.rgb * 0.06 + FLASH_COLOR * uFlash.w * 1.2;
  oColor = vec4(color * alpha, alpha);
}
