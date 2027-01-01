in vec2 vBeam;
out vec4 oColor;
uniform float uLength;
uniform sampler2D uNoise;
void main() {
  float radius = 0.25 + vBeam.y * tan(acos(uSpotDir.w)) * 0.95;
  float x = vBeam.x / radius;
  float haze = 0.6 + 0.8 * texture(uNoise, vec2(vBeam.y * 0.012 - uCamera.w * 0.15, x * 0.12 + uCamera.w * 0.03)).r;
  float glow = sq(1.0 - min(1.0, x * x)) * haze / (radius + 0.6) * smoothstep(1.0, 0.8, vBeam.y / uLength);
  oColor = vec4(vec3(1.0, 0.95, 0.84) * uSpot.w * glow * (0.000016 + 0.000014 * uWind.w), 0.0);
}
