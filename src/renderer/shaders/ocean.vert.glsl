layout(location = 0) in vec2 aGrid;
uniform sampler2D uDisplacement0;
uniform sampler2D uDisplacement1;
uniform sampler2D uDisplacement2;
uniform vec4 uLevel; // origin x and z, cell size, half the grid's width in cells
out vec3 vWorld;
out vec2 vStill;

vec3 displaced(sampler2D map, float scale, vec2 p, float cell) {
  float lod = max(0.0, log2(cell * scale / (2.0 * uPatch.w)));
  // Waves too short for this part of the grid are left to the normals.
  float keep = 1.0 - smoothstep(3.0, 5.0, lod);
  return keep <= 0.0 ? vec3(0.0) : keep * textureLod(map, p * scale + uPatch.w, lod).xyz;
}

void main() {
  // Toward the edge of a level every second vertex slides onto its neighbor, so it meets the coarser level exactly.
  float away = max(abs(aGrid.x), abs(aGrid.y)) / uLevel.w;
  float morph = clamp((away - 0.68) / 0.26, 0.0, 1.0);
  vec2 grid = aGrid - fract(aGrid * 0.5) * 2.0 * morph;
  vec2 p = uLevel.xy + grid * uLevel.z;
  float cell = uLevel.z * (1.0 + morph);
  vec3 d = displaced(uDisplacement0, uPatch.x, p, cell)
         + displaced(uDisplacement1, uPatch.y, p, cell)
         + displaced(uDisplacement2, uPatch.z, p, cell);
  vStill = p;
  vWorld = vec3(p.x, 0.0, p.y) + d;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
