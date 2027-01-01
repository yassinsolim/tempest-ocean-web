layout(location = 0) in vec4 aLamp;  // position, size in meters
layout(location = 1) in vec3 aColor;
out vec3 vColor;
void main() {
  vColor = aColor;
  gl_Position = uViewProj * vec4(aLamp.xyz, 1.0);
  // Pulled toward the viewer so the lamp's own housing does not hide it.
  gl_Position.z -= 0.0004 * gl_Position.w;
  gl_PointSize = clamp(aLamp.w * uView.y / gl_Position.w, 3.0, 160.0);
}
