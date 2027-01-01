in vec2 vUv;
out vec4 oColor;
uniform sampler2D uImage;
uniform sampler2D uBloom;

// ACES filmic curve, as fitted by Stephen Hill.
vec3 aces(vec3 c) {
  const mat3 IN = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 OUT = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = IN * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(OUT * c, 0.0, 1.0);
}
void main() {
  vec3 c = texture(uImage, vUv).rgb * uView.z;
  c = mix(c, texture(uBloom, vUv).rgb, 0.05) ;
  c *= 1.0 - 0.32 * dot(vUv - 0.5, vUv - 0.5) * 1.6;
  c = aces(c * 1.55);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  // Half a step of noise hides banding in the sky.
  oColor = vec4(c + (hash(gl_FragCoord.xy + fract(uCamera.w) * 61.0) - 0.5) / 255.0, 1.0);
}
