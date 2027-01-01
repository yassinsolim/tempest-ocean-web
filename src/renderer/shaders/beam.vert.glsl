uniform float uLength;
out vec2 vBeam;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1) * 2.0 - 1.0, float(gl_VertexID >> 1));
  float along = corner.y * uLength;
  vec3 p = uSpot.xyz + uSpotDir.xyz * along;
  vec3 side = normalize(cross(uSpotDir.xyz, uCamera.xyz - p));
  float radius = 0.25 + along * tan(acos(uSpotDir.w)) * 0.95;
  vBeam = vec2(corner.x * radius, along);
  gl_Position = uViewProj * vec4(p + side * corner.x * radius, 1.0);
}
