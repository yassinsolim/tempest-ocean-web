layout(location = 0) in vec2 aPosition;
layout(location = 1) in vec4 aShape; // across −1..1, kind, strength, phase
layout(location = 2) in vec2 aSlope; // direction the small waves travel
out vec4 vShape;
out vec2 vSlope;
out vec2 vWorld;
void main() {
  vShape = aShape;
  vSlope = aSlope;
  vWorld = aPosition;
  gl_Position = vec4((aPosition - uWake.xy) * uWake.z * 2.0, 0.0, 1.0);
}
