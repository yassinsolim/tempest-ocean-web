in vec2 vFade;
in vec3 vWorld;
out vec4 oColor;
uniform sampler2D uSky;
uniform sampler2D uNoise;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  float drops = texture(uNoise, gl_PointCoord * 0.35 + vFade.y * vec2(7.1, 3.7)).b;
  float alpha = vFade.x * sq(1.0 - r) * smoothstep(0.15, 0.9, drops + 0.35 * (1.0 - r));
  vec3 above = unpack(textureLod(uSky, vec2(0.5, 1.0), 6.0).rgb);
  vec3 toEye = normalize(uCamera.xyz - vWorld);
  // Spray is brightest against the light.
  float forward = 0.16 + 0.5 * pow(max(0.0, dot(-toEye, uLight.xyz)), 6.0);
  vec3 color = uLightColor.rgb * forward + above * 0.95 + FLASH_COLOR * uFlash.w * 0.6 + searchlight(vWorld) * vec3(1.0, 0.95, 0.85) * 0.25;
  oColor = vec4(color * alpha, alpha);
}
