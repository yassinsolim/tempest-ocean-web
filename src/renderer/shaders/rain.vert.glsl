// Streaks in a box that moves with the viewer. No buffers: everything follows from the vertex number.
uniform vec3 uFall; // velocity of the drops, m/s
out vec2 vStreak;
const vec3 BOX = vec3(56.0, 34.0, 56.0);
void main() {
  float id = float(gl_InstanceID);
  vec3 h = vec3(hash(vec2(id, 1.7)), hash(vec2(id, 9.2)), hash(vec2(id, 23.5)));
  vec3 p = mod(h * BOX + uFall * (0.85 + 0.3 * h.x) * uCamera.w - uCamera.xyz, BOX) - 0.5 * BOX + uCamera.xyz;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec3 dir = normalize(uFall);
  vec3 side = normalize(cross(dir, uCamera.xyz - p) + 1e-4);
  float far = length(p - uCamera.xyz);
  float width = max(0.0035, 0.0006 * far);
  p += dir * (corner.y - 0.5) * length(uFall) * 0.026 + side * (corner.x - 0.5) * 2.0 * width;
  vStreak = vec2(corner.x * 2.0 - 1.0, smoothstep(0.6, 3.0, far) * smoothstep(28.0, 14.0, far) * sin(corner.y * PI + 0.3));
  gl_Position = uViewProj * vec4(p, 1.0);
}
