layout(location = 0) in vec4 aParticle; // position, size in meters
layout(location = 1) in vec2 aFade;     // opacity, seed
out vec2 vFade;
out vec3 vWorld;
void main() {
  vFade = aFade;
  vWorld = aParticle.xyz;
  gl_Position = uViewProj * vec4(aParticle.xyz, 1.0);
  float pixels = aParticle.w * uView.y / max(gl_Position.w, 0.1);
  vFade.x *= min(1.0, pixels) * smoothstep(0.8, 3.0, gl_Position.w);
  gl_PointSize = clamp(pixels, 1.0, 240.0);
}
