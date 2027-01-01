layout(location = 0) in vec3 aHere;
layout(location = 1) in vec3 aThere;
layout(location = 2) in float aSide;
void main() {
  vec3 here = aHere + vec3(uCamera.x, 0.0, uCamera.z);
  vec3 side = normalize(cross(aThere - aHere, here - uCamera.xyz));
  float width = max(1.3, 1.1 * distance(here, uCamera.xyz) / uView.y);
  gl_Position = uViewProj * vec4(here + side * aSide * width, 1.0);
}
