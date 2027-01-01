in vec2 vUv;
out vec4 oColor;
void main() {
  vec4 far = uInvViewProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dir = normalize(far.xyz / far.w - uCamera.xyz);
  vec3 color = skyColor(dir, true);
  // The sun's disc is half a degree wide.
  float disc = smoothstep(0.999985, 0.999992, dot(dir, uSun.xyz));
  color += disc * uCloudLight.rgb * 12.0 * sq(uLight.w) * (1.0 - uCloudLight.w);
  oColor = vec4(min(color, 200.0), 1.0);
}
